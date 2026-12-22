// Shared JSDoc domain typedefs for static checking via jsconfig.json (zero runtime overhead).

/**
 * @typedef {Object} Ingredient
 * @property {string} id
 * @property {string} name
 * @property {string} category
 * @property {'g' | 'ml' | 'pcs'} unit
 * @property {number} stock
 * @property {number} minStock
 * @property {number[]} presets
 * @property {number} unitCost
 * @property {boolean} active
 * @property {string | null} [created_at]
 * @property {string | null} [updated_at]
 * @property {string} [sync_status]
 */

/**
 * @typedef {Object} RecipeItem
 * @property {string} ingredientId
 * @property {number} qty
 */

/**
 * @typedef {Object} Product
 * @property {string} id
 * @property {string} sku
 * @property {string} name
 * @property {string} category
 * @property {number} price
 * @property {number} buyPrice
 * @property {number} stock
 * @property {boolean} trackStock
 * @property {RecipeItem[]} recipe
 * @property {boolean} available
 * @property {string} img
 * @property {boolean} active
 * @property {string} [created_at]
 * @property {string} [updated_at]
 * @property {string} [sync_status]
 */

/**
 * @typedef {Object} CartItem
 * @property {string} id
 * @property {string} sku
 * @property {string} name
 * @property {number} price
 * @property {number} qty
 * @property {RecipeItem[]} [recipe]
 */

/**
 * @typedef {Object} CartDraftState
 * @property {CartItem[]} cart
 * @property {'%' | 'Rp'} discountType
 * @property {number} discountValue
 * @property {boolean} ppnActive
 * @property {boolean} ppnTouched
 * @property {'Tunai' | 'QRIS' | 'Debit'} paymentMethod
 * @property {string} tableNo
 * @property {string} customerName
 * @property {string} orderNote
 */

export {};
