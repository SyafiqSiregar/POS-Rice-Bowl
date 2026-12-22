// Pure Zero-DOM Inventory, BOM Recipe & 2-Level Stock Guard Engine.
// Follows the production Naga Spesial Blueprint: roundQty, normalizeIngredient, normalizeRecipe,
// cross-cart evaluateMenuAvailability, double-gate cart validation, portion estimation, & health summary.

export const INGREDIENT_UNITS = ['g', 'ml', 'pcs'];

export const INGREDIENT_CATEGORIES = [
  'Beras & Karbo',
  'Protein',
  'Saus & Bumbu',
  'Sayur & Topping',
  'Minuman & Susu',
  'Kemasan',
  'Lainnya',
];

export const WASTE_REASONS = [
  'Tumpah / Rusak',
  'Kadaluarsa / Basi',
  'Susut Masak',
  'Kesalahan Produksi',
  'Selisih Opname Fisik',
];

export const STOCK_LOG_MAX = 500;
const EPS = 0.0001;

export function roundQty(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100) / 100;
}

export function defaultPresetsForUnit(unit) {
  if (unit === 'pcs') return [10, 25, 50];
  if (unit === 'g') return [250, 500, 1000];
  return [500, 1000]; // ml
}

export function normalizeUnit(rawUnit) {
  const u = String(rawUnit || '').trim().toLowerCase();
  if (u === 'g' || u === 'gram' || u === 'gr') return 'g';
  if (u === 'ml') return 'ml';
  if (u === 'pcs' || u === 'porsi' || u === 'buah' || u === 'bungkus') return 'pcs';
  return 'g';
}

export function normalizeIngredient(raw = {}) {
  const unit = normalizeUnit(raw.unit);
  const category = INGREDIENT_CATEGORIES.includes(raw.category) ? raw.category : 'Lainnya';
  const stock = Math.max(0, roundQty(raw.stock));
  const rawMin = raw.minStock !== undefined ? raw.minStock : raw.min_stock;
  const minStock = Math.max(0, roundQty(rawMin));
  const rawPresets = Array.isArray(raw.presets)
    ? raw.presets.map((n) => roundQty(n)).filter((n) => n > 0)
    : [];
  const presets = rawPresets.length ? rawPresets : defaultPresetsForUnit(unit);

  return {
    id: String(raw.id || '').trim(),
    name: String(raw.name || '').trim(),
    category,
    unit,
    stock,
    minStock,
    presets,
    unitCost: Math.max(0, Math.round(Number(raw.unitCost ?? raw.unit_cost) || 0)),
    active: raw.active !== false,
    created_at: raw.created_at || null,
    updated_at: raw.updated_at || null,
    sync_status: raw.sync_status || 'pending',
  };
}

// Auto-merge duplicate ingredientId rows and strip invalid qty <= 0 entries.
export function normalizeRecipe(recipe) {
  if (!Array.isArray(recipe)) return [];
  const merged = new Map();
  for (const row of recipe) {
    const id = String(row?.ingredientId || '').trim();
    const qty = roundQty(row?.qty);
    if (!id || qty <= 0) continue;
    merged.set(id, roundQty((merged.get(id) || 0) + qty));
  }
  return [...merged.entries()].map(([ingredientId, qty]) => ({ ingredientId, qty }));
}

export function getIngredientStatus(ing) {
  const stock = roundQty(ing?.stock);
  const minStock = roundQty(ing?.minStock ?? ing?.min_stock);
  if (stock <= 0) return 'out';
  if (stock <= minStock) return 'low';
  return 'ok';
}

// Aggregate total ingredient usage for a list of cart/transaction items.
// Fallback chain: 1) productById -> 2) productByName -> 3) item.recipe snapshot.
export function calculateItemsIngredientUsage(items = [], products = []) {
  const byId = new Map();
  const byName = new Map();
  for (const p of products || []) {
    if (p?.id) byId.set(p.id, p);
    if (p?.name) byName.set(String(p.name).toLowerCase(), p);
  }

  const usage = new Map();
  for (const item of items || []) {
    const qty = Math.max(0, Math.floor(Number(item?.qty) || 0));
    if (qty <= 0) continue;
    const master =
      (item.id && byId.get(item.id)) ||
      (item.name && byName.get(String(item.name).toLowerCase())) ||
      null;
    const rawRecipe = master ? master.recipe : item.recipe;
    const recipe = normalizeRecipe(rawRecipe);
    for (const r of recipe) {
      usage.set(r.ingredientId, roundQty((usage.get(r.ingredientId) || 0) + r.qty * qty));
    }
  }
  return usage;
}

// 2-Level Stock Guard evaluation with real-time cross-cart ingredient sharing.
export function evaluateMenuAvailability(product, ingredients = [], activeCart = [], products = []) {
  const recipe = normalizeRecipe(product?.recipe);
  if (!recipe.length) {
    return {
      tracked: false,
      status: 'ok',
      maxPortions: null,
      limitingIngredient: null,
      outIngredients: [],
      lowIngredients: [],
    };
  }

  const ingMap = new Map(
    (ingredients || []).filter((i) => i && i.active !== false).map((i) => [i.id, normalizeIngredient(i)])
  );
  const cartUsage = activeCart?.length ? calculateItemsIngredientUsage(activeCart, products) : new Map();

  let maxPortions = Infinity;
  let limitingIngredient = null;
  const outIngredients = [];
  const lowIngredients = [];

  for (const r of recipe) {
    const ing = ingMap.get(r.ingredientId);
    if (!ing) {
      maxPortions = 0;
      const missing = { id: r.ingredientId, name: 'Bahan nonaktif', unit: '', stock: 0, available: 0, required: r.qty };
      limitingIngredient = missing;
      outIngredients.push(missing);
      continue;
    }

    const reserved = cartUsage.get(r.ingredientId) || 0;
    const available = Math.max(0, roundQty(ing.stock - reserved));
    const portions = Math.floor((available + EPS) / r.qty);

    if (portions < maxPortions) {
      maxPortions = portions;
      limitingIngredient = { ...ing, available, required: r.qty, portions };
    }

    if (portions < 1) {
      outIngredients.push({ ...ing, available, required: r.qty, portions: 0 });
    } else if (ing.stock <= ing.minStock || available <= ing.minStock || portions <= 3) {
      lowIngredients.push({ ...ing, available, required: r.qty, portions });
    }
  }

  const safeMax = Number.isFinite(maxPortions) ? maxPortions : 0;
  const status = outIngredients.length > 0 || safeMax < 1 ? 'out' : lowIngredients.length > 0 ? 'low' : 'ok';

  return {
    tracked: true,
    status,
    maxPortions: safeMax,
    limitingIngredient,
    outIngredients,
    lowIngredients,
  };
}

// Double-Gate Validation Gate 2: validate entire cart against master ingredient stocks.
export function validateEntireCart(cart = [], products = [], ingredients = []) {
  const ingMap = new Map(
    (ingredients || []).filter((i) => i && i.active !== false).map((i) => [i.id, normalizeIngredient(i)])
  );
  const usageMap = calculateItemsIngredientUsage(cart, products);
  const errors = [];
  const usage = [];

  for (const [ingredientId, reqQty] of usageMap.entries()) {
    const ing = ingMap.get(ingredientId);
    if (!ing) {
      errors.push('Salah satu bahan baku resep sudah tidak aktif atau terhapus.');
      continue;
    }
    if (reqQty > ing.stock + EPS) {
      errors.push(
        `Stok ${ing.name} tidak cukup (tersisa ${ing.stock.toLocaleString('id-ID')} ${ing.unit}, butuh ${reqQty.toLocaleString('id-ID')} ${ing.unit} di keranjang).`
      );
      continue;
    }
    usage.push({ ingredientId: ing.id, name: ing.name, unit: ing.unit, qty: reqQty });
  }

  return { ok: errors.length === 0, errors, usage };
}

// Double-Gate Validation Gate 1: simulate changing productId qty in cart before applying.
export function validateCartChange(cart = [], productId, desiredQty, products = [], ingredients = []) {
  const qty = Math.max(0, Math.floor(Number(desiredQty) || 0));
  const simulated = [];
  let found = false;
  for (const item of cart || []) {
    if (item.id === productId) {
      found = true;
      if (qty > 0) simulated.push({ ...item, qty });
    } else {
      simulated.push(item);
    }
  }
  if (!found && qty > 0) {
    const prod = (products || []).find((p) => p.id === productId);
    if (prod) simulated.push({ id: prod.id, name: prod.name, qty, recipe: prod.recipe });
  }
  return validateEntireCart(simulated, products, ingredients);
}

// Estimate remaining portions range across all active recipes using an ingredient.
export function estimateIngredientPortions(ingredient, products = []) {
  const ing = normalizeIngredient(ingredient);
  const doses = [];
  const menuNames = [];

  for (const p of products || []) {
    if (p?.active === false) continue;
    const recipe = normalizeRecipe(p.recipe);
    const hit = recipe.find((r) => r.ingredientId === ing.id);
    if (hit && hit.qty > 0) {
      doses.push(hit.qty);
      menuNames.push(p.name);
    }
  }

  if (!doses.length) {
    return {
      menuCount: 0,
      menuNames: [],
      minPortions: null,
      maxPortions: null,
      label: 'Belum dipakai resep',
    };
  }

  const minDose = Math.min(...doses);
  const maxDose = Math.max(...doses);
  const minPortions = Math.floor((ing.stock + EPS) / maxDose);
  const maxPortions = Math.floor((ing.stock + EPS) / minDose);

  let label = `~${minPortions} porsi`;
  if (maxPortions <= 0) label = '0 porsi (Habis)';
  else if (minPortions !== maxPortions) label = `~${minPortions}–${maxPortions} porsi`;

  return {
    menuCount: doses.length,
    menuNames,
    minPortions,
    maxPortions,
    label,
  };
}

// Calculate estimated COGS (HPP) from recipe ingredient unit costs.
export function calculateRecipeCost(recipe = [], ingredients = []) {
  const clean = normalizeRecipe(recipe);
  if (!clean.length) return 0;
  const ingList = ingredients instanceof Map ? Array.from(ingredients.values()) : ingredients || [];
  const ingMap = new Map(ingList.map((i) => [i.id, normalizeIngredient(i)]));
  let total = 0;
  for (const r of clean) {
    const ing = ingMap.get(r.ingredientId);
    if (!ing) continue;
    total += r.qty * ing.unitCost;
  }
  return Math.round(total);
}

// Priority-sorted health summary for Dashboard Donut, Sidebar Alert Pill, & Inventory Table.
export function getStockHealthSummary(ingredients = [], products = []) {
  const activeIngs = (ingredients || []).filter((i) => i && i.active !== false).map(normalizeIngredient);
  const activeProds = (products || []).filter((p) => p && p.active !== false);

  let ok = 0;
  let low = 0;
  let out = 0;

  const items = activeIngs.map((ing) => {
    const status = getIngredientStatus(ing);
    if (status === 'out') out += 1;
    else if (status === 'low') low += 1;
    else ok += 1;

    const est = estimateIngredientPortions(ing, activeProds);
    const barCap = ing.minStock > 0 ? ing.minStock * 2 : Math.max(ing.stock, 1);
    const barPct = ing.stock <= 0 ? 0 : Math.min(100, Math.round((ing.stock / barCap) * 100));
    const ratio = ing.minStock > 0 ? ing.stock / ing.minStock : ing.stock > 0 ? 999 : 0;

    return {
      ...ing,
      status,
      barPct,
      ratio,
      menuCount: est.menuCount,
      menuNames: est.menuNames,
      minPortions: est.minPortions,
      maxPortions: est.maxPortions,
      portionLabel: est.label,
    };
  });

  const rank = { out: 0, low: 1, ok: 2 };
  items.sort((a, b) => rank[a.status] - rank[b.status] || a.ratio - b.ratio || a.name.localeCompare(b.name, 'id'));

  const total = activeIngs.length;
  const alertCount = low + out;
  const healthyPct = total > 0 ? Math.round((ok / total) * 100) : 100;

  return {
    total,
    ok,
    low,
    out,
    alertCount,
    healthyPct,
    items,
    topCritical: items.slice(0, 5),
  };
}

// Build a standardized Stock Log entry matching Blueprint §2.3.
export function makeStockLogEntry({ ingredient, type, delta, balanceAfter, note = '', refId = '', operator = 'Sistem', now = new Date() }) {
  const d = now instanceof Date ? now : new Date(now);
  const ts = d.getTime();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const rand = Math.random().toString(36).slice(2, 6);

  return {
    id: `LOG-${ts}-${rand}`,
    timestamp: ts,
    isoDate: `${y}-${m}-${day}`,
    time: `${hh}.${mm}`,
    date: `${day}/${m}/${y}`,
    ingredientId: ingredient.id,
    ingredientName: ingredient.name,
    unit: ingredient.unit,
    type, // PENJUALAN | RESTOK | WASTE_OPNAME | REVISI_TRX | BATAL_TRX
    delta: roundQty(delta),
    balanceAfter: Math.max(0, roundQty(balanceAfter)),
    note: String(note || '').trim(),
    refId: String(refId || '').trim(),
    operator: String(operator || 'Sistem').trim(),
    sync_status: 'pending',
  };
}
