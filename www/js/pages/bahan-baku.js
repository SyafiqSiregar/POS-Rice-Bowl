// Halaman Monitor Bahan Baku & Resep (BOM) — mengacu Blueprint §4:
// 4 KPI Interaktif + 3 Tab (Monitor Stok · Resep Menu BOM · Log Mutasi & Waste) + 4 Modal Operasional.

import { getActiveIngredients, getActiveProducts, getStockLogs } from '../db.js';
import {
  evaluateMenuAvailability,
  getStockHealthSummary,
  INGREDIENT_CATEGORIES,
  normalizeRecipe,
} from '../inventory.js';
import {
  openIngredientFormModal,
  openRecipeEditorModal,
  openRestockModal,
  openWasteOpnameModal,
} from '../inventory-modals.js';
import { isAdmin } from '../auth.js';
import { clear, el, formatRupiah } from '../utils.js';
import { createSelect, svgIcon, toast } from '../ui.js';

const LOG_TYPE_META = {
  PENJUALAN: { label: 'Penjualan', cls: 'dash-pill dash-pill-info' },
  RESTOK: { label: 'Restok', cls: 'dash-pill dash-pill-success' },
  WASTE_OPNAME: { label: 'Waste / Opname', cls: 'dash-pill dash-pill-warning' },
  REVISI_TRX: { label: 'Revisi Trx', cls: 'dash-pill dash-pill-info' },
  BATAL_TRX: { label: 'Batal / Void', cls: 'dash-pill dash-pill-danger' },
};

export function mountBahanBaku(host, { initialTab = 'stock', initialStatus = 'ALL', onInventoryChanged = null } = {}) {
  let ingredients = [];
  let products = [];
  let stockLogs = [];

  let activeTab = ['stock', 'recipes', 'logs'].includes(initialTab) ? initialTab : 'stock';
  let statusFilter = ['ALL', 'out', 'low', 'ok'].includes(initialStatus) ? initialStatus : 'ALL';
  let categoryFilter = 'ALL';
  let stockQuery = '';
  let recipeQuery = '';
  let logTypeFilter = 'ALL';
  let logQuery = '';

  const admin = isAdmin();

  const headerBar = el(
    'div',
    { class: 'inv-page-head' },
    el(
      'div',
      { class: 'inv-page-head-copy' },
      el('h3', null, 'Monitor Stok Bahan Baku & Resep (BOM)'),
      el('p', { class: 'field-hint' }, 'Pantau stok bahan mentah, atur resep per menu, dan lacak setiap mutasi keluar-masuk.')
    ),
    admin
      ? el(
          'button',
          {
            type: 'button',
            class: 'btn btn-primary btn-sm',
            onClick: () => openIngredientFormModal(null, { onSaved: handleSaved }),
          },
          svgIcon('plus', 'icon-sm'),
          'Tambah Bahan'
        )
      : el('span', { class: 'badge badge-muted' }, svgIcon('lock', 'icon-sm'), 'Kasir: Restok & Opname Aktif')
  );

  const kpiGrid = el('div', { class: 'inv-kpi-grid' });
  const tabsBar = el('div', { class: 'inv-tabs-bar', role: 'tablist', 'aria-label': 'Tab inventaris bahan baku' });
  const tabBody = el('div', { class: 'inv-tab-body' });

  const page = el(
    'section',
    { class: 'page-scroll inv-page', 'aria-label': 'Monitor bahan baku dan resep' },
    headerBar,
    kpiGrid,
    tabsBar,
    tabBody
  );

  clear(host);
  host.appendChild(page);

  async function handleSaved() {
    await load();
    if (onInventoryChanged) onInventoryChanged();
  }

  function renderKpis(summary) {
    clear(kpiGrid);
    const cards = [
      { key: 'ALL', label: 'Total Bahan', value: summary.total, tone: 'neutral', sub: 'Bahan aktif terpantau' },
      { key: 'ok', label: 'Stok Aman', value: summary.ok, tone: 'ok', sub: 'Di atas batas minimum' },
      { key: 'low', label: 'Menipis', value: summary.low, tone: 'low', sub: 'Perlu segera restok' },
      { key: 'out', label: 'Habis', value: summary.out, tone: 'out', sub: 'Menu terkait terkunci' },
    ];

    for (const c of cards) {
      const isActive = activeTab === 'stock' && statusFilter === c.key;
      kpiGrid.appendChild(
        el(
          'button',
          {
            type: 'button',
            class: `inv-kpi-card is-${c.tone} ${isActive ? 'is-active' : ''}`,
            'aria-pressed': String(isActive),
            onClick: () => {
              activeTab = 'stock';
              statusFilter = c.key;
              render();
            },
          },
          el('span', { class: 'inv-kpi-lbl' }, c.label),
          el('strong', { class: 'inv-kpi-val num' }, String(c.value)),
          el('span', { class: 'inv-kpi-sub' }, c.sub)
        )
      );
    }
  }

  function renderTabs(summary) {
    clear(tabsBar);
    const tabs = [
      { id: 'stock', label: 'Monitor Stok', icon: 'layers', count: summary.total },
      { id: 'recipes', label: 'Resep Menu (BOM)', icon: 'box', count: products.length },
      { id: 'logs', label: 'Log Mutasi & Waste', icon: 'receipt', count: stockLogs.length },
    ];
    for (const t of tabs) {
      tabsBar.appendChild(
        el(
          'button',
          {
            type: 'button',
            role: 'tab',
            class: 'inv-tab-btn',
            'aria-selected': String(activeTab === t.id),
            onClick: () => {
              activeTab = t.id;
              render();
            },
          },
          svgIcon(t.icon, 'icon-sm'),
          el('span', null, t.label),
          el('span', { class: 'inv-tab-count num' }, String(t.count))
        )
      );
    }
  }

  function renderStockTab(summary) {
    const searchIn = el('input', {
      type: 'search',
      class: 'input input-compact',
      value: stockQuery,
      placeholder: 'Cari bahan atau kategori...',
      'aria-label': 'Cari bahan baku',
      onInput: (e) => {
        stockQuery = e.target.value;
        renderStockTable(summary);
      },
    });

    const catSel = createSelect({
      className: 'inv-cat-select',
      triggerClass: 'input-compact',
      ariaLabel: 'Filter kategori bahan',
      options: [{ value: 'ALL', label: 'Semua Kategori' }, ...INGREDIENT_CATEGORIES],
      value: categoryFilter,
      onChange: (val) => {
        categoryFilter = val;
        renderStockTable(summary);
      },
    });

    const statusChips = el(
      'div',
      { class: 'chip-row', role: 'group', 'aria-label': 'Filter status stok' },
      ...[
        ['ALL', 'Semua'],
        ['out', 'Habis'],
        ['low', 'Menipis'],
        ['ok', 'Aman'],
      ].map(([val, lbl]) =>
        el(
          'button',
          {
            type: 'button',
            class: 'chip',
            'aria-pressed': String(statusFilter === val),
            onClick: () => {
              statusFilter = val;
              render();
            },
          },
          lbl
        )
      )
    );

    const toolbar = el(
      'div',
      { class: 'inv-toolbar' },
      statusChips,
      el('div', { class: 'inv-toolbar-right' }, catSel, el('div', { class: 'search-wrap inv-search' }, svgIcon('search', 'icon-sm'), searchIn))
    );

    const tableHost = el('div', { id: 'invStockTableHost', class: 'inv-table-card' });
    tabBody.append(toolbar, tableHost);
    renderStockTable(summary, tableHost);
  }

  function renderStockTable(summary, hostEl = document.getElementById('invStockTableHost')) {
    if (!hostEl) return;
    clear(hostEl);

    if (!summary.total) {
      hostEl.appendChild(
        el(
          'div',
          { class: 'empty-state' },
          svgIcon('layers'),
          el('h3', null, 'Belum ada master bahan baku'),
          el('p', null, 'Tambahkan bahan mentah (satuan g, ml, atau pcs), lalu susun resep tiap menu pada tab Resep Menu (BOM).'),
          admin
            ? el(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-primary btn-sm',
                  onClick: () => openIngredientFormModal(null, { onSaved: handleSaved }),
                },
                svgIcon('plus', 'icon-sm'),
                'Tambah Bahan Pertama'
              )
            : null
        )
      );
      return;
    }

    const q = stockQuery.trim().toLowerCase();
    const filtered = summary.items.filter((it) => {
      const okStatus = statusFilter === 'ALL' || it.status === statusFilter;
      const okCat = categoryFilter === 'ALL' || it.category === categoryFilter;
      const okQ = !q || it.name.toLowerCase().includes(q) || it.category.toLowerCase().includes(q);
      return okStatus && okCat && okQ;
    });

    if (!filtered.length) {
      hostEl.appendChild(
        el(
          'div',
          { class: 'empty-state' },
          svgIcon('search'),
          el('h3', null, 'Bahan tidak ditemukan'),
          el('p', null, 'Ubah filter status, kategori, atau kata kunci pencarian.')
        )
      );
      return;
    }

    const tbody = el(
      'tbody',
      null,
      ...filtered.map((item) => {
        const pillCls =
          item.status === 'out'
            ? 'dash-pill dash-pill-danger'
            : item.status === 'low'
              ? 'dash-pill dash-pill-warning'
              : 'dash-pill dash-pill-success';
        const pillTxt = item.status === 'out' ? 'Habis' : item.status === 'low' ? 'Menipis' : 'Aman';
        const barCls =
          item.status === 'out'
            ? 'dash-progress dash-progress-danger'
            : item.status === 'low'
              ? 'dash-progress dash-progress-warning'
              : 'dash-progress dash-progress-success';
        const barVal = item.status === 'out' ? 4 : Math.max(6, item.barPct);
        const raw = ingredients.find((i) => i.id === item.id) || item;

        return el(
          'tr',
          null,
          el(
            'td',
            null,
            el('div', { class: 'inv-cell-main' }, el('strong', null, item.name), el('span', { class: 'inv-cell-sub' }, item.category))
          ),
          el(
            'td',
            null,
            el(
              'div',
              { class: 'inv-status-cell' },
              el('span', { class: pillCls }, pillTxt),
              el('progress', { class: barCls, value: String(barVal), max: '100', 'aria-label': `${item.name} ${pillTxt}` })
            )
          ),
          el(
            'td',
            { class: 'num' },
            el(
              'div',
              { class: 'inv-cell-main' },
              el('strong', null, `${item.stock.toLocaleString('id-ID')} ${item.unit}`),
              el('span', { class: 'inv-cell-sub' }, `Min: ${item.minStock.toLocaleString('id-ID')} ${item.unit}`)
            )
          ),
          el(
            'td',
            { class: 'num' },
            el(
              'div',
              { class: 'inv-cell-main' },
              el('strong', null, item.portionLabel),
              el('span', { class: 'inv-cell-sub' }, item.menuCount ? `Dipakai ${item.menuCount} menu` : 'Belum terhubung')
            )
          ),
          el(
            'td',
            null,
            el(
              'div',
              { class: 'inv-row-actions' },
              el(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-primary btn-sm',
                  onClick: () => openRestockModal(raw, { onSaved: handleSaved }),
                },
                svgIcon('plus', 'icon-sm'),
                'Restok'
              ),
              el(
                'button',
                {
                  type: 'button',
                  class: 'btn btn-secondary btn-sm',
                  onClick: () => openWasteOpnameModal(raw, { onSaved: handleSaved }),
                },
                'Opname'
              ),
              admin
                ? el(
                    'button',
                    {
                      type: 'button',
                      class: 'btn btn-secondary btn-icon btn-sm',
                      'aria-label': `Edit ${item.name}`,
                      title: `Edit ${item.name}`,
                      onClick: () => openIngredientFormModal(raw, { onSaved: handleSaved }),
                    },
                    svgIcon('edit', 'icon-sm')
                  )
                : null
            )
          )
        );
      })
    );

    hostEl.appendChild(
      el(
        'div',
        { class: 'inv-table-scroll' },
        el(
          'table',
          { class: 'inv-table' },
          el(
            'thead',
            null,
            el(
              'tr',
              null,
              el('th', null, 'Bahan Baku'),
              el('th', null, 'Status & Indikator'),
              el('th', null, 'Sisa Stok'),
              el('th', null, 'Estimasi Sisa Porsi'),
              el('th', null, 'Aksi Cepat')
            )
          ),
          tbody
        )
      )
    );
  }

  function renderRecipesTab() {
    const searchIn = el('input', {
      type: 'search',
      class: 'input input-compact',
      value: recipeQuery,
      placeholder: 'Cari nama menu atau kategori...',
      'aria-label': 'Cari resep menu',
      onInput: (e) => {
        recipeQuery = e.target.value;
        renderRecipesGrid();
      },
    });

    const infoBanner = el(
      'div',
      { class: 'inv-info-banner' },
      svgIcon('layers', 'icon-sm'),
      el(
        'span',
        null,
        'Konvensi Upper-Bound: gunakan takaran batas atas per porsi agar stok tidak pernah over-sell. Menu tanpa resep tetap bebas dijual tanpa pemotongan stok.'
      )
    );

    const toolbar = el(
      'div',
      { class: 'inv-toolbar' },
      infoBanner,
      el('div', { class: 'search-wrap inv-search' }, svgIcon('search', 'icon-sm'), searchIn)
    );

    const gridHost = el('div', { id: 'invRecipeGridHost', class: 'inv-recipe-grid' });
    tabBody.append(toolbar, gridHost);
    renderRecipesGrid(gridHost);
  }

  function renderRecipesGrid(hostEl = document.getElementById('invRecipeGridHost')) {
    if (!hostEl) return;
    clear(hostEl);

    const q = recipeQuery.trim().toLowerCase();
    const list = products.filter(
      (p) => !q || p.name.toLowerCase().includes(q) || String(p.category || '').toLowerCase().includes(q)
    );

    if (!list.length) {
      hostEl.appendChild(
        el(
          'div',
          { class: 'empty-state grid-span-full' },
          svgIcon('box'),
          el('h3', null, 'Menu tidak ditemukan'),
          el('p', null, 'Coba kata kunci lain atau tambahkan menu di halaman Kelola Menu.')
        )
      );
      return;
    }

    const ingMap = new Map(ingredients.map((i) => [i.id, i]));

    for (const p of list) {
      const recipe = normalizeRecipe(p.recipe);
      const avail = evaluateMenuAvailability(p, ingredients);

      let statusPill;
      if (!avail.tracked) {
        statusPill = el('span', { class: 'dash-pill dash-pill-info' }, 'Belum ada resep');
      } else if (avail.status === 'out') {
        const names = avail.outIngredients.map((i) => i.name).join(', ');
        const pillText =
          avail.outIngredients.length > 1
            ? `Habis · ${avail.outIngredients.length} bahan`
            : `Habis: ${names}`;
        statusPill = el('span', { class: 'dash-pill dash-pill-danger', title: `Habis: ${names}` }, pillText);
      } else if (avail.status === 'low') {
        statusPill = el('span', { class: 'dash-pill dash-pill-warning num' }, `Menipis · ~${avail.maxPortions} porsi`);
      } else {
        statusPill = el('span', { class: 'dash-pill dash-pill-success num' }, `Tersedia · ~${avail.maxPortions} porsi`);
      }

      const chips = recipe.length
        ? recipe.map((r) => {
            const ing = ingMap.get(r.ingredientId);
            const isShort = !ing || ing.stock < r.qty;
            return el(
              'span',
              { class: `inv-recipe-chip num ${isShort ? 'is-short' : ''}` },
              ing ? `${ing.name} ${r.qty} ${ing.unit}` : `Bahan terhapus (${r.qty})`
            );
          })
        : [el('span', { class: 'field-hint' }, 'Belum ada takaran bahan baku.')];

      hostEl.appendChild(
        el(
          'article',
          { class: 'inv-recipe-card' },
          el(
            'div',
            { class: 'inv-recipe-head' },
            el(
              'div',
              { class: 'inv-recipe-title-wrap' },
              el('span', { class: 'badge badge-muted' }, p.category || 'Lainnya'),
              el('h4', null, p.name)
            ),
            statusPill
          ),
          el('div', { class: 'inv-recipe-chips' }, ...chips),
          el(
            'div',
            { class: 'inv-recipe-foot' },
            el(
              'span',
              { class: 'inv-cell-sub num' },
              `${recipe.length} bahan · ${Number(p.price) > 0 ? `Jual ${formatRupiah(p.price)}` : 'Harga belum diatur'}`
            ),
            admin
              ? el(
                  'button',
                  {
                    type: 'button',
                    class: 'btn btn-secondary btn-sm',
                    onClick: () => openRecipeEditorModal(p, ingredients, { onSaved: handleSaved }),
                  },
                  svgIcon('edit', 'icon-sm'),
                  'Edit Resep'
                )
              : el('span', { class: 'field-hint' }, 'Edit resep: Admin')
          )
        )
      );
    }
  }

  function renderLogsTab() {
    const searchIn = el('input', {
      type: 'search',
      class: 'input input-compact',
      value: logQuery,
      placeholder: 'Cari bahan, catatan, kode struk, atau operator...',
      'aria-label': 'Cari log mutasi',
      onInput: (e) => {
        logQuery = e.target.value;
        renderLogsTable();
      },
    });

    const typeChips = el(
      'div',
      { class: 'chip-row', role: 'group', 'aria-label': 'Filter tipe mutasi' },
      ...[
        ['ALL', 'Semua'],
        ['PENJUALAN', 'Penjualan'],
        ['RESTOK', 'Restok'],
        ['WASTE_OPNAME', 'Waste / Opname'],
        ['REVISI', 'Revisi / Void'],
      ].map(([val, lbl]) =>
        el(
          'button',
          {
            type: 'button',
            class: 'chip',
            'aria-pressed': String(logTypeFilter === val),
            onClick: () => {
              logTypeFilter = val;
              render();
            },
          },
          lbl
        )
      )
    );

    const toolbar = el(
      'div',
      { class: 'inv-toolbar' },
      typeChips,
      el('div', { class: 'search-wrap inv-search' }, svgIcon('search', 'icon-sm'), searchIn)
    );

    const tableHost = el('div', { id: 'invLogsTableHost', class: 'inv-table-card' });
    tabBody.append(toolbar, tableHost);
    renderLogsTable(tableHost);
  }

  function renderLogsTable(hostEl = document.getElementById('invLogsTableHost')) {
    if (!hostEl) return;
    clear(hostEl);

    const q = logQuery.trim().toLowerCase();
    const filtered = stockLogs.filter((l) => {
      const okType =
        logTypeFilter === 'ALL'
          ? true
          : logTypeFilter === 'REVISI'
            ? l.type === 'REVISI_TRX' || l.type === 'BATAL_TRX'
            : l.type === logTypeFilter;
      const okQ =
        !q ||
        String(l.ingredientName || '').toLowerCase().includes(q) ||
        String(l.note || '').toLowerCase().includes(q) ||
        String(l.refId || '').toLowerCase().includes(q) ||
        String(l.operator || '').toLowerCase().includes(q);
      return okType && okQ;
    });

    if (!filtered.length) {
      hostEl.appendChild(
        el(
          'div',
          { class: 'empty-state' },
          svgIcon('receipt'),
          el('h3', null, 'Belum ada log mutasi stok'),
          el('p', null, 'Setiap penjualan, restok, waste/opname, dan void transaksi akan tercatat otomatis di sini.')
        )
      );
      return;
    }

    const visible = filtered.slice(0, 150);
    const tbody = el(
      'tbody',
      null,
      ...visible.map((l) => {
        const meta = LOG_TYPE_META[l.type] || { label: l.type, cls: 'dash-pill dash-pill-info' };
        const isPos = Number(l.delta) > 0;
        const deltaStr = `${isPos ? '+' : ''}${Number(l.delta).toLocaleString('id-ID')} ${l.unit}`;
        return el(
          'tr',
          null,
          el('td', { class: 'num' }, el('div', { class: 'inv-cell-main' }, el('strong', null, l.time || '-'), el('span', { class: 'inv-cell-sub' }, l.date || l.isoDate || '-'))),
          el('td', null, el('strong', null, l.ingredientName || '-')),
          el('td', null, el('span', { class: meta.cls }, meta.label)),
          el('td', { class: `num inv-delta ${isPos ? 'is-pos' : 'is-neg'}` }, deltaStr),
          el('td', { class: 'num' }, `${Number(l.balanceAfter).toLocaleString('id-ID')} ${l.unit}`),
          el(
            'td',
            null,
            el('div', { class: 'inv-cell-main' }, el('span', null, l.note || '-'), el('span', { class: 'inv-cell-sub' }, `Operator: ${l.operator || 'Sistem'}`))
          )
        );
      })
    );

    hostEl.appendChild(
      el(
        'div',
        { class: 'inv-table-scroll' },
        el(
          'table',
          { class: 'inv-table' },
          el(
            'thead',
            null,
            el(
              'tr',
              null,
              el('th', null, 'Waktu'),
              el('th', null, 'Bahan Baku'),
              el('th', null, 'Tipe'),
              el('th', null, 'Perubahan'),
              el('th', null, 'Saldo Akhir'),
              el('th', null, 'Catatan & Operator')
            )
          ),
          tbody
        )
      )
    );
  }

  function render() {
    const summary = getStockHealthSummary(ingredients, products);
    renderKpis(summary);
    renderTabs(summary);
    clear(tabBody);
    if (activeTab === 'stock') renderStockTab(summary);
    else if (activeTab === 'recipes') renderRecipesTab();
    else renderLogsTab();
  }

  async function load() {
    const [ings, prods, logs] = await Promise.all([getActiveIngredients(), getActiveProducts(), getStockLogs()]);
    ingredients = ings;
    products = prods;
    stockLogs = logs;
    render();
  }

  load().catch((err) => toast(`Gagal memuat bahan baku: ${err.message}`, 'error'));
  return { refresh: load };
}
