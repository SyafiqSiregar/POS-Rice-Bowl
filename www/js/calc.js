// Pure POS calculation, stock validation, and anti-fraud discount rules.

import { calculateRecipeCost as calculateInventoryRecipeCost, roundQty } from './inventory.js';

export const PPN_RATE = 0.11;
export const KASIR_MAX_DISC_PCT = 10;
export const KASIR_MAX_DISC_RP = 20000;

export function calculateCart({
  items = [],
  discountType = '%',
  discountValue = 0,
  ppnActive = true,
}) {
  let subtotal = 0;
  let totalQty = 0;

  for (const item of items) {
    const price = Math.max(0, Math.round(Number(item.price) || 0));
    const qty = Math.max(0, Math.floor(Number(item.qty) || 0));
    subtotal += price * qty;
    totalQty += qty;
  }

  const rawDisc = Math.max(0, Number(discountValue) || 0);
  let discountAmount = 0;

  if (discountType === '%') {
    const pct = Math.min(100, rawDisc);
    discountAmount = Math.round(subtotal * (pct / 100));
  } else {
    discountAmount = Math.min(subtotal, Math.round(rawDisc));
  }

  const afterDiscount = Math.max(0, subtotal - discountAmount);
  const ppnAmount = ppnActive ? Math.round(afterDiscount * PPN_RATE) : 0;
  const total = afterDiscount + ppnAmount;

  const effectivePct = subtotal > 0 ? (discountAmount / subtotal) * 100 : 0;
  const needsAdminApproval =
    discountAmount > 0 &&
    (effectivePct > KASIR_MAX_DISC_PCT + 0.0001 || discountAmount > KASIR_MAX_DISC_RP);

  return {
    subtotal,
    discountAmount,
    afterDiscount,
    ppnAmount,
    total,
    itemCount: items.length,
    totalQty,
    needsAdminApproval,
  };
}

export function calculatePayment({ total, paymentMethod, paidAmount = 0 }) {
  const safeTotal = Math.max(0, Math.round(Number(total) || 0));
  if (paymentMethod !== 'Tunai') {
    return { ok: true, paidAmount: safeTotal, changeAmount: 0, shortfall: 0 };
  }
  const paid = Math.max(0, Math.round(Number(paidAmount) || 0));
  if (paid < safeTotal) {
    return { ok: false, paidAmount: paid, changeAmount: 0, shortfall: safeTotal - paid };
  }
  return { ok: true, paidAmount: paid, changeAmount: paid - safeTotal, shortfall: 0 };
}

export function validateCartStock(cartItems, productById, { stockEnabled = true } = {}) {
  const errors = [];
  if (!cartItems.length) {
    return { ok: false, errors: ['Keranjang masih kosong.'] };
  }
  for (const item of cartItems) {
    const prod = productById.get(item.id);
    if (!prod || prod.active === false) {
      errors.push(`Menu "${item.name}" sudah tidak aktif.`);
      continue;
    }
    if (prod.available === false) {
      errors.push(`Menu "${prod.name}" sedang habis.`);
      continue;
    }
    const qty = Math.floor(Number(item.qty) || 0);
    if (qty <= 0) {
      errors.push(`Jumlah "${prod.name}" tidak valid.`);
      continue;
    }
    const tracked = Boolean(stockEnabled) && prod.trackStock !== false;
    if (tracked && qty > prod.stock) {
      errors.push(`Stok "${prod.name}" kurang (tersedia ${prod.stock}, diminta ${qty}).`);
    }
  }
  return { ok: errors.length === 0, errors };
}

// Compute max sellable portions for a product based on its ingredient recipe (null = unrestricted).
export function calculateProductPortions(product, ingredientById) {
  const recipe = Array.isArray(product?.recipe) ? product.recipe.filter((r) => r && r.ingredientId && Number(r.qty) > 0) : [];
  if (!recipe.length) return null;
  let minPortions = Infinity;
  for (const item of recipe) {
    const ing = ingredientById.get(item.ingredientId);
    if (!ing || ing.active === false) return 0;
    const stock = Math.max(0, Number(ing.stock) || 0);
    const qty = Number(item.qty);
    const possible = Math.floor((stock + 1e-9) / qty);
    if (possible < minPortions) minPortions = possible;
  }
  return Number.isFinite(minPortions) ? minPortions : 0;
}

// Calculate estimated COGS (HPP) from a recipe's ingredient unit costs (delegates to single inventory helper).
export function calculateRecipeCost(recipe = [], ingredientById) {
  return calculateInventoryRecipeCost(recipe, ingredientById);
}

// Validate combined raw-ingredient demand across all items in cart (blocks checkout when insufficient).
export function validateCartIngredients(cartItems, productById, ingredientById) {
  const errors = [];
  const neededByIng = new Map();

  for (const item of cartItems || []) {
    const prod = productById.get(item.id);
    if (!prod || !Array.isArray(prod.recipe) || !prod.recipe.length) continue;
    const orderQty = Math.floor(Number(item.qty) || 0);
    if (orderQty <= 0) continue;

    for (const r of prod.recipe) {
      const perUnit = Number(r?.qty) || 0;
      if (!r?.ingredientId || perUnit <= 0) continue;
      const prev = neededByIng.get(r.ingredientId) || 0;
      neededByIng.set(r.ingredientId, roundQty(prev + perUnit * orderQty));
    }
  }

  const usage = [];
  for (const [ingredientId, needed] of neededByIng.entries()) {
    const ing = ingredientById.get(ingredientId);
    if (!ing || ing.active === false) {
      errors.push('Salah satu bahan baku resep sudah tidak aktif atau terhapus.');
      continue;
    }
    const avail = roundQty(ing.stock);
    if (needed > avail + 1e-9) {
      errors.push(
        `Bahan baku "${ing.name}" tidak cukup (sisa ${avail.toLocaleString('id-ID')} ${ing.unit}, butuh ${needed.toLocaleString('id-ID')} ${ing.unit}).`
      );
      continue;
    }
    usage.push({
      ingredientId: ing.id,
      name: ing.name,
      unit: ing.unit,
      qty: needed,
    });
  }

  return { ok: errors.length === 0, errors, usage };
}

// Health & priority summary for raw ingredients (with estimated remaining portions across recipes).
export function calculateIngredientHealth(ingredients = [], products = []) {
  const activeIngs = ingredients.filter((i) => i.active !== false);
  const activeProds = products.filter((p) => p.active !== false);

  // Map ingredientId -> list of recipe qty usages across menus to estimate portions
  const usagesByIng = new Map();
  for (const p of activeProds) {
    if (!Array.isArray(p.recipe)) continue;
    for (const r of p.recipe) {
      const q = Number(r?.qty) || 0;
      if (!r?.ingredientId || q <= 0) continue;
      const arr = usagesByIng.get(r.ingredientId) || [];
      arr.push({ productName: p.name, qty: q });
      usagesByIng.set(r.ingredientId, arr);
    }
  }

  let healthyCount = 0;
  let lowCount = 0;
  let outCount = 0;

  const items = activeIngs.map((ing) => {
    const stock = Math.max(0, roundQty(ing.stock));
    const minStock = Math.max(0, roundQty(ing.minStock ?? ing.min_stock));
    let status = 'aman';
    if (stock <= 0) {
      status = 'habis';
      outCount += 1;
    } else if (minStock > 0 && stock <= minStock) {
      status = 'menipis';
      lowCount += 1;
    } else {
      status = 'aman';
      healthyCount += 1;
    }

    const scaleCap = minStock > 0 ? Math.max(minStock * 3, stock) : Math.max(stock, 1);
    const ratio = stock <= 0 ? 0 : Math.min(1, Math.max(0.08, stock / scaleCap));

    const usages = usagesByIng.get(ing.id) || [];
    let minEst = null;
    let maxEst = null;
    if (usages.length) {
      const counts = usages.map((u) => Math.floor((stock + 1e-9) / u.qty));
      minEst = Math.min(...counts);
      maxEst = Math.max(...counts);
    }

    return {
      id: ing.id,
      name: ing.name,
      unit: ing.unit || 'gram',
      stock,
      minStock,
      unitCost: Math.round(Number(ing.unitCost ?? ing.unit_cost) || 0),
      status,
      ratio,
      menuCount: usages.length,
      minEstPortions: minEst,
      maxEstPortions: maxEst,
      relativeRatio: minStock > 0 ? stock / minStock : stock > 0 ? 999 : 0,
    };
  });

  const severityRank = { habis: 0, menipis: 1, aman: 2 };
  const sorted = items.sort(
    (a, b) => severityRank[a.status] - severityRank[b.status] || a.relativeRatio - b.relativeRatio || a.name.localeCompare(b.name, 'id')
  );

  const total = activeIngs.length;
  const healthyPct = total > 0 ? Math.round((healthyCount / total) * 100) : 100;

  return {
    total,
    healthyCount,
    lowCount,
    outCount,
    healthyPct,
    items: sorted,
    priorityItems: sorted.slice(0, 5),
  };
}

export function generateInvoiceNo(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `INV-${y}${m}${d}-${rand}`;
}

// Blind cash-count calculation for a shift: opening + completed Tunai sales - Kas Laci expenses.
export function calculateShiftExpected({ openingCash = 0, transactions = [], expenses = [], actualCash = null }) {
  const opening = Math.max(0, Math.round(Number(openingCash) || 0));
  let cashSales = 0;
  let nonCashSales = 0;
  let txCount = 0;
  let voidCount = 0;

  for (const tx of transactions) {
    if (tx.status === 'void') {
      voidCount += 1;
      continue;
    }
    txCount += 1;
    if (tx.payment_method === 'Tunai') cashSales += Math.round(Number(tx.total_amount) || 0);
    else nonCashSales += Math.round(Number(tx.total_amount) || 0);
  }

  let cashExpenses = 0;
  for (const exp of expenses) {
    if (exp.active === false) continue;
    if (exp.source === 'Kas Laci') cashExpenses += Math.round(Number(exp.amount) || 0);
  }

  const expectedCash = Math.max(0, opening + cashSales - cashExpenses);
  const actual = actualCash === null || actualCash === undefined ? null : Math.max(0, Math.round(Number(actualCash) || 0));
  const variance = actual === null ? null : actual - expectedCash;

  return { opening, cashSales, nonCashSales, cashExpenses, expectedCash, actual, variance, txCount, voidCount };
}

// Offline financial report aggregation (revenue, COGS/HPP, gross/net profit, payment split, top products, daily totals).
export function calculateReport({ transactions = [], expenses = [] }) {
  let grossSales = 0;
  let totalCogs = 0;
  let totalDiscount = 0;
  let totalPpn = 0;
  let txCount = 0;
  let voidCount = 0;
  const byMethod = { Tunai: 0, QRIS: 0, Debit: 0 };
  const productTotals = new Map();
  const dailyMap = new Map();

  for (const tx of transactions) {
    if (tx.status === 'void') {
      voidCount += 1;
      continue;
    }
    txCount += 1;
    const amt = Math.round(Number(tx.total_amount) || 0);
    grossSales += amt;
    totalDiscount += Math.round(Number(tx.discount_amount) || 0);
    totalPpn += Math.round(Number(tx.ppn_amount) || 0);
    byMethod[tx.payment_method] = (byMethod[tx.payment_method] || 0) + amt;

    const dayKey = String(tx.created_at || '').slice(0, 10);
    if (dayKey) dailyMap.set(dayKey, (dailyMap.get(dayKey) || 0) + amt);

    for (const item of tx.items || []) {
      const qty = Math.max(0, Number(item.qty) || 0);
      totalCogs += Math.round(Number(item.buyPrice) || 0) * qty;
      const prev = productTotals.get(item.id) || { name: item.name, qty: 0, revenue: 0 };
      prev.qty += qty;
      prev.revenue += Math.round(Number(item.lineTotal) || 0);
      productTotals.set(item.id, prev);
    }
  }

  let totalExpenses = 0;
  for (const exp of expenses) {
    if (exp.active === false) continue;
    totalExpenses += Math.round(Number(exp.amount) || 0);
  }

  // Revenue ex-PPN minus COGS = gross profit; minus operational expenses = net profit.
  const netRevenue = Math.max(0, grossSales - totalPpn);
  const grossProfit = netRevenue - totalCogs;
  const netProfit = grossProfit - totalExpenses;

  const topProducts = [...productTotals.values()]
    .sort((a, b) => b.qty - a.qty || b.revenue - a.revenue)
    .slice(0, 5);

  const dailySales = [...dailyMap.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-14)
    .map(([date, total]) => ({ date, total }));

  return {
    grossSales,
    netRevenue,
    totalCogs,
    totalDiscount,
    totalPpn,
    grossProfit,
    totalExpenses,
    netProfit,
    txCount,
    voidCount,
    byMethod,
    topProducts,
    dailySales,
  };
}

export function isDrinkCategory(cat) {
  const s = String(cat || '').toLowerCase();
  return (
    s.includes('minum') ||
    s.includes('kopi') ||
    s.includes('teh') ||
    s.includes('drink') ||
    s.includes('beverage') ||
    s.includes('coffee')
  );
}

export function summarizeCategorySplit(transactions = []) {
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

function toLocalDateKey(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

// Operational Dashboard aggregation: today KPIs, hourly trend (08:00-22:00), 7-day trend,
// category & payment composition, and stock/menu health monitor.
export function calculateDashboard({
  transactions = [],
  expenses = [],
  products = [],
  ingredients = [],
  stockEnabled = false,
  now = new Date(),
} = {}) {
  const refDate = now instanceof Date ? now : new Date(now);
  const todayKey = toLocalDateKey(refDate);

  const productById = new Map();
  for (const p of products) productById.set(p.id, p);

  // Build 7-day rolling window ending today (local dates)
  const dailyTrend = [];
  const dailyByKey = new Map();
  for (let i = 6; i >= 0; i--) {
    const d = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate() - i);
    const key = toLocalDateKey(d);
    const entry = { date: key, makanan: 0, minuman: 0, total: 0, txCount: 0 };
    dailyTrend.push(entry);
    dailyByKey.set(key, entry);
  }

  // Hourly buckets 08:00 .. 22:00 (matching operational cafe/resto hours)
  const hourlyTrend = [];
  const hourByNum = new Map();
  for (let h = 8; h <= 22; h++) {
    const entry = { hour: h, label: `${String(h).padStart(2, '0')}:00`, makanan: 0, minuman: 0, total: 0 };
    hourlyTrend.push(entry);
    hourByNum.set(h, entry);
  }

  let todayRevenue = 0;
  let todayPpn = 0;
  let todayCogs = 0;
  let todayTxCount = 0;
  let todayVoidCount = 0;
  const methodMap = { Tunai: { name: 'Tunai', revenue: 0, count: 0 }, QRIS: { name: 'QRIS', revenue: 0, count: 0 }, Debit: { name: 'Debit', revenue: 0, count: 0 } };
  const categoryMap = new Map();
  const groupSplit = {
    minuman: { revenue: 0, profit: 0, qty: 0 },
    makanan: { revenue: 0, profit: 0, qty: 0 },
  };

  for (const tx of transactions) {
    const d = new Date(tx.created_at);
    if (Number.isNaN(d.getTime())) continue;
    const key = toLocalDateKey(d);
    const isToday = key === todayKey;

    if (tx.status === 'void') {
      if (isToday) todayVoidCount += 1;
      continue;
    }

    const txTotal = Math.round(Number(tx.total_amount) || 0);
    const dayBucket = dailyByKey.get(key);

    // Split item-level revenue proportionally if tx had discounts/PPN
    let itemsRawSum = 0;
    const itemEntries = (tx.items || []).map((item) => {
      const qty = Math.max(0, Number(item.qty) || 0);
      const rawLine = Math.round(Number(item.lineTotal) || (Number(item.price) || 0) * qty);
      const prod = productById.get(item.id);
      const category = item.category || prod?.category || 'Lainnya';
      const buyPrice = Math.round(Number(item.buyPrice ?? prod?.buyPrice) || 0);
      itemsRawSum += rawLine;
      return { qty, rawLine, category, buyPrice, drink: isDrinkCategory(category) };
    });

    const scale = itemsRawSum > 0 ? txTotal / itemsRawSum : 1;

    if (dayBucket) {
      dayBucket.total += txTotal;
      dayBucket.txCount += 1;
      for (const it of itemEntries) {
        const share = Math.round(it.rawLine * scale);
        if (it.drink) dayBucket.minuman += share;
        else dayBucket.makanan += share;
      }
    }

    if (!isToday) continue;

    todayTxCount += 1;
    todayRevenue += txTotal;
    todayPpn += Math.round(Number(tx.ppn_amount) || 0);

    const methodKey = tx.payment_method || 'Tunai';
    if (!methodMap[methodKey]) methodMap[methodKey] = { name: methodKey, revenue: 0, count: 0 };
    methodMap[methodKey].revenue += txTotal;
    methodMap[methodKey].count += 1;

    const clampedHour = Math.min(22, Math.max(8, d.getHours()));
    const hBucket = hourByNum.get(clampedHour);
    if (hBucket) hBucket.total += txTotal;

    for (const it of itemEntries) {
      const share = Math.round(it.rawLine * scale);
      const cogs = it.buyPrice * it.qty;
      todayCogs += cogs;
      const profit = share - cogs;

      if (hBucket) {
        if (it.drink) hBucket.minuman += share;
        else hBucket.makanan += share;
      }

      const grp = it.drink ? groupSplit.minuman : groupSplit.makanan;
      grp.revenue += share;
      grp.profit += profit;
      grp.qty += it.qty;

      const catEntry = categoryMap.get(it.category) || { name: it.category, revenue: 0, profit: 0, qty: 0 };
      catEntry.revenue += share;
      catEntry.profit += profit;
      catEntry.qty += it.qty;
      categoryMap.set(it.category, catEntry);
    }
  }

  let todayExpenses = 0;
  let todayCashExpenses = 0;
  let todayNonCashExpenses = 0;
  for (const exp of expenses) {
    if (exp.active === false) continue;
    const d = new Date(exp.created_at);
    if (Number.isNaN(d.getTime()) || toLocalDateKey(d) !== todayKey) continue;
    const amt = Math.round(Number(exp.amount) || 0);
    todayExpenses += amt;
    if (exp.source === 'Kas Laci') todayCashExpenses += amt;
    else todayNonCashExpenses += amt;
  }

  const todayNetRevenue = Math.max(0, todayRevenue - todayPpn);
  const todayGrossProfit = todayNetRevenue - todayCogs;
  const todayNetProfit = todayGrossProfit - todayExpenses;
  const profitMarginPct = todayRevenue > 0 ? Math.round((todayNetProfit / todayRevenue) * 100) : 0;

  let peakHour = null;
  let peakVal = 0;
  for (const h of hourlyTrend) {
    if (h.total > peakVal) {
      peakVal = h.total;
      peakHour = h.label;
    }
  }

  // Ensure every active product category appears in composition list (even at 0%)
  const activeProducts = products.filter((p) => p.active !== false);
  for (const p of activeProducts) {
    const cat = p.category || 'Lainnya';
    if (!categoryMap.has(cat)) categoryMap.set(cat, { name: cat, revenue: 0, profit: 0, qty: 0 });
  }

  const catTotalRev = [...categoryMap.values()].reduce((s, c) => s + c.revenue, 0);
  const byCategory = [...categoryMap.values()]
    .sort((a, b) => b.revenue - a.revenue || a.name.localeCompare(b.name))
    .map((c) => ({ ...c, pct: catTotalRev > 0 ? Math.round((c.revenue / catTotalRev) * 100) : 0 }));

  const methodTotalRev = Object.values(methodMap).reduce((s, m) => s + m.revenue, 0);
  const byMethod = Object.values(methodMap).map((m) => ({
    ...m,
    pct: methodTotalRev > 0 ? Math.round((m.revenue / methodTotalRev) * 100) : 0,
  }));

  // Stock & Menu health monitor
  let healthyCount = 0;
  let lowCount = 0;
  let outCount = 0;
  const LOW_THRESHOLD = 5;
  const healthItems = activeProducts.map((p) => {
    const tracked = Boolean(stockEnabled) && p.trackStock !== false;
    let status = 'aman';
    let ratio = 1;
    if (p.available === false || (tracked && p.stock <= 0)) {
      status = 'habis';
      ratio = 0;
      outCount += 1;
    } else if (tracked && p.stock <= LOW_THRESHOLD) {
      status = 'menipis';
      ratio = Math.max(0.12, p.stock / 20);
      lowCount += 1;
    } else {
      status = 'aman';
      ratio = tracked ? Math.min(1, Math.max(0.25, p.stock / 30)) : 1;
      healthyCount += 1;
    }
    return {
      id: p.id,
      name: p.name,
      category: p.category || 'Lainnya',
      stock: Number(p.stock) || 0,
      tracked,
      available: p.available !== false,
      status,
      ratio,
    };
  });

  const severityRank = { habis: 0, menipis: 1, aman: 2 };
  const priorityItems = healthItems
    .sort((a, b) => severityRank[a.status] - severityRank[b.status] || (a.tracked ? a.stock : 9999) - (b.tracked ? b.stock : 9999) || a.name.localeCompare(b.name))
    .slice(0, 6);

  const totalProducts = activeProducts.length;
  const healthyPct = totalProducts > 0 ? Math.round((healthyCount / totalProducts) * 100) : 100;
  const ingredientHealth = calculateIngredientHealth(ingredients, activeProducts);

  return {
    todayKey,
    todayRevenue,
    todayNetRevenue,
    todayGrossProfit,
    todayNetProfit,
    profitMarginPct,
    todayExpenses,
    todayCashExpenses,
    todayNonCashExpenses,
    todayTxCount,
    todayVoidCount,
    groupSplit,
    hourlyTrend,
    peakHour,
    dailyTrend,
    byCategory,
    byMethod,
    stockHealth: {
      total: totalProducts,
      healthyCount,
      lowCount,
      outCount,
      healthyPct,
      priorityItems,
    },
    ingredientHealth,
  };
}
