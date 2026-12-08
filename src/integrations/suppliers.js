import { decryptSecret } from '../utils/crypto.js';

export class BaseSupplierAdapter {
    constructor(supplier) {
        this.supplier = supplier;
    }

    isLiveConfigured() {
        return false;
    }

    async checkAvailability(offer, quantity) {
        if (offer.inventory_type === 'unlimited') {
            return { available: true, mode: 'sandbox', reportedStock: null };
        }
        if (offer.inventory_type === 'locally_owned') {
            return {
                available: offer.available_quantity >= quantity,
                mode: 'local_ledger',
                reportedStock: offer.available_quantity,
            };
        }
        return {
            available: offer.stock_status !== 'out_of_stock',
            mode: 'sandbox_mock',
            reportedStock: offer.available_quantity,
            note: 'اتصال زنده API تأمین‌کننده هنوز پیکربندی نشده است؛ وضعیت بر اساس داده ثبت‌شده بررسی شد.',
        };
    }

    async submitFulfillment(offer, orderItem) {
        const creds = this.supplier.encrypted_credentials
            ? decryptSecret(this.supplier.encrypted_credentials)
            : null;
        return {
            ok: true,
            mode: this.isLiveConfigured() && creds ? 'api' : 'manual_sandbox',
            reference: `${this.supplier.code}-${Date.now()}-${orderItem.id}`,
            message:
                offer.fulfillment_type === 'automatic'
                    ? 'تحویل خودکار در حالت آزمایشی (Sandbox) ثبت شد.'
                    : 'سفارش در صف تحویل دستی توسط تیم عملیات قرار گرفت.',
        };
    }
}

export class TunvnSupplierAdapter extends BaseSupplierAdapter {}
export class BirgenSupplierAdapter extends BaseSupplierAdapter {}

export function createSupplierAdapter(supplier) {
    if (!supplier) return null;
    if (supplier.code === 'TUNVN') return new TunvnSupplierAdapter(supplier);
    if (supplier.code === 'BIRGEN') return new BirgenSupplierAdapter(supplier);
    return new BaseSupplierAdapter(supplier);
}

export function selectBestSupplierOffer(variantId, quantity, { suppliers, supplierOffers, preferReliability = true }) {
    const candidates = [...supplierOffers.values()]
        .filter((offer) => {
            if (offer.product_variant_id !== variantId || offer.status !== 'active') return false;
            const supplier = suppliers.get(offer.supplier_id);
            if (!supplier || supplier.status !== 'active') return false;
            if (offer.inventory_type === 'locally_owned') {
                return offer.available_quantity >= quantity;
            }
            if (offer.inventory_type === 'supplier_managed') {
                return offer.stock_status !== 'out_of_stock';
            }
            return true;
        })
        .map((offer) => ({
            offer,
            supplier: suppliers.get(offer.supplier_id),
        }));

    if (candidates.length === 0) return null;

    candidates.sort((a, b) => {
        if (preferReliability) {
            const relDiff = (b.supplier.reliability_score ?? 100) - (a.supplier.reliability_score ?? 100);
            if (relDiff !== 0) return relDiff;
        }
        const offerPriorityDiff = a.offer.priority - b.offer.priority;
        if (offerPriorityDiff !== 0) return offerPriorityDiff;
        const supPriorityDiff = a.supplier.priority - b.supplier.priority;
        if (supPriorityDiff !== 0) return supPriorityDiff;
        return Number(a.offer.wholesale_cost) - Number(b.offer.wholesale_cost);
    });

    return candidates[0];
}
