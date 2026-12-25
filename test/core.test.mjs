// Minimal self-check for money, stock, anti-fraud discount rules, shift blind count, reports, ESC/POS, and PBKDF2 password crypto.
import assert from 'node:assert/strict';
import {
  calculateCart,
  calculateDashboard,
  calculateIngredientHealth,
  calculatePayment,
  calculateProductPortions,
  calculateRecipeCost,
  calculateReport,
  calculateShiftExpected,
  isDrinkCategory,
  summarizeCategorySplit,
  validateCartIngredients,
  validateCartStock,
} from '../www/js/calc.js';
import { formatCompactRupiah, formatRupiah, hashPassword, parseRupiah, verifyPasswordHash } from '../www/js/utils.js';
import { buildEscPosReceipt } from '../www/js/printer.js';
import { buildExcelWorkbookXml, buildExpenseExcelXml } from '../www/js/report-export.js';
import {
  calculateItemsIngredientUsage,
  calculateRecipeCost as calculateInventoryRecipeCost,
  estimateIngredientPortions,
  evaluateMenuAvailability,
  getStockHealthSummary,
  normalizeIngredient,
  normalizeRecipe,
  roundQty,
  validateCartChange,
  validateEntireCart,
} from '../www/js/inventory.js';
import { INITIAL_INGREDIENTS, INITIAL_PRODUCTS } from '../www/js/db.js';
import { clearCartState, getCartState, patchCartState } from '../www/js/cart-store.js';
import { buildSyncBatch, signSyncPayload } from '../www/js/sync.js';

// 1. Cart totals with % discount + PPN 11%
const c1 = calculateCart({
  items: [
    { id: '1', name: 'Mie', price: 12000, qty: 2 },
    { id: '2', name: 'Teh', price: 8000, qty: 1 },
  ],
  discountType: '%',
  discountValue: 10,
  ppnActive: true,
});
assert.equal(c1.subtotal, 32000);
assert.equal(c1.discountAmount, 3200);
assert.equal(c1.afterDiscount, 28800);
assert.equal(c1.ppnAmount, 3168);
assert.equal(c1.total, 31968);
assert.equal(c1.needsAdminApproval, false);

// 2. Anti-fraud discount cap: >10% or >Rp 20.000 requires Admin Password (including Rp bypass on small order)
const c2 = calculateCart({
  items: [{ id: '1', name: 'Mie', price: 12000, qty: 1 }],
  discountType: 'Rp',
  discountValue: 5000, // 41.6% of 12000 even though < Rp 20.000
  ppnActive: false,
});
assert.equal(c2.total, 7000);
assert.equal(c2.needsAdminApproval, true);

const c3 = calculateCart({
  items: [{ id: '1', name: 'Paket', price: 300000, qty: 1 }],
  discountType: '%',
  discountValue: 8, // 24000 > Rp 20.000
  ppnActive: false,
});
assert.equal(c3.needsAdminApproval, true);

// 3. Payment & change calculation
const pShort = calculatePayment({ total: 31968, paymentMethod: 'Tunai', paidAmount: 30000 });
assert.equal(pShort.ok, false);
assert.equal(pShort.shortfall, 1968);

const pOk = calculatePayment({ total: 31968, paymentMethod: 'Tunai', paidAmount: 50000 });
assert.equal(pOk.ok, true);
assert.equal(pOk.changeAmount, 18032);

const pQris = calculatePayment({ total: 31968, paymentMethod: 'QRIS', paidAmount: 0 });
assert.equal(pQris.ok, true);
assert.equal(pQris.paidAmount, 31968);
assert.equal(pQris.changeAmount, 0);

// 4. Stock validation
const prodMap = new Map([
  ['a', { id: 'a', name: 'Martabak', stock: 3, active: true }],
  ['b', { id: 'b', name: 'Lama', stock: 10, active: false }],
]);
assert.equal(validateCartStock([], prodMap).ok, false);
assert.equal(validateCartStock([{ id: 'a', name: 'Martabak', qty: 4 }], prodMap).ok, false);
assert.equal(validateCartStock([{ id: 'b', name: 'Lama', qty: 1 }], prodMap).ok, false);
assert.equal(validateCartStock([{ id: 'a', name: 'Martabak', qty: 3 }], prodMap).ok, true);

// 5. Rupiah helpers
assert.equal(formatRupiah(15000), 'Rp 15.000');
assert.equal(parseRupiah('Rp 50.000'), 50000);

// 6. PBKDF2 password hashing & verification (supports legacy numeric & full passwords)
const h1 = await hashPassword('123456');
const h2 = await hashPassword('123456');
assert.notEqual(h1.salt, h2.salt);
assert.equal(await verifyPasswordHash('123456', h1.salt, h1.hash), true);
assert.equal(await verifyPasswordHash('111111', h1.salt, h1.hash), false);
const h3 = await hashPassword('Kasir#2026!');
assert.equal(await verifyPasswordHash('Kasir#2026!', h3.salt, h3.hash), true);
assert.equal(await verifyPasswordHash('kasir#2026!', h3.salt, h3.hash), false);
assert.equal(await verifyPasswordHash('Kasir#2026!', '', ''), false);

// 7. Shift Blind Cash Count (Tunai + opening - Kas Laci expenses; excludes void & non-cash)
const shiftSummary = calculateShiftExpected({
  openingCash: 200000,
  transactions: [
    { status: 'completed', payment_method: 'Tunai', total_amount: 50000 },
    { status: 'completed', payment_method: 'QRIS', total_amount: 40000 },
    { status: 'void', payment_method: 'Tunai', total_amount: 99000 },
  ],
  expenses: [
    { active: true, source: 'Kas Laci', amount: 15000 },
    { active: true, source: 'Non-Tunai', amount: 30000 },
  ],
  actualCash: 230000, // expected = 200k + 50k - 15k = 235k -> variance = -5000
});
assert.equal(shiftSummary.expectedCash, 235000);
assert.equal(shiftSummary.variance, -5000);
assert.equal(shiftSummary.nonCashSales, 40000);
assert.equal(shiftSummary.voidCount, 1);

// 8. Financial report aggregation
const report = calculateReport({
  transactions: [
    {
      status: 'completed',
      payment_method: 'Tunai',
      total_amount: 22200,
      discount_amount: 0,
      ppn_amount: 2200,
      created_at: '2026-12-18T10:00:00.000Z',
      items: [{ id: 'p1', name: 'Mie', qty: 2, buyPrice: 7000, lineTotal: 20000 }],
    },
    { status: 'void', payment_method: 'Tunai', total_amount: 10000, items: [] },
  ],
  expenses: [{ active: true, source: 'Kas Laci', amount: 3000 }],
});
assert.equal(report.grossSales, 22200);
assert.equal(report.netRevenue, 20000);
assert.equal(report.totalCogs, 14000);
assert.equal(report.grossProfit, 6000);
assert.equal(report.netProfit, 3000);
assert.equal(report.topProducts[0].name, 'Mie');

// 9. ESC/POS thermal byte stream check
const escBytes = buildEscPosReceipt(
  {
    invoice_no: 'INV-20261218-TEST',
    status: 'completed',
    created_at: '2026-12-18T10:00:00.000Z',
    cashier_name: 'Akbar',
    payment_method: 'Tunai',
    subtotal: 12000,
    discount_amount: 0,
    ppn_active: false,
    ppn_amount: 0,
    total_amount: 12000,
    paid_amount: 20000,
    change_amount: 8000,
    items: [{ name: 'Mie Goreng', qty: 1, price: 12000, lineTotal: 12000 }],
  },
  { name: 'Toko Sumber Rezeki' },
  '58'
);
assert.equal(escBytes[0], 0x1b);
assert.equal(escBytes[1], 0x40); // ESC @ init
assert.equal(escBytes[escBytes.length - 4], 0x1d);
assert.equal(escBytes[escBytes.length - 3], 0x56); // GS V partial cut
const escPlain = Buffer.from(escBytes).toString('latin1');
assert.ok(escPlain.includes('INV-20261218-TEST'));
assert.equal(escPlain.includes('Meja'), false);
assert.equal(escPlain.includes('Catatan:'), false);

const escWithMeta = Buffer.from(
  buildEscPosReceipt(
    {
      invoice_no: 'INV-20261218-META',
      status: 'completed',
      created_at: '2026-12-18T10:00:00.000Z',
      cashier_name: 'Akbar',
      table_no: '04',
      customer_name: 'Rina',
      order_note: 'Sambal pisah',
      payment_method: 'Tunai',
      subtotal: 12000,
      discount_amount: 0,
      ppn_active: false,
      ppn_amount: 0,
      total_amount: 12000,
      paid_amount: 20000,
      change_amount: 8000,
      items: [{ name: 'Mie Goreng', qty: 1, price: 12000, lineTotal: 12000 }],
    },
    { name: 'Toko Sumber Rezeki' },
    '58'
  )
).toString('latin1');
assert.ok(escWithMeta.includes('Meja') && escWithMeta.includes('04'));
assert.ok(escWithMeta.includes('Pelanggan') && escWithMeta.includes('Rina'));
assert.ok(escWithMeta.includes('Catatan: Sambal pisah'));

// 10. Multi-sheet Executive Excel export XML + formula injection neutralization
const xlsXml = buildExcelWorkbookXml({
  storeInfo: { name: 'Toko Sumber Rezeki' },
  period: '7d',
  report,
  transactions: [
    {
      invoice_no: 'INV-20261218-XLS1',
      created_at: '2026-12-18T10:00:00.000Z',
      cashier_name: 'Akbar',
      table_no: '04',
      customer_name: '=HYPERLINK("http://evil")',
      order_note: 'Sambal pisah',
      payment_method: 'Tunai',
      status: 'completed',
      subtotal: 20000,
      discount_amount: 0,
      ppn_amount: 2200,
      total_amount: 22200,
      void_reason: '',
      items: [{ name: 'Paket Geprek', category: 'Paket', qty: 1, price: 20000, lineTotal: 20000 }],
    },
  ],
  expenses: [{ created_at: '2026-12-18T11:00:00.000Z', title: '+SUM(1,2) & Es', category: 'Operasional', source: 'Kas Laci', actor_name: 'Akbar', amount: 3000, notes: '' }],
  shifts: [],
  actorName: 'Pemilik Toko',
  actorRole: 'admin',
});
assert.ok(xlsXml.includes('<Worksheet ss:Name="Ringkasan">'));
assert.ok(xlsXml.includes('<Worksheet ss:Name="Transaksi">'));
assert.ok(xlsXml.includes('<Worksheet ss:Name="Pengeluaran">'));
assert.ok(xlsXml.includes('<Worksheet ss:Name="Shift Kasir">'));
assert.ok(xlsXml.includes('LAPORAN REKAPITULASI PENJUALAN &amp; OMSET'));
assert.ok(xlsXml.includes('Meja 04 · =HYPERLINK(') || xlsXml.includes('&apos;=HYPERLINK('));
assert.ok(xlsXml.includes('1x Paket Geprek · Catatan: Sambal pisah'));
assert.ok(xlsXml.includes('&apos;+SUM(1,2) &amp; Es'));
assert.ok(xlsXml.includes('( Pemilik Toko (ADMIN) )'));

const expXlsXml = buildExpenseExcelXml({
  storeInfo: { name: 'Toko Sumber Rezeki' },
  filterLabel: 'Kas Laci',
  expenses: [{ created_at: '2026-12-18T11:00:00.000Z', title: '=Beli Es', category: 'Operasional', source: 'Kas Laci', actor_name: 'Akbar', amount: 15000, notes: 'Pagi' }],
  actorName: 'Pemilik Toko',
  actorRole: 'admin',
});
assert.ok(expXlsXml.includes('<Worksheet ss:Name="Pengeluaran">'));
assert.ok(expXlsXml.includes('LAPORAN REKAPITULASI PENGELUARAN OPERASIONAL'));
assert.ok(expXlsXml.includes('&apos;=Beli Es'));
assert.ok(expXlsXml.includes('=SUM(R[-1]C:R[-1]C)'));
assert.ok(expXlsXml.includes('( Pemilik Toko (ADMIN) )'));

// 11. Optional stock validation (Mode Resto vs Mode Toko + Tersedia/Habis switch)
const restoMap = new Map([
  ['ayam', { id: 'ayam', name: 'Ayam Dada', stock: 0, trackStock: false, available: true, active: true }],
  ['habis', { id: 'habis', name: 'Sayap', stock: 50, trackStock: false, available: false, active: true }],
  ['botol', { id: 'botol', name: 'Air Mineral', stock: 0, trackStock: true, available: true, active: true }],
]);
assert.equal(validateCartStock([{ id: 'ayam', name: 'Ayam Dada', qty: 5 }], restoMap, { stockEnabled: false }).ok, true);
assert.equal(validateCartStock([{ id: 'botol', name: 'Air Mineral', qty: 2 }], restoMap, { stockEnabled: false }).ok, true);
assert.equal(validateCartStock([{ id: 'habis', name: 'Sayap', qty: 1 }], restoMap, { stockEnabled: false }).ok, false);
assert.equal(validateCartStock([{ id: 'ayam', name: 'Ayam Dada', qty: 3 }], restoMap, { stockEnabled: true }).ok, true);
assert.equal(validateCartStock([{ id: 'botol', name: 'Air Mineral', qty: 1 }], restoMap, { stockEnabled: true }).ok, false);

// 12. Operational Dashboard aggregation (KPIs, hourly peak, category/method split, stock health)
const dashNow = new Date(2026, 11, 20, 14, 30, 0);
const dash = calculateDashboard({
  now: dashNow,
  stockEnabled: true,
  products: [
    { id: 'p1', name: 'Rice Bowl Ayam', category: 'Paket', stock: 20, trackStock: true, available: true, active: true, buyPrice: 12000 },
    { id: 'p2', name: 'Es Teh Jumbo', category: 'Minuman', stock: 3, trackStock: true, available: true, active: true, buyPrice: 2000 },
    { id: 'p3', name: 'Sambal Extra', category: 'Tambahan', stock: 0, trackStock: true, available: true, active: true, buyPrice: 1000 },
  ],
  transactions: [
    {
      status: 'completed',
      created_at: new Date(2026, 11, 20, 12, 15, 0).toISOString(),
      payment_method: 'QRIS',
      total_amount: 50000,
      ppn_amount: 0,
      items: [
        { id: 'p1', name: 'Rice Bowl Ayam', qty: 2, price: 22000, buyPrice: 12000, lineTotal: 44000 },
        { id: 'p2', name: 'Es Teh Jumbo', qty: 1, price: 6000, buyPrice: 2000, lineTotal: 6000 },
      ],
    },
    {
      status: 'void',
      created_at: new Date(2026, 11, 20, 12, 20, 0).toISOString(),
      payment_method: 'Tunai',
      total_amount: 20000,
      ppn_amount: 0,
      items: [],
    },
  ],
  expenses: [
    { active: true, created_at: new Date(2026, 11, 20, 9, 0, 0).toISOString(), source: 'Kas Laci', amount: 10000 },
  ],
});
assert.equal(dash.todayRevenue, 50000);
assert.equal(dash.todayTxCount, 1);
assert.equal(dash.todayVoidCount, 1);
assert.equal(dash.todayExpenses, 10000);
assert.equal(dash.todayNetProfit, 14000); // 50k - 26k COGS - 10k exp
assert.equal(dash.peakHour, '12:00');
assert.equal(dash.groupSplit.minuman.revenue, 6000);
assert.equal(dash.groupSplit.makanan.revenue, 44000);
assert.equal(dash.stockHealth.healthyCount, 1);
assert.equal(dash.stockHealth.lowCount, 1);
assert.equal(dash.stockHealth.outCount, 1);
assert.equal(dash.stockHealth.priorityItems[0].id, 'p3'); // habis first
assert.equal(formatCompactRupiah(500000), '500rb');
assert.equal(formatCompactRupiah(1500000), '1,5jt');

// 13. Raw ingredients (Bahan Baku), recipe portions, HPP estimation, and blocking cart validation
const ingList = [
  { id: 'ing-beras', name: 'Beras', unit: 'gram', stock: 300, min_stock: 500, unit_cost: 15, active: true },
  { id: 'ing-ayam', name: 'Ayam Fillet', unit: 'gram', stock: 250, min_stock: 200, unit_cost: 60, active: true },
  { id: 'ing-bowl', name: 'Paper Bowl', unit: 'pcs', stock: 0, min_stock: 20, unit_cost: 900, active: true },
];
const ingMap = new Map(ingList.map((i) => [i.id, i]));
const menuA = {
  id: 'm1',
  name: 'Rice Bowl Teriyaki',
  recipe: [
    { ingredientId: 'ing-beras', qty: 150 },
    { ingredientId: 'ing-ayam', qty: 100 },
  ],
};
const menuB = {
  id: 'm2',
  name: 'Rice Bowl Geprek',
  recipe: [
    { ingredientId: 'ing-beras', qty: 150 },
    { ingredientId: 'ing-ayam', qty: 100 },
  ],
};
const menuC = {
  id: 'm3',
  name: 'Takeaway Bowl',
  recipe: [{ ingredientId: 'ing-bowl', qty: 1 }],
};
const recipeProdMap = new Map([
  [menuA.id, menuA],
  [menuB.id, menuB],
  [menuC.id, menuC],
]);

// Portions & auto-HPP
assert.equal(calculateProductPortions(menuA, ingMap), 2); // min(300/150=2, 250/100=2)
assert.equal(calculateProductPortions(menuC, ingMap), 0); // bowl stock 0 -> 0 portions
assert.equal(calculateProductPortions({ id: 'plain', recipe: [] }, ingMap), null);
assert.equal(calculateRecipeCost(menuA.recipe, ingMap), 150 * 15 + 100 * 60); // 8250

// Combined shared-ingredient validation across 2 different menus in the same cart
const okIng = validateCartIngredients(
  [
    { id: 'm1', qty: 1 },
    { id: 'm2', qty: 1 },
  ],
  recipeProdMap,
  ingMap
);
assert.equal(okIng.ok, true);
assert.equal(okIng.usage.find((u) => u.ingredientId === 'ing-beras').qty, 300);

// Exceeding shared Beras (needs 450g, only 300g left) -> MUST BLOCK
const blockedIng = validateCartIngredients(
  [
    { id: 'm1', qty: 2 },
    { id: 'm2', qty: 1 },
  ],
  recipeProdMap,
  ingMap
);
assert.equal(blockedIng.ok, false);
assert.ok(blockedIng.errors[0].includes('Beras'));

// Ingredient health & priority sorting (habis first, menipis second, aman last)
const ingHealth = calculateIngredientHealth(ingList, [menuA, menuB, menuC]);
assert.equal(ingHealth.outCount, 1);
assert.equal(ingHealth.lowCount, 1);
assert.equal(ingHealth.healthyCount, 1);
assert.equal(ingHealth.priorityItems[0].id, 'ing-bowl');
assert.equal(ingHealth.priorityItems[1].id, 'ing-beras');
assert.equal(ingHealth.priorityItems[1].minEstPortions, 2);

// 14. Blueprint Inventory Engine (inventory.js): normalization, duplicate recipe merge, cross-cart 2-Level Stock Guard, portion ranges, & health sorting
assert.equal(roundQty(0.1 + 0.2), 0.3);
const normIng = normalizeIngredient({ id: 'ing_uht', name: 'Susu UHT', unit: 'ml', stock: -10, minStock: 500 });
assert.equal(normIng.stock, 0);
assert.deepEqual(normIng.presets, [500, 1000]);

// Auto-merge duplicate ingredient rows in normalizeRecipe
const mergedRec = normalizeRecipe([
  { ingredientId: 'ing_uht', qty: 70 },
  { ingredientId: 'ing_uht', qty: 50 },
  { ingredientId: 'ing_invalid', qty: 0 },
]);
assert.equal(mergedRec.length, 1);
assert.equal(mergedRec[0].qty, 120);

// Cross-cart ingredient sharing + 2-Level Stock Guard
const bpIngs = [
  normalizeIngredient({ id: 'uht', name: 'Susu UHT', category: 'Minuman & Susu', unit: 'ml', stock: 200, minStock: 100 }),
  normalizeIngredient({ id: 'cup', name: 'Cup', category: 'Kemasan', unit: 'pcs', stock: 0, minStock: 10 }),
  normalizeIngredient({ id: 'beras', name: 'Beras', category: 'Beras & Karbo', unit: 'g', stock: 5000, minStock: 1000 }),
];
const bpProds = [
  { id: 'latte', name: 'Latte', recipe: [{ ingredientId: 'uht', qty: 140 }] },
  { id: 'matcha', name: 'Matcha', recipe: [{ ingredientId: 'uht', qty: 70 }] },
  { id: 'iced', name: 'Es Cup', recipe: [{ ingredientId: 'cup', qty: 1 }] },
];

// Before cart: Latte can make 1, Matcha can make 2
assert.equal(evaluateMenuAvailability(bpProds[0], bpIngs, [], bpProds).maxPortions, 1);
assert.equal(evaluateMenuAvailability(bpProds[1], bpIngs, [], bpProds).maxPortions, 2);
// After adding 1 Latte (uses 140ml -> 60ml left), Matcha (needs 70ml) automatically locks out!
const activeCart = [{ id: 'latte', name: 'Latte', qty: 1 }];
const matchaAfter = evaluateMenuAvailability(bpProds[1], bpIngs, activeCart, bpProds);
assert.equal(matchaAfter.status, 'out');
assert.equal(matchaAfter.outIngredients[0].name, 'Susu UHT');

// Double-gate validation rejects adding Matcha to cart that already holds 1 Latte
const gate1 = validateCartChange(activeCart, 'matcha', 1, bpProds, bpIngs);
assert.equal(gate1.ok, false);
assert.ok(gate1.errors[0].includes('Susu UHT'));
assert.equal(validateEntireCart(activeCart, bpProds, bpIngs).ok, true);

// Portion range estimation (~1–2 porsi across Latte 140ml and Matcha 70ml)
const uhtEst = estimateIngredientPortions(bpIngs[0], bpProds);
assert.equal(uhtEst.label, '~1–2 porsi');

// 3-level fallback when product deleted from master (falls back to item.recipe snapshot)
const deletedFallback = calculateItemsIngredientUsage(
  [{ id: 'deleted-id', name: 'Old Menu', qty: 2, recipe: [{ ingredientId: 'uht', qty: 50 }] }],
  bpProds
);
assert.equal(deletedFallback.get('uht'), 100);

// Health sorting: out (cup) -> ok/low
const bpHealth = getStockHealthSummary(bpIngs, bpProds);
assert.equal(bpHealth.out, 1);
assert.equal(bpHealth.ok, 2);
assert.equal(bpHealth.alertCount, 1);
assert.equal(bpHealth.topCritical[0].id, 'cup');

// 15. UMAMI Rice Bowl default seed: 19 ingredients (10 food + 9 drink/packaging), 9 menus, telur removed from RBL-002..004, Ekstra Telur Rp 4.000
assert.equal(INITIAL_INGREDIENTS.length, 19);
assert.equal(INITIAL_PRODUCTS.length, 9);
const umamiIngByKey = new Map(INITIAL_INGREDIENTS.map((i) => [i.key, normalizeIngredient({ ...i, id: i.key })]));
const umamiIngList = Array.from(umamiIngByKey.values());
const umamiBySku = new Map(INITIAL_PRODUCTS.map((p) => [p.sku, p]));

for (const sku of ['RBL-002', 'RBL-003', 'RBL-004', 'RBL-005']) {
  assert.equal(umamiBySku.get(sku).recipeKeys.some((r) => r.key === 'telur'), false, `${sku} should not contain telur`);
}
assert.equal(umamiBySku.get('RBL-001').recipeKeys.find((r) => r.key === 'telur')?.qty, 1);
assert.equal(umamiBySku.get('TOP-001').price, 4000);
assert.equal(umamiBySku.get('TOP-001').recipeKeys.find((r) => r.key === 'telur')?.qty, 1);

const expectedHpp = {
  'RBL-001': 6221,
  'RBL-002': 8540,
  'RBL-003': 8120,
  'RBL-004': 8950,
  'RBL-005': 9040,
  'TOP-001': 1531,
  'MNM-001': 2099,
  'MNM-002': 3700,
  'MNM-003': 2700,
};
for (const p of INITIAL_PRODUCTS) {
  const recipe = p.recipeKeys.map((r) => ({ ingredientId: r.key, qty: r.qty }));
  assert.equal(calculateInventoryRecipeCost(recipe, umamiIngList), expectedHpp[p.sku], `HPP mismatch for ${p.sku}`);
}

// 16. Consolidated helpers: camelCase/snake_case parity & unified drink category split
const sampleUmamiRecipe = INITIAL_PRODUCTS[0].recipeKeys.map((r) => ({ ingredientId: r.key, qty: r.qty }));
assert.equal(calculateRecipeCost(sampleUmamiRecipe, umamiIngByKey), expectedHpp['RBL-001']);
assert.equal(calculateRecipeCost(sampleUmamiRecipe, umamiIngList), expectedHpp['RBL-001']);
const camelHealth = calculateIngredientHealth(
  [{ id: 'c1', name: 'Saus', unit: 'ml', stock: 50, minStock: 100, unitCost: 45, active: true }],
  []
);
assert.equal(camelHealth.lowCount, 1);
assert.equal(camelHealth.items[0].minStock, 100);
assert.equal(camelHealth.items[0].unitCost, 45);
assert.equal(isDrinkCategory('Coffee & Tea'), true);
assert.equal(isDrinkCategory('Beverage'), true);
assert.equal(isDrinkCategory('Rice Bowl'), false);
const catSummary = summarizeCategorySplit([
  { status: 'completed', items: [{ category: 'Coffee', qty: 2, price: 15000 }, { category: 'Rice Bowl', qty: 1, price: 25000 }] },
  { status: 'void', items: [{ category: 'Coffee', qty: 1, price: 15000 }] },
]);
assert.equal(catSummary.drinkRev, 30000);
assert.equal(catSummary.drinkQty, 2);
assert.equal(catSummary.foodRev, 25000);
assert.equal(catSummary.foodQty, 1);

// 17. Persistent cart-store draft across page navigation
clearCartState(true);
const drafted = patchCartState({
  cart: [{ id: 'p1', sku: 'RBL-001', name: 'Telur Sambal Matah', price: 15000, qty: 2, recipe: [] }],
  discountType: 'Rp',
  discountValue: 3000,
  paymentMethod: 'QRIS',
  tableNo: 'Meja 4',
  orderNote: 'Sambal pisah',
});
assert.equal(drafted.cart.length, 1);
assert.equal(getCartState().tableNo, 'Meja 4');
assert.equal(getCartState().paymentMethod, 'QRIS');
clearCartState(false);
assert.equal(getCartState().cart.length, 0);
assert.equal(getCartState().ppnActive, false);

// 18. Outbox sync batch & HMAC-SHA256 signing (Fase 3)
const batch = buildSyncBatch({
  transactions: [
    { id: 'tx-1', sync_status: 'pending' },
    { id: 'tx-2', sync_status: 'synced' },
  ],
  shifts: [{ id: 'sh-1', sync_status: 'pending' }],
});
assert.equal(batch.totalPending, 2);
assert.equal(batch.stores.transactions.length, 1);
assert.equal(batch.stores.transactions[0].id, 'tx-1');
const sigA = await signSyncPayload('{"ok":true}', 'my-secret', '1700000000000');
const sigB = await signSyncPayload('{"ok":true}', 'my-secret', '1700000000000');
const sigC = await signSyncPayload('{"ok":false}', 'my-secret', '1700000000000');
assert.equal(sigA.length, 64);
assert.equal(sigA, sigB);
assert.notEqual(sigA, sigC);

console.log('ALL CORE CHECKS PASSED (18/18)');
