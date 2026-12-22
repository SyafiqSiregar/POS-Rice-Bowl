// Fase 3 Outbox Auto-Sync Batch & HMAC-SHA256 signing for Google Apps Script remote monitoring.

import { getAll, getMeta, logAudit, markRecordsSynced, setMeta } from './db.js';
import { nowISO, uuid } from './utils.js';

export const SYNC_STORES = [
  'products',
  'ingredients',
  'stock_logs',
  'transactions',
  'shifts',
  'expenses',
  'audit_logs',
];

function bytesToHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function signSyncPayload(payloadText, secret, timestamp) {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('Web Crypto API tidak tersedia untuk penandatanganan HMAC-SHA256.');
  }
  const enc = new TextEncoder();
  const key = await subtle.importKey(
    'raw',
    enc.encode(String(secret || '')),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const message = `${timestamp}.${payloadText}`;
  const sigBuf = await subtle.sign('HMAC', key, enc.encode(message));
  return bytesToHex(new Uint8Array(sigBuf));
}

export function buildSyncBatch(rowsByStore = {}) {
  const stores = {};
  let totalPending = 0;

  for (const storeName of SYNC_STORES) {
    const rows = Array.isArray(rowsByStore[storeName]) ? rowsByStore[storeName] : [];
    const pending = rows.filter((r) => r && r.sync_status !== 'synced');
    stores[storeName] = pending;
    totalPending += pending.length;
  }

  return {
    batchId: uuid(),
    exportedAt: nowISO(),
    totalPending,
    stores,
  };
}

export async function getSyncConfig() {
  const cfg = await getMeta('sync_config', {});
  return {
    url: String(cfg?.url || '').trim(),
    secret: String(cfg?.secret || ''),
    lastSyncAt: String(cfg?.lastSyncAt || ''),
  };
}

export async function saveSyncConfig({ url, secret }, actor) {
  const cleanUrl = String(url || '').trim();
  if (cleanUrl && !/^https:\/\/script\.google(usercontent)?\.com\//i.test(cleanUrl)) {
    throw new Error('URL Apps Script harus diawali https://script.google.com/ atau https://script.googleusercontent.com/.');
  }
  const prev = await getSyncConfig();
  const next = {
    url: cleanUrl,
    secret: String(secret ?? prev.secret ?? ''),
    lastSyncAt: prev.lastSyncAt || '',
  };
  await setMeta('sync_config', next);
  if (actor) {
    await logAudit({
      action: 'SYNC_CONFIG_UPDATE',
      actor,
      detail: cleanUrl ? 'Konfigurasi sinkronisasi Apps Script diperbarui' : 'URL sinkronisasi Apps Script dikosongkan',
    });
  }
  return next;
}

export async function getPendingSyncSummary() {
  const byStore = {};
  let total = 0;
  for (const name of SYNC_STORES) {
    const rows = await getAll(name);
    const count = rows.filter((r) => r && r.sync_status !== 'synced').length;
    byStore[name] = count;
    total += count;
  }
  return { total, byStore };
}

export async function syncNow(overrideConfig = null, actor = null) {
  const cfg = overrideConfig ? { ...overrideConfig } : await getSyncConfig();
  const url = String(cfg.url || '').trim();
  const secret = String(cfg.secret || '');
  if (!url) {
    throw new Error('URL Web App Apps Script belum diatur.');
  }
  if (!secret) {
    throw new Error('Secret Token HMAC belum diisi.');
  }

  const rowsByStore = {};
  for (const name of SYNC_STORES) {
    rowsByStore[name] = await getAll(name);
  }
  const batch = buildSyncBatch(rowsByStore);
  if (batch.totalPending === 0) {
    return { ok: true, syncedCount: 0, message: 'Semua data lokal sudah tersinkron.' };
  }

  const timestamp = String(Date.now());
  const payloadText = JSON.stringify(batch);
  const signature = await signSyncPayload(payloadText, secret, timestamp);

  // Use text/plain to avoid CORS preflight failures on Google Apps Script Web App redirects.
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({
      timestamp,
      signature,
      payload: batch,
    }),
  });

  if (!res.ok) {
    throw new Error(`Server sinkronisasi merespons HTTP ${res.status}.`);
  }

  let body;
  try {
    body = await res.json();
  } catch {
    throw new Error('Respons server sinkronisasi bukan JSON valid.');
  }
  if (!body?.ok) {
    throw new Error(body?.error || 'Sinkronisasi ditolak oleh server.');
  }

  const syncedByStore = {};
  let syncedCount = 0;
  for (const name of SYNC_STORES) {
    const ackIds = Array.isArray(body.syncedIds?.[name])
      ? body.syncedIds[name]
      : batch.stores[name].map((r) => r.id);
    if (ackIds.length) {
      syncedByStore[name] = ackIds;
      syncedCount += ackIds.length;
    }
  }

  await markRecordsSynced(syncedByStore);
  const saved = await getSyncConfig();
  const lastSyncAt = nowISO();
  await setMeta('sync_config', { ...saved, lastSyncAt });

  if (actor) {
    await logAudit({
      action: 'SYNC_BATCH',
      actor,
      detail: `Sinkronisasi cloud berhasil (${syncedCount} data)`,
    });
  }

  return { ok: true, syncedCount, lastSyncAt };
}
