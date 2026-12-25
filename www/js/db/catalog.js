// Products, raw ingredients (Bahan Baku), BOM recipes, and stock mutation repositories.
import { nowISO, uuid } from '../utils.js';
import { calculateRecipeCost, normalizeIngredient, normalizeRecipe, roundQty, STOCK_LOG_MAX, makeStockLogEntry } from '../inventory.js';
import { getAll, makeAuditEntry, openDB, reqPromise, trimStockLogsInTx, txDone } from './core.js';

export async function getActiveProducts() {
  const all = await getAll('products');
  return all.filter((p) => p.active !== false).sort((a, b) => a.name.localeCompare(b.name, 'id'));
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
  const tx = db.transaction(['ingredients', 'products', 'audit_logs'], 'readwrite');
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

  const unitCostChanged = existing && existing.unitCost !== normalized.unitCost;
  if (hasUsageSync || unitCostChanged) {
    const usageMap = new Map();
    if (hasUsageSync) {
      for (const u of data.menuUsages) {
        const pid = String(u?.productId || '').trim();
        const qty = roundQty(u?.qty);
        if (pid && qty > 0) usageMap.set(pid, qty);
      }
    }
    const [allIngredients, allProducts] = await Promise.all([
      reqPromise(ingStore.getAll()),
      reqPromise(tx.objectStore('products').getAll()),
    ]);
    const latestIngredients = allIngredients.map((i) => (i.id === normalized.id ? normalized : i));
    const prodStore = tx.objectStore('products');

    for (const p of allProducts) {
      if (p.active === false) continue;
      let nextRecipe = normalizeRecipe(p.recipe);
      let recipeChanged = false;

      if (hasUsageSync) {
        const prevEntry = nextRecipe.find((r) => r.ingredientId === normalized.id);
        const nextQty = usageMap.get(p.id) || 0;
        const same = (!prevEntry && nextQty === 0) || (prevEntry && Math.abs(prevEntry.qty - nextQty) < 0.001);
        if (!same) {
          nextRecipe = nextRecipe.filter((r) => r.ingredientId !== normalized.id);
          if (nextQty > 0) nextRecipe.push({ ingredientId: normalized.id, qty: nextQty });
          recipeChanged = true;
        }
      }

      const usesIngredient = nextRecipe.some((r) => r.ingredientId === normalized.id);
      if (!recipeChanged && !usesIngredient) continue;

      const nextBuyPrice = nextRecipe.length ? calculateRecipeCost(nextRecipe, latestIngredients) : p.buyPrice;
      if (!recipeChanged && nextBuyPrice === p.buyPrice) continue;

      p.recipe = nextRecipe;
      p.buyPrice = nextBuyPrice;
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
