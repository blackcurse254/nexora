import { dbLock, persistChanges, storeState } from '../db/persistence.js';

export { dbLock, persistChanges, storeState };

export const users = storeState.users;
export const sessions = storeState.sessions;
export const carts = storeState.carts;
export const categories = storeState.categories;
export const products = storeState.products;
export const productVariants = storeState.productVariants;
export const suppliers = storeState.suppliers;
export const supplierOffers = storeState.supplierOffers;
export const inventoryMovements = storeState.inventoryMovements;
export const supplierTransactions = storeState.supplierTransactions;
export const coupons = storeState.coupons;
export const orders = storeState.orders;
export const orderItems = storeState.orderItems;
export const payments = storeState.payments;
export const fulfillments = storeState.fulfillments;
export const newsletterSubscribers = storeState.newsletterSubscribers;

export function getStoreSettings() {
    return storeState.storeSettings;
}

export function nextId(key) {
    const current = Number(storeState.nextIds[key] || 1);
    storeState.nextIds[key] = current + 1;
    return current;
}

export function getPublicStorageUrl(filePath) {
    if (!filePath) return null;
    if (filePath.startsWith('http://') || filePath.startsWith('https://') || filePath.startsWith('/')) {
        return filePath;
    }
    return `/storage/${filePath.replace(/^\/+/, '')}`;
}
