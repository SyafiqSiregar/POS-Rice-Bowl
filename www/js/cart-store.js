// Lightweight persistent draft store for Cashier (POS) state across page navigation.

const STORAGE_KEY = 'umami_pos_cart_draft_v1';

function createEmptyState() {
  return {
    cart: [],
    discountType: '%',
    discountValue: 0,
    ppnActive: true,
    ppnTouched: false,
    paymentMethod: 'Tunai',
    tableNo: '',
    customerName: '',
    orderNote: '',
  };
}

function sanitizeState(raw) {
  const base = createEmptyState();
  if (!raw || typeof raw !== 'object') return base;
  if (Array.isArray(raw.cart)) {
    base.cart = raw.cart
      .filter((item) => item && item.id && Number(item.qty) > 0)
      .map((item) => ({
        id: String(item.id),
        sku: String(item.sku || ''),
        name: String(item.name || ''),
        price: Math.max(0, Math.round(Number(item.price) || 0)),
        qty: Math.max(1, Math.floor(Number(item.qty) || 1)),
        recipe: Array.isArray(item.recipe) ? item.recipe : [],
      }));
  }
  base.discountType = raw.discountType === 'Rp' ? 'Rp' : '%';
  base.discountValue = Math.max(0, Number(raw.discountValue) || 0);
  base.ppnActive = typeof raw.ppnActive === 'boolean' ? raw.ppnActive : true;
  base.ppnTouched = Boolean(raw.ppnTouched);
  base.paymentMethod = ['Tunai', 'QRIS', 'Debit'].includes(raw.paymentMethod) ? raw.paymentMethod : 'Tunai';
  base.tableNo = String(raw.tableNo || '').slice(0, 24);
  base.customerName = String(raw.customerName || '').slice(0, 60);
  base.orderNote = String(raw.orderNote || '').slice(0, 200);
  return base;
}

function readFromSession() {
  try {
    const raw = globalThis.sessionStorage?.getItem(STORAGE_KEY);
    return raw ? sanitizeState(JSON.parse(raw)) : createEmptyState();
  } catch {
    return createEmptyState();
  }
}

function writeToSession(nextState) {
  try {
    globalThis.sessionStorage?.setItem(STORAGE_KEY, JSON.stringify(nextState));
  } catch {
    // Ignore storage quota or Node environment without sessionStorage
  }
}

let state = readFromSession();

export function getCartState() {
  return state;
}

export function patchCartState(patch = {}) {
  state = sanitizeState({ ...state, ...patch });
  writeToSession(state);
  return state;
}

export function clearCartState(defaultPpnActive = true) {
  state = {
    ...createEmptyState(),
    ppnActive: Boolean(defaultPpnActive),
  };
  writeToSession(state);
  return state;
}
