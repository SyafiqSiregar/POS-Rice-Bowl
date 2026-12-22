// App entry point: DB init, username & password login screen, responsive navigation, theme toggle, clock, Capacitor back-button handler.

import { getActiveIngredients, getActiveProducts, getMeta, getOpenShift, initDB } from './db.js';
import { getStockHealthSummary } from './inventory.js';
import { getUser, initIdleMonitor, isAdmin, loginWithPassword, logout } from './auth.js';
import { clearCartState } from './cart-store.js';
import { clear, el, formatClockWIB, formatLongDateID } from './utils.js';
import { createPasswordField, openModal, svgIcon, toast } from './ui.js';
import { mountDashboard } from './pages/dashboard.js';
import { mountKasir } from './pages/kasir.js';
import { mountStok } from './pages/stok.js';
import { mountBahanBaku } from './pages/bahan-baku.js';
import { mountRiwayat } from './pages/riwayat.js';
import { mountPengeluaran } from './pages/pengeluaran.js';
import { mountLaporan } from './pages/laporan.js';
import { mountPengaturan } from './pages/pengaturan.js';

const BRAND_NAME = 'UMAMI Rice Bowl';
const BRAND_MARK = './assets/umami-mark-dark.png';
let storeTitle = BRAND_NAME;
let storeStockEnabled = false;

function buildBrandMark(extraClass = '') {
  return el(
    'div',
    { class: `brand-icon has-logo ${extraClass}`.trim() },
    el('img', { src: BRAND_MARK, alt: BRAND_NAME, class: 'brand-logo-img' })
  );
}

function getPageMeta(id) {
  const map = {
    dashboard: { title: 'Dashboard Operasional', sub: 'Pantau performa kasir, omzet, dan laba bersih harian' },
    kasir: { title: 'Kasir (POS)', sub: storeTitle },
    stok: { title: storeStockEnabled ? 'Barang & Stok' : 'Kelola Menu', sub: storeStockEnabled ? 'Kelola katalog, resep, dan jumlah stok' : 'Kelola daftar menu, resep bahan baku, dan ketersediaan' },
    bahan: { title: 'Bahan Baku', sub: 'Kelola stok bahan mentah, batas minimum, dan restok' },
    riwayat: { title: isAdmin() ? 'Riwayat & Audit' : 'Riwayat Transaksi', sub: 'Daftar transaksi dan keamanan' },
    pengeluaran: { title: 'Biaya Operasional', sub: 'Catat pengeluaran kas laci dan non-tunai' },
    laporan: { title: 'Laporan Omzet', sub: 'Omzet, laba bersih, dan selisih shift' },
    pengaturan: { title: 'Pengaturan & Backup', sub: 'Printer thermal, toko, akun, dan backup' },
  };
  return map[id] || map.dashboard;
}

let currentPage = 'dashboard';
let activeController = null;
let sidebarCollapsed = false;
let clockInterval = null;
let navStockAlert = { alertCount: 0, outCount: 0 };

async function updateNavStockBadge() {
  try {
    const [ings, prods] = await Promise.all([getActiveIngredients(), getActiveProducts()]);
    const summary = getStockHealthSummary(ings, prods);
    navStockAlert = { alertCount: summary.alertCount, outCount: summary.out };
    const badge = document.getElementById('nav-stock-alert-badge');
    if (badge) {
      badge.hidden = navStockAlert.alertCount <= 0;
      badge.textContent = String(navStockAlert.alertCount);
      badge.classList.toggle('has-out', navStockAlert.outCount > 0);
    }
  } catch {
    // Ignore transient badge refresh errors before DB ready
  }
}

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem('pos_theme', theme);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'dark' ? '#0D0F13' : '#231A16');
}

function toggleTheme() {
  const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
  applyTheme(next);
  if (getUser()) renderChrome();
  else renderLogin();
}

function getInitials(name) {
  return String(name || 'U')
    .split(/\s+/)
    .slice(0, 2)
    .map((s) => s[0]?.toUpperCase() || '')
    .join('');
}

function buildAccentUnderlineSvg() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 180 14');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'login-hero-underline');
  svg.setAttribute('preserveAspectRatio', 'none');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', 'M3 10.5C46 3.2 128 2.4 177 8.5');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '3.2');
  path.setAttribute('stroke-linecap', 'round');
  svg.appendChild(path);
  return svg;
}

async function renderLogin(notice = '') {
  const loginEl = document.getElementById('loginScreen');
  const shellEl = document.getElementById('appShell');
  shellEl.hidden = true;
  loginEl.hidden = false;

  const openShift = await getOpenShift();
  let submitting = false;
  let showResetHelp = false;
  const dark = document.documentElement.getAttribute('data-theme') === 'dark';

  const errText = el('span', null, notice);
  const errEl = el(
    'div',
    { class: 'login-error', role: 'alert', hidden: !notice },
    svgIcon('alert', 'icon-sm'),
    errText
  );

  const usernameInput = el('input', {
    id: 'loginUsername',
    type: 'text',
    autocomplete: 'username',
    autocapitalize: 'none',
    spellcheck: 'false',
    class: 'input login-input',
    placeholder: 'Username (contoh: kasir)',
    required: true,
  });

  const { wrap: passwordWrap, input: passwordInput } = createPasswordField({
    id: 'loginPassword',
    placeholder: 'Password',
    autocomplete: 'current-password',
  });
  passwordInput.classList.add('login-input');
  passwordInput.required = true;

  const resetHelpBox = el(
    'div',
    { class: 'login-help-box', role: 'status', hidden: true },
    'Reset password dilakukan secara offline oleh Admin melalui menu ',
    el('strong', null, 'Pengaturan → Akun Petugas'),
    '.'
  );

  const forgotBtn = el(
    'button',
    {
      type: 'button',
      class: 'login-forgot-btn',
      'aria-expanded': 'false',
      onClick: () => {
        showResetHelp = !showResetHelp;
        resetHelpBox.hidden = !showResetHelp;
        forgotBtn.setAttribute('aria-expanded', String(showResetHelp));
      },
    },
    'Lupa password?'
  );

  const submitBtn = el(
    'button',
    { type: 'submit', class: 'btn btn-primary login-submit-btn' },
    'Masuk'
  );

  const loginForm = el(
    'form',
    { class: 'login-form', novalidate: true },
    el(
      'div',
      { class: 'field login-field' },
      el('label', { for: 'loginUsername', class: 'login-field-label' }, 'Username'),
      usernameInput
    ),
    el(
      'div',
      { class: 'field login-field' },
      el('label', { for: 'loginPassword', class: 'login-field-label' }, 'Password'),
      passwordWrap
    ),
    el('div', { class: 'login-aux-row' }, forgotBtn),
    resetHelpBox,
    errEl,
    submitBtn
  );

  function triggerFormShake() {
    loginForm.classList.remove('is-shake');
    void loginForm.offsetWidth;
    loginForm.classList.add('is-shake');
  }

  function clearError() {
    if (!errEl.hidden) errEl.hidden = true;
  }

  usernameInput.addEventListener('input', clearError);
  passwordInput.addEventListener('input', clearError);

  loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (submitting) return;

    const username = usernameInput.value.trim();
    const password = passwordInput.value;

    if (!username) {
      errText.textContent = 'Username wajib diisi.';
      errEl.hidden = false;
      triggerFormShake();
      usernameInput.focus();
      return;
    }
    if (!password) {
      errText.textContent = 'Password wajib diisi.';
      errEl.hidden = false;
      triggerFormShake();
      passwordInput.focus();
      return;
    }

    submitting = true;
    errEl.hidden = true;
    submitBtn.disabled = true;
    submitBtn.textContent = 'Memverifikasi...';

    try {
      await loginWithPassword(username, password);
      passwordInput.value = '';
      submitting = false;
      enterApp();
    } catch (err) {
      passwordInput.value = '';
      submitting = false;
      submitBtn.disabled = false;
      submitBtn.textContent = 'Masuk';
      errText.textContent = err.message;
      errEl.hidden = false;
      triggerFormShake();
      passwordInput.focus();
    }
  });

  const loginClock = el('span', { id: 'loginClockVal', class: 'num' }, formatClockWIB());

  const heroCard = el(
    'aside',
    { class: 'login-hero-card is-poster', 'aria-label': 'Ringkasan aplikasi kasir' },
    el(
      'div',
      { class: 'login-hero-copy' },
      el(
        'h1',
        null,
        'Kelola kasir lebih ',
        el('br'),
        'mudah & cepat ',
        el('br'),
        'di ',
        el('span', { class: 'login-hero-accent' }, 'satu layar.', buildAccentUnderlineSvg())
      ),
      el(
        'p',
        null,
        'Catat transaksi, pantau stok bahan, dan tutup shift harian tetap lancar meski tanpa internet.'
      )
    ),
    el(
      'div',
      { class: 'login-hero-media', 'aria-hidden': 'true' },
      el('img', {
        src: './assets/login-hero-poster.webp',
        alt: '',
        class: 'login-hero-img',
        width: '1050',
        height: '1400',
      })
    )
  );

  const shiftLabel = openShift ? 'Shift Aktif' : 'Laci Terkunci';
  const shiftTitle = openShift
    ? `Shift aktif oleh ${openShift.cashier_name}`
    : 'Buka shift setelah masuk untuk mulai transaksi';

  const authPanel = el(
    'div',
    { class: 'login-auth-panel' },
    el(
      'button',
      {
        type: 'button',
        class: 'btn btn-ghost btn-icon login-theme-btn',
        'aria-label': dark ? 'Ganti ke mode terang' : 'Ganti ke mode gelap',
        title: dark ? 'Mode Terang' : 'Mode Gelap',
        onClick: toggleTheme,
      },
      svgIcon(dark ? 'sun' : 'moon', 'icon-sm')
    ),
    el(
      'div',
      { class: 'login-auth-inner' },
      el(
        'div',
        { class: 'login-brand-inline' },
        el('img', { src: './assets/umami-logo-dark.png', alt: storeTitle, class: 'login-wordmark is-light' }),
        el('img', { src: './assets/umami-logo-white.png', alt: storeTitle, class: 'login-wordmark is-dark' })
      ),
      el(
        'div',
        { class: 'login-auth-head' },
        el('h2', null, 'Selamat Datang'),
        el('p', null, 'Silakan masuk ke akun kasir Anda')
      ),
      loginForm,
      el('div', { class: 'login-divider', 'aria-hidden': 'true' }, el('span', null, 'Status Perangkat')),
      el(
        'div',
        { class: 'login-status-chips', 'aria-label': 'Status jam dan shift kasir' },
        el(
          'div',
          { class: 'login-status-chip', title: formatLongDateID() },
          svgIcon('clock', 'icon-sm'),
          loginClock
        ),
        el(
          'div',
          { class: `login-status-chip${openShift ? ' is-open' : ''}`, title: shiftTitle },
          svgIcon(openShift ? 'check' : 'lock', 'icon-sm'),
          el('span', null, shiftLabel)
        )
      ),
      el(
        'p',
        { class: 'login-note' },
        'Akun awal: ',
        el('strong', { class: 'num' }, 'kasir / 111111'),
        ' · ',
        el('strong', { class: 'num' }, 'admin / 123456')
      )
    )
  );

  const shell = el('div', { class: 'login-shell' }, heroCard, authPanel);

  clear(loginEl);
  loginEl.appendChild(shell);
  setTimeout(() => usernameInput.focus(), 40);
}

function renderChrome() {
  const user = getUser();
  if (!user) return;
  const dark = document.documentElement.getAttribute('data-theme') === 'dark';

  // Left Sidebar (Tablet/Desktop)
  const sidebar = document.getElementById('sidebar');
  sidebar.classList.toggle('collapsed', sidebarCollapsed);
  clear(sidebar);

  const navGroups = [
    {
      heading: 'OPERASIONAL',
      items: [
        { id: 'dashboard', label: 'Dashboard', icon: 'dashboard' },
        { id: 'kasir', label: 'Kasir (POS)', icon: 'cart' },
        { id: 'stok', label: storeStockEnabled ? 'Barang & Stok' : 'Kelola Menu', icon: 'box' },
        { id: 'bahan', label: 'Bahan Baku', icon: 'layers' },
      ],
    },
    {
      heading: 'DATA & REKAP',
      items: [
        { id: 'riwayat', label: isAdmin() ? 'Riwayat & Audit' : 'Riwayat Transaksi', icon: 'receipt' },
        { id: 'pengeluaran', label: 'Biaya Operasional', icon: 'wallet' },
        isAdmin() ? { id: 'laporan', label: 'Laporan Omzet', icon: 'chart' } : null,
      ].filter(Boolean),
    },
    {
      heading: 'SISTEM & AKSES',
      items: [{ id: 'pengaturan', label: 'Pengaturan & Backup', icon: 'settings' }],
    },
  ];

  sidebar.append(
    el(
      'div',
      { class: 'brand-row' },
      el(
        'div',
        { class: 'brand-mark' },
        buildBrandMark(),
        el('div', { class: 'brand-copy' }, el('h1', { title: storeTitle }, storeTitle), el('p', null, 'POS Offline'))
      ),
      el(
        'button',
        {
          type: 'button',
          class: 'btn btn-ghost btn-icon sidebar-toggle-btn',
          'aria-label': sidebarCollapsed ? 'Lebarkan menu' : 'Ciutkan menu',
          title: sidebarCollapsed ? 'Lebarkan menu' : 'Ciutkan menu',
          onClick: () => {
            sidebarCollapsed = !sidebarCollapsed;
            renderChrome();
          },
        },
        svgIcon('chevronLeft', 'icon-sm')
      )
    ),
    el(
      'div',
      { class: 'nav-list' },
      ...navGroups.flatMap((grp, gIdx) => [
        el('div', { class: gIdx === 0 ? 'nav-group-label first' : 'nav-group-label' }, grp.heading),
        ...grp.items.map((item) =>
          el(
            'button',
            {
              type: 'button',
              class: 'nav-btn',
              'aria-current': item.id === currentPage ? 'page' : null,
              onClick: () => navigate(item.id),
            },
            svgIcon(item.icon),
            el('span', { class: 'nav-label' }, item.label),
            item.id === 'bahan'
              ? el(
                  'span',
                  {
                    id: 'nav-stock-alert-badge',
                    class: `nav-stock-badge num ${navStockAlert.outCount > 0 ? 'has-out' : ''}`,
                    hidden: navStockAlert.alertCount <= 0,
                    'aria-label': `${navStockAlert.alertCount} bahan perlu perhatian`,
                  },
                  String(navStockAlert.alertCount)
                )
              : null
          )
        ),
      ])
    ),
    el(
      'div',
      { class: 'sidebar-foot' },
      el(
        'button',
        { type: 'button', class: 'nav-btn', onClick: toggleTheme },
        svgIcon(dark ? 'sun' : 'moon'),
        el('span', { class: 'nav-label' }, dark ? 'Mode Terang' : 'Mode Gelap')
      ),
      el(
        'button',
        { type: 'button', class: 'nav-btn nav-danger', onClick: () => logout('manual') },
        svgIcon('logout'),
        el('span', { class: 'nav-label' }, 'Keluar')
      )
    )
  );

  // Topbar
  const topbar = document.getElementById('topbar');
  const meta = getPageMeta(currentPage);
  const clockNode = el('span', { id: 'clockVal', class: 'num' }, formatClockWIB());
  const isDash = currentPage === 'dashboard';
  const isKasir = currentPage === 'kasir';
  const shiftSlot = isKasir ? el('div', { id: 'topbarShiftSlot', class: 'topbar-shift-slot' }) : null;
  clear(topbar);
  const topbarNodes = [
    el(
      'div',
      { class: 'topbar-brand-group' },
      buildBrandMark('mobile-only topbar-logo'),
      el('div', { class: 'topbar-title-group' }, el('h2', null, meta.title), el('p', null, meta.sub))
    ),
    shiftSlot,
    el(
      'div',
      { class: 'topbar-meta' },
      isDash
        ? el('div', { class: 'meta-pill desktop-only' }, svgIcon('calendar', 'icon-sm'), el('span', null, formatLongDateID()))
        : el('div', { class: 'meta-pill desktop-only' }, el('span', { class: 'dot' }), clockNode),
      isDash
        ? el(
            'button',
            {
              type: 'button',
              class: 'btn btn-primary btn-sm topbar-cta',
              onClick: () => navigate('kasir'),
            },
            svgIcon('cart', 'icon-sm'),
            'Buka Kasir'
          )
        : null,
      el(
        'button',
        {
          type: 'button',
          class: 'btn btn-ghost btn-icon mobile-only',
          'aria-label': dark ? 'Ganti ke mode terang' : 'Ganti ke mode gelap',
          onClick: toggleTheme,
        },
        svgIcon(dark ? 'sun' : 'moon')
      ),
      el(
        'div',
        { class: 'user-chip', title: `${user.name} (${user.role})` },
        el('div', { class: 'user-avatar' }, getInitials(user.name)),
        el('div', { class: 'user-chip-info' }, el('span', { class: 'user-chip-name' }, user.name), el('span', { class: 'user-chip-role' }, user.role))
      ),
      el(
        'button',
        {
          type: 'button',
          class: 'btn btn-ghost btn-icon mobile-only',
          'aria-label': 'Keluar',
          onClick: () => logout('manual'),
        },
        svgIcon('logout')
      )
    ),
  ].filter(Boolean);
  topbar.append(...topbarNodes);

  // Mobile Bottom Nav (max 5 spacious tabs; secondary pages open cleanly via "Lainnya")
  const bottomNav = document.getElementById('bottomNav');
  clear(bottomNav);
  const mobilePrimary = [
    { id: 'dashboard', label: 'Dashboard', icon: 'dashboard' },
    { id: 'kasir', label: 'Kasir', icon: 'cart' },
    { id: 'stok', label: storeStockEnabled ? 'Stok' : 'Menu', icon: 'box' },
    { id: 'riwayat', label: 'Riwayat', icon: 'receipt' },
  ];
  for (const item of mobilePrimary) {
    bottomNav.appendChild(
      el(
        'button',
        {
          type: 'button',
          class: 'bottom-nav-btn',
          'aria-current': item.id === currentPage ? 'page' : null,
          onClick: () => navigate(item.id),
        },
        svgIcon(item.icon, 'icon-sm'),
        el('span', null, item.label)
      )
    );
  }
  const moreActive = !mobilePrimary.some((m) => m.id === currentPage);
  bottomNav.appendChild(
    el(
      'button',
      {
        type: 'button',
        class: 'bottom-nav-btn',
        'aria-current': moreActive ? 'page' : null,
        onClick: openMobileMoreMenu,
      },
      svgIcon('menu', 'icon-sm'),
      el('span', null, 'Lainnya')
    )
  );
  if (shiftSlot && activeController?.mountShiftSlot) {
    activeController.mountShiftSlot(shiftSlot);
  }
}

function openMobileMoreMenu() {
  const closeBtn = el('button', { type: 'button', class: 'btn btn-secondary' }, 'Tutup');
  const items = [
    { id: 'bahan', label: 'Bahan Baku & Restok', icon: 'layers' },
    { id: 'pengeluaran', label: 'Pengeluaran Operasional', icon: 'wallet' },
    isAdmin() ? { id: 'laporan', label: 'Laporan Keuangan & Shift', icon: 'chart' } : null,
    { id: 'pengaturan', label: 'Pengaturan & Printer', icon: 'settings' },
  ].filter(Boolean);

  const { close } = openModal({
    title: 'Menu Lainnya',
    bodyNodes: [
      el(
        'div',
        { class: 'menu-sheet-list' },
        ...items.map((it) =>
          el(
            'button',
            {
              type: 'button',
              class: 'nav-btn',
              'aria-current': it.id === currentPage ? 'page' : null,
              onClick: () => {
                close();
                navigate(it.id);
              },
            },
            svgIcon(it.icon),
            el('span', null, it.label)
          )
        )
      ),
    ],
    footerNodes: [closeBtn],
  });
  closeBtn.addEventListener('click', () => close());
}

function navigate(pageId, opts = {}) {
  if (activeController?.destroy) activeController.destroy();
  activeController = null;
  currentPage = pageId;
  renderChrome();

  const host = document.getElementById('pageHost');
  if (pageId === 'dashboard') {
    activeController = mountDashboard(host, { onNavigate: navigate, onInventoryChanged: updateNavStockBadge });
  } else if (pageId === 'kasir') {
    activeController = mountKasir(host, {
      shiftSlot: document.getElementById('topbarShiftSlot'),
      onInventoryChanged: updateNavStockBadge,
    });
  } else if (pageId === 'stok') {
    activeController = mountStok(host, { onNavigate: navigate, onInventoryChanged: updateNavStockBadge });
  } else if (pageId === 'bahan') {
    activeController = mountBahanBaku(host, {
      initialTab: opts.initialTab || 'stock',
      initialStatus: opts.initialStatus || 'ALL',
      onInventoryChanged: updateNavStockBadge,
    });
  } else if (pageId === 'riwayat') activeController = mountRiwayat(host, 'tx', { onInventoryChanged: updateNavStockBadge });
  else if (pageId === 'pengeluaran') activeController = mountPengeluaran(host);
  else if (pageId === 'laporan') activeController = mountLaporan(host);
  else if (pageId === 'pengaturan') {
    activeController = mountPengaturan(host, {
      onStoreUpdated: (s) => {
        storeTitle = BRAND_NAME;
        storeStockEnabled = Boolean(s.stockEnabled);
        renderChrome();
      },
    });
  }
  updateNavStockBadge();
}

function enterApp() {
  document.getElementById('loginScreen').hidden = true;
  document.getElementById('appShell').hidden = false;
  navigate(isAdmin() ? 'dashboard' : 'kasir');
  toast(`Selamat bertugas, ${getUser().name}.`, 'success');
}

function setupAndroidBackButton() {
  // Capacitor injects window.Capacitor.Plugins.App at runtime on Android (zero bundler required).
  const capApp = globalThis.Capacitor?.Plugins?.App;
  if (!capApp?.addListener) return;
  capApp.addListener('backButton', () => {
    const openDialog = document.querySelector('dialog[open]');
    if (openDialog) {
      openDialog.close();
      openDialog.remove();
      return;
    }
    if (activeController?.closeOverlay?.()) return;
    if (currentPage !== 'kasir') {
      navigate('kasir');
      return;
    }
    toast('Tekan Kunci / Keluar untuk mengakhiri sesi.', 'info');
  });
}

function registerOfflineServiceWorker() {
  const isNative = Boolean(globalThis.Capacitor?.isNativePlatform?.());
  if (isNative || !('serviceWorker' in navigator)) return;
  const proto = globalThis.location?.protocol;
  if (proto !== 'https:' && globalThis.location?.hostname !== '127.0.0.1' && globalThis.location?.hostname !== 'localhost') return;
  navigator.serviceWorker.register('./sw.js').catch(() => {
    // Ignore transient SW registration errors so POS boot never blocks
  });
}

async function boot() {
  registerOfflineServiceWorker();
  const savedTheme = localStorage.getItem('pos_theme') || 'light';
  applyTheme(savedTheme);

  try {
    await initDB();
    const store = await getMeta('store');
    storeTitle = BRAND_NAME;
    storeStockEnabled = Boolean(store?.stockEnabled);
  } catch (err) {
    toast(`Gagal inisialisasi DB: ${err.message}`, 'error');
    return;
  }

  initIdleMonitor((reason) => {
    clearCartState(true);
    if (activeController?.destroy) activeController.destroy();
    activeController = null;
    renderLogin(reason === 'idle' ? 'Sesi dikunci otomatis karena tidak aktif.' : '');
  });

  setupAndroidBackButton();

  clearInterval(clockInterval);
  clockInterval = setInterval(() => {
    const nowText = formatClockWIB();
    const node = document.getElementById('clockVal');
    if (node) node.textContent = nowText;
    const loginNode = document.getElementById('loginClockVal');
    if (loginNode) loginNode.textContent = nowText;
  }, 1000);

  await renderLogin();
}

window.addEventListener('DOMContentLoaded', boot);
