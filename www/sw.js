// Offline-first Service Worker for web browser / Vercel deployments (not registered inside native Capacitor APK).

const CACHE_NAME = 'umami-pos-shell-v3';

const PRECACHE_URLS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './favicon.svg',
  './assets/favicon-umami.png',
  './assets/login-hero.jpg',
  './assets/login-hero-poster.webp',
  './assets/umami-logo-dark.png',
  './assets/umami-logo-white.png',
  './assets/umami-mark-dark.png',
  './assets/umami-mark-light.png',
  './css/tokens.css',
  './css/base.css',
  './css/layout.css',
  './css/receipt.css',
  './css/pages/login.css',
  './css/pages/kasir.css',
  './css/pages/management.css',
  './css/pages/laporan.css',
  './css/pages/dashboard.css',
  './css/pages/inventory.css',
  './js/app.js',
  './js/auth.js',
  './js/backup-utils.js',
  './js/calc.js',
  './js/cart-store.js',
  './js/charts.js',
  './js/db.js',
  './js/db/admin.js',
  './js/db/catalog.js',
  './js/db/core.js',
  './js/db/sales.js',
  './js/db/seed.js',
  './js/inventory.js',
  './js/inventory-modals.js',
  './js/printer.js',
  './js/receipt.js',
  './js/report-export.js',
  './js/shift-ui.js',
  './js/sync.js',
  './js/types.js',
  './js/ui.js',
  './js/utils.js',
  './js/pages/bahan-baku.js',
  './js/pages/dashboard.js',
  './js/pages/kasir.js',
  './js/pages/laporan.js',
  './js/pages/pengaturan.js',
  './js/pages/pengeluaran.js',
  './js/pages/riwayat.js',
  './js/pages/stok.js',
  './vendor/fonts/plus-jakarta-sans-latin.woff2',
  './vendor/fonts/plus-jakarta-sans-latin-ext.woff2',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_URLS)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('./index.html', copy));
          }
          return res;
        })
        .catch(() => caches.match('./index.html'))
    );
    return;
  }

  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request).then((res) => {
        if (res && res.ok && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        }
        return res;
      });
    })
  );
});
