// Transactions, void restoration, blind cash-count shifts, and operational expenses.
import { nowISO, uuid } from '../utils.js';
import { calculateCart, calculatePayment, calculateShiftExpected, generateInvoiceNo, validateCartStock } from '../calc.js';
import { calculateItemsIngredientUsage, makeStockLogEntry, normalizeIngredient, normalizeRecipe, roundQty, validateEntireCart } from '../inventory.js';
import { getAll, makeAuditEntry, openDB, reqPromise, trimStockLogsInTx, txDone } from './core.js';

export async function getTransactions() {
  const all = await getAll('transactions');
  return all.sort((a, b) => b.created_at.localeCompare(a.created_at));
}

// Atomic checkout: validates prices, product stock, recipe ingredients (Double-Gate), payment,
// deducts product stock + raw ingredients, snapshots item.recipe, and logs PENJUALAN mutations.
export async function createTransaction(
  {
    items,
    discountType,
    discountValue,
    ppnActive,
    paymentMethod,
    paidAmount,
    approvedBy = null,
    shiftId = null,
    tableNo = '',
    customerName = '',
    orderNote = '',
  },
  actor
) {
  if (!actor) throw new Error('Sesi kasir tidak valid. Silakan login ulang.');

  const db = await openDB();
  const tx = db.transaction(['products', 'ingredients', 'stock_logs', 'transactions', 'audit_logs', 'meta'], 'readwrite');
  const prodStore = tx.objectStore('products');
  const ingStore = tx.objectStore('ingredients');
  const logStore = tx.objectStore('stock_logs');
  const allProducts = await reqPromise(prodStore.getAll());
  const allIngredients = (await reqPromise(ingStore.getAll())).map(normalizeIngredient);
  const storeMeta = await reqPromise(tx.objectStore('meta').get('store'));
  const stockEnabled = Boolean(storeMeta?.value?.stockEnabled);
  const prodMap = new Map(allProducts.map((p) => [p.id, p]));
  const ingMap = new Map(allIngredients.map((i) => [i.id, i]));

  const stockCheck = validateCartStock(items, prodMap, { stockEnabled });
  if (!stockCheck.ok) {
    tx.abort();
    throw new Error(stockCheck.errors[0]);
  }

  for (const item of items) {
    const p = prodMap.get(item.id);
    if (p && !(Number(p.price) > 0) && p.allowZeroPrice !== true) {
      tx.abort();
      throw new Error(`Harga jual "${p.name}" masih Rp 0. Hubungi Admin untuk mengatur harga di Kelola Menu.`);
    }
  }

  const ingCheck = validateEntireCart(items, allProducts, allIngredients);
  if (!ingCheck.ok) {
    tx.abort();
    throw new Error(ingCheck.errors[0]);
  }

  const verifiedItems = items.map((item) => {
    const p = prodMap.get(item.id);
    const qty = Math.floor(Number(item.qty));
    const stockDeducted = stockEnabled && p.trackStock !== false;
    return {
      id: p.id,
      sku: p.sku,
      name: p.name,
      category: p.category || 'Lainnya',
      price: p.price,
      buyPrice: p.buyPrice || 0,
      qty,
      lineTotal: p.price * qty,
      stock_deducted: stockDeducted,
      recipe: normalizeRecipe(p.recipe), // Deep snapshot for future void/edit reconciliation
    };
  });

  const totals = calculateCart({ items: verifiedItems, discountType, discountValue, ppnActive });
  if (totals.needsAdminApproval && actor.role !== 'admin' && (!approvedBy || approvedBy.role !== 'admin')) {
    tx.abort();
    throw new Error('Diskon melebihi batas kasir. Diperlukan Password Admin.');
  }

  const pay = calculatePayment({ total: totals.total, paymentMethod, paidAmount });
  if (!pay.ok) {
    tx.abort();
    throw new Error(`Jumlah bayar kurang Rp ${pay.shortfall.toLocaleString('id-ID')}.`);
  }

  const ts = nowISO();
  const invoiceNo = generateInvoiceNo();

  for (const item of verifiedItems) {
    if (!item.stock_deducted) continue;
    const p = prodMap.get(item.id);
    p.stock -= item.qty;
    p.updated_at = ts;
    p.sync_status = 'pending';
    prodStore.put(p);
  }

  for (const used of ingCheck.usage) {
    const ing = ingMap.get(used.ingredientId);
    if (!ing) continue;
    ing.stock = Math.max(0, roundQty(ing.stock - used.qty));
    ing.updated_at = ts;
    ing.sync_status = 'pending';
    ingStore.put(ing);

    logStore.put(
      makeStockLogEntry({
        ingredient: ing,
        type: 'PENJUALAN',
        delta: -used.qty,
        balanceAfter: ing.stock,
        note: `Penjualan ${invoiceNo}`,
        refId: invoiceNo,
        operator: actor.name,
      })
    );
  }
  if (ingCheck.usage.length) await trimStockLogsInTx(logStore);

  // ponytail: free-text order metadata on transaction; add table-state store only if open-bill/floor-map needed.
  const cleanTableNo = String(tableNo || '').trim().slice(0, 24);
  const cleanCustomerName = String(customerName || '').trim().slice(0, 60);
  const cleanOrderNote = String(orderNote || '').trim().slice(0, 200);

  const record = {
    id: uuid(),
    invoice_no: invoiceNo,
    shift_id: shiftId || null,
    status: 'completed',
    cashier_id: actor.id,
    cashier_name: actor.name,
    table_no: cleanTableNo,
    customer_name: cleanCustomerName,
    order_note: cleanOrderNote,
    payment_method: paymentMethod,
    discount_type: discountType,
    discount_value: Number(discountValue) || 0,
    discount_amount: totals.discountAmount,
    discount_approved_by: approvedBy?.name || (totals.needsAdminApproval ? actor.name : null),
    ppn_active: Boolean(ppnActive),
    ppn_amount: totals.ppnAmount,
    subtotal: totals.subtotal,
    total_amount: totals.total,
    paid_amount: pay.paidAmount,
    change_amount: pay.changeAmount,
    items: verifiedItems,
    ingredients_used: ingCheck.usage,
    void_reason: null,
    voided_by: null,
    voided_at: null,
    created_at: ts,
    updated_at: ts,
    sync_status: 'pending',
  };

  tx.objectStore('transactions').put(record);

  if (totals.needsAdminApproval) {
    tx.objectStore('audit_logs').put(
      makeAuditEntry({
        action: 'DISCOUNT_OVERRIDE',
        actor: approvedBy || actor,
        targetId: record.id,
        detail: `Diskon ${totals.discountAmount} pada ${record.invoice_no} (kasir: ${actor.name})`,
      })
    );
  }

  await txDone(tx);
  return record;
}

// Atomic void: restores product stock & recipe ingredients (snapshot fallback) and writes BATAL_TRX stock logs.
export async function voidTransaction(txId, reason, approver, actor) {
  if (!approver || approver.role !== 'admin') {
    throw new Error('Pembatalan transaksi wajib disetujui Admin.');
  }
  const cleanReason = String(reason || '').trim();
  if (!cleanReason) throw new Error('Alasan pembatalan (void) wajib diisi.');

  const db = await openDB();
  const tx = db.transaction(['products', 'ingredients', 'stock_logs', 'transactions', 'audit_logs'], 'readwrite');
  const txStore = tx.objectStore('transactions');
  const prodStore = tx.objectStore('products');
  const ingStore = tx.objectStore('ingredients');
  const logStore = tx.objectStore('stock_logs');

  const record = await reqPromise(txStore.get(txId));
  if (!record) throw new Error('Transaksi tidak ditemukan.');
  if (record.status === 'void') throw new Error('Transaksi sudah dibatalkan sebelumnya.');

  const allProducts = await reqPromise(prodStore.getAll());
  const ts = nowISO();

  for (const item of record.items) {
    if (item.stock_deducted === false) continue;
    const prod = await reqPromise(prodStore.get(item.id));
    if (prod && (item.stock_deducted === true || prod.trackStock !== false)) {
      prod.stock += item.qty;
      prod.updated_at = ts;
      prod.sync_status = 'pending';
      prodStore.put(prod);
    }
  }

  // Prefer saved ingredients_used snapshot; fall back to calculateItemsIngredientUsage(record.items, allProducts)
  const restoreEntries =
    Array.isArray(record.ingredients_used) && record.ingredients_used.length
      ? record.ingredients_used
      : [...calculateItemsIngredientUsage(record.items, allProducts).entries()].map(([ingredientId, qty]) => ({
          ingredientId,
          qty,
        }));

  for (const used of restoreEntries) {
    const rawIng = await reqPromise(ingStore.get(used.ingredientId));
    if (!rawIng) continue;
    const ing = normalizeIngredient(rawIng);
    const restoreQty = roundQty(used.qty);
    if (restoreQty <= 0) continue;
    ing.stock = roundQty(ing.stock + restoreQty);
    ing.updated_at = ts;
    ing.sync_status = 'pending';
    ingStore.put(ing);

    logStore.put(
      makeStockLogEntry({
        ingredient: ing,
        type: 'BATAL_TRX',
        delta: restoreQty,
        balanceAfter: ing.stock,
        note: `Void ${record.invoice_no}: ${cleanReason}`,
        refId: record.invoice_no,
        operator: actor?.name || approver.name,
      })
    );
  }
  if (restoreEntries.length) await trimStockLogsInTx(logStore);

  record.status = 'void';
  record.void_reason = cleanReason;
  record.voided_by = approver.name;
  record.voided_at = ts;
  record.updated_at = ts;
  record.sync_status = 'pending';
  txStore.put(record);

  tx.objectStore('audit_logs').put(
    makeAuditEntry({
      action: 'TX_VOID',
      actor: approver,
      targetId: record.id,
      detail: `Void ${record.invoice_no} (Rp ${record.total_amount.toLocaleString('id-ID')}) oleh ${actor?.name || approver.name}. Alasan: ${cleanReason}`,
    })
  );

  await txDone(tx);
  return record;
}

// === SHIFTS (BLIND CASH COUNT) ===

export async function getShifts() {
  const all = await getAll('shifts');
  return all.sort((a, b) => b.opened_at.localeCompare(a.opened_at));
}

export async function getOpenShift() {
  const all = await getAll('shifts');
  return all.find((s) => s.status === 'open') || null;
}

export async function openShift(openingCash, actor) {
  if (!actor) throw new Error('Login diperlukan untuk membuka shift.');
  const cash = Math.round(Number(openingCash));
  if (!Number.isFinite(cash) || cash < 0) throw new Error('Modal kas awal tidak valid.');

  const existing = await getOpenShift();
  if (existing) throw new Error(`Shift atas nama ${existing.cashier_name} masih terbuka.`);

  const db = await openDB();
  const tx = db.transaction(['shifts', 'audit_logs'], 'readwrite');
  const ts = nowISO();
  const record = {
    id: uuid(),
    status: 'open',
    cashier_id: actor.id,
    cashier_name: actor.name,
    opening_cash: cash,
    expected_cash: cash,
    actual_cash: null,
    variance: null,
    cash_sales: 0,
    non_cash_sales: 0,
    cash_expenses: 0,
    tx_count: 0,
    void_count: 0,
    notes: '',
    opened_at: ts,
    closed_at: null,
    updated_at: ts,
    sync_status: 'pending',
  };

  tx.objectStore('shifts').put(record);
  tx.objectStore('audit_logs').put(
    makeAuditEntry({
      action: 'SHIFT_OPEN',
      actor,
      targetId: record.id,
      detail: `Buka shift dengan kas awal Rp ${cash.toLocaleString('id-ID')}`,
    })
  );
  await txDone(tx);
  return record;
}

export async function closeShift(shiftId, actualCash, notes, actor) {
  if (!actor) throw new Error('Login diperlukan untuk menutup shift.');
  const actual = Math.round(Number(actualCash));
  if (!Number.isFinite(actual) || actual < 0) throw new Error('Nominal kas fisik tidak valid.');

  const db = await openDB();
  const tx = db.transaction(['shifts', 'transactions', 'expenses', 'audit_logs'], 'readwrite');
  const shiftStore = tx.objectStore('shifts');
  const shift = await reqPromise(shiftStore.get(shiftId));
  if (!shift || shift.status !== 'open') throw new Error('Shift aktif tidak ditemukan.');

  const allTx = await reqPromise(tx.objectStore('transactions').getAll());
  const allExp = await reqPromise(tx.objectStore('expenses').getAll());
  const shiftTx = allTx.filter((t) => t.shift_id === shift.id);
  const shiftExp = allExp.filter((e) => e.shift_id === shift.id && e.active !== false);

  const summary = calculateShiftExpected({
    openingCash: shift.opening_cash,
    transactions: shiftTx,
    expenses: shiftExp,
    actualCash: actual,
  });

  const ts = nowISO();
  shift.status = 'closed';
  shift.expected_cash = summary.expectedCash;
  shift.actual_cash = summary.actual;
  shift.variance = summary.variance;
  shift.cash_sales = summary.cashSales;
  shift.non_cash_sales = summary.nonCashSales;
  shift.cash_expenses = summary.cashExpenses;
  shift.tx_count = summary.txCount;
  shift.void_count = summary.voidCount;
  shift.notes = String(notes || '').trim();
  shift.closed_by = actor.name;
  shift.closed_at = ts;
  shift.updated_at = ts;
  shift.sync_status = 'pending';

  shiftStore.put(shift);
  const varLabel = summary.variance === 0 ? 'PAS' : `${summary.variance > 0 ? '+' : ''}Rp ${summary.variance.toLocaleString('id-ID')}`;
  tx.objectStore('audit_logs').put(
    makeAuditEntry({
      action: 'SHIFT_CLOSE',
      actor,
      targetId: shift.id,
      detail: `Tutup shift (${shift.cashier_name}): fisik Rp ${actual.toLocaleString('id-ID')} vs sistem Rp ${summary.expectedCash.toLocaleString('id-ID')} (selisih ${varLabel})`,
    })
  );

  await txDone(tx);
  return shift;
}

// === EXPENSES ===

export async function getActiveExpenses() {
  const all = await getAll('expenses');
  return all.filter((e) => e.active !== false).sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export async function addExpense({ title, category, amount, source = 'Kas Laci', notes = '', shiftId = null }, actor) {
  if (!actor) throw new Error('Sesi tidak valid.');
  const cleanTitle = String(title || '').trim();
  const cleanCat = String(category || 'Operasional').trim();
  const amt = Math.round(Number(amount));
  if (!cleanTitle) throw new Error('Keterangan pengeluaran wajib diisi.');
  if (!Number.isFinite(amt) || amt <= 0) throw new Error('Nominal pengeluaran harus lebih dari 0.');

  const db = await openDB();
  const tx = db.transaction(['expenses', 'audit_logs'], 'readwrite');
  const ts = nowISO();
  const record = {
    id: uuid(),
    title: cleanTitle,
    category: cleanCat,
    amount: amt,
    source: source === 'Non-Tunai' ? 'Non-Tunai' : 'Kas Laci',
    notes: String(notes || '').trim(),
    shift_id: shiftId || null,
    actor_id: actor.id,
    actor_name: actor.name,
    active: true,
    created_at: ts,
    updated_at: ts,
    sync_status: 'pending',
  };

  tx.objectStore('expenses').put(record);
  tx.objectStore('audit_logs').put(
    makeAuditEntry({
      action: 'EXPENSE_ADD',
      actor,
      targetId: record.id,
      detail: `Pengeluaran "${record.title}" Rp ${amt.toLocaleString('id-ID')} (${record.source})`,
    })
  );
  await txDone(tx);
  return record;
}

export async function deleteExpense(expenseId, actor) {
  if (!actor || actor.role !== 'admin') {
    throw new Error('Hanya Admin yang dapat menghapus pengeluaran.');
  }
  const db = await openDB();
  const tx = db.transaction(['expenses', 'audit_logs'], 'readwrite');
  const store = tx.objectStore('expenses');
  const rec = await reqPromise(store.get(expenseId));
  if (!rec) throw new Error('Data pengeluaran tidak ditemukan.');

  rec.active = false;
  rec.updated_at = nowISO();
  rec.sync_status = 'pending';
  store.put(rec);

  tx.objectStore('audit_logs').put(
    makeAuditEntry({
      action: 'EXPENSE_DELETE',
      actor,
      targetId: rec.id,
      detail: `Hapus pengeluaran "${rec.title}" (Rp ${rec.amount.toLocaleString('id-ID')})`,
    })
  );
  await txDone(tx);
}
