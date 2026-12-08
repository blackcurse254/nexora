import crypto from 'node:crypto';
import {
    carts,
    categories,
    coupons,
    dbLock,
    fulfillments,
    getStoreSettings,
    inventoryMovements,
    newsletterSubscribers,
    nextId,
    orderItems,
    orders,
    payments,
    persistChanges,
    products,
    productVariants,
    supplierOffers,
    suppliers,
    supplierTransactions,
    users,
} from '../store/data.js';
import { createSupplierAdapter, selectBestSupplierOffer } from '../integrations/suppliers.js';
import { decryptSecret, encryptSecret } from '../utils/crypto.js';
import { initiateGatewayPayment, tomanToRial } from './payments.js';
import { firestoreListCollection, firestoreUpsertDocument } from '../db/firestore-rest.js';

export const ALLOWED_ORDER_TRANSITIONS = Object.freeze({
    pending_payment: new Set(['paid', 'processing', 'cancelled']),
    paid: new Set(['processing', 'fulfilled', 'refunded']),
    processing: new Set(['fulfilled', 'cancelled', 'refunded']),
    fulfilled: new Set(['refunded']),
    cancelled: new Set([]),
    refunded: new Set([]),
});

export function canTransitionOrderStatus(fromStatus, toStatus) {
    if (fromStatus === toStatus) return true;
    return ALLOWED_ORDER_TRANSITIONS[fromStatus]?.has(toStatus) ?? false;
}

export function isVariantInStock(variantId) {
    const offers = [...supplierOffers.values()].filter((o) => {
        if (o.product_variant_id !== variantId || o.status !== 'active') return false;
        const supplier = suppliers.get(o.supplier_id);
        if (!supplier || supplier.status !== 'active') return false;
        if (o.inventory_type === 'locally_owned') return o.available_quantity > 0;
        if (o.inventory_type === 'supplier_managed') return o.stock_status !== 'out_of_stock';
        return true;
    });
    return offers.length > 0;
}

export function getVariantStockCount(variantId) {
    const offers = [...supplierOffers.values()].filter((o) => {
        if (o.product_variant_id !== variantId || o.status !== 'active') return false;
        const supplier = suppliers.get(o.supplier_id);
        return supplier && supplier.status === 'active';
    });
    if (!offers.length) return 0;
    if (offers.some((o) => o.inventory_type === 'unlimited')) return 999;
    let total = 0;
    for (const o of offers) {
        if (o.inventory_type === 'locally_owned') total += o.available_quantity;
        else if (o.stock_status !== 'out_of_stock') total += Math.max(1, o.available_quantity || 10);
    }
    return total;
}

export function getCategoryDescendantIds(rootCatId) {
    const ids = new Set([rootCatId]);
    let added = true;
    while (added) {
        added = false;
        for (const cat of categories.values()) {
            if (cat.status === 'active' && cat.parent_id && ids.has(cat.parent_id) && !ids.has(cat.id)) {
                ids.add(cat.id);
                added = true;
            }
        }
    }
    return ids;
}

export function getStorefrontCatalog() {
    const allCategories = [...categories.values()];
    const allProducts = [...products.values()].filter((p) => !p.deleted_at);
    const allVariants = [...productVariants.values()];

    const activeCategoryIds = new Set(
        allCategories.filter((c) => c.status === 'active').map((c) => c.id),
    );

    const visibleProducts = allProducts
        .filter((p) => p.status === 'active' && activeCategoryIds.has(p.category_id))
        .map((p) => {
            const category = categories.get(p.category_id);
            const variants = allVariants
                .filter((v) => v.product_id === p.id && v.status === 'active' && v.currency === 'IRT')
                .map((v) => ({
                    ...v,
                    in_stock: isVariantInStock(v.id),
                    stock_count: getVariantStockCount(v.id),
                }))
                .sort((a, b) => Number(a.retail_price) - Number(b.retail_price));

            const minPrice = variants.length ? Number(variants[0].retail_price) : 0;
            const hasDiscount = variants.some(
                (v) => v.compare_at_price && Number(v.compare_at_price) > Number(v.retail_price),
            );
            const inStock = variants.some((v) => v.in_stock);
            const hasInstant = variants.some((v) => v.delivery_mode === 'instant');

            return {
                ...p,
                category,
                variants,
                min_price: minPrice,
                has_discount: hasDiscount,
                in_stock: inStock,
                has_instant: hasInstant,
            };
        })
        .filter((p) => p.variants.length > 0);

    const visibleProductsForCategoryTree = (catId) => {
        const treeIds = getCategoryDescendantIds(catId);
        return visibleProducts.filter((p) => treeIds.has(p.category_id)).length;
    };

    const rootCategories = allCategories
        .filter((c) => c.status === 'active' && c.parent_id === null)
        .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name))
        .map((cat) => {
            const children = allCategories
                .filter((child) => child.status === 'active' && child.parent_id === cat.id)
                .sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name))
                .map((child) => ({
                    ...child,
                    products_count: visibleProductsForCategoryTree(child.id),
                }));

            return {
                ...cat,
                products_count: visibleProductsForCategoryTree(cat.id),
                children,
            };
        });

    return { categories: rootCategories, products: visibleProducts };
}

export function queryCatalogProducts({
    q = '',
    categorySlug = '',
    minPrice = null,
    maxPrice = null,
    inStockOnly = false,
    instantOnly = false,
    discountedOnly = false,
    sort = 'featured',
    page = 1,
    perPage = 9,
} = {}) {
    const { categories: rootCategories, products: visibleProducts } = getStorefrontCatalog();
    let list = [...visibleProducts];

    if (categorySlug) {
        const matchedCat = [...categories.values()].find(
            (c) => c.status === 'active' && c.slug === categorySlug,
        );
        if (matchedCat) {
            const ids = getCategoryDescendantIds(matchedCat.id);
            list = list.filter((p) => ids.has(p.category_id));
        } else {
            list = [];
        }
    }

    if (q && q.trim()) {
        const needle = q.trim().toLowerCase();
        list = list.filter(
            (p) =>
                p.name.toLowerCase().includes(needle) ||
                (p.name_en || '').toLowerCase().includes(needle) ||
                (p.short_description || '').toLowerCase().includes(needle) ||
                p.variants.some((v) => v.sku.toLowerCase().includes(needle) || v.name.toLowerCase().includes(needle)),
        );
    }

    if (minPrice !== null && Number.isFinite(minPrice) && minPrice > 0) {
        list = list.filter((p) => p.min_price >= minPrice);
    }
    if (maxPrice !== null && Number.isFinite(maxPrice) && maxPrice > 0) {
        list = list.filter((p) => p.min_price <= maxPrice);
    }
    if (inStockOnly) list = list.filter((p) => p.in_stock);
    if (instantOnly) list = list.filter((p) => p.has_instant);
    if (discountedOnly) list = list.filter((p) => p.has_discount);

    if (sort === 'price_asc') list.sort((a, b) => a.min_price - b.min_price);
    else if (sort === 'price_desc') list.sort((a, b) => b.min_price - a.min_price);
    else if (sort === 'bestselling') list.sort((a, b) => (b.sales_count || 0) - (a.sales_count || 0));
    else if (sort === 'newest') list.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    else {
        list.sort(
            (a, b) =>
                Number(b.is_featured) - Number(a.is_featured) ||
                (b.sales_count || 0) - (a.sales_count || 0),
        );
    }

    const total = list.length;
    const totalPages = Math.max(1, Math.ceil(total / perPage));
    const currentPage = Math.min(Math.max(1, page), totalPages);
    const offset = (currentPage - 1) * perPage;
    const items = list.slice(offset, offset + perPage);

    return { categories: rootCategories, items, total, currentPage, totalPages, perPage };
}

export function getCartForSession(cartKey) {
    if (!carts.has(cartKey)) {
        return {
            items: [],
            itemCount: 0,
            subtotal: 0,
            discount: 0,
            total: 0,
            coupon: null,
            couponCode: null,
        };
    }
    const raw = carts.get(cartKey);
    const hydratedItems = [];
    let subtotal = 0;

    for (const entry of raw.items) {
        const variant = productVariants.get(entry.variantId);
        const product = variant ? products.get(variant.product_id) : null;
        if (!variant || !product || product.deleted_at || product.status !== 'active' || variant.status !== 'active') {
            continue;
        }
        const unitPrice = Number(variant.retail_price);
        const lineTotal = unitPrice * entry.quantity;
        subtotal += lineTotal;
        hydratedItems.push({
            variantId: variant.id,
            productId: product.id,
            productSlug: product.slug,
            productName: product.name,
            productNameEn: product.name_en,
            productImage: product.image,
            variantName: variant.name,
            variantNameEn: variant.name_en,
            sku: variant.sku,
            deliveryMode: variant.delivery_mode,
            unitPrice,
            quantity: entry.quantity,
            lineTotal,
            inStock: isVariantInStock(variant.id),
            availableCount: getVariantStockCount(variant.id),
        });
    }

    const couponEvaluation = raw.couponCode
        ? validateCoupon(raw.couponCode, subtotal)
        : { valid: false, discount: 0, coupon: null };

    const discount = couponEvaluation.valid ? couponEvaluation.discount : 0;

    return {
        items: hydratedItems,
        itemCount: hydratedItems.reduce((acc, i) => acc + i.quantity, 0),
        subtotal,
        discount,
        total: Math.max(0, subtotal - discount),
        coupon: couponEvaluation.valid ? couponEvaluation.coupon : null,
        couponCode: couponEvaluation.valid ? raw.couponCode : null,
    };
}

export async function addItemToCart(cartKey, variantId, quantity = 1) {
    return dbLock.run(async () => {
        const variant = productVariants.get(Number(variantId));
        const product = variant ? products.get(variant.product_id) : null;
        if (!variant || !product || product.deleted_at || product.status !== 'active' || variant.status !== 'active') {
            return { ok: false, error: 'محصول یا گونه انتخابی معتبر نیست.' };
        }

        const qty = Math.max(1, Math.min(20, Number(quantity) || 1));
        if (!carts.has(cartKey)) {
            carts.set(cartKey, { cartKey, items: [], couponCode: null, updatedAt: new Date().toISOString() });
        }
        const cart = carts.get(cartKey);
        const existing = cart.items.find((i) => i.variantId === variant.id);
        const desiredQty = (existing ? existing.quantity : 0) + qty;

        const maxStock = getVariantStockCount(variant.id);
        if (maxStock <= 0) {
            return { ok: false, error: 'موجودی این گونه در حال حاضر به اتمام رسیده است.' };
        }
        if (desiredQty > maxStock) {
            return { ok: false, error: `حداکثر موجودی قابل سفارش برای این محصول ${maxStock} عدد است.` };
        }

        if (existing) existing.quantity = desiredQty;
        else cart.items.push({ variantId: variant.id, quantity: desiredQty });
        cart.updatedAt = new Date().toISOString();
        await persistChanges();
        return { ok: true };
    });
}

export async function updateCartItemQty(cartKey, variantId, quantity) {
    return dbLock.run(async () => {
        const cart = carts.get(cartKey);
        if (!cart) return { ok: false, error: 'سبد خرید خالی است.' };
        const vid = Number(variantId);
        const qty = Number(quantity);

        if (!Number.isInteger(qty) || qty <= 0) {
            cart.items = cart.items.filter((i) => i.variantId !== vid);
            cart.updatedAt = new Date().toISOString();
            await persistChanges();
            return { ok: true };
        }

        const maxStock = getVariantStockCount(vid);
        if (qty > maxStock) {
            return { ok: false, error: `حداکثر موجودی قابل سفارش ${maxStock} عدد است.` };
        }

        const existing = cart.items.find((i) => i.variantId === vid);
        if (existing) {
            existing.quantity = Math.min(20, qty);
            cart.updatedAt = new Date().toISOString();
            await persistChanges();
        }
        return { ok: true };
    });
}

export async function removeCartItem(cartKey, variantId) {
    return dbLock.run(async () => {
        const cart = carts.get(cartKey);
        if (!cart) return;
        cart.items = cart.items.filter((i) => i.variantId !== Number(variantId));
        cart.updatedAt = new Date().toISOString();
        await persistChanges();
    });
}

export async function clearCart(cartKey) {
    carts.delete(cartKey);
    await persistChanges();
}

export function validateCoupon(code, subtotal) {
    const normalized = String(code || '').trim().toUpperCase();
    if (!normalized) return { valid: false, error: 'کد تخفیف وارد نشده است.', discount: 0 };

    const coupon = [...coupons.values()].find((c) => c.code.toUpperCase() === normalized);
    if (!coupon || coupon.status !== 'active') {
        return { valid: false, error: 'کد تخفیف معتبر یا فعال نیست.', discount: 0 };
    }
    if (coupon.expires_at && new Date(coupon.expires_at) < new Date()) {
        return { valid: false, error: 'مهلت استفاده از این کد تخفیف به پایان رسیده است.', discount: 0 };
    }
    if (coupon.max_uses && coupon.used_count >= coupon.max_uses) {
        return { valid: false, error: 'ظرفیت استفاده از این کد تخفیف تکمیل شده است.', discount: 0 };
    }
    if (subtotal < (coupon.min_order_toman || 0)) {
        return {
            valid: false,
            error: `حداقل مبلغ سبد خرید برای این کد ${Number(coupon.min_order_toman).toLocaleString('fa-IR')} تومان است.`,
            discount: 0,
        };
    }

    let discount = coupon.type === 'percent'
        ? Math.floor((subtotal * Number(coupon.value)) / 100)
        : Number(coupon.value);

    if (coupon.max_discount_toman) {
        discount = Math.min(discount, Number(coupon.max_discount_toman));
    }
    discount = Math.min(discount, subtotal);

    return { valid: true, discount, coupon };
}

export async function applyCouponToCart(cartKey, code) {
    return dbLock.run(async () => {
        const cartSummary = getCartForSession(cartKey);
        if (!cartSummary.items.length) {
            return { ok: false, error: 'سبد خرید خالی است.' };
        }
        const result = validateCoupon(code, cartSummary.subtotal);
        if (!result.valid) {
            return { ok: false, error: result.error };
        }
        carts.get(cartKey).couponCode = result.coupon.code;
        await persistChanges();
        return { ok: true, coupon: result.coupon, discount: result.discount };
    });
}

export async function removeCouponFromCart(cartKey) {
    return dbLock.run(async () => {
        const raw = carts.get(cartKey);
        if (raw) {
            raw.couponCode = null;
            await persistChanges();
        }
    });
}

function releaseOrderReservationsInMemory(order, reasonPrefix, actorUserId = null) {
    const now = new Date().toISOString();
    const items = [...orderItems.values()].filter((oi) => oi.order_id === order.id);

    for (const oi of items) {
        const offer = supplierOffers.get(oi.supplier_offer_id);
        if (offer && offer.inventory_type === 'locally_owned' && offer.reserved_quantity >= oi.quantity) {
            offer.reserved_quantity -= oi.quantity;
            offer.available_quantity += oi.quantity;
            offer.stock_quantity = offer.available_quantity + offer.reserved_quantity;
            offer.stock_status = offer.available_quantity > 0 ? 'in_stock' : 'out_of_stock';

            const mid = nextId('movement');
            inventoryMovements.set(mid, {
                id: mid,
                supplier_offer_id: offer.id,
                type: reasonPrefix === 'expired' ? 'expiration_release' : 'release',
                quantity: oi.quantity,
                available_after: offer.available_quantity,
                reserved_after: offer.reserved_quantity,
                sold_after: offer.sold_quantity,
                reason: `${reasonPrefix === 'expired' ? 'انقضای رزرو' : 'لغو'} سفارش ${order.order_number}`,
                created_by: actorUserId,
                created_at: now,
            });
        }

        const f = [...fulfillments.values()].find((fl) => fl.order_item_id === oi.id);
        if (f && f.status !== 'fulfilled') {
            f.status = 'cancelled';
            f.updated_at = now;
        }
    }

    order.status = 'cancelled';
    order.updated_at = now;
    if (reasonPrefix === 'expired') {
        order.notes = 'رزرو موجودی به دلیل اتمام مهلت پرداخت آزاد شد.';
    }

    const payment = [...payments.values()].find((p) => p.order_id === order.id);
    if (payment && payment.status === 'pending') {
        payment.status = 'failed';
    }
}

export async function releaseExpiredReservations(nowDate = new Date()) {
    return dbLock.run(async () => {
        const nowMs = nowDate.getTime();
        let releasedCount = 0;

        for (const order of orders.values()) {
            if (order.status === 'pending_payment' && order.reservation_expires_at) {
                const expMs = new Date(order.reservation_expires_at).getTime();
                if (expMs <= nowMs) {
                    releaseOrderReservationsInMemory(order, 'expired', null);
                    releasedCount += 1;
                }
            }
        }

        if (releasedCount > 0) {
            await persistChanges();
        }
        return { releasedCount };
    });
}

export async function createOrderFromCart({
    cartKey,
    user = null,
    customerName,
    customerEmail,
    targetAccount,
    gateway = 'zarinpal',
    idempotencyKey,
    baseUrl,
    fetchImpl = fetch,
}) {
    // Lazily release any expired reservations before validating stock
    await releaseExpiredReservations();

    return dbLock.run(async () => {
        const settings = getStoreSettings();
        const idemKey = String(idempotencyKey || '').trim();
        if (idemKey) {
            const existingOrder = [...orders.values()].find((o) => o.idempotency_key === idemKey);
            if (existingOrder) {
                const existingPayment = [...payments.values()].find((p) => p.order_id === existingOrder.id);
                return {
                    ok: true,
                    replayed: true,
                    order: existingOrder,
                    payment: existingPayment,
                    redirectUrl: existingPayment?.redirect_url
                        || (existingPayment
                            ? `${baseUrl}/payments/sandbox/${encodeURIComponent(existingPayment.authority)}`
                            : `${baseUrl}/orders/${encodeURIComponent(existingOrder.order_number)}`),
                };
            }
        }

        const cart = getCartForSession(cartKey);
        if (!cart.items.length) {
            return { ok: false, error: 'سبد خرید شما خالی است.' };
        }

        // Phase 1: Select offers and validate availability atomically
        const selectedAllocations = [];
        for (const item of cart.items) {
            const selection = selectBestSupplierOffer(item.variantId, item.quantity, {
                suppliers,
                supplierOffers,
                preferReliability: settings.prefer_supplier_reliability !== false,
            });
            if (!selection) {
                return {
                    ok: false,
                    error: `موجودی تأمین‌کننده برای «${item.productName} — ${item.variantName}» کافی نیست.`,
                };
            }
            selectedAllocations.push({ item, selection });
        }

        // Phase 2: Reserve locally_owned stock atomically (never negative)
        const reservedSnapshots = [];
        try {
            for (const { item, selection } of selectedAllocations) {
                const { offer } = selection;
                if (offer.inventory_type === 'locally_owned') {
                    if (offer.available_quantity < item.quantity) {
                        throw new Error(`موجودی «${item.productName}» حین ثبت سفارش کافی نبود.`);
                    }
                    offer.available_quantity -= item.quantity;
                    offer.reserved_quantity += item.quantity;
                    offer.stock_quantity = offer.available_quantity + offer.reserved_quantity;
                    offer.stock_status = offer.available_quantity > 0 ? 'in_stock' : 'out_of_stock';
                    reservedSnapshots.push({ offer, qty: item.quantity });
                }
            }
        } catch (err) {
            for (const snap of reservedSnapshots) {
                snap.offer.available_quantity += snap.qty;
                snap.offer.reserved_quantity = Math.max(0, snap.offer.reserved_quantity - snap.qty);
                snap.offer.stock_quantity = snap.offer.available_quantity + snap.offer.reserved_quantity;
                snap.offer.stock_status = snap.offer.available_quantity > 0 ? 'in_stock' : 'out_of_stock';
            }
            return { ok: false, error: err.message };
        }

        const orderId = nextId('order');
        const orderNumber = `NX-2026-${1000 + orderId}`;
        const now = new Date();
        const nowIso = now.toISOString();
        const ttlMinutes = Math.max(5, Number(process.env.ORDER_RESERVATION_TTL_MINUTES) || 30);
        const expiresIso = new Date(now.getTime() + ttlMinutes * 60_000).toISOString();

        const order = {
            id: orderId,
            order_number: orderNumber,
            user_id: user ? user.id : null,
            customer_name: customerName,
            customer_email: customerEmail,
            target_account: targetAccount || customerEmail,
            idempotency_key: idemKey || crypto.randomBytes(12).toString('hex'),
            status: 'pending_payment',
            payment_status: 'unpaid',
            subtotal_toman: cart.subtotal.toFixed(2),
            discount_toman: cart.discount.toFixed(2),
            total_toman: cart.total.toFixed(2),
            coupon_code: cart.couponCode || null,
            notes: null,
            reservation_expires_at: expiresIso,
            created_at: nowIso,
            updated_at: nowIso,
        };

        // Initiate payment BEFORE finalizing order commit so gateway misconfiguration rolls back reservation cleanly
        let gatewayInfo;
        try {
            gatewayInfo = await initiateGatewayPayment({ order, gatewayCode: gateway, baseUrl, fetchImpl });
        } catch (err) {
            for (const snap of reservedSnapshots) {
                snap.offer.available_quantity += snap.qty;
                snap.offer.reserved_quantity = Math.max(0, snap.offer.reserved_quantity - snap.qty);
                snap.offer.stock_quantity = snap.offer.available_quantity + snap.offer.reserved_quantity;
                snap.offer.stock_status = snap.offer.available_quantity > 0 ? 'in_stock' : 'out_of_stock';
            }
            return { ok: false, error: err.message };
        }

        orders.set(orderId, order);
        if (cart.coupon) {
            cart.coupon.used_count += 1;
        }

        for (const { item, selection } of selectedAllocations) {
            const { offer, supplier } = selection;
            const oiId = nextId('orderItem');
            orderItems.set(oiId, {
                id: oiId,
                order_id: orderId,
                product_id: item.productId,
                product_variant_id: item.variantId,
                supplier_offer_id: offer.id,
                supplier_id: supplier.id,
                supplier_code_snapshot: supplier.code,
                product_name_snapshot: item.productName,
                variant_name_snapshot: item.variantName,
                sku_snapshot: item.sku,
                quantity: item.quantity,
                unit_retail_price: item.unitPrice.toFixed(2),
                unit_wholesale_cost_snapshot: offer.wholesale_cost,
                wholesale_currency_snapshot: offer.currency,
                line_total_toman: item.lineTotal.toFixed(2),
                delivery_mode: item.deliveryMode || 'manual',
            });

            if (offer.inventory_type === 'locally_owned') {
                const mid = nextId('movement');
                inventoryMovements.set(mid, {
                    id: mid,
                    supplier_offer_id: offer.id,
                    type: 'reservation',
                    quantity: -item.quantity,
                    available_after: offer.available_quantity,
                    reserved_after: offer.reserved_quantity,
                    sold_after: offer.sold_quantity,
                    reason: `رزرو برای سفارش ${orderNumber}`,
                    created_by: user ? user.id : null,
                    created_at: nowIso,
                });
            }

            const fId = nextId('fulfillment');
            fulfillments.set(fId, {
                id: fId,
                order_id: orderId,
                order_item_id: oiId,
                mode: item.deliveryMode || 'manual',
                status: 'pending_payment',
                encrypted_payload: null,
                notes: null,
                fulfilled_at: null,
                updated_at: nowIso,
            });
        }

        const paymentId = nextId('payment');
        const payment = {
            id: paymentId,
            order_id: orderId,
            gateway: gatewayInfo.gateway,
            authority: gatewayInfo.authority,
            ref_id: null,
            card_pan: null,
            amount_toman: order.total_toman,
            amount_rial: gatewayInfo.amountRial || tomanToRial(order.total_toman),
            status: 'pending',
            is_test_mode: gatewayInfo.isTestMode,
            redirect_url: gatewayInfo.redirectUrl,
            created_at: nowIso,
            paid_at: null,
        };
        payments.set(paymentId, payment);

        carts.delete(cartKey);
        await persistChanges();

        return {
            ok: true,
            replayed: false,
            order,
            payment,
            redirectUrl: gatewayInfo.redirectUrl,
        };
    });
}

export async function confirmPaymentByAuthority(authority, outcome = 'paid', verificationMeta = {}) {
    return dbLock.run(async () => {
        const payment = [...payments.values()].find((p) => p.authority === authority);
        if (!payment) return { ok: false, error: 'تراکنش پرداخت یافت نشد.' };

        const order = orders.get(payment.order_id);
        if (!order) return { ok: false, error: 'سفارش مرتبط یافت نشد.' };

        // Idempotent guard: already finalized paid
        if (payment.status === 'paid') {
            return { ok: true, idempotent: true, order, payment };
        }

        if (order.status === 'cancelled' || order.status === 'refunded') {
            return { ok: false, error: 'این سفارش پیش‌تر لغو یا منقضی شده است.' };
        }

        const now = new Date().toISOString();

        if (outcome !== 'paid') {
            payment.status = 'failed';
            order.payment_status = 'failed';
            order.updated_at = now;
            await persistChanges();
            return { ok: true, idempotent: false, order, payment };
        }

        payment.status = 'paid';
        payment.ref_id = verificationMeta.refId || `SANDBOX-REF-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
        payment.card_pan = verificationMeta.cardPan || null;
        payment.paid_at = now;
        order.payment_status = 'paid';
        order.reservation_expires_at = null;
        order.updated_at = now;

        const items = [...orderItems.values()].filter((oi) => oi.order_id === order.id);
        let allFulfilled = true;

        for (const oi of items) {
            const offer = supplierOffers.get(oi.supplier_offer_id);
            const supplier = suppliers.get(oi.supplier_id);
            const product = products.get(oi.product_id);
            if (product) product.sales_count = (product.sales_count || 0) + oi.quantity;

            if (offer) {
                if (offer.inventory_type === 'locally_owned') {
                    offer.reserved_quantity = Math.max(0, offer.reserved_quantity - oi.quantity);
                    offer.sold_quantity += oi.quantity;
                    offer.stock_quantity = offer.available_quantity + offer.reserved_quantity;
                    const mid = nextId('movement');
                    inventoryMovements.set(mid, {
                        id: mid,
                        supplier_offer_id: offer.id,
                        type: 'sale',
                        quantity: -oi.quantity,
                        available_after: offer.available_quantity,
                        reserved_after: offer.reserved_quantity,
                        sold_after: offer.sold_quantity,
                        reason: `فروش قطعی سفارش ${order.order_number}`,
                        created_by: order.user_id,
                        created_at: now,
                    });
                } else {
                    offer.sold_quantity += oi.quantity;
                }
            }

            const adapter = createSupplierAdapter(supplier);
            const adapterResult = adapter
                ? await adapter.submitFulfillment(offer || {}, oi, order)
                : { submitted: false, state: 'pending_manual_fulfillment', mode: 'manual_queue', reference: null, message: 'در صف تحویل دستی تیم عملیات.' };

            supplierTransactions.set(`tx-${order.id}-${oi.id}`, {
                id: `tx-${order.id}-${oi.id}`,
                supplier_id: oi.supplier_id,
                order_item_id: oi.id,
                reference: adapterResult.reference,
                status: adapterResult.state,
                mode: adapterResult.mode,
                created_at: now,
            });

            const fulfillment = [...fulfillments.values()].find((f) => f.order_item_id === oi.id);
            if (fulfillment) {
                if (adapterResult.submitted && adapterResult.state === 'fulfilled' && adapterResult.payload) {
                    fulfillment.encrypted_payload = encryptSecret(adapterResult.payload);
                    fulfillment.status = 'fulfilled';
                    fulfillment.fulfilled_at = now;
                    fulfillment.notes = adapterResult.message;
                } else {
                    fulfillment.status = 'processing';
                    fulfillment.notes = adapterResult.message;
                    allFulfilled = false;
                }
                fulfillment.updated_at = now;
            }
        }

        order.status = allFulfilled ? 'fulfilled' : 'processing';
        order.updated_at = now;
        await persistChanges();
        return { ok: true, idempotent: false, order, payment };
    });
}

export async function transitionOrderStatus(orderId, nextStatus, actorUserId = null) {
    return dbLock.run(async () => {
        const order = orders.get(Number(orderId));
        if (!order) return { ok: false, error: 'سفارش یافت نشد.' };

        if (!canTransitionOrderStatus(order.status, nextStatus)) {
            return {
                ok: false,
                error: `تغییر وضعیت از ${order.status} به ${nextStatus} مجاز نیست.`,
            };
        }

        if (nextStatus === 'cancelled') {
            releaseOrderReservationsInMemory(order, 'cancelled', actorUserId);
            await persistChanges();
            return { ok: true, order };
        }

        order.status = nextStatus;
        if (nextStatus === 'refunded') {
            order.payment_status = 'refunded';
            const payment = [...payments.values()].find((p) => p.order_id === order.id);
            if (payment) payment.status = 'refunded';
        }
        order.updated_at = new Date().toISOString();
        await persistChanges();
        return { ok: true, order };
    });
}

export async function cancelOrderAndReleaseStock(orderId, actorUserId = null) {
    return dbLock.run(async () => {
        const order = orders.get(Number(orderId));
        if (!order) return { ok: false, error: 'سفارش یافت نشد.' };
        if (order.status === 'cancelled' || order.status === 'refunded') {
            return { ok: true, idempotent: true, order };
        }
        if (order.status === 'fulfilled') {
            return { ok: false, error: 'سفارش تکمیل‌شده قابل لغو نیست؛ در صورت نیاز از وضعیت بازپرداخت استفاده کنید.' };
        }

        releaseOrderReservationsInMemory(order, 'cancelled', actorUserId);
        await persistChanges();
        return { ok: true, idempotent: false, order };
    });
}

export function hydrateOrderDetails(order, { includeWholesaleCost = false, includeDecryptedFulfillment = false } = {}) {
    if (!order) return null;
    const items = [...orderItems.values()]
        .filter((oi) => oi.order_id === order.id)
        .map((oi) => {
            const fulfillment = [...fulfillments.values()].find((f) => f.order_item_id === oi.id) || null;
            let decryptedPayload = null;
            if (includeDecryptedFulfillment && fulfillment?.encrypted_payload) {
                const raw = decryptSecret(fulfillment.encrypted_payload);
                try {
                    decryptedPayload = raw ? JSON.parse(raw) : null;
                } catch {
                    decryptedPayload = { raw };
                }
            }
            const safeItem = { ...oi };
            if (!includeWholesaleCost) {
                delete safeItem.unit_wholesale_cost_snapshot;
                delete safeItem.wholesale_currency_snapshot;
                delete safeItem.supplier_code_snapshot;
                delete safeItem.supplier_id;
                delete safeItem.supplier_offer_id;
            }
            return {
                ...safeItem,
                fulfillment: fulfillment
                    ? {
                          id: fulfillment.id,
                          mode: fulfillment.mode,
                          status: fulfillment.status,
                          notes: fulfillment.notes,
                          fulfilled_at: fulfillment.fulfilled_at,
                          payload: decryptedPayload,
                      }
                    : null,
            };
        });

    const payment = [...payments.values()].find((p) => p.order_id === order.id) || null;
    return { ...order, items, payment };
}

export function getAdminMetrics() {
    const allOrders = [...orders.values()];
    const paidOrders = allOrders.filter(
        (o) => ['paid', 'processing', 'fulfilled'].includes(o.status) || o.payment_status === 'paid',
    );
    const pendingOrders = allOrders.filter((o) => o.status === 'pending_payment' || o.status === 'processing');
    const completedOrders = allOrders.filter((o) => o.status === 'fulfilled');
    const totalSales = paidOrders.reduce((acc, o) => acc + Number(o.total_toman || 0), 0);

    const activeProducts = [...products.values()].filter((p) => !p.deleted_at && p.status === 'active');
    const archivedProducts = [...products.values()].filter((p) => Boolean(p.deleted_at));
    const activeSuppliers = [...suppliers.values()].filter((s) => s.status === 'active');
    const lowStockOffers = [...supplierOffers.values()].filter(
        (o) => o.status === 'active' && o.inventory_type === 'locally_owned' && o.available_quantity <= 10,
    );

    const bestSellers = [...products.values()]
        .filter((p) => !p.deleted_at)
        .sort((a, b) => (b.sales_count || 0) - (a.sales_count || 0))
        .slice(0, 5);

    const statusCounts = {
        pending_payment: allOrders.filter((o) => o.status === 'pending_payment').length,
        processing: allOrders.filter((o) => o.status === 'processing').length,
        fulfilled: completedOrders.length,
        cancelled: allOrders.filter((o) => o.status === 'cancelled').length,
    };

    const recentOrders = allOrders
        .slice()
        .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
        .slice(0, 6);

    return {
        totalSales,
        orderCount: allOrders.length,
        pendingOrdersCount: pendingOrders.length,
        completedOrdersCount: completedOrders.length,
        activeProductsCount: activeProducts.length,
        archivedProductsCount: archivedProducts.length,
        categoryCount: categories.size,
        supplierCount: suppliers.size,
        activeSupplierCount: activeSuppliers.length,
        activeOfferCount: [...supplierOffers.values()].filter((o) => o.status === 'active').length,
        lowStockCount: lowStockOffers.length,
        customerCount: [...users.values()].filter((u) => !u.is_admin && u.role !== 'admin').length,
        bestSellers,
        statusCounts,
        recentOrders,
    };
}

export async function subscribeNewsletter(email) {
    return dbLock.run(async () => {
        const clean = String(email || '').trim().toLowerCase();
        const exists = [...newsletterSubscribers.values()].some((n) => n.email === clean);
        if (exists) return { ok: true, already: true };
        const id = nextId('newsletter');
        newsletterSubscribers.set(id, { id, email: clean, created_at: new Date().toISOString() });
        await persistChanges();
        return { ok: true, already: false };
    });
}

export async function syncCatalogToFirestore(idToken) {
    if (!idToken) return { ok: false, error: 'نیاز به نشست احراز هویت Firebase دارید.' };
    const now = new Date();
    let count = 0;

    for (const cat of categories.values()) {
        const ok = await firestoreUpsertDocument(
            'categories',
            `cat_${cat.id}`,
            {
                name: cat.name,
                slug: cat.slug,
                description: cat.description || '',
                parentId: cat.parent_id ? `cat_${cat.parent_id}` : null,
                imagePath: cat.image_path || null,
                status: cat.status,
                sortOrder: cat.sort_order,
                updatedAt: now,
            },
            idToken,
        );
        if (ok) count += 1;
    }

    for (const prod of products.values()) {
        const ok = await firestoreUpsertDocument(
            'products',
            `prod_${prod.id}`,
            {
                categoryId: `cat_${prod.category_id}`,
                name: prod.name,
                slug: prod.slug,
                shortDescription: prod.short_description || '',
                description: prod.description || '',
                image: prod.image || null,
                status: prod.deleted_at ? 'archived' : prod.status,
                isFeatured: Boolean(prod.is_featured),
                isNewArrival: Boolean(prod.is_new_arrival),
                salesCount: prod.sales_count || 0,
                updatedAt: now,
            },
            idToken,
        );
        if (ok) count += 1;
    }

    for (const variant of productVariants.values()) {
        const ok = await firestoreUpsertDocument(
            'product_variants',
            `var_${variant.id}`,
            {
                productId: `prod_${variant.product_id}`,
                name: variant.name,
                sku: variant.sku,
                retailPrice: Number(variant.retail_price),
                compareAtPrice: variant.compare_at_price ? Number(variant.compare_at_price) : null,
                currency: 'IRT',
                status: variant.status,
                deliveryMode: variant.delivery_mode || 'manual',
                updatedAt: now,
            },
            idToken,
        );
        if (ok) count += 1;
    }

    return { ok: count > 0, syncedDocuments: count };
}

export async function syncOrderToFirestore(order, firebaseUid, idToken) {
    if (!idToken || !firebaseUid) return false;
    return firestoreUpsertDocument(
        'orders',
        `order_${order.id}`,
        {
            orderNumber: order.order_number,
            userId: firebaseUid,
            idempotencyKey: order.idempotency_key,
            status: order.status,
            paymentStatus: order.payment_status,
            subtotalToman: Number(order.subtotal_toman),
            discountToman: Number(order.discount_toman || 0),
            totalToman: Number(order.total_toman),
            couponCode: order.coupon_code || null,
            createdAt: new Date(order.created_at),
            updatedAt: new Date(order.updated_at),
        },
        idToken,
    );
}

export async function checkFirestoreHealth() {
    try {
        await firestoreListCollection('categories');
        return { connected: true };
    } catch (err) {
        return { connected: false, reason: err.message };
    }
}
