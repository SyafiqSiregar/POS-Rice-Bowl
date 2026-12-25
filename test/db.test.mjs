// IndexedDB integration tests using fake-indexeddb (devDependency only).
import 'fake-indexeddb/auto';
import assert from 'node:assert/strict';

import {
  addExpense,
  applyIngredientRestock,
  closeShift,
  createTransaction,
  exportBackup,
  getActiveIngredients,
  getActiveProducts,
  getAll,
  getMeta,
  getOpenShift,
  getStockLogs,
  getTransactions,
  importBackup,
  initDB,
  markRecordsSynced,
  openShift,
  resetOperationalData,
  saveIngredient,
  saveProduct,
  voidTransaction,
} from '../www/js/db.js';
import { getPendingSyncSummary } from '../www/js/sync.js';

// 1. First boot seed & idempotency
await initDB();
await initDB();

const ingredients = await getActiveIngredients();
const products = await getActiveProducts();
const users = await getAll('users');
const storeMeta = await getMeta('store');

assert.equal(ingredients.length, 19);
assert.equal(products.length, 9);
assert.equal(users.length, 2);
assert.equal(storeMeta.name, 'UMAMI Rice Bowl');

const adminActor = users.find((u) => u.role === 'admin');
const kasirActor = users.find((u) => u.role === 'kasir');
assert.ok(adminActor && kasirActor);

// 2. RBAC on saveProduct & pricing setup for RBL-001 (Telur Sambal Matah)
const rbl001 = products.find((p) => p.sku === 'RBL-001');
assert.ok(rbl001);
await assert.rejects(() => saveProduct({ ...rbl001, price: 18000 }, kasirActor), /hanya Admin/i);
const pricedRbl001 = await saveProduct({ ...rbl001, price: 18000 }, adminActor);
assert.equal(pricedRbl001.price, 18000);

// 3. Restok bahan baku for RBL-001 recipe (2+ portions available, enough for 2, blocks 3 on Telur)
const byName = new Map(ingredients.map((i) => [i.name, i]));
await applyIngredientRestock(byName.get('Beras').id, 500, 'Stok awal', kasirActor);
await applyIngredientRestock(byName.get('Telur').id, 2, 'Stok awal', kasirActor);
await applyIngredientRestock(byName.get('Sambal Matah').id, 400, 'Stok awal', kasirActor);
await applyIngredientRestock(byName.get('Selada Hijau').id, 200, 'Stok awal', kasirActor);
await applyIngredientRestock(byName.get('Timun').id, 300, 'Stok awal', kasirActor);
await applyIngredientRestock(byName.get('Adonan Tepung').id, 500, 'Stok awal', kasirActor);

const logsAfterRestock = await getStockLogs();
assert.equal(logsAfterRestock.filter((l) => l.type === 'RESTOK').length, 6);

// 4. Open shift + Double-Gate & anti-fraud checkout checks
const shift = await openShift(200000, kasirActor);
assert.equal(shift.status, 'open');
assert.equal((await getOpenShift()).id, shift.id);

// Cashier discount > 10% without Admin approval MUST reject
await assert.rejects(
  () =>
    createTransaction(
      {
        items: [{ id: pricedRbl001.id, qty: 1 }],
        discountType: '%',
        discountValue: 25,
        ppnActive: false,
        paymentMethod: 'Tunai',
        paidAmount: 20000,
        shiftId: shift.id,
      },
      kasirActor
    ),
  /Password Admin/i
);

// Exceeding BOM ingredient stock (3 portions need 3 Telur, only 2 in stock) MUST reject
await assert.rejects(
  () =>
    createTransaction(
      {
        items: [{ id: pricedRbl001.id, qty: 3 }],
        discountType: '%',
        discountValue: 0,
        ppnActive: false,
        paymentMethod: 'Tunai',
        paidAmount: 60000,
        shiftId: shift.id,
      },
      kasirActor
    ),
  /Telur/i
);

// Valid checkout: 2x Telur Sambal Matah @ Rp 18.000 (PPN off -> Rp 36.000)
const tx = await createTransaction(
  {
    items: [{ id: pricedRbl001.id, qty: 2 }],
    discountType: '%',
    discountValue: 0,
    ppnActive: false,
    paymentMethod: 'Tunai',
    paidAmount: 50000,
    shiftId: shift.id,
    tableNo: 'Meja 3',
    customerName: 'Rina',
    orderNote: 'Sambal pisah',
  },
  kasirActor
);
assert.equal(tx.total_amount, 36000);
assert.equal(tx.change_amount, 14000);
assert.equal(tx.table_no, 'Meja 3');

const afterSaleIngs = new Map((await getActiveIngredients()).map((i) => [i.name, i]));
assert.equal(afterSaleIngs.get('Telur').stock, 0);
assert.equal(afterSaleIngs.get('Beras').stock, 400); // 500 - 2*50

// 5. Expense & blind cash-count shift close
await addExpense(
  { title: 'Beli Es Batu', category: 'Bahan Baku', amount: 15000, source: 'Kas Laci', shiftId: shift.id },
  kasirActor
);
const closedShift = await closeShift(shift.id, 220000, 'Selisih seribu', kasirActor);
// Expected: 200000 opening + 36000 cash sales - 15000 cash expense = 221000; actual 220000 => variance -1000
assert.equal(closedShift.expected_cash, 221000);
assert.equal(closedShift.variance, -1000);
assert.equal(await getOpenShift(), null);

// 6. Atomic void restores raw ingredients & records BATAL_TRX
const voided = await voidTransaction(tx.id, 'Salah input pesanan', adminActor, kasirActor);
assert.equal(voided.status, 'void');
const afterVoidIngs = new Map((await getActiveIngredients()).map((i) => [i.name, i]));
assert.equal(afterVoidIngs.get('Telur').stock, 2);
assert.equal(afterVoidIngs.get('Beras').stock, 500);
assert.ok((await getStockLogs()).some((l) => l.type === 'BATAL_TRX' && l.refId === tx.invoice_no));

// 7. Sync queue marking
const beforeSync = await getPendingSyncSummary();
assert.ok(beforeSync.total > 0);
await markRecordsSynced({ transactions: [tx.id], shifts: [shift.id] });
const txAfterSync = (await getTransactions()).find((t) => t.id === tx.id);
assert.equal(txAfterSync.sync_status, 'synced');

// 8. Backup export & restore round-trip (including legacy app identifier compatibility)
const backup = await exportBackup(adminActor);
assert.equal(backup.app, 'umami-rice-bowl-pos');
await importBackup({ ...backup, app: 'kasir-sumber-rezeki' }, adminActor);
await importBackup(backup, adminActor);
assert.equal((await getActiveProducts()).length, 9);

// 9. QC fixes: block Rp 0 checkout, auto-recalculate buyPrice on unitCost change, and resetOperationalData
const zeroProd = (await getActiveProducts()).find((p) => p.price === 0);
assert.ok(zeroProd);
await assert.rejects(
  () =>
    createTransaction(
      { items: [{ id: zeroProd.id, qty: 1 }], paymentMethod: 'QRIS', paidAmount: 0 },
      kasirActor
    ),
  /masih Rp 0/i
);

const berasIng = (await getActiveIngredients()).find((i) => i.name === 'Beras');
await saveIngredient({ ...berasIng, unitCost: 20 }, adminActor);
const rblAfterCost = (await getActiveProducts()).find((p) => p.sku === 'RBL-001');
assert.equal(rblAfterCost.buyPrice, 6221 + 50 * 5); // +5 Rp/g * 50g = +250

await assert.rejects(() => resetOperationalData(kasirActor, kasirActor), /Hanya Admin/i);
await resetOperationalData(adminActor, adminActor);
assert.equal((await getTransactions()).length, 0);
assert.equal((await getActiveProducts()).length, 9);
assert.equal((await getActiveIngredients()).every((i) => i.stock === 0), true);

console.log('ALL INDEXEDDB INTEGRATION CHECKS PASSED (9/9)');
