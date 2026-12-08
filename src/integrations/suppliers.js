import { assertSafeExternalUrl } from '../middleware/security.js';
import { decryptSecret, redactSensitive } from '../utils/crypto.js';

function readEnvCredentials(code) {
    const upper = String(code || '').toUpperCase();
    const baseUrl = process.env[`${upper}_API_BASE_URL`] || null;
    const apiKey = process.env[`${upper}_API_KEY`] || null;
    return { baseUrl, apiKey };
}

async function fetchWithRetry(url, options, { retries = 2, timeoutMs = 8000 } = {}) {
    let lastErr = null;
    for (let attempt = 0; attempt <= retries; attempt += 1) {
        try {
            const res = await fetch(url, {
                ...options,
                signal: AbortSignal.timeout(timeoutMs),
            });
            if (res.status >= 500 && attempt < retries) {
                await new Promise((r) => setTimeout(r, 200 * (attempt + 1)));
                continue;
            }
            return res;
        } catch (err) {
            lastErr = err;
            if (attempt < retries) {
                await new Promise((r) => setTimeout(r, 200 * (attempt + 1)));
            }
        }
    }
    throw lastErr || new Error('Supplier request failed');
}

export class BaseSupplierAdapter {
    constructor(supplier) {
        this.supplier = supplier;
    }

    getResolvedConfig() {
        const envCfg = readEnvCredentials(this.supplier?.code);
        let storedCreds = {};
        if (this.supplier?.encrypted_credentials) {
            try {
                const raw = decryptSecret(this.supplier.encrypted_credentials);
                storedCreds = raw ? JSON.parse(raw) : {};
            } catch {
                storedCreds = {};
            }
        }
        const baseUrl = this.supplier?.configuration?.api_base_url || envCfg.baseUrl || null;
        const apiKey = storedCreds.apiKey || envCfg.apiKey || null;
        return { baseUrl, apiKey };
    }

    isLiveConfigured() {
        if (!this.supplier || this.supplier.integration_type !== 'api') return false;
        const { baseUrl, apiKey } = this.getResolvedConfig();
        return Boolean(baseUrl && apiKey);
    }

    logEvent(event, meta = {}) {
        const safeMeta = redactSensitive(meta);
        if (process.env.LOG_LEVEL !== 'silent') {
            console.info(`[Supplier:${this.supplier?.code || 'UNKNOWN'}] ${event}`, JSON.stringify(safeMeta));
        }
    }

    async checkAvailability(offer, quantity) {
        if (offer.inventory_type === 'unlimited') {
            return { available: true, configured: true, source: 'unlimited_policy', reportedStock: null };
        }
        if (offer.inventory_type === 'locally_owned') {
            return {
                available: offer.available_quantity >= quantity,
                configured: true,
                source: 'local_ledger',
                reportedStock: offer.available_quantity,
            };
        }

        if (!this.isLiveConfigured()) {
            return {
                available: offer.stock_status !== 'out_of_stock',
                configured: false,
                source: 'cached_offer_status',
                reportedStock: offer.available_quantity,
                note: 'API تأمین‌کننده پیکربندی نشده است؛ وضعیت بر اساس آخرین داده ثبت‌شده بررسی شد.',
            };
        }

        const { baseUrl, apiKey } = this.getResolvedConfig();
        const endpoint = assertSafeExternalUrl(
            `${baseUrl.replace(/\/+$/, '')}/products/${encodeURIComponent(offer.external_product_id || '')}/availability`,
        );

        const res = await fetchWithRetry(endpoint.toString(), {
            method: 'GET',
            headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json' },
        });
        if (!res.ok) {
            throw new Error(`Supplier availability HTTP ${res.status}`);
        }
        const payload = await res.json();
        return {
            available: Boolean(payload.available) && Number(payload.stock ?? quantity) >= quantity,
            configured: true,
            source: 'live_api',
            reportedStock: payload.stock ?? null,
            wholesaleCost: payload.wholesale_cost ?? null,
        };
    }

    async syncOfferFromSupplier(offer) {
        if (!this.isLiveConfigured()) {
            return {
                synced: false,
                configured: false,
                reason: 'اتصال زنده API تأمین‌کننده تنظیم نشده است.',
            };
        }

        const check = await this.checkAvailability(offer, 1);
        this.logEvent('sync_offer', { offerId: offer.id, reportedStock: check.reportedStock });
        return {
            synced: true,
            configured: true,
            reportedStock: check.reportedStock,
            wholesaleCost: check.wholesaleCost ?? null,
            stockStatus: check.available ? 'in_stock' : 'out_of_stock',
        };
    }

    async submitFulfillment(offer, orderItem, order) {
        if (!this.isLiveConfigured()) {
            this.logEvent('fulfillment_queued_manual', { orderItemId: orderItem.id, reason: 'api_unconfigured' });
            return {
                submitted: false,
                state: 'pending_manual_fulfillment',
                mode: 'manual_queue',
                reference: null,
                message: 'اتصال خودکار API تأمین‌کننده پیکربندی نشده است؛ سفارش در صف تحویل دستی تیم عملیات قرار گرفت.',
            };
        }

        const { baseUrl, apiKey } = this.getResolvedConfig();
        const endpoint = assertSafeExternalUrl(`${baseUrl.replace(/\/+$/, '')}/fulfillments`);

        try {
            const res = await fetchWithRetry(endpoint.toString(), {
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${apiKey}`,
                    'Content-Type': 'application/json',
                    'Idempotency-Key': `nx-${order.order_number}-${orderItem.id}`,
                },
                body: JSON.stringify({
                    external_product_id: offer.external_product_id,
                    sku: orderItem.sku_snapshot,
                    quantity: orderItem.quantity,
                    target_account: order.target_account || order.customer_email,
                    order_reference: order.order_number,
                }),
            });

            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
                this.logEvent('fulfillment_api_rejected', { orderItemId: orderItem.id, status: res.status });
                return {
                    submitted: false,
                    state: 'failed_retryable',
                    mode: 'api_error',
                    reference: data.reference || null,
                    message: `خطای درگاه تأمین‌کننده (${res.status})؛ نیازمند بررسی تیم عملیات.`,
                };
            }

            this.logEvent('fulfillment_api_submitted', { orderItemId: orderItem.id, reference: data.reference });
            return {
                submitted: true,
                state: data.delivered && data.payload ? 'fulfilled' : 'processing',
                mode: 'api',
                reference: data.reference || `${this.supplier.code}-${orderItem.id}`,
                payload: data.payload || null,
                message: data.message || 'درخواست تحویل به تأمین‌کننده ارسال شد.',
            };
        } catch (err) {
            this.logEvent('fulfillment_api_timeout_or_error', { orderItemId: orderItem.id, error: err.message });
            return {
                submitted: false,
                state: 'failed_retryable',
                mode: 'api_timeout',
                reference: null,
                message: 'ارتباط با وب‌سرویس تأمین‌کننده برقرار نشد؛ سفارش به صف پیگیری دستی منتقل شد.',
            };
        }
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
