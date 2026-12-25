// UMAMI Rice Bowl default seed data and first-boot / catalog migration initialization.
import { hashPassword, nowISO, uuid } from '../utils.js';
import { normalizeIngredient, normalizeRecipe } from '../inventory.js';
import { makeAuditEntry, openDB, reqPromise, txDone } from './core.js';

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
  { key: 'bubuk_teh', name: 'Bubuk Teh', category: 'Minuman & Susu', unit: 'g', unitCost: 133, stock: 0, minStock: 0 },
  { key: 'gula_pasir', name: 'Gula Pasir', category: 'Minuman & Susu', unit: 'g', unitCost: 20, stock: 0, minStock: 0 },
  { key: 'es_batu', name: 'Es Batu', category: 'Minuman & Susu', unit: 'g', unitCost: 3, stock: 0, minStock: 0 },
  { key: 'air_mateng', name: 'Air Mateng', category: 'Minuman & Susu', unit: 'ml', unitCost: 1, stock: 0, minStock: 0 },
  { key: 'bubuk_lemontea', name: 'Bubuk Lemontea', category: 'Minuman & Susu', unit: 'pcs', unitCost: 2200, stock: 0, minStock: 0 },
  { key: 'aqua', name: 'Aqua', category: 'Minuman & Susu', unit: 'pcs', unitCost: 2700, stock: 0, minStock: 0 },
  { key: 'gelas_plastik', name: 'Gelas Plastik', category: 'Kemasan', unit: 'pcs', unitCost: 500, stock: 0, minStock: 0 },
  { key: 'tutup_gelas', name: 'Tutup Gelas', category: 'Kemasan', unit: 'pcs', unitCost: 200, stock: 0, minStock: 0 },
  { key: 'sedotan', name: 'Sedotan', category: 'Kemasan', unit: 'pcs', unitCost: 150, stock: 0, minStock: 0 },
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
  {
    sku: 'MNM-001',
    name: 'Es Teh',
    category: 'Minuman',
    price: 0,
    trackStock: false,
    available: true,
    recipeKeys: [
      { key: 'bubuk_teh', qty: 3 },
      { key: 'gula_pasir', qty: 20 },
      { key: 'es_batu', qty: 100 },
      { key: 'air_mateng', qty: 150 },
      { key: 'gelas_plastik', qty: 1 },
      { key: 'tutup_gelas', qty: 1 },
      { key: 'sedotan', qty: 1 },
    ],
  },
  {
    sku: 'MNM-002',
    name: 'Es Lemontea',
    category: 'Minuman',
    price: 0,
    trackStock: false,
    available: true,
    recipeKeys: [
      { key: 'bubuk_lemontea', qty: 1 },
      { key: 'gula_pasir', qty: 10 },
      { key: 'air_mateng', qty: 150 },
      { key: 'es_batu', qty: 100 },
      { key: 'gelas_plastik', qty: 1 },
      { key: 'tutup_gelas', qty: 1 },
      { key: 'sedotan', qty: 1 },
    ],
  },
  {
    sku: 'MNM-003',
    name: 'Mineral',
    category: 'Minuman',
    price: 0,
    trackStock: false,
    available: true,
    recipeKeys: [{ key: 'aqua', qty: 1 }],
  },
];

function buildUmamiSeedRecords(ts, existingIngredients = [], existingProducts = [], productSkus = null) {
  const existingByName = new Map();
  for (const ing of existingIngredients) {
    if (ing && ing.active !== false && ing.name) {
      existingByName.set(String(ing.name).trim().toLowerCase(), normalizeIngredient(ing));
    }
  }

  const existingProdSkus = new Set();
  const existingProdNames = new Set();
  for (const p of existingProducts) {
    if (p && p.active !== false) {
      if (p.sku) existingProdSkus.add(String(p.sku).trim().toUpperCase());
      if (p.name) existingProdNames.add(String(p.name).trim().toLowerCase());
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

  const productsToPut = INITIAL_PRODUCTS
    .filter((p) => {
      if (productSkus && !productSkus.includes(p.sku)) return false;
      if (existingProdSkus.has(p.sku.toUpperCase())) return false;
      if (existingProdNames.has(p.name.trim().toLowerCase())) return false;
      return true;
    })
    .map(({ recipeKeys, ...p }) => {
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
  const drinkSeeded = await reqPromise(metaStore.get('umami_drink_seed_v1'));

  if (seeded?.value) {
    if (umamiSeeded?.value && drinkSeeded?.value) return;

    const ts = nowISO();
    const mtx = db.transaction(['ingredients', 'products', 'meta', 'audit_logs'], 'readwrite');
    const ingStore = mtx.objectStore('ingredients');
    const prodStore = mtx.objectStore('products');

    const [existingIngredients, existingProducts] = await Promise.all([
      reqPromise(ingStore.getAll()),
      reqPromise(prodStore.getAll()),
    ]);

    if (!umamiSeeded?.value) {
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

      const { ingredientsToPut, productsToPut } = buildUmamiSeedRecords(ts, existingIngredients, []);
      for (const ing of ingredientsToPut) ingStore.put(ing);
      for (const prod of productsToPut) prodStore.put(prod);

      mtx.objectStore('meta').put({ key: 'umami_menu_seed_v1', value: true });
      mtx.objectStore('meta').put({ key: 'umami_drink_seed_v1', value: true });
      mtx.objectStore('audit_logs').put(
        makeAuditEntry({
          action: 'UMAMI_MENU_SEED',
          actor: null,
          detail: `Migrasi katalog UMAMI Rice Bowl: ${ingredientsToPut.length} bahan baku baru, ${productsToPut.length} menu aktif`,
        })
      );
    } else {
      const { ingredientsToPut, productsToPut } = buildUmamiSeedRecords(
        ts,
        existingIngredients,
        existingProducts,
        ['MNM-001', 'MNM-002', 'MNM-003']
      );
      for (const ing of ingredientsToPut) ingStore.put(ing);
      for (const prod of productsToPut) prodStore.put(prod);

      mtx.objectStore('meta').put({ key: 'umami_drink_seed_v1', value: true });
      mtx.objectStore('audit_logs').put(
        makeAuditEntry({
          action: 'UMAMI_DRINK_SEED',
          actor: null,
          detail: `Tambah menu minuman: ${ingredientsToPut.length} bahan baku baru, ${productsToPut.length} menu minuman`,
        })
      );
    }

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
  wtx.objectStore('meta').put({ key: 'umami_drink_seed_v1', value: true });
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
