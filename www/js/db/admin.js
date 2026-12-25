// Audit logs, store settings, user RBAC accounts, and JSON backup/restore.
import { hashPassword, nowISO, uuid } from '../utils.js';
import { normalizeIngredient, normalizeRecipe, STOCK_LOG_MAX } from '../inventory.js';
import { DB_VERSION, getAll, logAudit, makeAuditEntry, openDB, reqPromise, txDone } from './core.js';

export async function getAuditLogs(limit = 100) {
  const all = await getAll('audit_logs');
  return all.sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, limit);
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
    app: 'umami-rice-bowl-pos',
    schemaVersion: DB_VERSION,
    exportedAt: nowISO(),
    data,
  };
}

export async function importBackup(payload, actor) {
  if (!actor || actor.role !== 'admin') throw new Error('Hanya Admin yang dapat memulihkan backup.');
  const validApp = payload?.app === 'umami-rice-bowl-pos' || payload?.app === 'kasir-sumber-rezeki';
  if (!payload || !validApp || !payload.data || !Array.isArray(payload.data.products)) {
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

// Clear operational test/transaction data while preserving accounts, store settings, ingredients, and menu recipes.
export async function resetOperationalData(approver, actor) {
  if (!approver || approver.role !== 'admin') {
    throw new Error('Hanya Admin yang dapat membersihkan data operasional.');
  }
  const db = await openDB();
  const tx = db.transaction(
    ['transactions', 'shifts', 'expenses', 'stock_logs', 'ingredients', 'products', 'audit_logs'],
    'readwrite'
  );
  for (const name of ['transactions', 'shifts', 'expenses', 'stock_logs']) {
    tx.objectStore(name).clear();
  }
  const ts = nowISO();
  const ingStore = tx.objectStore('ingredients');
  const prodStore = tx.objectStore('products');
  const [ings, prods] = await Promise.all([reqPromise(ingStore.getAll()), reqPromise(prodStore.getAll())]);
  for (const ing of ings) {
    if (ing.active === false) continue;
    ingStore.put({ ...ing, stock: 0, updated_at: ts, sync_status: 'pending' });
  }
  for (const prod of prods) {
    if (prod.active === false) continue;
    prodStore.put({ ...prod, stock: 0, updated_at: ts, sync_status: 'pending' });
  }
  tx.objectStore('audit_logs').put(
    makeAuditEntry({
      action: 'RESET_OPERATIONAL_DATA',
      actor: actor || approver,
      detail: 'Bersihkan transaksi, shift, pengeluaran, mutasi stok, dan reset stok ke 0',
    })
  );
  await txDone(tx);
}
