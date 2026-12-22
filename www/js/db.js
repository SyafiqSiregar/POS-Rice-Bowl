// Offline-first IndexedDB storage layer with sync-ready schema (UUID + updated_at + sync_status).
// ponytail: IndexedDB in Capacitor WebView is app-private & zero-native-dep; swap db.js to @capacitor-community/sqlite only if >50k rows or raw SQL joins needed.

import { hashPassword, nowISO, uuid } from './utils.js';
import {
  calculateCart,
  calculatePayment,
  calculateShiftExpected,
  generateInvoiceNo,
  validateCartStock,
} from './calc.js';
import {
  calculateItemsIngredientUsage,
  makeStockLogEntry,
  normalizeIngredient,
  normalizeRecipe,
  roundQty,
  STOCK_LOG_MAX,
  validateEntireCart,
} from './inventory.js';

const DB_NAME = 'kasir_sumber_rezeki_v1';
const DB_VERSION = 4;

let dbPromise = null;

function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains('products')) {
        const s = db.createObjectStore('products', { keyPath: 'id' });
        s.createIndex('sku', 'sku', { unique: false });
        s.createIndex('category', 'category', { unique: false });
        s.createIndex('sync_status', 'sync_status', { unique: false });
      }
      if (!db.objectStoreNames.contains('transactions')) {
        const s = db.createObjectStore('transactions', { keyPath: 'id' });
        s.createIndex('created_at', 'created_at', { unique: false });
        s.createIndex('status', 'status', { unique: false });
        s.createIndex('sync_status', 'sync_status', { unique: false });
      }
      if (!db.objectStoreNames.contains('users')) {
        const s = db.createObjectStore('users', { keyPath: 'id' });
        s.createIndex('username', 'username', { unique: true });
      }
      if (!db.objectStoreNames.contains('audit_logs')) {
        const s = db.createObjectStore('audit_logs', { keyPath: 'id' });
        s.createIndex('created_at', 'created_at', { unique: false });
        s.createIndex('sync_status', 'sync_status', { unique: false });
      }
      if (!db.objectStoreNames.contains('meta')) {
        db.createObjectStore('meta', { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains('shifts')) {
        const s = db.createObjectStore('shifts', { keyPath: 'id' });
        s.createIndex('opened_at', 'opened_at', { unique: false });
        s.createIndex('status', 'status', { unique: false });
        s.createIndex('sync_status', 'sync_status', { unique: false });
      }
      if (!db.objectStoreNames.contains('expenses')) {
        const s = db.createObjectStore('expenses', { keyPath: 'id' });
        s.createIndex('created_at', 'created_at', { unique: false });
        s.createIndex('shift_id', 'shift_id', { unique: false });
        s.createIndex('sync_status', 'sync_status', { unique: false });
      }
      if (!db.objectStoreNames.contains('ingredients')) {
        const s = db.createObjectStore('ingredients', { keyPath: 'id' });
        s.createIndex('name', 'name', { unique: false });
        s.createIndex('sync_status', 'sync_status', { unique: false });
      }
      if (!db.objectStoreNames.contains('stock_logs')) {
        const s = db.createObjectStore('stock_logs', { keyPath: 'id' });
        s.createIndex('timestamp', 'timestamp', { unique: false });
        s.createIndex('ingredientId', 'ingredientId', { unique: false });
        s.createIndex('type', 'type', { unique: false });
        s.createIndex('sync_status', 'sync_status', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function reqPromise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Transaksi database gagal.'));
    tx.onabort = () => reject(tx.error || new Error('Transaksi database dibatalkan.'));
  });
}

function makeAuditEntry({ action, actor, targetId = null, detail = '' }) {
  return {
    id: uuid(),
    action,
    actor_id: actor?.id || 'system',
    actor_name: actor?.name || 'Sistem',
    actor_role: actor?.role || 'system',
    target_id: targetId,
    detail,
    created_at: nowISO(),
    sync_status: 'pending',
  };
}

export const INITIAL_INGREDIENTS = [
  { key: 'beras', name: 'Beras', category: 'Beras & Karbo', unit: 'g', unitCost: 15, stock: 0, minStock: 0 },
  { key: 'telur', name: 'Telur', category: 'Protein', unit: 'pcs', unitCost: 1531, stock: 0, minStock: 0 },
  { key: 'dada_slice', name: 'Dada Slice', category: 'Protein', unit: 'g', unitCost: 55, stock: 0, minStock: 0 },
  { key: 'selada_hijau', name: 'Selada Hijau', category: 'Sayur & Topping', unit: 'g', unitCost: 25, stock: 0, minStock: 0 },
  { key: 'timun', name: 'Timun', category: 'Sayur & Topping', unit: 'g', unitCost: 20, stock: 0, minStock: 0 },
  { key: 'tepung_roti_kuning', name: 'Tepung Roti Kuning', category: 'Beras & Karbo', unit: 'g', unitCost: 18, stock: 0, minStock: 0 },
  { key: 'sambal_matah', name: 'Sambal Matah', category: 'Saus & Bumbu', unit: 'g', unitCost: 51, stock: 0, minStock: 0 },
  { key: 'saus_teriyaki', name: 'Saus Teriyaki', category: 'Saus & Bumbu', unit: 'ml', unitCost: 37, stock: 0, minStock: 0 },
  { key: 'adonan_tepung', name: 'Adonan Tepung', category: 'Beras & Karbo', unit: 'g', unitCost: 21, stock: 0, minStock: 0 },
  { key: 'saus_salted_egg', name: 'Saus Salted Egg', category: 'Saus & Bumbu', unit: 'ml', unitCost: 61, stock: 0, minStock: 0 },
];

export const INITIAL_PRODUCTS = [
  {
    sku: 'RBL-001',
    name: 'Telur Sambal Matah',
    category: 'Rice Bowl',
    price: 0,
    trackStock: false,
    available: true,
    recipeKeys: [
      { key: 'beras', qty: 50 },
      { key: 'telur', qty: 1 },
      { key: 'sambal_matah', qty: 40 },
      { key: 'selada_hijau', qty: 10 },
      { key: 'timun', qty: 30 },
      { key: 'adonan_tepung', qty: 50 },
    ],
  },
  {
    sku: 'RBL-002',
    name: 'Karage Sambal Matah',
    category: 'Rice Bowl',
    price: 0,
    trackStock: false,
    available: true,
    recipeKeys: [
      { key: 'beras', qty: 50 },
      { key: 'dada_slice', qty: 70 },
      { key: 'sambal_matah', qty: 40 },
      { key: 'selada_hijau', qty: 10 },
      { key: 'timun', qty: 30 },
      { key: 'adonan_tepung', qty: 50 },
    ],
  },
  {
    sku: 'RBL-003',
    name: 'Chicken Katsu Sambal Matah',
    category: 'Rice Bowl',
    price: 0,
    trackStock: false,
    available: true,
    recipeKeys: [
      { key: 'beras', qty: 50 },
      { key: 'dada_slice', qty: 70 },
      { key: 'sambal_matah', qty: 40 },
      { key: 'selada_hijau', qty: 10 },
      { key: 'timun', qty: 30 },
      { key: 'adonan_tepung', qty: 30 },
    ],
  },
  {
    sku: 'RBL-004',
    name: 'Chicken Katsu Teriyaki',
    category: 'Rice Bowl',
    price: 0,
    trackStock: false,
    available: true,
    recipeKeys: [
      { key: 'beras', qty: 50 },
      { key: 'dada_slice', qty: 70 },
      { key: 'saus_teriyaki', qty: 80 },
      { key: 'selada_hijau', qty: 10 },
      { key: 'timun', qty: 30 },
      { key: 'tepung_roti_kuning', qty: 30 },
    ],
  },
  {
    sku: 'RBL-005',
    name: 'Chicken Salted Egg',
    category: 'Rice Bowl',
    price: 0,
    trackStock: false,
    available: true,
    recipeKeys: [
      { key: 'beras', qty: 50 },
      { key: 'dada_slice', qty: 70 },
      { key: 'saus_salted_egg', qty: 50 },
      { key: 'selada_hijau', qty: 10 },
      { key: 'timun', qty: 30 },
      { key: 'tepung_roti_kuning', qty: 30 },
    ],
  },
  {
    sku: 'TOP-001',
    name: 'Ekstra Telur',
    category: 'Topping',
    price: 4000,
    trackStock: false,
    available: true,
    recipeKeys: [{ key: 'telur', qty: 1 }],
  },
];

function buildUmamiSeedRecords(ts, existingIngredients = []) {
  const existingByName = new Map();
  for (const ing of existingIngredients) {
    if (ing && ing.active !== false && ing.name) {
      existingByName.set(String(ing.name).trim().toLowerCase(), normalizeIngredient(ing));
    }
  }

  const keyToIng = new Map();
  const ingredientsToPut = [];

  for (const spec of INITIAL_INGREDIENTS) {
    const match = existingByName.get(spec.name.trim().toLowerCase());
    if (match) {
      keyToIng.set(spec.key, match);
      continue;
    }
    const ing = normalizeIngredient({
      id: uuid(),
      name: spec.name,
      category: spec.category,
      unit: spec.unit,
      unitCost: spec.unitCost,
      stock: spec.stock,
      minStock: spec.minStock,
      active: true,
      created_at: ts,
      updated_at: ts,
      sync_status: 'pending',
    });
    keyToIng.set(spec.key, ing);
    ingredientsToPut.push(ing);
  }

  const productsToPut = INITIAL_PRODUCTS.map(({ recipeKeys, ...p }) => {
    const recipe = normalizeRecipe(
      recipeKeys.map((rk) => ({
        ingredientId: keyToIng.get(rk.key).id,
        qty: rk.qty,
      }))
    );
    const buyPrice = Math.round(
      recipeKeys.reduce((sum, rk) => sum + rk.qty * (keyToIng.get(rk.key).unitCost || 0), 0)
    );
    return {
      id: uuid(),
      ...p,
      buyPrice,
      stock: 0,
      recipe,
      img: '',
      active: true,
      created_at: ts,
      updated_at: ts,
      sync_status: 'pending',
    };
  });

  return { ingredientsToPut, productsToPut };
}

export async function initDB() {
  const db = await openDB();
  const tx = db.transaction('meta', 'readonly');
  const metaStore = tx.objectStore('meta');
  const seeded = await reqPromise(metaStore.get('seeded'));
  const umamiSeeded = await reqPromise(metaStore.get('umami_menu_seed_v1'));

  if (seeded?.value) {
    if (umamiSeeded?.value) return;

    const ts = nowISO();
    const mtx = db.transaction(['ingredients', 'products', 'meta', 'audit_logs'], 'readwrite');
    const ingStore = mtx.objectStore('ingredients');
    const prodStore = mtx.objectStore('products');

    const [existingIngredients, existingProducts] = await Promise.all([
      reqPromise(ingStore.getAll()),
      reqPromise(prodStore.getAll()),
    ]);

    for (const oldProd of existingProducts) {
      if (oldProd && oldProd.active !== false) {
        prodStore.put({
          ...oldProd,
          active: false,
          updated_at: ts,
          sync_status: 'pending',
        });
      }
    }

    const { ingredientsToPut, productsToPut } = buildUmamiSeedRecords(ts, existingIngredients);
    for (const ing of ingredientsToPut) ingStore.put(ing);
    for (const prod of productsToPut) prodStore.put(prod);

    mtx.objectStore('meta').put({ key: 'umami_menu_seed_v1', value: true });
    mtx.objectStore('audit_logs').put(
      makeAuditEntry({
        action: 'UMAMI_MENU_SEED',
        actor: null,
        detail: `Migrasi katalog UMAMI Rice Bowl: ${ingredientsToPut.length} bahan baku baru, ${productsToPut.length} menu aktif`,
      })
    );

    await txDone(mtx);
    return;
  }

  const adminPass = await hashPassword('123456');
  const kasirPass = await hashPassword('111111');
  const ts = nowISO();

  const wtx = db.transaction(['users', 'ingredients', 'products', 'meta', 'audit_logs'], 'readwrite');
  const userStore = wtx.objectStore('users');
  userStore.put({
    id: uuid(),
    username: 'admin',
    name: 'Pemilik Toko',
    role: 'admin',
    password_salt: adminPass.salt,
    password_hash: adminPass.hash,
    active: true,
    created_at: ts,
    updated_at: ts,
  });
  userStore.put({
    id: uuid(),
    username: 'kasir',
    name: 'Akbar Hidayat',
    role: 'kasir',
    password_salt: kasirPass.salt,
    password_hash: kasirPass.hash,
    active: true,
    created_at: ts,
    updated_at: ts,
  });

  const { ingredientsToPut, productsToPut } = buildUmamiSeedRecords(ts, []);
  const ingStore = wtx.objectStore('ingredients');
  const prodStore = wtx.objectStore('products');
  for (const ing of ingredientsToPut) ingStore.put(ing);
  for (const prod of productsToPut) prodStore.put(prod);

  wtx.objectStore('meta').put({ key: 'seeded', value: true });
  wtx.objectStore('meta').put({ key: 'umami_menu_seed_v1', value: true });
  wtx.objectStore('meta').put({
    key: 'store',
    value: {
      name: 'UMAMI Rice Bowl',
      address: 'Jl. Utama No. 1',
      phone: '0812-0000-0000',
      ppnActive: true,
      stockEnabled: false,
      logo: '',
    },
  });
  wtx.objectStore('audit_logs').put(
    makeAuditEntry({ action: 'INIT_APP', actor: null, detail: 'Inisialisasi database lokal UMAMI Rice Bowl' })
  );

  await txDone(wtx);
}

export async function getAll(storeName) {
  const db = await openDB();
  const tx = db.transaction(storeName, 'readonly');
  return reqPromise(tx.objectStore(storeName).getAll());
}

export async function getMeta(key, fallback = null) {
  const db = await openDB();
  const tx = db.transaction('meta', 'readonly');
  const row = await reqPromise(tx.objectStore('meta').get(key));
  return row ? row.value : fallback;
}

export async function setMeta(key, value) {
  const db = await openDB();
  const tx = db.transaction('meta', 'readwrite');
  tx.objectStore('meta').put({ key, value });
  await txDone(tx);
}

export async function logAudit({ action, actor, targetId = null, detail = '' }) {
  const db = await openDB();
  const tx = db.transaction('audit_logs', 'readwrite');
  const entry = makeAuditEntry({ action, actor, targetId, detail });
  tx.objectStore('audit_logs').put(entry);
  await txDone(tx);
  return entry;
}

export async function getActiveProducts() {
  const all = await getAll('products');
  return all.filter((p) => p.active !== false).sort((a, b) => a.name.localeCompare(b.name, 'id'));
}

export async function getTransactions() {
  const all = await getAll('transactions');
  return all.sort((a, b) => b.created_at.localeCompare(a.created_at));
}

export async function getAuditLogs(limit = 100) {
  const all = await getAll('audit_logs');
  return all.sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, limit);
}

// RBAC-enforced product create/update.
export async function saveProduct(data, actor) {
  if (!actor || actor.role !== 'admin') {
    throw new Error('Akses ditolak: hanya Admin yang dapat mengubah data produk.');
  }
  const name = String(data.name || '').trim();
  const sku = String(data.sku || '').trim().toUpperCase();
  const category = String(data.category || 'Lainnya').trim();
  const price = Math.round(Number(data.price));
  const buyPrice = Math.max(0, Math.round(Number(data.buyPrice) || 0));
  const trackStock = Boolean(data.trackStock);
  const stock = trackStock ? Math.floor(Number(data.stock)) : 0;

  if (!name) throw new Error('Nama produk wajib diisi.');
  if (!sku) throw new Error('Kode SKU wajib diisi.');
  if (!Number.isFinite(price) || price < 0) throw new Error('Harga jual tidak valid.');
  if (trackStock && (!Number.isFinite(stock) || stock < 0)) throw new Error('Stok tidak boleh negatif.');

  const db = await openDB();
  const tx = db.transaction(['products', 'audit_logs'], 'readwrite');
  const prodStore = tx.objectStore('products');
  const existing = data.id ? await reqPromise(prodStore.get(data.id)) : null;
  const ts = nowISO();

  const cleanRecipe = Array.isArray(data.recipe)
    ? normalizeRecipe(data.recipe)
    : normalizeRecipe(existing?.recipe);

  const record = {
    id: existing ? existing.id : uuid(),
    sku,
    name,
    category,
    price,
    buyPrice,
    stock,
    trackStock,
    recipe: cleanRecipe,
    available: data.available !== undefined ? Boolean(data.available) : (existing?.available !== false),
    img: typeof data.img === 'string' ? data.img : (existing?.img || ''),
    active: true,
    created_at: existing ? existing.created_at : ts,
    updated_at: ts,
    sync_status: 'pending',
  };

  prodStore.put(record);
  const action = existing ? 'PRODUCT_UPDATE' : 'PRODUCT_CREATE';
  const detail = existing
    ? `Ubah "${record.name}" (${record.sku}): harga ${existing.price}â†’${record.price}, stok ${existing.stock}â†’${record.stock}`
    : `Tambah "${record.name}" (${record.sku}): harga ${record.price}, stok ${record.stock}`;
  tx.objectStore('audit_logs').put(makeAuditEntry({ action, actor, targetId: record.id, detail }));

  await txDone(tx);
  return record;
}

// RBAC-enforced stock adjustment with mandatory reason.
export async function adjustStock(productId, delta, reason, actor) {
  if (!actor || actor.role !== 'admin') {
    throw new Error('Akses ditolak: hanya Admin yang dapat menyesuaikan stok.');
  }
  const cleanReason = String(reason || '').trim();
  if (!cleanReason) throw new Error('Alasan penyesuaian stok wajib diisi.');
  const diff = Math.trunc(Number(delta));
  if (!Number.isFinite(diff) || diff === 0) throw new Error('Jumlah penyesuaian tidak valid.');

  const db = await openDB();
  const tx = db.transaction(['products', 'audit_logs'], 'readwrite');
  const prodStore = tx.objectStore('products');
  const prod = await reqPromise(prodStore.get(productId));
  if (!prod || prod.active === false) throw new Error('Produk tidak ditemukan.');

  const nextStock = prod.stock + diff;
  if (nextStock < 0) throw new Error(`Stok akhir tidak boleh negatif (saat ini ${prod.stock}).`);

  prod.stock = nextStock;
  prod.updated_at = nowISO();
  prod.sync_status = 'pending';
  prodStore.put(prod);

  tx.objectStore('audit_logs').put(
    makeAuditEntry({
      action: 'STOCK_ADJUST',
      actor,
      targetId: prod.id,
      detail: `${prod.name} (${prod.sku}): ${diff > 0 ? '+' : ''}${diff} â†’ stok ${nextStock}. Alasan: ${cleanReason}`,
    })
  );

  await txDone(tx);
  return prod;
}

// Soft-delete product so historical receipts stay consistent.
export async function deleteProduct(productId, actor) {
  if (!actor || actor.role !== 'admin') {
    throw new Error('Akses ditolak: hanya Admin yang dapat menghapus produk.');
  }
  const db = await openDB();
  const tx = db.transaction(['products', 'audit_logs'], 'readwrite');
  const prodStore = tx.objectStore('products');
  const prod = await reqPromise(prodStore.get(productId));
  if (!prod) throw new Error('Produk tidak ditemukan.');

  prod.active = false;
  prod.updated_at = nowISO();
  prod.sync_status = 'pending';
  prodStore.put(prod);

  tx.objectStore('audit_logs').put(
    makeAuditEntry({
      action: 'PRODUCT_DELETE',
      actor,
      targetId: prod.id,
      detail: `Nonaktifkan produk "${prod.name}" (${prod.sku})`,
    })
  );

  await txDone(tx);
}

// 1-click Tersedia / Habis toggle (useful in resto mode when kitchen runs out of an item; logged to audit).
export async function toggleProductAvailable(productId, actor) {
  if (!actor) throw new Error('Sesi tidak valid.');
  const db = await openDB();
  const tx = db.transaction(['products', 'audit_logs'], 'readwrite');
  const prodStore = tx.objectStore('products');
  const prod = await reqPromise(prodStore.get(productId));
  if (!prod || prod.active === false) throw new Error('Menu tidak ditemukan.');

  prod.available = !(prod.available !== false);
  prod.updated_at = nowISO();
  prod.sync_status = 'pending';
  prodStore.put(prod);

  tx.objectStore('audit_logs').put(
    makeAuditEntry({
      action: 'PRODUCT_AVAILABILITY',
      actor,
      targetId: prod.id,
      detail: `Tandai "${prod.name}" (${prod.sku}) sebagai ${prod.available ? 'TERSEDIA' : 'HABIS'}`,
    })
  );
  await txDone(tx);
  return prod;
}

// === INGREDIENTS (BAHAN BAKU), BOM RECIPES & STOCK LOGS ===

async function trimStockLogsInTx(logStore) {
  const all = await reqPromise(logStore.getAll());
  if (all.length <= STOCK_LOG_MAX) return;
  all.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
  for (const stale of all.slice(STOCK_LOG_MAX)) {
    logStore.delete(stale.id);
  }
}

export async function getActiveIngredients() {
  const all = await getAll('ingredients');
  return all
    .filter((i) => i && i.active !== false)
    .map(normalizeIngredient)
    .sort((a, b) => a.name.localeCompare(b.name, 'id'));
}

export async function getStockLogs(limit = STOCK_LOG_MAX) {
  const all = await getAll('stock_logs');
  return all.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0)).slice(0, limit);
}

// Admin-only Master Bahan create/update (supports optional menuUsages sync).
export async function saveIngredient(data, actor) {
  if (!actor || actor.role !== 'admin') {
    throw new Error('Akses ditolak: hanya Admin yang dapat mengubah master bahan baku.');
  }
  const cleanName = String(data.name || '').trim();
  if (!cleanName) throw new Error('Nama bahan baku wajib diisi.');

  const db = await openDB();
  const hasUsageSync = Array.isArray(data.menuUsages);
  const stores = hasUsageSync ? ['ingredients', 'products', 'audit_logs'] : ['ingredients', 'audit_logs'];
  const tx = db.transaction(stores, 'readwrite');
  const ingStore = tx.objectStore('ingredients');
  const existing = data.id ? await reqPromise(ingStore.get(data.id)) : null;
  const ts = nowISO();

  const normalized = normalizeIngredient({
    ...data,
    id: existing ? existing.id : uuid(),
    name: cleanName,
    stock: existing ? existing.stock : data.stock,
    active: true,
    created_at: existing ? existing.created_at : ts,
    updated_at: ts,
    sync_status: 'pending',
  });

  ingStore.put(normalized);

  if (hasUsageSync) {
    const usageMap = new Map();
    for (const u of data.menuUsages) {
      const pid = String(u?.productId || '').trim();
      const qty = roundQty(u?.qty);
      if (pid && qty > 0) usageMap.set(pid, qty);
    }
    const prodStore = tx.objectStore('products');
    const allProducts = await reqPromise(prodStore.getAll());
    for (const p of allProducts) {
      if (p.active === false) continue;
      const prevRecipe = normalizeRecipe(p.recipe);
      const prevEntry = prevRecipe.find((r) => r.ingredientId === normalized.id);
      const nextQty = usageMap.get(p.id) || 0;
      const same = (!prevEntry && nextQty === 0) || (prevEntry && Math.abs(prevEntry.qty - nextQty) < 0.001);
      if (same) continue;
      const filtered = prevRecipe.filter((r) => r.ingredientId !== normalized.id);
      if (nextQty > 0) filtered.push({ ingredientId: normalized.id, qty: nextQty });
      p.recipe = filtered;
      p.updated_at = ts;
      p.sync_status = 'pending';
      prodStore.put(p);
    }
  }

  const action = existing ? 'INGREDIENT_UPDATE' : 'INGREDIENT_CREATE';
  const detail = existing
    ? `Ubah bahan "${normalized.name}" (${normalized.category}, ${normalized.unit}, min ${normalized.minStock})`
    : `Tambah bahan "${normalized.name}" (${normalized.stock} ${normalized.unit}, min ${normalized.minStock})`;
  tx.objectStore('audit_logs').put(makeAuditEntry({ action, actor, targetId: normalized.id, detail }));

  await txDone(tx);
  return normalized;
}

// Admin-only BOM Recipe update for a single product.
export async function saveProductRecipe(productId, recipe, actor) {
  if (!actor || actor.role !== 'admin') {
    throw new Error('Akses ditolak: hanya Admin yang dapat mengubah resep menu.');
  }
  const cleanRecipe = normalizeRecipe(recipe);
  const db = await openDB();
  const tx = db.transaction(['products', 'audit_logs'], 'readwrite');
  const prodStore = tx.objectStore('products');
  const prod = await reqPromise(prodStore.get(productId));
  if (!prod || prod.active === false) throw new Error('Menu tidak ditemukan.');

  prod.recipe = cleanRecipe;
  prod.updated_at = nowISO();
  prod.sync_status = 'pending';
  prodStore.put(prod);

  tx.objectStore('audit_logs').put(
    makeAuditEntry({
      action: 'RECIPE_UPDATE',
      actor,
      targetId: prod.id,
      detail: `Perbarui resep "${prod.name}" (${cleanRecipe.length} bahan baku)`,
    })
  );

  await txDone(tx);
  return prod;
}

// Kasir & Admin: Restok bahan baku (qty > 0) + log RESTOK.
export async function applyIngredientRestock(ingredientId, qty, note = '', actor) {
  if (!actor) throw new Error('Login diperlukan untuk mencatat restok.');
  const addQty = roundQty(qty);
  if (addQty <= 0) throw new Error('Jumlah restok harus lebih dari 0.');

  const db = await openDB();
  const tx = db.transaction(['ingredients', 'stock_logs', 'audit_logs'], 'readwrite');
  const ingStore = tx.objectStore('ingredients');
  const logStore = tx.objectStore('stock_logs');
  const raw = await reqPromise(ingStore.get(ingredientId));
  if (!raw || raw.active === false) throw new Error('Bahan baku tidak ditemukan.');

  const ing = normalizeIngredient(raw);
  const nextStock = roundQty(ing.stock + addQty);
  ing.stock = nextStock;
  ing.updated_at = nowISO();
  ing.sync_status = 'pending';
  ingStore.put(ing);

  const cleanNote = String(note || '').trim() || 'Restok bahan baku';
  logStore.put(
    makeStockLogEntry({
      ingredient: ing,
      type: 'RESTOK',
      delta: addQty,
      balanceAfter: nextStock,
      note: cleanNote,
      operator: actor.name,
    })
  );
  await trimStockLogsInTx(logStore);

  tx.objectStore('audit_logs').put(
    makeAuditEntry({
      action: 'INGREDIENT_RESTOK',
      actor,
      targetId: ing.id,
      detail: `Restok ${ing.name}: +${addQty} ${ing.unit} -> sisa ${nextStock} ${ing.unit}. ${cleanNote}`,
    })
  );

  await txDone(tx);
  return ing;
}

// Kasir & Admin: Waste (pengurangan) or Opname Fisik (set stok aktual) + log WASTE_OPNAME.
export async function applyIngredientWasteOrOpname(ingredientId, { mode = 'WASTE', value, reason = '', extraNote = '' }, actor) {
  if (!actor) throw new Error('Login diperlukan untuk mencatat waste/opname.');
  const val = roundQty(value);
  if (mode === 'WASTE' && val <= 0) throw new Error('Jumlah bahan terbuang harus lebih dari 0.');
  if (mode === 'OPNAME' && val < 0) throw new Error('Sisa stok fisik tidak boleh negatif.');

  const db = await openDB();
  const tx = db.transaction(['ingredients', 'stock_logs', 'audit_logs'], 'readwrite');
  const ingStore = tx.objectStore('ingredients');
  const logStore = tx.objectStore('stock_logs');
  const raw = await reqPromise(ingStore.get(ingredientId));
  if (!raw || raw.active === false) throw new Error('Bahan baku tidak ditemukan.');

  const ing = normalizeIngredient(raw);
  let nextStock = ing.stock;
  let delta = 0;

  if (mode === 'WASTE') {
    nextStock = Math.max(0, roundQty(ing.stock - val));
    delta = roundQty(nextStock - ing.stock);
    if (Math.abs(delta) < 0.001) {
      tx.abort();
      throw new Error('Stok bahan saat ini sudah 0.');
    }
  } else {
    nextStock = val;
    delta = roundQty(nextStock - ing.stock);
    if (Math.abs(delta) < 0.001) {
      tx.abort();
      throw new Error('Stok fisik sama dengan catatan sistem (tidak ada selisih).');
    }
  }

  ing.stock = nextStock;
  ing.updated_at = nowISO();
  ing.sync_status = 'pending';
  ingStore.put(ing);

  const noteParts = [mode === 'WASTE' ? 'Waste' : 'Opname', String(reason || '').trim(), String(extraNote || '').trim()].filter(Boolean);
  const combinedNote = noteParts.join(' • ');

  logStore.put(
    makeStockLogEntry({
      ingredient: ing,
      type: 'WASTE_OPNAME',
      delta,
      balanceAfter: nextStock,
      note: combinedNote,
      operator: actor.name,
    })
  );
  await trimStockLogsInTx(logStore);

  tx.objectStore('audit_logs').put(
    makeAuditEntry({
      action: 'INGREDIENT_WASTE_OPNAME',
      actor,
      targetId: ing.id,
      detail: `${ing.name}: ${delta > 0 ? '+' : ''}${delta} ${ing.unit} -> sisa ${nextStock} ${ing.unit}. ${combinedNote}`,
    })
  );

  await txDone(tx);
  return ing;
}

// Backward-compatible wrapper used by quick helpers
export async function adjustIngredientStock(ingredientId, delta, reason, actor) {
  const diff = roundQty(delta);
  if (diff > 0) return applyIngredientRestock(ingredientId, diff, reason, actor);
  return applyIngredientWasteOrOpname(ingredientId, { mode: 'WASTE', value: Math.abs(diff), reason }, actor);
}

// Admin-only Master Bahan delete WITH cascade cleanup across all products[].recipe (Blueprint §5).
export async function deleteIngredient(ingredientId, actor) {
  if (!actor || actor.role !== 'admin') {
    throw new Error('Akses ditolak: hanya Admin yang dapat menghapus bahan baku.');
  }
  const db = await openDB();
  const tx = db.transaction(['ingredients', 'products', 'audit_logs'], 'readwrite');
  const ingStore = tx.objectStore('ingredients');
  const prodStore = tx.objectStore('products');
  const ing = await reqPromise(ingStore.get(ingredientId));
  if (!ing) throw new Error('Bahan baku tidak ditemukan.');

  const ts = nowISO();
  ing.active = false;
  ing.updated_at = ts;
  ing.sync_status = 'pending';
  ingStore.put(ing);

  // Cascade cleanup: remove deleted ingredient from all product recipes so menus never break
  const allProducts = await reqPromise(prodStore.getAll());
  let cleanedMenus = 0;
  for (const p of allProducts) {
    const prev = normalizeRecipe(p.recipe);
    const next = prev.filter((r) => r.ingredientId !== ingredientId);
    if (next.length !== prev.length) {
      p.recipe = next;
      p.updated_at = ts;
      p.sync_status = 'pending';
      prodStore.put(p);
      cleanedMenus += 1;
    }
  }

  tx.objectStore('audit_logs').put(
    makeAuditEntry({
      action: 'INGREDIENT_DELETE',
      actor,
      targetId: ing.id,
      detail: `Hapus bahan baku "${ing.name}"${cleanedMenus ? ` (dibersihkan dari ${cleanedMenus} resep menu)` : ''}`,
    })
  );
  await txDone(tx);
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

// === USER MANAGEMENT & STORE SETTINGS (ADMIN) ===

export async function saveStoreSettings(settings, actor) {
  if (!actor || actor.role !== 'admin') throw new Error('Hanya Admin yang dapat mengubah pengaturan toko.');
  const clean = {
    name: 'UMAMI Rice Bowl',
    address: String(settings.address || '').trim(),
    phone: String(settings.phone || '').trim(),
    ppnActive: Boolean(settings.ppnActive),
    stockEnabled: Boolean(settings.stockEnabled),
    logo: '',
  };
  const db = await openDB();
  const tx = db.transaction(['meta', 'audit_logs'], 'readwrite');
  tx.objectStore('meta').put({ key: 'store', value: clean });
  tx.objectStore('audit_logs').put(
    makeAuditEntry({ action: 'STORE_SETTINGS', actor, detail: `Perbarui info toko "${clean.name}"` })
  );
  await txDone(tx);
  return clean;
}

export async function createUserAccount({ username, name, role, password }, actor) {
  if (!actor || actor.role !== 'admin') throw new Error('Hanya Admin yang dapat menambah akun.');
  const rawUname = String(username || '').trim().toLowerCase();
  const cleanName = String(name || '').trim();
  const cleanPassword = String(password ?? '');
  if (!/^[a-z0-9._-]{3,32}$/.test(rawUname)) {
    throw new Error('Username harus 3–32 karakter (huruf, angka, titik, garis bawah, atau strip).');
  }
  if (!cleanName) throw new Error('Nama pengguna wajib diisi.');
  if (cleanPassword.trim().length < 6 || cleanPassword.length > 128) {
    throw new Error('Password minimal 6 karakter.');
  }

  const hashed = await hashPassword(cleanPassword);
  const db = await openDB();
  const tx = db.transaction(['users', 'audit_logs'], 'readwrite');
  const uStore = tx.objectStore('users');
  const existing = await reqPromise(uStore.getAll());
  if (existing.some((u) => String(u.username || '').toLowerCase() === rawUname)) {
    tx.abort();
    throw new Error(`Username "${rawUname}" sudah digunakan.`);
  }

  const ts = nowISO();
  const record = {
    id: uuid(),
    username: rawUname,
    name: cleanName,
    role: role === 'admin' ? 'admin' : 'kasir',
    password_salt: hashed.salt,
    password_hash: hashed.hash,
    active: true,
    created_at: ts,
    updated_at: ts,
  };
  uStore.put(record);
  tx.objectStore('audit_logs').put(
    makeAuditEntry({ action: 'USER_CREATE', actor, targetId: record.id, detail: `Tambah akun ${record.name} (@${record.username}, ${record.role})` })
  );
  await txDone(tx);
  return record;
}

export async function updateUserPassword(userId, newPassword, actor) {
  if (!actor || actor.role !== 'admin') throw new Error('Hanya Admin yang dapat mengubah password.');
  const cleanPassword = String(newPassword ?? '');
  if (cleanPassword.trim().length < 6 || cleanPassword.length > 128) {
    throw new Error('Password baru minimal 6 karakter.');
  }

  const hashed = await hashPassword(cleanPassword);
  const db = await openDB();
  const tx = db.transaction(['users', 'audit_logs'], 'readwrite');
  const uStore = tx.objectStore('users');
  const user = await reqPromise(uStore.get(userId));
  if (!user) throw new Error('Akun tidak ditemukan.');

  user.password_salt = hashed.salt;
  user.password_hash = hashed.hash;
  delete user.pin_salt;
  delete user.pin_hash;
  user.updated_at = nowISO();
  uStore.put(user);

  tx.objectStore('audit_logs').put(
    makeAuditEntry({ action: 'PASSWORD_CHANGE', actor, targetId: user.id, detail: `Reset password untuk ${user.name} (@${user.username})` })
  );
  await txDone(tx);
}

export async function toggleUserActive(userId, actor) {
  if (!actor || actor.role !== 'admin') throw new Error('Hanya Admin yang dapat mengubah status akun.');
  if (actor.id === userId) throw new Error('Tidak dapat menonaktifkan akun sendiri.');

  const db = await openDB();
  const tx = db.transaction(['users', 'audit_logs'], 'readwrite');
  const uStore = tx.objectStore('users');
  const all = await reqPromise(uStore.getAll());
  const user = all.find((u) => u.id === userId);
  if (!user) throw new Error('Akun tidak ditemukan.');
  if (user.role === 'admin' && user.active) {
    const activeAdmins = all.filter((u) => u.role === 'admin' && u.active !== false);
    if (activeAdmins.length <= 1) throw new Error('Minimal harus ada 1 akun Admin aktif.');
  }

  user.active = !(user.active !== false);
  user.updated_at = nowISO();
  uStore.put(user);
  tx.objectStore('audit_logs').put(
    makeAuditEntry({
      action: 'USER_STATUS',
      actor,
      targetId: user.id,
      detail: `${user.active ? 'Aktifkan' : 'Nonaktifkan'} akun ${user.name} (@${user.username})`,
    })
  );
  await txDone(tx);
  return user;
}

// === LOCAL BACKUP & RESTORE (ADMIN) ===

const BACKUP_STORES = ['products', 'ingredients', 'stock_logs', 'transactions', 'shifts', 'expenses', 'users', 'audit_logs', 'meta'];

export async function exportBackup(actor) {
  if (!actor || actor.role !== 'admin') throw new Error('Hanya Admin yang dapat mengekspor backup.');
  const data = {};
  for (const name of BACKUP_STORES) data[name] = await getAll(name);
  await logAudit({ action: 'BACKUP_EXPORT', actor, detail: 'Ekspor backup database lokal (JSON)' });
  return {
    app: 'kasir-sumber-rezeki',
    schemaVersion: DB_VERSION,
    exportedAt: nowISO(),
    data,
  };
}

export async function importBackup(payload, actor) {
  if (!actor || actor.role !== 'admin') throw new Error('Hanya Admin yang dapat memulihkan backup.');
  if (!payload || payload.app !== 'kasir-sumber-rezeki' || !payload.data || !Array.isArray(payload.data.products)) {
    throw new Error('File backup tidak valid atau rusak.');
  }
  const hasAdmin = Array.isArray(payload.data.users) && payload.data.users.some((u) => u.role === 'admin' && u.active !== false);
  if (!hasAdmin) throw new Error('File backup ditolak: tidak memiliki akun Admin aktif.');

  const db = await openDB();
  const tx = db.transaction(BACKUP_STORES, 'readwrite');
  for (const name of BACKUP_STORES) {
    const rows = payload.data[name];
    if (!Array.isArray(rows)) continue;
    const store = tx.objectStore(name);
    store.clear();
    const cleanedRows =
      name === 'ingredients'
        ? rows.map(normalizeIngredient)
        : name === 'products'
          ? rows.map((p) => ({ ...p, recipe: normalizeRecipe(p.recipe) }))
          : name === 'stock_logs'
            ? rows.slice(0, STOCK_LOG_MAX)
            : rows;
    for (const row of cleanedRows) store.put(row);
  }
  tx.objectStore('audit_logs').put(
    makeAuditEntry({ action: 'BACKUP_RESTORE', actor, detail: `Restore database dari backup (${payload.exportedAt || '-'})` })
  );
  await txDone(tx);
}
