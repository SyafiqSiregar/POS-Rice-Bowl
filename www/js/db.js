// Offline-first IndexedDB storage layer facade (re-exports modular repositories under ./db/).
// ponytail: IndexedDB in Capacitor WebView is app-private & zero-native-dep; swap db/ to @capacitor-community/sqlite only if >50k rows or raw SQL joins needed.

export { getAll, getMeta, setMeta, logAudit, markRecordsSynced } from './db/core.js';
export { INITIAL_INGREDIENTS, INITIAL_PRODUCTS, initDB } from './db/seed.js';
export {
  getActiveProducts,
  saveProduct,
  adjustStock,
  deleteProduct,
  toggleProductAvailable,
  getActiveIngredients,
  getStockLogs,
  saveIngredient,
  saveProductRecipe,
  applyIngredientRestock,
  applyIngredientWasteOrOpname,
  adjustIngredientStock,
  deleteIngredient,
} from './db/catalog.js';
export {
  getTransactions,
  createTransaction,
  voidTransaction,
  getShifts,
  getOpenShift,
  openShift,
  closeShift,
  getActiveExpenses,
  addExpense,
  deleteExpense,
} from './db/sales.js';
export {
  getAuditLogs,
  saveStoreSettings,
  createUserAccount,
  updateUserPassword,
  toggleUserActive,
  exportBackup,
  importBackup,
  resetOperationalData,
} from './db/admin.js';
