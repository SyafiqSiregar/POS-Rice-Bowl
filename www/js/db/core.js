// IndexedDB connection, promise helpers, audit entry builder, and shared meta/log primitives.
import { nowISO, uuid } from '../utils.js';
import { STOCK_LOG_MAX } from '../inventory.js';

export const DB_NAME = 'kasir_sumber_rezeki_v1';
export const DB_VERSION = 4;

let dbPromise = null;

export function openDB() {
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

export function reqPromise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Transaksi database gagal.'));
    tx.onabort = () => reject(tx.error || new Error('Transaksi database dibatalkan.'));
  });
}

export function makeAuditEntry({ action, actor, targetId = null, detail = '' }) {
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

export async function trimStockLogsInTx(logStore) {
  const all = await reqPromise(logStore.getAll());
  if (all.length <= STOCK_LOG_MAX) return;
  all.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
  for (const stale of all.slice(STOCK_LOG_MAX)) {
    logStore.delete(stale.id);
  }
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

export async function markRecordsSynced(idsByStore = {}) {
  const entries = Object.entries(idsByStore).filter(([, ids]) => Array.isArray(ids) && ids.length > 0);
  if (!entries.length) return;
  const db = await openDB();
  const storeNames = entries.map(([name]) => name);
  const tx = db.transaction(storeNames, 'readwrite');
  for (const [storeName, ids] of entries) {
    const store = tx.objectStore(storeName);
    for (const id of ids) {
      const rec = await reqPromise(store.get(id));
      if (rec && rec.sync_status !== 'synced') {
        rec.sync_status = 'synced';
        store.put(rec);
      }
    }
  }
  await txDone(tx);
}
