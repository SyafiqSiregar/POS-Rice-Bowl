// Shared local JSON backup download helper & last-backup timestamp tracker.

import { exportBackup } from './db.js';
import { nowISO } from './utils.js';

const LAST_BACKUP_KEY = 'umami_last_backup_at';

export function getLastBackupAt() {
  try {
    return globalThis.localStorage?.getItem(LAST_BACKUP_KEY) || '';
  } catch {
    return '';
  }
}

export async function downloadBackupJson(actor) {
  const payload = await exportBackup(actor);
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const fileName = `backup-umami-pos-${stamp}.json`;
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);

  const ts = nowISO();
  try {
    globalThis.localStorage?.setItem(LAST_BACKUP_KEY, ts);
  } catch {
    // Ignore storage restriction
  }
  return { payload, fileName, exportedAt: ts };
}
