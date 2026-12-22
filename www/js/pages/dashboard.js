// Halaman Dashboard Operasional: fokus LIVE hari ini — status shift, transaksi hari ini,
// jam sibuk per jam, 5 transaksi terakhir, serta monitor kesehatan stok & aksi cepat 100% offline.

import {
  adjustStock,
  getActiveExpenses,
  getActiveIngredients,
  getActiveProducts,
  getMeta,
  getOpenShift,
  getTransactions,
  toggleProductAvailable,
} from '../db.js';
import { calculateDashboard } from '../calc.js';
import { getStockHealthSummary } from '../inventory.js';
import { openRestockModal } from '../inventory-modals.js';
import { getUser, isAdmin } from '../auth.js';
import { clear, el, formatDateTime, formatRupiah } from '../utils.js';
import { openModal, svgIcon, toast } from '../ui.js';
import { openCloseShiftModal, openStartShiftModal } from '../shift-ui.js';
import { createAreaChart, createRadialGauge } from '../charts.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

// Blueprint §6.4: 3-Segment Interactive Stock Health Donut (sorted largest-first from 12 o'clock, 3px gap).
function createStockHealthDonut(summary, onSelectStatus) {
  const size = 196;
  const cx = 98;
  const cy = 98;
  const r = 74;
  const strokeW = 22;
  const C = 2 * Math.PI * r;

  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${size} ${size}`);
  svg.setAttribute('class', 'dash-stock-donut-svg');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', `Kesehatan stok bahan baku: ${summary.healthyPct}% aman`);

  const track = document.createElementNS(SVG_NS, 'circle');
  track.setAttribute('cx', String(cx));
  track.setAttribute('cy', String(cy));
  track.setAttribute('r', String(r));
  track.setAttribute('fill', 'none');
  track.setAttribute('stroke-width', String(strokeW));
  track.setAttribute('class', 'sc-donut-track');
  svg.appendChild(track);

  const slices = [
    { key: 'ok', label: 'Stok Aman', count: summary.ok, color: 'var(--chart-2)' },
    { key: 'low', label: 'Menipis', count: summary.low, color: 'var(--chart-4)' },
    { key: 'out', label: 'Habis', count: summary.out, color: 'var(--chart-1)' },
  ]
    .filter((s) => s.count > 0)
    .sort((a, b) => b.count - a.count);

  const gapPx = slices.length > 1 ? 3 : 0;
  let offsetAcc = 0;

  for (const s of slices) {
    const rawLen = (s.count / Math.max(1, summary.total)) * C;
    const drawLen = Math.max(2, rawLen - gapPx);
    const seg = document.createElementNS(SVG_NS, 'circle');
    seg.setAttribute('cx', String(cx));
    seg.setAttribute('cy', String(cy));
    seg.setAttribute('r', String(r));
    seg.setAttribute('fill', 'none');
    seg.setAttribute('stroke', s.color);
    seg.setAttribute('stroke-width', String(strokeW));
    seg.setAttribute('stroke-dasharray', `${drawLen.toFixed(2)} ${(C - drawLen).toFixed(2)}`);
    seg.setAttribute('stroke-dashoffset', (-offsetAcc).toFixed(2));
    seg.setAttribute('transform', `rotate(-90 ${cx} ${cy})`);
    seg.setAttribute('class', 'sc-donut-slice');
    seg.addEventListener('click', () => onSelectStatus?.(s.key));
    const tip = document.createElementNS(SVG_NS, 'title');
    tip.textContent = `${s.label}: ${s.count} bahan (klik untuk filter)`;
    seg.appendChild(tip);
    svg.appendChild(seg);
    offsetAcc += rawLen;
  }

  const valTxt = document.createElementNS(SVG_NS, 'text');
  valTxt.setAttribute('x', String(cx));
  valTxt.setAttribute('y', String(cy + 4));
  valTxt.setAttribute('text-anchor', 'middle');
  valTxt.setAttribute('class', 'sc-radial-val');
  valTxt.textContent = `${summary.healthyPct}%`;

  const subTxt = document.createElementNS(SVG_NS, 'text');
  subTxt.setAttribute('x', String(cx));
  subTxt.setAttribute('y', String(cy + 22));
  subTxt.setAttribute('text-anchor', 'middle');
  subTxt.setAttribute('class', 'sc-donut-sub');
  subTxt.textContent = 'BAHAN AMAN';

  svg.append(valTxt, subTxt);
  return svg;
}

export function mountDashboard(host, { onNavigate = null, onInventoryChanged = null } = {}) {
  let transactions = [];
  let expenses = [];
  let products = [];
  let ingredients = [];
  let activeShift = null;
  let stockEnabled = false;
  const admin = isAdmin();

  const page = el('section', { class: 'page-scroll dash-page', 'aria-label': 'Dashboard operasional' });
  clear(host);
  host.appendChild(page);

  function openQuickRestockModal(item) {
    const qtyIn = el('input', {
      type: 'number',
      min: '1',
      value: '10',
      class: 'input num',
      'aria-label': 'Jumlah tambah stok',
    });
    const reasonIn = el('input', {
      type: 'text',
      class: 'input',
      value: 'Restok cepat dari Dashboard',
      placeholder: 'Alasan penyesuaian stok',
    });
    const errEl = el('div', { class: 'field-error', role: 'alert', hidden: true });
    const cancelBtn = el('button', { type: 'button', class: 'btn btn-secondary' }, 'Batal');
    const saveBtn = el('button', { type: 'button', class: 'btn btn-primary' }, 'Simpan Restok');

    const { close } = openModal({
      title: `Restok: ${item.name}`,
      bodyNodes: [
        el('p', { class: 'field-hint' }, `Stok saat ini: ${item.stock} unit. Masukkan jumlah penambahan stok baru.`),
        el('div', { class: 'field' }, el('label', { class: 'field-label' }, 'Tambah Stok (+)'), qtyIn),
        el('div', { class: 'field' }, el('label', { class: 'field-label' }, 'Catatan'), reasonIn),
        errEl,
      ],
      footerNodes: [cancelBtn, saveBtn],
    });

    cancelBtn.addEventListener('click', () => close());
    saveBtn.addEventListener('click', async () => {
      errEl.hidden = true;
      const delta = Math.floor(Number(qtyIn.value) || 0);
      if (delta <= 0) {
        errEl.textContent = 'Jumlah tambah stok harus lebih dari 0.';
        errEl.hidden = false;
        return;
      }
      saveBtn.disabled = true;
      try {
        await adjustStock(item.id, delta, reasonIn.value.trim() || 'Restok dari Dashboard', getUser());
        close();
        toast(`Stok ${item.name} bertambah +${delta}.`, 'success');
        await load();
      } catch (err) {
        errEl.textContent = err.message;
        errEl.hidden = false;
        saveBtn.disabled = false;
      }
    });
  }

  function render() {
    const data = calculateDashboard({ transactions, expenses, products, ingredients, stockEnabled });
    const ih = getStockHealthSummary(ingredients, products);
    const useIngredients = ih.total > 0;
    const sh = data.stockHealth;
    const attentionCount = useIngredients ? ih.alertCount : sh.lowCount + sh.outCount;
    const readyPct = useIngredients ? ih.healthyPct : sh.healthyPct;
    clear(page);

    const shiftActionBtn = activeShift
      ? el(
          'button',
          {
            type: 'button',
            class: 'dash-pill dash-pill-btn dash-pill-warning',
            onClick: () => openCloseShiftModal(() => load()),
          },
          'Tutup Shift'
        )
      : el(
          'button',
          {
            type: 'button',
            class: 'dash-pill dash-pill-btn dash-pill-success',
            onClick: () => openStartShiftModal(() => load()),
          },
          'Buka Shift'
        );

    // 1. 4-Column Live Operational KPI Row (distinct from Laporan Omzet financial audit)
    const kpiRow = el(
      'div',
      { class: 'dash-kpi-grid' },
      // KPI 1: Status Shift Kasir
      el(
        'article',
        { class: 'dash-kpi-card' },
        el(
          'div',
          { class: 'dash-kpi-head' },
          el('span', { class: 'dash-kpi-title' }, 'Status Shift Kasir'),
          el('span', { class: `dash-kpi-icon ${activeShift ? 'dash-icon-emerald' : 'dash-icon-amber'}` }, svgIcon(activeShift ? 'check' : 'lock', 'icon-sm'))
        ),
        el('strong', { class: `dash-kpi-val ${activeShift ? 'text-success' : 'text-warning'}` }, activeShift ? 'Shift Aktif' : 'Belum Dibuka'),
        el(
          'div',
          { class: 'dash-kpi-foot' },
          shiftActionBtn,
          el('span', { class: 'dash-kpi-sub num' }, activeShift ? `${activeShift.cashier_name} · ${formatRupiah(activeShift.opening_cash)}` : 'Buka untuk mulai transaksi')
        )
      ),
      // KPI 2: Pesanan & Omzet Live Hari Ini
      el(
        'article',
        { class: 'dash-kpi-card' },
        el(
          'div',
          { class: 'dash-kpi-head' },
          el('span', { class: 'dash-kpi-title' }, 'Transaksi Hari Ini'),
          el('span', { class: 'dash-kpi-icon dash-icon-warm' }, svgIcon('cart', 'icon-sm'))
        ),
        el('strong', { class: 'dash-kpi-val num' }, `${data.todayTxCount} Order`),
        el(
          'div',
          { class: 'dash-kpi-foot' },
          el('span', { class: 'dash-pill dash-pill-info num' }, formatRupiah(data.todayRevenue)),
          el('span', { class: 'dash-kpi-sub' }, 'Live hari ini')
        )
      ),
      // KPI 3: Kesiapan Stok & Menu
      el(
        'article',
        { class: 'dash-kpi-card' },
        el(
          'div',
          { class: 'dash-kpi-head' },
          el('span', { class: 'dash-kpi-title' }, useIngredients ? 'Kesiapan Bahan Baku' : 'Kesiapan Menu'),
          el('span', { class: `dash-kpi-icon ${attentionCount > 0 ? 'dash-icon-amber' : 'dash-icon-emerald'}` }, svgIcon('layers', 'icon-sm'))
        ),
        el('strong', { class: `dash-kpi-val num ${attentionCount > 0 ? 'text-warning' : 'text-success'}` }, `${readyPct}% Siap`),
        el(
          'div',
          { class: 'dash-kpi-foot' },
          el(
            'button',
            {
              type: 'button',
              class: `dash-pill dash-pill-btn ${attentionCount > 0 ? 'dash-pill-warning' : 'dash-pill-success'} num`,
              onClick: () => onNavigate?.(useIngredients ? 'bahan' : 'stok', { initialTab: 'stock', initialStatus: attentionCount > 0 ? 'low' : 'ALL' }),
            },
            attentionCount > 0 ? `${attentionCount} Perlu Restok` : 'Semua Aman'
          ),
          el('span', { class: 'dash-kpi-sub num' }, `${useIngredients ? ih.total : sh.total} item terpantau`)
        )
      ),
      // KPI 4: Kas Keluar Hari Ini (Quick link to Pengeluaran)
      el(
        'article',
        { class: 'dash-kpi-card' },
        el(
          'div',
          { class: 'dash-kpi-head' },
          el('span', { class: 'dash-kpi-title' }, 'Biaya Hari Ini'),
          el('span', { class: 'dash-kpi-icon dash-icon-rose' }, svgIcon('wallet', 'icon-sm'))
        ),
        el('strong', { class: 'dash-kpi-val num' }, formatRupiah(data.todayExpenses)),
        el(
          'div',
          { class: 'dash-kpi-foot' },
          el(
            'button',
            { type: 'button', class: 'dash-pill dash-pill-btn dash-pill-danger', onClick: () => onNavigate?.('pengeluaran') },
            'Catat Biaya'
          ),
          el('span', { class: 'dash-kpi-sub' }, 'Kas laci & non-tunai')
        )
      )
    );

    // 2. Middle Grid: Jam Sibuk Hari Ini (left) + 5 Transaksi Terakhir (right)
    const trendPoints = data.hourlyTrend;
    const trendMinTotal = trendPoints.reduce((s, p) => s + p.minuman, 0);
    const trendMakTotal = trendPoints.reduce((s, p) => s + p.makanan, 0);

    const trendCard = el(
      'section',
      { class: 'dash-panel' },
      el(
        'div',
        { class: 'dash-panel-head' },
        el(
          'div',
          { class: 'dash-panel-title-wrap' },
          el('h3', { class: 'dash-panel-title' }, svgIcon('clock', 'icon-sm dash-accent-icon'), 'Jam Sibuk Hari Ini'),
          el('p', { class: 'dash-panel-sub' }, 'Aktivitas penjualan per jam (08:00–22:00)')
        ),
        el(
          'span',
          { class: 'dash-pill dash-pill-warning num' },
          svgIcon('clock', 'icon-sm'),
          `Puncak: ${data.peakHour || '–'}`
        )
      ),
      el(
        'div',
        { class: 'dash-chart-wrap' },
        createAreaChart({
          data: trendPoints,
          series: [
            { key: 'makanan', label: 'Makanan', color: 'var(--chart-3)' },
            { key: 'minuman', label: 'Minuman', color: 'var(--chart-1)' },
          ],
          xLabel: (p) => p.label,
          xTickStep: 2,
          height: 315,
          ariaLabel: 'Grafik jam sibuk penjualan hari ini',
        })
      ),
      el(
        'div',
        { class: 'dash-panel-foot' },
        el(
          'div',
          { class: 'dash-legend' },
          el('span', { class: 'dash-legend-item num' }, el('span', { class: 'dash-dot dash-dot-0' }), `Minuman: ${formatRupiah(trendMinTotal)}`),
          el('span', { class: 'dash-legend-item num' }, el('span', { class: 'dash-dot dash-dot-2' }), `Makanan: ${formatRupiah(trendMakTotal)}`)
        ),
        admin
          ? el(
              'button',
              { type: 'button', class: 'btn btn-secondary btn-sm', onClick: () => onNavigate?.('laporan') },
              'Lihat Laporan →'
            )
          : null
      )
    );

    const recentTxs = transactions.slice(0, 5);
    const recentFeedCard = el(
      'section',
      { class: 'dash-panel' },
      el(
        'div',
        { class: 'dash-panel-head' },
        el(
          'div',
          { class: 'dash-panel-title-wrap' },
          el('h3', { class: 'dash-panel-title' }, svgIcon('receipt', 'icon-sm dash-accent-icon'), 'Transaksi Terakhir'),
          el('p', { class: 'dash-panel-sub' }, 'Aktivitas kasir paling baru')
        ),
        el(
          'button',
          { type: 'button', class: 'btn btn-secondary btn-sm', onClick: () => onNavigate?.('riwayat') },
          'Semua'
        )
      ),
      recentTxs.length
        ? el(
            'div',
            { class: 'dash-recent-list' },
            ...recentTxs.map((tx) => {
              const isVoid = tx.status === 'void';
              const ref = [tx.table_no ? `Meja ${tx.table_no}` : '', tx.customer_name || ''].filter(Boolean).join(' · ');
              return el(
                'div',
                { class: 'dash-recent-row' },
                el(
                  'div',
                  { class: 'dash-recent-main' },
                  el(
                    'div',
                    { class: 'dash-recent-title num' },
                    el('strong', null, tx.invoice_no),
                    el('span', { class: `badge ${isVoid ? 'badge-danger' : 'badge-success'}` }, isVoid ? 'VOID' : tx.payment_method)
                  ),
                  el('span', { class: 'dash-kpi-sub num' }, `${formatDateTime(tx.created_at)}${ref ? ` · ${ref}` : ''}`)
                ),
                el('strong', { class: `num dash-recent-amt ${isVoid ? 'text-danger' : ''}`.trim() }, isVoid ? 'Rp 0' : formatRupiah(tx.total_amount))
              );
            })
          )
        : el(
            'div',
            { class: 'rpt-soft-empty is-compact' },
            svgIcon('receipt'),
            el('p', null, 'Belum ada transaksi tercatat hari ini.')
          )
    );

    const analyticsGrid = el('div', { class: 'dash-analytics-grid' }, trendCard, recentFeedCard);

    // 3. Bottom Panel: Monitor Kesehatan Stok Bahan Baku (Blueprint §6.4 3-Segment Donut + Top-5 Kritis)
    const healthTitle = useIngredients ? 'Monitor Kesehatan Stok Bahan Baku' : 'Monitor Kesehatan Stok & Menu';
    const healthSub = useIngredients
      ? attentionCount === 0
        ? `${ih.total} bahan terpantau · Seluruh stok bahan baku dalam kondisi aman`
        : `${ih.total} bahan terpantau · ${attentionCount} bahan perlu restok (${ih.out} habis, ${ih.low} menipis)`
      : `${sh.total} menu terpantau · Tambahkan Bahan Baku untuk pelacakan resep & porsi otomatis`;

    const priorityNodes = useIngredients
      ? ih.topCritical.map((it) => {
          const pillClass =
            it.status === 'out'
              ? 'dash-pill dash-pill-danger'
              : it.status === 'low'
                ? 'dash-pill dash-pill-warning'
                : 'dash-pill dash-pill-success';
          const pillLabel = it.status === 'out' ? 'Habis' : it.status === 'low' ? 'Menipis' : 'Aman';
          const barTone =
            it.status === 'out'
              ? 'dash-progress dash-progress-danger'
              : it.status === 'low'
                ? 'dash-progress dash-progress-warning'
                : 'dash-progress dash-progress-success';
          const fillPct = it.status === 'out' ? 4 : Math.max(6, it.barPct);
          const rawIng = ingredients.find((i) => i.id === it.id) || it;

          return el(
            'div',
            { class: 'dash-stock-row' },
            el(
              'div',
              { class: 'dash-stock-main' },
              el(
                'div',
                { class: 'dash-stock-head' },
                el('strong', { class: 'dash-stock-name' }, it.name),
                el('span', { class: pillClass }, pillLabel)
              ),
              el('progress', { class: barTone, value: String(fillPct), max: '100', 'aria-label': `${it.name} ${pillLabel}` }),
              el(
                'div',
                { class: 'dash-stock-meta' },
                el('span', { class: 'num' }, `Sisa: ${it.stock.toLocaleString('id-ID')} ${it.unit} (min ${it.minStock.toLocaleString('id-ID')} ${it.unit})`),
                el('span', { class: 'num' }, `Estimasi: ${it.portionLabel}`)
              )
            ),
            el(
              'button',
              {
                type: 'button',
                class: 'btn btn-secondary btn-sm',
                onClick: () =>
                  openRestockModal(rawIng, {
                    onSaved: async () => {
                      await load();
                      if (onInventoryChanged) onInventoryChanged();
                    },
                  }),
              },
              svgIcon('plus', 'icon-sm'),
              'Restok'
            )
          );
        })
      : sh.priorityItems.length
        ? sh.priorityItems.map((it) => {
            const pillClass =
              it.status === 'habis'
                ? 'dash-pill dash-pill-danger'
                : it.status === 'menipis'
                  ? 'dash-pill dash-pill-warning'
                  : 'dash-pill dash-pill-success';
            const pillLabel = it.status === 'habis' ? 'Habis' : it.status === 'menipis' ? 'Menipis' : 'Aman';
            const barTone =
              it.status === 'habis'
                ? 'dash-progress dash-progress-danger'
                : it.status === 'menipis'
                  ? 'dash-progress dash-progress-warning'
                  : 'dash-progress dash-progress-success';
            const fillPct = it.status === 'habis' ? 4 : Math.round(it.ratio * 100);

            let actionBtn = null;
            if (it.tracked && admin) {
              actionBtn = el(
                'button',
                { type: 'button', class: 'btn btn-secondary btn-sm', onClick: () => openQuickRestockModal(it) },
                svgIcon('plus', 'icon-sm'),
                'Restok'
              );
            } else {
              actionBtn = el(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-secondary btn-sm',
                  onClick: async () => {
                    try {
                      await toggleProductAvailable(it.id, getUser());
                      toast(`${it.name} ditandai ${!it.available ? 'Tersedia' : 'Habis'}.`, 'success');
                      await load();
                    } catch (err) {
                      toast(err.message, 'error');
                    }
                  },
                },
                it.available ? 'Tandai Habis' : 'Tersedia'
              );
            }

            return el(
              'div',
              { class: 'dash-stock-row' },
              el(
                'div',
                { class: 'dash-stock-main' },
                el(
                  'div',
                  { class: 'dash-stock-head' },
                  el('strong', { class: 'dash-stock-name' }, it.name),
                  el('span', { class: pillClass }, pillLabel)
                ),
                el('progress', { class: barTone, value: String(fillPct), max: '100', 'aria-label': `${it.name} ${pillLabel}` }),
                el(
                  'div',
                  { class: 'dash-stock-meta' },
                  el('span', { class: 'num' }, it.tracked ? `Sisa: ${it.stock} unit (min 5)` : `Kategori: ${it.category}`),
                  el('span', null, it.tracked ? 'Stok Terlacak' : 'Mode Resto')
                )
              ),
              actionBtn
            );
          })
        : [el('p', { class: 'field-hint' }, 'Belum ada bahan baku atau menu aktif.')];

    const summaryGraphic = useIngredients
      ? createStockHealthDonut(ih, (statusKey) => onNavigate?.('bahan', { initialTab: 'stock', initialStatus: statusKey }))
      : createRadialGauge({ pct: sh.healthyPct, label: 'SIAP JUAL' });

    const statusRows = useIngredients
      ? [
          { key: 'ok', label: 'Stok Aman', count: ih.ok, tone: 'ok' },
          { key: 'low', label: 'Menipis', count: ih.low, tone: 'low' },
          { key: 'out', label: 'Habis', count: ih.out, tone: 'out' },
        ].map((r) =>
          el(
            'button',
            {
              type: 'button',
              class: `dash-health-stat-row is-${r.tone}`,
              onClick: () => onNavigate?.('bahan', { initialTab: 'stock', initialStatus: r.key }),
            },
            el('span', { class: 'dash-stat-dot', 'aria-hidden': 'true' }),
            el('span', { class: 'dash-stat-lbl' }, r.label),
            el('strong', { class: 'dash-stat-cnt num' }, String(r.count))
          )
        )
      : [
          { label: 'Menu Aman', count: sh.healthyCount, tone: 'ok' },
          { label: 'Menipis', count: sh.lowCount, tone: 'low' },
          { label: 'Habis', count: sh.outCount, tone: 'out' },
        ].map((r) =>
          el(
            'div',
            { class: `dash-health-stat-row is-${r.tone}` },
            el('span', { class: 'dash-stat-dot', 'aria-hidden': 'true' }),
            el('span', { class: 'dash-stat-lbl' }, r.label),
            el('strong', { class: 'dash-stat-cnt num' }, String(r.count))
          )
        );

    const legendStats = el('div', { class: 'dash-health-stats-stack' }, ...statusRows);

    const healthCard = el(
      'section',
      { class: 'dash-panel' },
      el(
        'div',
        { class: 'dash-panel-head' },
        el(
          'div',
          { class: 'dash-panel-title-wrap' },
          el('h3', { class: 'dash-panel-title' }, svgIcon('pulse', 'icon-sm dash-accent-icon'), healthTitle),
          el('p', { class: 'dash-panel-sub' }, healthSub)
        ),
        el(
          'button',
          {
            type: 'button',
            class: 'btn btn-secondary btn-sm',
            onClick: () => onNavigate?.('bahan', { initialTab: 'stock', initialStatus: 'ALL' }),
          },
          svgIcon('layers', 'icon-sm'),
          'Kelola Bahan Baku'
        )
      ),
      el(
        'div',
        { class: 'dash-health-body' },
        el(
          'div',
          { class: 'dash-health-summary' },
          el(
            'div',
            { class: 'dash-health-ring-wrap' },
            summaryGraphic
          ),
          el(
            'div',
            { class: 'dash-health-caption' },
            el('strong', null, attentionCount === 0 ? 'Operasional Aman' : `${attentionCount} Perlu Tindakan`),
            el('span', null, attentionCount === 0 ? 'Seluruh stok siap melayani transaksi.' : 'Segera restok atau tandai habis.')
          ),
          legendStats
        ),
        el(
          'div',
          { class: 'dash-health-list-wrap' },
          el(
            'div',
            { class: 'dash-list-head' },
            el('span', { class: 'dash-list-kicker' }, useIngredients ? 'PRIORITAS RESTOK & SISA PORSI' : 'STATUS KETERSEDIAAN MENU'),
            el('span', { class: 'dash-kpi-sub' }, attentionCount === 0 ? `Semua aman · ${priorityNodes.length} rasio terendah` : `${attentionCount} perlu tindakan`)
          ),
          el('div', { class: 'dash-stock-list' }, ...priorityNodes)
        )
      )
    );

    page.append(kpiRow, analyticsGrid, healthCard);
  }

  async function load() {
    const [txs, exps, prods, ings, store, shift] = await Promise.all([
      getTransactions(),
      getActiveExpenses(),
      getActiveProducts(),
      getActiveIngredients(),
      getMeta('store'),
      getOpenShift(),
    ]);
    transactions = txs;
    expenses = exps;
    products = prods;
    ingredients = ings;
    stockEnabled = Boolean(store?.stockEnabled);
    activeShift = shift;
    render();
  }

  load().catch((err) => toast(`Gagal memuat dashboard: ${err.message}`, 'error'));
  return { destroy() {} };
}
