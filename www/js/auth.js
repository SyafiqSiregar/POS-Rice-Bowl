// Session management, PBKDF2 password auth, RBAC guards, lockout throttling, and idle auto-lock.

import { getAll, logAudit } from './db.js';
import { verifyPasswordHash } from './utils.js';

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MS = 30_000;
const IDLE_LOCK_MS = 10 * 60_000;

let currentUser = null;
let failedAttempts = 0;
let lockedUntil = 0;
let idleTimer = null;
let onLockCallback = null;

function getCredentialPair(user) {
  return {
    salt: user?.password_salt || user?.pin_salt || '',
    hash: user?.password_hash || user?.pin_hash || '',
  };
}

export function getUser() {
  return currentUser;
}

export function isAdmin() {
  return currentUser?.role === 'admin';
}

export function getLockoutRemainingSec() {
  const diff = lockedUntil - Date.now();
  return diff > 0 ? Math.ceil(diff / 1000) : 0;
}

export async function getActiveUsers() {
  const users = await getAll('users');
  return users.filter((u) => u.active !== false);
}

export async function loginWithPassword(username, password) {
  const rem = getLockoutRemainingSec();
  if (rem > 0) {
    throw new Error(`Terlalu banyak percobaan salah. Coba lagi dalam ${rem} detik.`);
  }

  const cleanUsername = String(username || '').trim().toLowerCase();
  const rawPassword = String(password ?? '');
  if (!cleanUsername || !rawPassword) {
    throw new Error('Username dan password wajib diisi.');
  }

  const users = await getActiveUsers();
  const user = users.find((u) => String(u.username || '').toLowerCase() === cleanUsername);
  const cred = getCredentialPair(user);
  const ok = user && cred.salt && cred.hash ? await verifyPasswordHash(rawPassword, cred.salt, cred.hash) : false;

  if (!ok) {
    failedAttempts += 1;
    await logAudit({
      action: 'LOGIN_FAILED',
      actor: user ? { id: user.id, name: user.name, role: user.role } : null,
      detail: `Login gagal untuk username "${cleanUsername}" (percobaan ke-${failedAttempts})`,
    });
    if (failedAttempts >= MAX_FAILED_ATTEMPTS) {
      lockedUntil = Date.now() + LOCKOUT_MS;
      failedAttempts = 0;
      await logAudit({
        action: 'LOGIN_LOCKED',
        actor: null,
        detail: `Login dikunci 30 detik karena gagal berulang (${cleanUsername})`,
      });
      throw new Error('Percobaan login salah 5x. Akses dikunci 30 detik.');
    }
    throw new Error('Username atau password salah.');
  }

  failedAttempts = 0;
  lockedUntil = 0;
  currentUser = { id: user.id, username: user.username, name: user.name, role: user.role };
  await logAudit({
    action: 'LOGIN_SUCCESS',
    actor: currentUser,
    detail: `Login berhasil sebagai ${currentUser.role}`,
  });
  resetIdleTimer();
  return currentUser;
}

export async function verifyAdminPassword(password) {
  const rem = getLockoutRemainingSec();
  if (rem > 0) {
    throw new Error(`Verifikasi Admin terkunci ${rem} detik.`);
  }
  const rawPassword = String(password ?? '');
  const admins = (await getActiveUsers()).filter((u) => u.role === 'admin');
  for (const admin of admins) {
    const cred = getCredentialPair(admin);
    if (cred.salt && cred.hash && (await verifyPasswordHash(rawPassword, cred.salt, cred.hash))) {
      failedAttempts = 0;
      return { id: admin.id, username: admin.username, name: admin.name, role: admin.role };
    }
  }
  failedAttempts += 1;
  await logAudit({
    action: 'ADMIN_AUTH_FAILED',
    actor: currentUser,
    detail: `Gagal verifikasi Password Admin (percobaan ke-${failedAttempts})`,
  });
  if (failedAttempts >= MAX_FAILED_ATTEMPTS) {
    lockedUntil = Date.now() + LOCKOUT_MS;
    failedAttempts = 0;
    throw new Error('Password Admin salah 5x. Dikunci 30 detik.');
  }
  return null;
}

export async function logout(reason = 'manual') {
  const prev = currentUser;
  currentUser = null;
  clearTimeout(idleTimer);
  if (prev) {
    await logAudit({
      action: 'LOGOUT',
      actor: prev,
      detail: reason === 'idle' ? 'Auto-lock karena tidak aktif' : 'Keluar manual',
    });
  }
  if (onLockCallback) onLockCallback(reason);
}

function resetIdleTimer() {
  clearTimeout(idleTimer);
  if (!currentUser) return;
  idleTimer = setTimeout(() => {
    logout('idle');
  }, IDLE_LOCK_MS);
}

export function initIdleMonitor(onLock) {
  onLockCallback = onLock;
  const bump = () => {
    if (currentUser) resetIdleTimer();
  };
  for (const evt of ['pointerdown', 'keydown', 'touchstart']) {
    window.addEventListener(evt, bump, { passive: true });
  }
}
