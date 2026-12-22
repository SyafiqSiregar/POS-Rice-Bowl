// Halaman Laporan (khusus Admin): Omzet, Laba Kotor/Bersih, grafik SVG 100% offline, top produk, dan rekap selisih shift.

import { getActiveExpenses, getMeta, getShifts, getTransactions, logAudit } from '../db.js';
import { calculateReport } from '../calc.js';
import { getUser, isAdmin } from '../auth.js';
import { clear, el, formatDateTime, formatRupiah } from '../utils.js';
import { svgIcon, toast } from '../ui.js';
import { showShiftRecapModal } from '../shift-ui.js';
import { downloadReportExcel, exportReportPdf, getPeriodLabel } from '../report-export.js';
import { createBarChart } from '../charts.js';

function formatShortDateID(isoDate) {
  const [y, m, d] = String(isoDate || '').split('-');
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agt', 'Sep', 'Okt', 'Nov', 'Des'];
  const mIdx = Math.max(0, Math.min(11, Number(m) - 1));
  return { short: `${Number(d)} ${months[mIdx]}`, full: `${Number(d)} ${months[mIdx]} ${y || ''}`.trim() };
}

function buildDailySvgChart(dailySales) {
  if (!dailySales.length) {
    return el(
      'div',
      { class: 'empty-state' },
      svgIcon('chart'),
      el('h3', null, 'Belum ada data grafik'),
      el('p', null, 'Grafik omzet harian muncul otomatis setelah ada transaksi sukses pada periode ini.')
    );
  }

  const barData = dailySales.map((d) => {
    const f = formatShortDateID(d.date);
    return { label: f.short, fullLabel: f.full, value: d.total };
  });

  return el(
    'div',
    { class: 'dash-chart-wrap' },
    createBarChart({
      data: barData,
      seriesLabel: 'Omzet',
      color: 'var(--chart-1)',
      ariaLabel: 'Grafik omzet penjualan harian',
    })
  );
}

function isDrinkCategory(cat) {
  const c = String(cat || '').toLowerCase();
  return c.includes('minum') || c.includes('kopi') || c.includes('teh') || c.includes('drink') || c.includes('coffee');
}

function summarizeCategorySplit(transactions = []) {
  let drinkRev = 0;
  let drinkQty = 0;
  let foodRev = 0;
  let foodQty = 0;
  for (const t of transactions) {
    if (t.status === 'void') continue;
    for (const it of t.items || []) {
      const qty = Number(it.qty) || 0;
      const rev = Number(it.lineTotal) || (Number(it.price) || 0) * qty;
      if (isDrinkCategory(it.category)) {
        drinkRev += rev;
        drinkQty += qty;
      } else {
        foodRev += rev;
        foodQty += qty;
      }
    }
  }
  return { drinkRev, drinkQty, foodRev, foodQty };
}

function formatSummaryPeriodLabel(period) {
  const d = new Date();
  const dateStr = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
  const lbl = period === 'all' ? 'Keseluruhan' : getPeriodLabel(period);
  return `${lbl} (${dateStr})`;
}

function getStartDateForPeriod(period) {
  const now = new Date();
  if (period === 'today') {
    return new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
  }
  if (period === '7d') {
    const d = new Date(now);
    d.setDate(d.getDate() - 6);
    d.setHours(0, 0, 0, 0);
    return d.toISOString();
  }
  if (period === '30d') {
    const d = new Date(now);
    d.setDate(d.getDate() - 29);
    d.setHours(0, 0, 0, 0);
    return d.toISOString();
  }
  return null;
}

export function mountLaporan(host) {
  if (!isAdmin()) {
    clear(host);
    host.appendChild(
      el(
        'section',
        { class: 'page-scroll' },
        el(
          'div',
          { class: 'empty-state' },
          svgIcon('lock'),
          el('h3', null, 'Akses Khusus Admin'),
          el('p', null, 'Laporan omzet, laba bersih, dan selisih shift hanya dapat dilihat oleh akun Admin / Pemilik.')
        )
      )
    );
    return {};
  }

  let transactions = [];
  let expenses = [];
  let shifts = [];
  let storeInfo = { name: 'UMAMI Rice Bowl', address: '', phone: '' };
  let period = '7d';
  let lastView = null;

  const periodRow = el(
    'div',
    { class: 'chip-row', role: 'group', 'aria-label': 'Filter periode laporan' },
    ...[
      ['today', 'Hari Ini'],
      ['7d', '7 Hari'],
      ['30d', '30 Hari'],
      ['all', 'Semua'],
    ].map(([val, label]) =>
      el(
        'button',
        {
          type: 'button',
          class: 'chip',
          dataset: { period: val },
          onClick: () => {
            period = val;
            render();
          },
        },
        label
      )
    )
  );

  const excelBtn = el(
    'button',
    {
      type: 'button',
      class: 'btn btn-secondary btn-sm rpt-export-btn',
      onClick: async () => {
        if (!lastView) return;
        downloadReportExcel(lastView);
        await logAudit({
          action: 'REPORT_EXPORT',
          actor: getUser(),
          detail: `Ekspor laporan Excel (${getPeriodLabel(period)})`,
        });
        toast('Laporan Excel (.xls) berhasil diunduh.', 'success');
      },
    },
    svgIcon('download', 'icon-sm'),
    'Excel'
  );

  const pdfBtn = el(
    'button',
    {
      type: 'button',
      class: 'btn btn-secondary btn-sm rpt-export-btn',
      onClick: async () => {
        if (!lastView) return;
        await logAudit({
          action: 'REPORT_EXPORT',
          actor: getUser(),
          detail: `Ekspor laporan PDF (${getPeriodLabel(period)})`,
        });
        exportReportPdf(lastView);
      },
    },
    svgIcon('printer', 'icon-sm'),
    'PDF'
  );

  const reportBar = el(
    'div',
    { class: 'rpt-bento-toolbar' },
    periodRow,
    el('div', { class: 'rpt-export-group' }, excelBtn, pdfBtn)
  );

  const heroCard = el('article', { class: 'rpt-bento-hero', 'aria-label': 'Estimasi laba bersih' });
  const kpiGrid = el('div', { class: 'rpt-bento-kpis' });
  const topRow = el(
    'div',
    { class: 'rpt-bento-top' },
    heroCard,
    el('div', { class: 'rpt-bento-right' }, reportBar, kpiGrid)
  );

  const summaryTableCard = el('div', { class: 'report-card rpt-bento-card rpt-summary-table-card' });
  const chartCard = el('div', { class: 'report-card rpt-bento-card' });
  const shiftsCard = el('div', { class: 'report-card rpt-bento-card' });
  const topCard = el('div', { class: 'report-card rpt-bento-card' });

  const botRow = el('div', { class: 'rpt-bento-row' }, shiftsCard, topCard);

  const page = el(
    'section',
    { class: 'page-scroll rpt-bento-page', 'aria-label': 'Laporan keuangan dan shift' },
    topRow,
    summaryTableCard,
    chartCard,
    botRow
  );

  clear(host);
  host.appendChild(page);

  function buildKpiTile({ label, value, sub, icon, tone = '' }) {
    return el(
      'div',
      { class: 'rpt-bento-kpi' },
      el(
        'div',
        { class: 'rpt-bento-kpi-head' },
        el('span', { class: 'rpt-bento-kpi-lbl' }, label),
        el('span', { class: `rpt-bento-kpi-ico ${tone ? `is-${tone}` : ''}`.trim(), 'aria-hidden': 'true' }, svgIcon(icon, 'icon-sm'))
      ),
      el('strong', { class: `rpt-bento-kpi-val num ${tone === 'danger' ? 'text-danger' : ''}`.trim() }, value),
      el('span', { class: 'rpt-bento-kpi-sub' }, sub)
    );
  }

  function render() {
    periodRow.querySelectorAll('button').forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset.period === period));
    });

    const startISO = getStartDateForPeriod(period);
    const filteredTx = startISO ? transactions.filter((t) => t.created_at >= startISO) : transactions;
    const filteredExp = startISO ? expenses.filter((e) => e.created_at >= startISO) : expenses;
    const filteredShifts = startISO ? shifts.filter((s) => s.opened_at >= startISO) : shifts;

    const rpt = calculateReport({ transactions: filteredTx, expenses: filteredExp });
    lastView = {
      storeInfo,
      period,
      report: rpt,
      transactions: filteredTx,
      expenses: filteredExp,
      shifts: filteredShifts,
      actorName: getUser()?.name || 'Admin',
      actorRole: getUser()?.role || 'admin',
    };

    const marginPct = rpt.netRevenue > 0 ? Math.round((rpt.grossProfit / rpt.netRevenue) * 100) : 0;
    const catSplit = summarizeCategorySplit(filteredTx);

    clear(heroCard);
    heroCard.append(
      el(
        'div',
        { class: 'rpt-hero-top' },
        el('span', { class: 'rpt-hero-badge' }, 'UMAMI Rice Bowl'),
        el('span', { class: 'rpt-hero-period' }, getPeriodLabel(period))
      ),
      el(
        'div',
        { class: 'rpt-hero-copy' },
        el('span', { class: 'rpt-hero-lbl' }, 'Estimasi Laba Bersih'),
        el('strong', { class: `rpt-hero-val num ${rpt.netProfit < 0 ? 'is-loss' : ''}`.trim() }, formatRupiah(rpt.netProfit)),
        el('p', { class: 'rpt-hero-sub' }, 'Laba kotor dikurangi biaya operasional.')
      ),
      el(
        'div',
        { class: 'rpt-hero-media', 'aria-hidden': 'true' },
        el('img', { src: './assets/login-hero.jpg', alt: '', class: 'rpt-hero-img', width: '960', height: '720' })
      )
    );

    clear(kpiGrid);
    kpiGrid.append(
      buildKpiTile({
        label: `Omzet (${rpt.txCount} trx)`,
        value: formatRupiah(rpt.grossSales),
        sub: `${rpt.txCount} Transaksi · Penjualan kotor`,
        icon: 'dollar',
        tone: 'primary',
      }),
      buildKpiTile({
        label: 'Laba Kotor (ex-HPP & PPN)',
        value: formatRupiah(rpt.grossProfit),
        sub: `Margin ${marginPct}% sebelum biaya`,
        icon: 'trendUp',
        tone: 'emerald',
      }),
      buildKpiTile({
        label: 'Total Pengeluaran',
        value: formatRupiah(rpt.totalExpenses),
        sub: `${filteredExp.length} Catatan biaya operasional`,
        icon: 'wallet',
        tone: filteredExp.length ? 'danger' : 'amber',
      }),
      buildKpiTile({
        label: 'Void & Diskon',
        value: formatRupiah(rpt.totalDiscount),
        sub: `${rpt.voidCount} transaksi void pada periode ini`,
        icon: 'receipt',
        tone: rpt.voidCount ? 'danger' : 'amber',
      })
    );

    clear(summaryTableCard);
    summaryTableCard.appendChild(
      el(
        'div',
        { class: 'inv-table-scroll' },
        el(
          'table',
          { class: 'inv-table rpt-recap-table num' },
          el(
            'thead',
            null,
            el(
              'tr',
              null,
              el('th', null, 'Periode'),
              el('th', null, 'Total Transaksi'),
              el('th', null, 'Minuman'),
              el('th', null, 'Makanan & Paket'),
              el('th', null, 'Total Omset (Kotor)'),
              el('th', null, 'Total Biaya Operasional'),
              el('th', null, 'Estimasi Laba Bersih')
            )
          ),
          el(
            'tbody',
            null,
            el(
              'tr',
              null,
              el('td', null, el('strong', null, formatSummaryPeriodLabel(period))),
              el('td', null, `${rpt.txCount} Transaksi`),
              el(
                'td',
                null,
                el(
                  'span',
                  { class: 'rpt-cat-inline' },
                  el('span', { class: 'rpt-cat-tag is-drink' }, 'MINUMAN'),
                  el('strong', null, formatRupiah(catSplit.drinkRev)),
                  el('span', { class: 'rpt-cat-qty' }, `(${catSplit.drinkQty} item)`)
                )
              ),
              el(
                'td',
                null,
                el(
                  'span',
                  { class: 'rpt-cat-inline' },
                  el('span', { class: 'rpt-cat-tag is-food' }, 'MAKANAN'),
                  el('strong', null, formatRupiah(catSplit.foodRev)),
                  el('span', { class: 'rpt-cat-qty' }, `(${catSplit.foodQty} item)`)
                )
              ),
              el('td', null, el('strong', null, formatRupiah(rpt.grossSales))),
              el('td', null, el('strong', { class: 'text-danger' }, rpt.totalExpenses > 0 ? `-${formatRupiah(rpt.totalExpenses)}` : 'Rp 0')),
              el('td', null, el('strong', { class: rpt.netProfit < 0 ? 'text-danger' : 'text-success' }, formatRupiah(rpt.netProfit)))
            )
          )
        )
      )
    );

    clear(chartCard);
    chartCard.append(
      el(
        'div',
        { class: 'report-card-head' },
        el('h3', null, 'Grafik Omzet Harian'),
        el('span', { class: 'badge badge-muted num' }, `${rpt.voidCount} void · Diskon ${formatRupiah(rpt.totalDiscount)}`)
      ),
      rpt.dailySales.length
        ? buildDailySvgChart(rpt.dailySales)
        : el('div', { class: 'rpt-soft-empty' }, buildDailySvgChart(rpt.dailySales))
    );

    // Shift variance audit table
    clear(shiftsCard);
    shiftsCard.append(
      el(
        'div',
        { class: 'report-card-head' },
        el('h3', null, 'Riwayat Shift & Selisih Kas Laci'),
        el('span', { class: 'badge badge-muted num' }, `${filteredShifts.length} Shift`)
      ),
      filteredShifts.length
        ? el(
            'div',
            { class: 'rpt-shift-table-wrap' },
            el(
              'table',
              { class: 'inv-table rpt-shift-table num' },
              el(
                'thead',
                null,
                el('tr', null, el('th', null, 'Shift'), el('th', null, 'Kasir'), el('th', null, 'Setoran'), el('th', null, 'Selisih'))
              ),
              el(
                'tbody',
                null,
                ...filteredShifts.slice(0, 20).map((s) => {
                  const isOpen = s.status === 'open';
                  const badgeClass = isOpen
                    ? 'badge-primary'
                    : s.variance === 0
                      ? 'badge-success'
                      : s.variance < 0
                        ? 'badge-danger'
                        : 'badge-warning';
                  const badgeLabel = isOpen
                    ? 'AKTIF'
                    : s.variance === 0
                      ? 'PAS'
                      : `${s.variance > 0 ? '+' : ''}${formatRupiah(s.variance)}`;
                  return el(
                    'tr',
                    {
                      class: !isOpen ? 'rpt-shift-row-click' : '',
                      onClick: !isOpen ? () => showShiftRecapModal(s) : null,
                    },
                    el('td', null, formatDateTime(s.opened_at)),
                    el('td', null, el('strong', null, s.cashier_name)),
                    el('td', null, isOpen ? formatRupiah(s.opening_cash || 0) : formatRupiah(s.actual_cash ?? 0)),
                    el('td', null, el('span', { class: `badge ${badgeClass} num` }, badgeLabel))
                  );
                })
              )
            )
          )
        : el(
            'div',
            { class: 'rpt-shift-table-wrap' },
            el(
              'table',
              { class: 'inv-table rpt-shift-table' },
              el('thead', null, el('tr', null, el('th', null, 'Shift'), el('th', null, 'Kasir'), el('th', null, 'Setoran'), el('th', null, 'Selisih'))),
              el('tbody', null, el('tr', null, el('td', { colspan: '4', class: 'text-center rpt-empty-cell' }, 'Belum ada riwayat shift yang ditutup pada periode ini.')))
            )
          )
    );

    // Top 5 products
    clear(topCard);
    topCard.append(
      el(
        'div',
        { class: 'report-card-head' },
        el('h3', null, 'Produk Terlaris'),
        el('span', { class: 'field-hint' }, 'Top 5')
      ),
      rpt.topProducts.length
        ? el(
            'div',
            { class: 'list-surface' },
            ...rpt.topProducts.map((p, idx) =>
              el(
                'div',
                { class: 'data-row' },
                el('div', { class: 'data-row-main' }, el('strong', null, `${idx + 1}. ${p.name}`), el('span', { class: 'data-row-sub num' }, `${p.qty} terjual`)),
                el('strong', { class: 'num' }, formatRupiah(p.revenue))
              )
            )
          )
        : el(
            'div',
            { class: 'rpt-soft-empty is-compact' },
            svgIcon('box'),
            el('p', null, 'Belum ada penjualan produk pada periode ini.')
          )
    );
  }

  async function load() {
    let meta;
    [transactions, expenses, shifts, meta] = await Promise.all([
      getTransactions(),
      getActiveExpenses(),
      getShifts(),
      getMeta('store'),
    ]);
    if (meta?.name) storeInfo = meta;
    render();
  }
  load();
  return {};
}
