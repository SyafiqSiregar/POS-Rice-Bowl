// Shared UI helpers: consistent 2px SVG icon set, toast stack, native <dialog> modals, password field, Admin Password prompt.

import { el } from './utils.js';
import { verifyAdminPassword } from './auth.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

// Consistent 2px stroke outline icons (zero emojis, zero innerHTML).
const ICON_PATHS = {
  cart: [
    ['circle', { cx: 9, cy: 20, r: 1 }],
    ['circle', { cx: 19, cy: 20, r: 1 }],
    ['path', { d: 'M2 3h3l2.4 11.4a2 2 0 0 0 2 1.6h9.2a2 2 0 0 0 2-1.6L22 7H6' }],
  ],
  box: [
    ['path', { d: 'M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z' }],
    ['polyline', { points: '3.3 7 12 12 20.7 7' }],
    ['line', { x1: 12, y1: 22, x2: 12, y2: 12 }],
  ],
  receipt: [
    ['path', { d: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z' }],
    ['polyline', { points: '14 2 14 8 20 8' }],
    ['line', { x1: 8, y1: 13, x2: 16, y2: 13 }],
    ['line', { x1: 8, y1: 17, x2: 13, y2: 17 }],
  ],
  shield: [
    ['path', { d: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z' }],
  ],
  search: [
    ['circle', { cx: 11, cy: 11, r: 7 }],
    ['line', { x1: 20, y1: 20, x2: 16.2, y2: 16.2 }],
  ],
  plus: [
    ['line', { x1: 12, y1: 5, x2: 12, y2: 19 }],
    ['line', { x1: 5, y1: 12, x2: 19, y2: 12 }],
  ],
  minus: [
    ['line', { x1: 5, y1: 12, x2: 19, y2: 12 }],
  ],
  trash: [
    ['polyline', { points: '3 6 5 6 21 6' }],
    ['path', { d: 'M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2' }],
  ],
  edit: [
    ['path', { d: 'M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7' }],
    ['path', { d: 'M18.5 2.5a2.12 2.12 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z' }],
  ],
  sliders: [
    ['line', { x1: 4, y1: 21, x2: 4, y2: 14 }],
    ['line', { x1: 4, y1: 10, x2: 4, y2: 3 }],
    ['line', { x1: 12, y1: 21, x2: 12, y2: 12 }],
    ['line', { x1: 12, y1: 8, x2: 12, y2: 3 }],
    ['line', { x1: 20, y1: 21, x2: 20, y2: 16 }],
    ['line', { x1: 20, y1: 12, x2: 20, y2: 3 }],
    ['line', { x1: 1, y1: 14, x2: 7, y2: 14 }],
    ['line', { x1: 9, y1: 8, x2: 15, y2: 8 }],
    ['line', { x1: 17, y1: 16, x2: 23, y2: 16 }],
  ],
  moon: [
    ['path', { d: 'M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z' }],
  ],
  sun: [
    ['circle', { cx: 12, cy: 12, r: 4 }],
    ['line', { x1: 12, y1: 2, x2: 12, y2: 4 }],
    ['line', { x1: 12, y1: 20, x2: 12, y2: 22 }],
    ['line', { x1: 4.93, y1: 4.93, x2: 6.34, y2: 6.34 }],
    ['line', { x1: 17.66, y1: 17.66, x2: 19.07, y2: 19.07 }],
    ['line', { x1: 2, y1: 12, x2: 4, y2: 12 }],
    ['line', { x1: 20, y1: 12, x2: 22, y2: 12 }],
    ['line', { x1: 4.93, y1: 19.07, x2: 6.34, y2: 17.66 }],
    ['line', { x1: 17.66, y1: 6.34, x2: 19.07, y2: 4.93 }],
  ],
  logout: [
    ['path', { d: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4' }],
    ['polyline', { points: '16 17 21 12 16 7' }],
    ['line', { x1: 21, y1: 12, x2: 9, y2: 12 }],
  ],
  chevronLeft: [
    ['polyline', { points: '15 18 9 12 15 6' }],
  ],
  chevronDown: [
    ['polyline', { points: '6 9 12 15 18 9' }],
  ],
  checkPlain: [
    ['polyline', { points: '20 6 9 17 4 12' }],
  ],
  x: [
    ['line', { x1: 18, y1: 6, x2: 6, y2: 18 }],
    ['line', { x1: 6, y1: 6, x2: 18, y2: 18 }],
  ],
  cash: [
    ['rect', { x: 2, y: 6, width: 20, height: 12, rx: 2 }],
    ['circle', { cx: 12, cy: 12, r: 2 }],
    ['line', { x1: 6, y1: 12, x2: 6.01, y2: 12 }],
    ['line', { x1: 18, y1: 12, x2: 18.01, y2: 12 }],
  ],
  qr: [
    ['rect', { x: 3, y: 3, width: 7, height: 7 }],
    ['rect', { x: 14, y: 3, width: 7, height: 7 }],
    ['rect', { x: 3, y: 14, width: 7, height: 7 }],
    ['path', { d: 'M14 14h3v3h-3zM19 19h2v2h-2zM14 19h2v2h-2zM19 14h2v3h-2z' }],
  ],
  card: [
    ['rect', { x: 2, y: 5, width: 20, height: 14, rx: 2 }],
    ['line', { x1: 2, y1: 10, x2: 22, y2: 10 }],
  ],
  printer: [
    ['polyline', { points: '6 9 6 2 18 2 18 9' }],
    ['path', { d: 'M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2' }],
    ['rect', { x: 6, y: 14, width: 12, height: 8 }],
  ],
  check: [
    ['path', { d: 'M22 11.08V12a10 10 0 1 1-5.93-9.14' }],
    ['polyline', { points: '22 4 12 14.01 9 11.01' }],
  ],
  alert: [
    ['circle', { cx: 12, cy: 12, r: 10 }],
    ['line', { x1: 12, y1: 8, x2: 12, y2: 12 }],
    ['line', { x1: 12, y1: 16, x2: 12.01, y2: 16 }],
  ],
  food: [
    ['path', { d: 'M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2' }],
    ['path', { d: 'M7 2v20' }],
    ['path', { d: 'M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3zm0 0v7' }],
  ],
  drink: [
    ['path', { d: 'M6 2h12l-1.5 18a2 2 0 0 1-2 2h-5a2 2 0 0 1-2-2L6 2z' }],
    ['line', { x1: 6.5, y1: 8, x2: 17.5, y2: 8 }],
  ],
  lock: [
    ['rect', { x: 3, y: 11, width: 18, height: 11, rx: 2 }],
    ['path', { d: 'M7 11V7a5 5 0 0 1 10 0v4' }],
  ],
  ban: [
    ['circle', { cx: 12, cy: 12, r: 10 }],
    ['line', { x1: 4.93, y1: 4.93, x2: 19.07, y2: 19.07 }],
  ],
  copy: [
    ['rect', { x: 9, y: 9, width: 13, height: 13, rx: 2 }],
    ['path', { d: 'M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1' }],
  ],
  chart: [
    ['line', { x1: 18, y1: 20, x2: 18, y2: 10 }],
    ['line', { x1: 12, y1: 20, x2: 12, y2: 4 }],
    ['line', { x1: 6, y1: 20, x2: 6, y2: 14 }],
  ],
  wallet: [
    ['rect', { x: 2, y: 5, width: 20, height: 14, rx: 2 }],
    ['path', { d: 'M16 12h4' }],
  ],
  settings: [
    ['circle', { cx: 12, cy: 12, r: 3 }],
    ['path', { d: 'M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.08a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z' }],
  ],
  bluetooth: [
    ['polyline', { points: '6.5 6.5 17.5 17.5 12 23 12 1 17.5 6.5 6.5 17.5' }],
  ],
  clock: [
    ['circle', { cx: 12, cy: 12, r: 9 }],
    ['polyline', { points: '12 7 12 12 15 15' }],
  ],
  download: [
    ['path', { d: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4' }],
    ['polyline', { points: '7 10 12 15 17 10' }],
    ['line', { x1: 12, y1: 15, x2: 12, y2: 3 }],
  ],
  upload: [
    ['path', { d: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4' }],
    ['polyline', { points: '17 8 12 3 7 8' }],
    ['line', { x1: 12, y1: 3, x2: 12, y2: 15 }],
  ],
  users: [
    ['path', { d: 'M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2' }],
    ['circle', { cx: 9, cy: 7, r: 4 }],
    ['path', { d: 'M23 21v-2a4 4 0 0 0-3-3.87' }],
    ['path', { d: 'M16 3.13a4 4 0 0 1 0 7.75' }],
  ],
  menu: [
    ['line', { x1: 4, y1: 7, x2: 20, y2: 7 }],
    ['line', { x1: 4, y1: 12, x2: 20, y2: 12 }],
    ['line', { x1: 4, y1: 17, x2: 20, y2: 17 }],
  ],
  dashboard: [
    ['rect', { x: 3, y: 3, width: 7, height: 7, rx: 1.5 }],
    ['rect', { x: 14, y: 3, width: 7, height: 7, rx: 1.5 }],
    ['rect', { x: 3, y: 14, width: 7, height: 7, rx: 1.5 }],
    ['rect', { x: 14, y: 14, width: 7, height: 7, rx: 1.5 }],
  ],
  trendUp: [
    ['polyline', { points: '23 6 13.5 15.5 8.5 10.5 1 18' }],
    ['polyline', { points: '17 6 23 6 23 12' }],
  ],
  pieChart: [
    ['path', { d: 'M21.21 15.89A10 10 0 1 1 8 2.83' }],
    ['path', { d: 'M22 12A10 10 0 0 0 12 2v10z' }],
  ],
  layers: [
    ['polygon', { points: '12 2 2 7 12 12 22 7 12 2' }],
    ['polyline', { points: '2 17 12 22 22 17' }],
    ['polyline', { points: '2 12 12 17 22 12' }],
  ],
  calendar: [
    ['rect', { x: 3, y: 4, width: 18, height: 18, rx: 2 }],
    ['line', { x1: 16, y1: 2, x2: 16, y2: 6 }],
    ['line', { x1: 8, y1: 2, x2: 8, y2: 6 }],
    ['line', { x1: 3, y1: 10, x2: 21, y2: 10 }],
  ],
  pulse: [
    ['polyline', { points: '22 12 18 12 15 21 9 3 6 12 2 12' }],
  ],
  dollar: [
    ['line', { x1: 12, y1: 2, x2: 12, y2: 22 }],
    ['path', { d: 'M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6' }],
  ],
  backspace: [
    ['path', { d: 'M21 4H8l-7 8 7 8h13a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2z' }],
    ['line', { x1: 18, y1: 9, x2: 12, y2: 15 }],
    ['line', { x1: 12, y1: 9, x2: 18, y2: 15 }],
  ],
  user: [
    ['path', { d: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2' }],
    ['circle', { cx: 12, cy: 7, r: 4 }],
  ],
  eye: [
    ['path', { d: 'M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z' }],
    ['circle', { cx: 12, cy: 12, r: 3 }],
  ],
  eyeOff: [
    ['path', { d: 'M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94' }],
    ['path', { d: 'M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19' }],
    ['path', { d: 'M14.12 14.12a3 3 0 1 1-4.24-4.24' }],
    ['line', { x1: 1, y1: 1, x2: 23, y2: 23 }],
  ],
};

export function svgIcon(name, sizeClass = '') {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', sizeClass ? `icon ${sizeClass}` : 'icon');
  for (const [tag, attrs] of ICON_PATHS[name] || ICON_PATHS.box) {
    const child = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) child.setAttribute(k, String(v));
    svg.appendChild(child);
  }
  return svg;
}

export function categoryIconName(category) {
  const c = String(category || '').toLowerCase();
  if (c.includes('makan') || c.includes('ayam') || c.includes('paket') || c.includes('tambah')) return 'food';
  if (c.includes('minum')) return 'drink';
  return 'box';
}

export function toast(message, type = 'info') {
  const stack = document.getElementById('toastStack');
  if (!stack) return;
  const iconName = type === 'success' ? 'check' : type === 'error' ? 'alert' : 'check';
  const node = el(
    'div',
    { class: `toast toast-${type}`, role: 'status' },
    svgIcon(iconName, 'icon-sm'),
    el('span', null, message)
  );
  stack.appendChild(node);
  setTimeout(() => node.remove(), 2800);
}

// iPadOS-Safe Custom Select Control (zero inline styles; drop-in .value/.disabled/'change' API)
let activeSelectCloser = null;

export function closeActiveSelect() {
  if (typeof activeSelectCloser === 'function') {
    const fn = activeSelectCloser;
    activeSelectCloser = null;
    fn();
  }
}

function normalizeSelectOptions(options = []) {
  return options.map((opt) =>
    typeof opt === 'string'
      ? { value: opt, label: opt }
      : { value: String(opt?.value ?? ''), label: String(opt?.label ?? opt?.value ?? '') }
  );
}

export function createSelect({
  options = [],
  value = '',
  placeholder = 'Pilih...',
  className = '',
  triggerClass = '',
  ariaLabel = '',
  searchable = null,
  disabled = false,
  onChange = null,
} = {}) {
  const items = normalizeSelectOptions(options);
  let currentValue = items.some((o) => o.value === String(value))
    ? String(value)
    : items[0]?.value ?? '';
  let isDisabled = Boolean(disabled);
  let isOpen = false;
  let searchTerm = '';

  const labelEl = el('span', { class: 'ui-select-label' });
  const trigger = el(
    'button',
    {
      type: 'button',
      class: ['select', 'ui-select-trigger', triggerClass].filter(Boolean).join(' '),
      'aria-haspopup': 'listbox',
      'aria-expanded': 'false',
      'aria-label': ariaLabel || null,
      disabled: isDisabled,
    },
    labelEl,
    svgIcon('chevronDown', 'icon-sm ui-select-chevron')
  );

  const showSearch = searchable !== null ? Boolean(searchable) : items.length >= 6;
  const searchIn = showSearch
    ? el('input', {
        type: 'search',
        class: 'input input-compact ui-select-search',
        placeholder: 'Cari pilihan...',
        'aria-label': 'Cari pilihan',
      })
    : null;
  const listEl = el('div', { class: 'ui-select-list' });
  const menu = el('div', { class: 'ui-select-menu', role: 'listbox', hidden: true }, searchIn, listEl);
  const root = el('div', { class: ['ui-select', className].filter(Boolean).join(' ') }, trigger, menu);

  function syncLabel() {
    const selected = items.find((o) => o.value === currentValue);
    labelEl.textContent = selected ? selected.label : placeholder;
  }

  function renderOptions() {
    listEl.replaceChildren();
    const q = searchTerm.trim().toLowerCase();
    const filtered = q ? items.filter((o) => o.label.toLowerCase().includes(q)) : items;
    if (!filtered.length) {
      listEl.appendChild(el('div', { class: 'ui-select-empty' }, 'Tidak ada pilihan cocok.'));
      return;
    }
    for (const opt of filtered) {
      const active = opt.value === currentValue;
      const btn = el(
        'button',
        {
          type: 'button',
          class: 'ui-select-opt',
          role: 'option',
          'aria-selected': String(active),
          dataset: { value: opt.value },
          onClick: () => {
            const changed = currentValue !== opt.value;
            currentValue = opt.value;
            syncLabel();
            closeMenu();
            trigger.focus();
            if (changed) {
              root.dispatchEvent(new Event('change', { bubbles: true }));
              if (onChange) onChange(currentValue, opt);
            }
          },
        },
        el('span', { class: 'ui-select-opt-text' }, opt.label),
        active ? svgIcon('checkPlain', 'icon-sm') : null
      );
      listEl.appendChild(btn);
    }
  }

  let raiseTargets = [];
  function toggleRaise(add) {
    if (add) {
      raiseTargets = [
        root.closest('.bom-row'),
        root.closest('.form-grid-2'),
        root.closest('.field'),
        root.closest('.cart-calc'),
      ].filter(Boolean);
      for (const node of raiseTargets) node.classList.add('has-open-select');
    } else {
      for (const node of raiseTargets) node.classList.remove('has-open-select');
      raiseTargets = [];
    }
  }

  function onDocPointerDown(e) {
    if (!root.isConnected || !root.contains(e.target)) {
      closeMenu();
    }
  }

  function onDocKeyDown(e) {
    if (!root.isConnected) {
      closeMenu();
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeMenu();
      trigger.focus();
    }
  }

  function openMenu() {
    if (isDisabled || isOpen) return;
    closeActiveSelect();

    const trigRect = trigger.getBoundingClientRect();
    const scrollParent = root.closest('.modal-body');
    const bounds = scrollParent
      ? scrollParent.getBoundingClientRect()
      : { top: 0, bottom: window.innerHeight };
    const spaceBelow = Math.min(bounds.bottom, window.innerHeight) - trigRect.bottom;
    const spaceAbove = trigRect.top - Math.max(bounds.top, 0);
    const openUp = spaceBelow < 240 && spaceAbove > spaceBelow;
    const chosenSpace = openUp ? spaceAbove : spaceBelow;
    root.classList.toggle('is-up', openUp);
    root.classList.toggle('is-tight', chosenSpace < 292);

    searchTerm = '';
    if (searchIn) searchIn.value = '';
    renderOptions();

    isOpen = true;
    root.classList.add('is-open');
    toggleRaise(true);
    menu.hidden = false;
    trigger.setAttribute('aria-expanded', 'true');
    activeSelectCloser = closeMenu;

    document.addEventListener('pointerdown', onDocPointerDown, true);
    document.addEventListener('keydown', onDocKeyDown, true);

    if (scrollParent) menu.scrollIntoView({ block: 'nearest', inline: 'nearest' });

    if (searchIn && !window.matchMedia('(pointer: coarse)').matches) {
      setTimeout(() => searchIn.focus(), 10);
    } else {
      const selectedBtn = listEl.querySelector('[aria-selected="true"]');
      if (selectedBtn) selectedBtn.scrollIntoView({ block: 'nearest' });
    }
  }

  function closeMenu() {
    if (!isOpen) return;
    isOpen = false;
    root.classList.remove('is-open', 'is-up', 'is-tight');
    toggleRaise(false);
    menu.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', onDocPointerDown, true);
    document.removeEventListener('keydown', onDocKeyDown, true);
    if (activeSelectCloser === closeMenu) activeSelectCloser = null;
  }

  trigger.addEventListener('click', () => {
    if (isOpen) closeMenu();
    else openMenu();
  });

  if (searchIn) {
    searchIn.addEventListener('input', () => {
      searchTerm = searchIn.value;
      renderOptions();
    });
  }

  Object.defineProperty(root, 'value', {
    get() {
      return currentValue;
    },
    set(nextVal) {
      const str = String(nextVal ?? '');
      if (items.some((o) => o.value === str)) {
        currentValue = str;
        syncLabel();
        if (isOpen) renderOptions();
      }
    },
  });

  Object.defineProperty(root, 'disabled', {
    get() {
      return isDisabled;
    },
    set(flag) {
      isDisabled = Boolean(flag);
      trigger.disabled = isDisabled;
      if (isDisabled) closeMenu();
    },
  });

  syncLabel();
  return root;
}

// Open a native <dialog> modal cleanly and return a close handle.
export function openModal({ title, bodyNodes = [], footerNodes = [], onClose = null }) {
  const dlg = el('dialog', { class: 'modal' });
  const closeBtn = el(
    'button',
    { type: 'button', class: 'btn btn-ghost btn-icon', 'aria-label': 'Tutup dialog', onClick: () => close() },
    svgIcon('x')
  );
  const head = el('div', { class: 'modal-head' }, el('h3', { class: 'modal-title' }, title), closeBtn);
  const body = el('div', { class: 'modal-body' }, ...bodyNodes);
  dlg.append(head, body);
  if (footerNodes.length) {
    dlg.append(el('div', { class: 'modal-foot' }, ...footerNodes));
  }

  let closed = false;
  function close(result = null) {
    if (closed) return;
    closed = true;
    closeActiveSelect();
    dlg.close();
    dlg.remove();
    if (onClose) onClose(result);
  }

  dlg.addEventListener('cancel', (e) => {
    e.preventDefault();
    if (dlg.querySelector('.ui-select.is-open')) {
      closeActiveSelect();
      return;
    }
    close(null);
  });
  dlg.addEventListener('click', (e) => {
    if (e.target === dlg) {
      closeActiveSelect();
      close(null);
    }
  });

  document.body.appendChild(dlg);
  dlg.showModal();
  return { dlg, close };
}

// Reusable password input with accessible show/hide toggle and optional leading icon.
export function createPasswordField({
  id = null,
  placeholder = 'Masukkan password',
  autocomplete = 'current-password',
  leadingIcon = null,
  ariaLabel = null,
} = {}) {
  let visible = false;
  const input = el('input', {
    id,
    type: 'password',
    autocomplete,
    class: 'input',
    placeholder,
    'aria-label': ariaLabel,
  });
  const toggleBtn = el(
    'button',
    {
      type: 'button',
      class: 'input-toggle-btn',
      'aria-label': 'Tampilkan password',
      'aria-pressed': 'false',
      title: 'Tampilkan password',
      onClick: () => {
        visible = !visible;
        input.type = visible ? 'text' : 'password';
        toggleBtn.setAttribute('aria-pressed', String(visible));
        toggleBtn.setAttribute('aria-label', visible ? 'Sembunyikan password' : 'Tampilkan password');
        toggleBtn.title = visible ? 'Sembunyikan password' : 'Tampilkan password';
        toggleBtn.replaceChildren(svgIcon(visible ? 'eyeOff' : 'eye', 'icon-sm'));
        input.focus();
      },
    },
    svgIcon('eye', 'icon-sm')
  );
  const wrap = el(
    'div',
    { class: `input-wrap has-trailing-btn${leadingIcon ? ' has-leading-icon' : ''}` },
    leadingIcon ? el('span', { class: 'input-leading-icon', 'aria-hidden': 'true' }, svgIcon(leadingIcon, 'icon-sm')) : null,
    input,
    toggleBtn
  );
  return { wrap, input };
}

// Reusable Admin Password approval dialog (used for big discounts & voids).
export function requestAdminApproval({ title = 'Persetujuan Password Admin', subtitle = '', requireReason = false }) {
  return new Promise((resolve) => {
    const { wrap: passWrap, input: passInput } = createPasswordField({
      placeholder: 'Masukkan password Admin',
      autocomplete: 'current-password',
    });
    const reasonInput = requireReason
      ? el('textarea', {
          class: 'textarea',
          placeholder: 'Contoh: Salah input menu / pelanggan batal',
          required: true,
        })
      : null;
    const errText = el('div', { class: 'field-error', role: 'alert', hidden: true });

    const bodyNodes = [];
    if (subtitle) bodyNodes.push(el('p', { class: 'field-hint' }, subtitle));
    if (reasonInput) {
      bodyNodes.push(el('div', { class: 'field' }, el('label', { class: 'field-label' }, 'Alasan (wajib dicatat di Audit Log)'), reasonInput));
    }
    bodyNodes.push(el('div', { class: 'field' }, el('label', { class: 'field-label' }, 'Password Admin'), passWrap, errText));

    let settled = false;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };

    const submitBtn = el('button', { type: 'button', class: 'btn btn-primary' }, svgIcon('lock', 'icon-sm'), 'Verifikasi');
    const cancelBtn = el('button', { type: 'button', class: 'btn btn-secondary' }, 'Batal');

    const { close } = openModal({
      title,
      bodyNodes,
      footerNodes: [cancelBtn, submitBtn],
      onClose: () => finish(null),
    });

    cancelBtn.addEventListener('click', () => close(null));

    async function handleVerify() {
      errText.hidden = true;
      const reason = reasonInput ? reasonInput.value.trim() : '';
      if (requireReason && !reason) {
        errText.textContent = 'Alasan wajib diisi.';
        errText.hidden = false;
        reasonInput.focus();
        return;
      }
      const password = passInput.value;
      if (!password) {
        errText.textContent = 'Password Admin wajib diisi.';
        errText.hidden = false;
        passInput.focus();
        return;
      }
      submitBtn.disabled = true;
      try {
        const admin = await verifyAdminPassword(password);
        if (!admin) {
          errText.textContent = 'Password Admin tidak valid.';
          errText.hidden = false;
          passInput.value = '';
          passInput.focus();
          return;
        }
        finish({ admin, reason });
        close(true);
      } catch (err) {
        errText.textContent = err.message;
        errText.hidden = false;
      } finally {
        submitBtn.disabled = false;
      }
    }

    submitBtn.addEventListener('click', handleVerify);
    passInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        handleVerify();
      }
    });
    setTimeout(() => (reasonInput || passInput).focus(), 50);
  });
}
