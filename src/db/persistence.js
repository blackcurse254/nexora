import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';
import { getApps, getApp, initializeApp as initializeAdminApp } from 'firebase-admin/app';
import { getFirestore as getAdminFirestore } from 'firebase-admin/firestore';
import { getPostgresConfig } from './postgres-adapter.js';
import { getFirebaseClientConfig } from './firestore-rest.js';
import { createInitialCatalogSeed } from '../store/seed-catalog.js';
import { hashPassword } from '../utils/crypto.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.resolve(__dirname, './migrations');

class MutexQueue {
    constructor() {
        this._tail = Promise.resolve();
    }
    run(task) {
        const next = this._tail.then(() => task());
        this._tail = next.catch(() => {});
        return next;
    }
}

export const dbLock = new MutexQueue();

export const storeState = {
    backend: 'uninitialized',
    pool: null,
    pgSslEnabled: false,
    appliedMigrations: [],
    firestoreDb: null,
    dataFilePath: path.resolve(process.cwd(), process.env.NEXORA_DATA_FILE || './storage/nexora-db.json'),
    nextIds: {},
    users: new Map(),
    sessions: new Map(),
    carts: new Map(),
    categories: new Map(),
    products: new Map(),
    productVariants: new Map(),
    suppliers: new Map(),
    supplierOffers: new Map(),
    inventoryMovements: new Map(),
    supplierTransactions: new Map(),
    coupons: new Map(),
    orders: new Map(),
    orderItems: new Map(),
    payments: new Map(),
    fulfillments: new Map(),
    newsletterSubscribers: new Map(),
    storeSettings: {},
};

function hydrateMapsFromSnapshot(snap) {
    storeState.nextIds = { ...snap.nextIds };
    storeState.storeSettings = { ...snap.storeSettings };

    const loadMap = (map, arr, keyField = 'id') => {
        map.clear();
        for (const item of arr || []) {
            map.set(item[keyField], item);
        }
    };

    loadMap(storeState.users, snap.users, 'id');
    loadMap(storeState.sessions, snap.sessions, 'sid');
    loadMap(storeState.carts, snap.carts, 'cartKey');
    loadMap(storeState.categories, snap.categories, 'id');
    loadMap(storeState.products, snap.products, 'id');
    loadMap(storeState.productVariants, snap.productVariants, 'id');
    loadMap(storeState.suppliers, snap.suppliers, 'id');
    loadMap(storeState.supplierOffers, snap.supplierOffers, 'id');
    loadMap(storeState.inventoryMovements, snap.inventoryMovements, 'id');
    loadMap(storeState.supplierTransactions, snap.supplierTransactions, 'id');
    loadMap(storeState.coupons, snap.coupons, 'id');
    loadMap(storeState.orders, snap.orders, 'id');
    loadMap(storeState.orderItems, snap.orderItems, 'id');
    loadMap(storeState.payments, snap.payments, 'id');
    loadMap(storeState.fulfillments, snap.fulfillments, 'id');
    loadMap(storeState.newsletterSubscribers, snap.newsletterSubscribers, 'id');
}

export function serializeStoreSnapshot() {
    return {
        nextIds: storeState.nextIds,
        storeSettings: storeState.storeSettings,
        users: [...storeState.users.values()],
        sessions: [...storeState.sessions.values()],
        carts: [...storeState.carts.entries()].map(([cartKey, val]) => ({ ...val, cartKey })),
        categories: [...storeState.categories.values()],
        products: [...storeState.products.values()],
        productVariants: [...storeState.productVariants.values()],
        suppliers: [...storeState.suppliers.values()],
        supplierOffers: [...storeState.supplierOffers.values()],
        inventoryMovements: [...storeState.inventoryMovements.values()],
        supplierTransactions: [...storeState.supplierTransactions.values()],
        coupons: [...storeState.coupons.values()],
        orders: [...storeState.orders.values()],
        orderItems: [...storeState.orderItems.values()],
        payments: [...storeState.payments.values()],
        fulfillments: [...storeState.fulfillments.values()],
        newsletterSubscribers: [...storeState.newsletterSubscribers.values()],
    };
}

function writeAtomicFileSync(targetPath, dataObj) {
    const dir = path.dirname(targetPath);
    fs.mkdirSync(dir, { recursive: true });
    const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(dataObj, null, 2), { mode: 0o600 });
    fs.renameSync(tmpPath, targetPath);
}

export async function runPostgresMigrations(pool, dirPath = migrationsDir) {
    await pool.query(`
        CREATE TABLE IF NOT EXISTS schema_migrations (
            version VARCHAR(128) PRIMARY KEY,
            checksum VARCHAR(64) NOT NULL,
            applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
    `);

    const existingRes = await pool.query('SELECT version, checksum FROM schema_migrations ORDER BY version ASC');
    const appliedMap = new Map(existingRes.rows.map((r) => [r.version, r.checksum]));

    const files = fs
        .readdirSync(dirPath)
        .filter((f) => f.endsWith('.sql'))
        .sort((a, b) => a.localeCompare(b));

    const appliedNow = [];
    for (const file of files) {
        const sql = fs.readFileSync(path.join(dirPath, file), 'utf8');
        const checksum = crypto.createHash('sha256').update(sql).digest('hex');

        if (appliedMap.has(file)) {
            if (appliedMap.get(file) !== checksum) {
                console.warn(`[Migrations] Checksum mismatch for previously applied migration ${file}; skipping destructive re-run.`);
            }
            continue;
        }

        const client = await pool.connect();
        try {
            await client.query('BEGIN');
            await client.query(sql);
            await client.query(
                `INSERT INTO schema_migrations (version, checksum)
                 VALUES ($1, $2)
                 ON CONFLICT (version) DO NOTHING`,
                [file, checksum],
            );
            await client.query('COMMIT');
            appliedMap.set(file, checksum);
            appliedNow.push(file);
        } catch (err) {
            try {
                await client.query('ROLLBACK');
            } catch {}
            throw err;
        } finally {
            client.release();
        }
    }

    const allApplied = [...appliedMap.keys()].sort((a, b) => a.localeCompare(b));
    storeState.appliedMigrations = allApplied;
    return { applied: allApplied, newlyApplied: appliedNow };
}

export async function syncPostgresSnapshot(pool, snap) {
    const client = await pool.connect();
    try {
        await client.query('BEGIN');

        await client.query(
            `INSERT INTO nexora_kv_state (id, snapshot, updated_at)
             VALUES ($1, $2::jsonb, NOW())
             ON CONFLICT (id) DO UPDATE SET snapshot = EXCLUDED.snapshot, updated_at = NOW()`,
            [1, JSON.stringify(snap)],
        );

        const st = snap.storeSettings || {};
        await client.query(
            `INSERT INTO store_settings (id, store_name, store_name_en, support_email, support_phone, support_telegram, payment_test_mode, prefer_supplier_reliability, newsletter_enabled, admin_bootstrapped, updated_at)
             VALUES (1, $1, $2, $3, $4, $5, $6, $7, $8, $9, NOW())
             ON CONFLICT (id) DO UPDATE SET
                store_name = EXCLUDED.store_name,
                store_name_en = EXCLUDED.store_name_en,
                support_email = EXCLUDED.support_email,
                support_phone = EXCLUDED.support_phone,
                support_telegram = EXCLUDED.support_telegram,
                payment_test_mode = EXCLUDED.payment_test_mode,
                prefer_supplier_reliability = EXCLUDED.prefer_supplier_reliability,
                newsletter_enabled = EXCLUDED.newsletter_enabled,
                admin_bootstrapped = EXCLUDED.admin_bootstrapped,
                updated_at = NOW()`,
            [
                st.store_name || 'نکسورا | NEXORA',
                st.store_name_en || 'NEXORA Digital Commerce',
                st.support_email || null,
                st.support_phone || null,
                st.support_telegram || null,
                Boolean(st.payment_test_mode),
                st.prefer_supplier_reliability !== false,
                st.newsletter_enabled !== false,
                Boolean(st.admin_bootstrapped),
            ],
        );

        for (const u of snap.users || []) {
            await client.query(
                `INSERT INTO users (id, firebase_uid, name, email, phone, password_hash, role, is_admin, preferred_locale, email_verified_at, created_at)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
                 ON CONFLICT (id) DO UPDATE SET
                    firebase_uid = EXCLUDED.firebase_uid,
                    name = EXCLUDED.name,
                    email = EXCLUDED.email,
                    phone = EXCLUDED.phone,
                    password_hash = EXCLUDED.password_hash,
                    role = EXCLUDED.role,
                    is_admin = EXCLUDED.is_admin,
                    preferred_locale = EXCLUDED.preferred_locale,
                    email_verified_at = EXCLUDED.email_verified_at,
                    updated_at = NOW()`,
                [
                    u.id,
                    u.uid || null,
                    u.name,
                    u.email,
                    u.phone || null,
                    u.password_hash || '',
                    u.role || (u.is_admin ? 'admin' : 'customer'),
                    Boolean(u.is_admin),
                    u.preferred_locale || 'fa',
                    u.email_verified_at || null,
                    u.created_at || new Date().toISOString(),
                ],
            );
        }

        // Insert parent categories before child categories to satisfy parent_id FK
        const sortedCategories = [...(snap.categories || [])].sort(
            (a, b) => (a.parent_id ? 1 : 0) - (b.parent_id ? 1 : 0) || a.id - b.id,
        );
        for (const c of sortedCategories) {
            await client.query(
                `INSERT INTO categories (id, name, name_en, slug, description, description_en, parent_id, image_path, status, sort_order)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
                 ON CONFLICT (id) DO UPDATE SET
                    name = EXCLUDED.name,
                    name_en = EXCLUDED.name_en,
                    slug = EXCLUDED.slug,
                    description = EXCLUDED.description,
                    description_en = EXCLUDED.description_en,
                    parent_id = EXCLUDED.parent_id,
                    image_path = EXCLUDED.image_path,
                    status = EXCLUDED.status,
                    sort_order = EXCLUDED.sort_order,
                    updated_at = NOW()`,
                [
                    c.id,
                    c.name,
                    c.name_en || null,
                    c.slug,
                    c.description || null,
                    c.description_en || null,
                    c.parent_id || null,
                    c.image_path || null,
                    c.status || 'active',
                    Number(c.sort_order) || 0,
                ],
            );
        }

        for (const p of snap.products || []) {
            await client.query(
                `INSERT INTO products (id, category_id, name, name_en, slug, short_description, short_description_en, description, description_en, image, gallery, specs, status, is_featured, is_new_arrival, sales_count, deleted_at, created_at)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb, $12::jsonb, $13, $14, $15, $16, $17, $18)
                 ON CONFLICT (id) DO UPDATE SET
                    category_id = EXCLUDED.category_id,
                    name = EXCLUDED.name,
                    name_en = EXCLUDED.name_en,
                    slug = EXCLUDED.slug,
                    short_description = EXCLUDED.short_description,
                    short_description_en = EXCLUDED.short_description_en,
                    description = EXCLUDED.description,
                    description_en = EXCLUDED.description_en,
                    image = EXCLUDED.image,
                    gallery = EXCLUDED.gallery,
                    specs = EXCLUDED.specs,
                    status = EXCLUDED.status,
                    is_featured = EXCLUDED.is_featured,
                    is_new_arrival = EXCLUDED.is_new_arrival,
                    sales_count = EXCLUDED.sales_count,
                    deleted_at = EXCLUDED.deleted_at,
                    updated_at = NOW()`,
                [
                    p.id,
                    p.category_id,
                    p.name,
                    p.name_en || null,
                    p.slug,
                    p.short_description || null,
                    p.short_description_en || null,
                    p.description || null,
                    p.description_en || null,
                    p.image || null,
                    JSON.stringify(p.gallery || []),
                    JSON.stringify(p.specs || []),
                    p.status || 'draft',
                    Boolean(p.is_featured),
                    Boolean(p.is_new_arrival),
                    Number(p.sales_count) || 0,
                    p.deleted_at || null,
                    p.created_at || new Date().toISOString(),
                ],
            );
        }

        for (const v of snap.productVariants || []) {
            await client.query(
                `INSERT INTO product_variants (id, product_id, name, name_en, sku, attributes, retail_price, compare_at_price, currency, delivery_mode, status)
                 VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9, $10, $11)
                 ON CONFLICT (id) DO UPDATE SET
                    product_id = EXCLUDED.product_id,
                    name = EXCLUDED.name,
                    name_en = EXCLUDED.name_en,
                    sku = EXCLUDED.sku,
                    attributes = EXCLUDED.attributes,
                    retail_price = EXCLUDED.retail_price,
                    compare_at_price = EXCLUDED.compare_at_price,
                    currency = EXCLUDED.currency,
                    delivery_mode = EXCLUDED.delivery_mode,
                    status = EXCLUDED.status,
                    updated_at = NOW()`,
                [
                    v.id,
                    v.product_id,
                    v.name,
                    v.name_en || null,
                    v.sku,
                    JSON.stringify(v.attributes || {}),
                    v.retail_price,
                    v.compare_at_price ?? null,
                    v.currency || 'IRT',
                    v.delivery_mode || 'manual',
                    v.status || 'active',
                ],
            );
        }

        for (const s of snap.suppliers || []) {
            await client.query(
                `INSERT INTO suppliers (id, name, code, description, integration_type, status, priority, reliability_score, contact_information, encrypted_credentials, configuration)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11::jsonb)
                 ON CONFLICT (id) DO UPDATE SET
                    name = EXCLUDED.name,
                    code = EXCLUDED.code,
                    description = EXCLUDED.description,
                    integration_type = EXCLUDED.integration_type,
                    status = EXCLUDED.status,
                    priority = EXCLUDED.priority,
                    reliability_score = EXCLUDED.reliability_score,
                    contact_information = EXCLUDED.contact_information,
                    encrypted_credentials = EXCLUDED.encrypted_credentials,
                    configuration = EXCLUDED.configuration,
                    updated_at = NOW()`,
                [
                    s.id,
                    s.name,
                    s.code,
                    s.description || null,
                    s.integration_type || 'manual',
                    s.status || 'inactive',
                    Number(s.priority) || 100,
                    Number(s.reliability_score) || 100,
                    JSON.stringify(s.contact_information || {}),
                    s.encrypted_credentials || null,
                    JSON.stringify(s.configuration || {}),
                ],
            );
        }

        for (const o of snap.supplierOffers || []) {
            await client.query(
                `INSERT INTO supplier_offers (id, supplier_id, product_variant_id, external_product_id, wholesale_cost, currency, inventory_type, stock_quantity, available_quantity, reserved_quantity, sold_quantity, stock_status, fulfillment_type, priority, status)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
                 ON CONFLICT (id) DO UPDATE SET
                    supplier_id = EXCLUDED.supplier_id,
                    product_variant_id = EXCLUDED.product_variant_id,
                    external_product_id = EXCLUDED.external_product_id,
                    wholesale_cost = EXCLUDED.wholesale_cost,
                    currency = EXCLUDED.currency,
                    inventory_type = EXCLUDED.inventory_type,
                    stock_quantity = EXCLUDED.stock_quantity,
                    available_quantity = EXCLUDED.available_quantity,
                    reserved_quantity = EXCLUDED.reserved_quantity,
                    sold_quantity = EXCLUDED.sold_quantity,
                    stock_status = EXCLUDED.stock_status,
                    fulfillment_type = EXCLUDED.fulfillment_type,
                    priority = EXCLUDED.priority,
                    status = EXCLUDED.status,
                    updated_at = NOW()`,
                [
                    o.id,
                    o.supplier_id,
                    o.product_variant_id,
                    o.external_product_id || null,
                    o.wholesale_cost,
                    o.currency || 'USD',
                    o.inventory_type || 'supplier_managed',
                    Number(o.stock_quantity) || 0,
                    Math.max(0, Number(o.available_quantity) || 0),
                    Math.max(0, Number(o.reserved_quantity) || 0),
                    Math.max(0, Number(o.sold_quantity) || 0),
                    o.stock_status || 'out_of_stock',
                    o.fulfillment_type || 'manual',
                    Number(o.priority) || 100,
                    o.status || 'inactive',
                ],
            );
        }

        for (const c of snap.coupons || []) {
            await client.query(
                `INSERT INTO coupons (id, code, type, value, min_order_toman, max_discount_toman, max_uses, used_count, status, description, expires_at)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
                 ON CONFLICT (id) DO UPDATE SET
                    code = EXCLUDED.code,
                    type = EXCLUDED.type,
                    value = EXCLUDED.value,
                    min_order_toman = EXCLUDED.min_order_toman,
                    max_discount_toman = EXCLUDED.max_discount_toman,
                    max_uses = EXCLUDED.max_uses,
                    used_count = EXCLUDED.used_count,
                    status = EXCLUDED.status,
                    description = EXCLUDED.description,
                    expires_at = EXCLUDED.expires_at,
                    updated_at = NOW()`,
                [
                    c.id,
                    c.code,
                    c.type,
                    c.value,
                    c.min_order_toman ?? 0,
                    c.max_discount_toman ?? null,
                    c.max_uses ?? null,
                    Number(c.used_count) || 0,
                    c.status || 'active',
                    c.description || null,
                    c.expires_at || null,
                ],
            );
        }

        for (const ord of snap.orders || []) {
            await client.query(
                `INSERT INTO orders (id, order_number, user_id, idempotency_key, customer_name, customer_email, target_account, status, payment_status, subtotal_toman, discount_toman, total_toman, coupon_code, notes, reservation_expires_at, created_at, updated_at)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
                 ON CONFLICT (id) DO UPDATE SET
                    user_id = EXCLUDED.user_id,
                    customer_name = EXCLUDED.customer_name,
                    customer_email = EXCLUDED.customer_email,
                    target_account = EXCLUDED.target_account,
                    status = EXCLUDED.status,
                    payment_status = EXCLUDED.payment_status,
                    subtotal_toman = EXCLUDED.subtotal_toman,
                    discount_toman = EXCLUDED.discount_toman,
                    total_toman = EXCLUDED.total_toman,
                    coupon_code = EXCLUDED.coupon_code,
                    notes = EXCLUDED.notes,
                    reservation_expires_at = EXCLUDED.reservation_expires_at,
                    updated_at = EXCLUDED.updated_at`,
                [
                    ord.id,
                    ord.order_number,
                    ord.user_id || null,
                    ord.idempotency_key,
                    ord.customer_name,
                    ord.customer_email,
                    ord.target_account || null,
                    ord.status,
                    ord.payment_status,
                    ord.subtotal_toman,
                    ord.discount_toman ?? 0,
                    ord.total_toman,
                    ord.coupon_code || null,
                    ord.notes || null,
                    ord.reservation_expires_at || null,
                    ord.created_at || new Date().toISOString(),
                    ord.updated_at || new Date().toISOString(),
                ],
            );
        }

        for (const oi of snap.orderItems || []) {
            await client.query(
                `INSERT INTO order_items (id, order_id, product_id, product_variant_id, supplier_offer_id, supplier_id, supplier_code_snapshot, product_name_snapshot, variant_name_snapshot, sku_snapshot, unit_retail_price, unit_wholesale_cost_snapshot, wholesale_currency_snapshot, quantity, line_total_toman, delivery_mode)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
                 ON CONFLICT (id) DO UPDATE SET
                    quantity = EXCLUDED.quantity,
                    line_total_toman = EXCLUDED.line_total_toman,
                    delivery_mode = EXCLUDED.delivery_mode`,
                [
                    oi.id,
                    oi.order_id,
                    oi.product_id,
                    oi.product_variant_id,
                    oi.supplier_offer_id || null,
                    oi.supplier_id || null,
                    oi.supplier_code_snapshot || null,
                    oi.product_name_snapshot,
                    oi.variant_name_snapshot,
                    oi.sku_snapshot,
                    oi.unit_retail_price,
                    oi.unit_wholesale_cost_snapshot ?? null,
                    oi.wholesale_currency_snapshot || null,
                    oi.quantity,
                    oi.line_total_toman,
                    oi.delivery_mode || 'manual',
                ],
            );
        }

        for (const pay of snap.payments || []) {
            await client.query(
                `INSERT INTO payments (id, order_id, gateway, authority, ref_id, card_pan, amount_toman, amount_rial, status, is_test_mode, redirect_url, paid_at, created_at)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
                 ON CONFLICT (id) DO UPDATE SET
                    ref_id = EXCLUDED.ref_id,
                    card_pan = EXCLUDED.card_pan,
                    status = EXCLUDED.status,
                    redirect_url = EXCLUDED.redirect_url,
                    paid_at = EXCLUDED.paid_at`,
                [
                    pay.id,
                    pay.order_id,
                    pay.gateway,
                    pay.authority,
                    pay.ref_id || null,
                    pay.card_pan || null,
                    pay.amount_toman,
                    pay.amount_rial || 0,
                    pay.status,
                    Boolean(pay.is_test_mode),
                    pay.redirect_url || null,
                    pay.paid_at || null,
                    pay.created_at || new Date().toISOString(),
                ],
            );
        }

        for (const f of snap.fulfillments || []) {
            await client.query(
                `INSERT INTO fulfillments (id, order_id, order_item_id, mode, status, encrypted_payload, notes, fulfilled_at, updated_at)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
                 ON CONFLICT (id) DO UPDATE SET
                    mode = EXCLUDED.mode,
                    status = EXCLUDED.status,
                    encrypted_payload = EXCLUDED.encrypted_payload,
                    notes = EXCLUDED.notes,
                    fulfilled_at = EXCLUDED.fulfilled_at,
                    updated_at = EXCLUDED.updated_at`,
                [
                    f.id,
                    f.order_id,
                    f.order_item_id,
                    f.mode || 'manual',
                    f.status || 'pending_payment',
                    f.encrypted_payload || null,
                    f.notes || null,
                    f.fulfilled_at || null,
                    f.updated_at || new Date().toISOString(),
                ],
            );
        }

        for (const m of snap.inventoryMovements || []) {
            await client.query(
                `INSERT INTO inventory_movements (id, supplier_offer_id, type, quantity, available_after, reserved_after, sold_after, reason, created_by, created_at)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
                 ON CONFLICT (id) DO NOTHING`,
                [
                    m.id,
                    m.supplier_offer_id,
                    m.type,
                    m.quantity,
                    m.available_after,
                    m.reserved_after,
                    m.sold_after,
                    m.reason || null,
                    m.created_by || null,
                    m.created_at || new Date().toISOString(),
                ],
            );
        }

        for (const tx of snap.supplierTransactions || []) {
            await client.query(
                `INSERT INTO supplier_transactions (id, supplier_id, order_item_id, reference, status, mode, error_message, created_at)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
                 ON CONFLICT (id) DO UPDATE SET
                    reference = EXCLUDED.reference,
                    status = EXCLUDED.status,
                    mode = EXCLUDED.mode,
                    error_message = EXCLUDED.error_message`,
                [
                    tx.id,
                    tx.supplier_id,
                    tx.order_item_id,
                    tx.reference || null,
                    tx.status,
                    tx.mode,
                    tx.error_message || null,
                    tx.created_at || new Date().toISOString(),
                ],
            );
        }

        for (const n of snap.newsletterSubscribers || []) {
            await client.query(
                `INSERT INTO newsletter_subscribers (id, email, created_at)
                 VALUES ($1, $2, $3)
                 ON CONFLICT (id) DO UPDATE SET email = EXCLUDED.email`,
                [n.id, n.email, n.created_at || new Date().toISOString()],
            );
        }

        const activeSids = (snap.sessions || []).map((s) => s.sid);
        await client.query('DELETE FROM sessions WHERE NOT (sid = ANY($1::text[]))', [activeSids]);
        for (const s of snap.sessions || []) {
            const sessionPayload = {
                lang: s.lang || 'fa',
                csrfToken: s.csrfToken || null,
                flash: s.flash || {},
                guestOrderNumbers: s.guestOrderNumbers || [],
                firebaseUid: s.firebaseUid || null,
                firebaseIdToken: s.firebaseIdToken || null,
            };
            await client.query(
                `INSERT INTO sessions (sid, user_id, data, expires_at, created_at, updated_at)
                 VALUES ($1, $2, $3::jsonb, $4, $5, NOW())
                 ON CONFLICT (sid) DO UPDATE SET
                    user_id = EXCLUDED.user_id,
                    data = EXCLUDED.data,
                    expires_at = EXCLUDED.expires_at,
                    updated_at = NOW()`,
                [
                    s.sid,
                    s.userId || null,
                    JSON.stringify(sessionPayload),
                    s.expiresAt || new Date(Date.now() + 86_400_000).toISOString(),
                    s.createdAt || new Date().toISOString(),
                ],
            );
        }

        const activeCartKeys = (snap.carts || []).map((c) => c.cartKey);
        await client.query('DELETE FROM carts WHERE NOT (cart_key = ANY($1::text[]))', [activeCartKeys]);
        for (const c of snap.carts || []) {
            await client.query(
                `INSERT INTO carts (cart_key, items, coupon_code, updated_at)
                 VALUES ($1, $2::jsonb, $3, $4)
                 ON CONFLICT (cart_key) DO UPDATE SET
                    items = EXCLUDED.items,
                    coupon_code = EXCLUDED.coupon_code,
                    updated_at = EXCLUDED.updated_at`,
                [
                    c.cartKey,
                    JSON.stringify(c.items || []),
                    c.couponCode || null,
                    c.updatedAt || new Date().toISOString(),
                ],
            );
        }

        await client.query('COMMIT');
    } catch (err) {
        try {
            await client.query('ROLLBACK');
        } catch {}
        throw err;
    } finally {
        client.release();
    }
}

export async function persistChanges() {
    const snap = serializeStoreSnapshot();
    if (storeState.backend === 'postgres' && storeState.pool) {
        await syncPostgresSnapshot(storeState.pool, snap);
        return;
    }
    if (storeState.backend === 'firestore-admin' && storeState.firestoreDb) {
        await storeState.firestoreDb
            .collection('_nexora_internal')
            .doc('state_v1')
            .set({ snapshot: JSON.stringify(snap), updatedAt: new Date().toISOString() });
        return;
    }
    if (storeState.backend === 'file-ledger') {
        writeAtomicFileSync(storeState.dataFilePath, snap);
        return;
    }
    throw new Error('Cannot persist state: database backend is not initialized.');
}

async function applyEnvAdminBootstrap() {
    const envEmail = String(process.env.ADMIN_BOOTSTRAP_EMAIL || '').trim().toLowerCase();
    const envPassword = String(process.env.ADMIN_BOOTSTRAP_PASSWORD || '');
    const hasAdmin = [...storeState.users.values()].some((u) => u.is_admin || u.role === 'admin');
    if (hasAdmin) {
        storeState.storeSettings.admin_bootstrapped = true;
        return;
    }
    if (envEmail && envPassword.length >= 10) {
        const id = storeState.nextIds.user++;
        const now = new Date().toISOString();
        storeState.users.set(id, {
            id,
            uid: `admin-${id}`,
            name: 'مدیر سیستم نکسورا',
            email: envEmail,
            phone: null,
            password_hash: await hashPassword(envPassword),
            role: 'admin',
            is_admin: true,
            preferred_locale: 'fa',
            email_verified_at: now,
            created_at: now,
        });
        storeState.storeSettings.admin_bootstrapped = true;
        await persistChanges();
    }
}

export async function initializePersistence({ poolOverride = null } = {}) {
    const isProduction = process.env.NODE_ENV === 'production';
    const pgConfig = getPostgresConfig();
    const useFirestoreAdmin = process.env.FIREBASE_ADMIN_PERSISTENCE === 'true';

    if (pgConfig.configured || poolOverride) {
        const { configured: _ignored, ...poolOptions } = pgConfig;
        const pool = poolOverride || new Pool(poolOptions);
        if (typeof pool.on === 'function') {
            pool.on('error', (err) => {
                console.error('[PostgreSQL Pool Error]', err?.message || 'Unexpected pool client error');
            });
        }

        // Explicit connectivity probe before running migrations
        await pool.query('SELECT 1');
        const migrationStatus = await runPostgresMigrations(pool);

        const existing = await pool.query('SELECT snapshot FROM nexora_kv_state WHERE id = 1');
        storeState.pool = pool;
        storeState.pgSslEnabled = Boolean(pgConfig.ssl);
        storeState.backend = 'postgres';

        if (existing.rows.length && existing.rows[0].snapshot) {
            hydrateMapsFromSnapshot(existing.rows[0].snapshot);
        } else {
            hydrateMapsFromSnapshot(createInitialCatalogSeed());
            await persistChanges();
        }
        await applyEnvAdminBootstrap();
        return {
            backend: 'postgres',
            ssl: storeState.pgSslEnabled,
            migrationsApplied: migrationStatus.applied,
        };
    }

    if (useFirestoreAdmin) {
        const cfg = getFirebaseClientConfig();
        if (!cfg?.projectId) {
            throw new Error('FIREBASE_ADMIN_PERSISTENCE=true requires firebase-applet-config.json projectId.');
        }
        const adminApp = getApps().length ? getApp() : initializeAdminApp({ projectId: cfg.projectId });
        const db = cfg.firestoreDatabaseId && cfg.firestoreDatabaseId !== '(default)'
            ? getAdminFirestore(adminApp, cfg.firestoreDatabaseId)
            : getAdminFirestore(adminApp);

        const docSnap = await db.collection('_nexora_internal').doc('state_v1').get();
        storeState.firestoreDb = db;
        storeState.backend = 'firestore-admin';
        if (docSnap.exists && docSnap.data()?.snapshot) {
            hydrateMapsFromSnapshot(JSON.parse(docSnap.data().snapshot));
        } else {
            hydrateMapsFromSnapshot(createInitialCatalogSeed());
            await persistChanges();
        }
        await applyEnvAdminBootstrap();
        return { backend: 'firestore-admin' };
    }

    if (isProduction) {
        throw new Error(
            'FATAL: NODE_ENV=production requires persistent database configuration. Configure POSTGRES_URL (or SQL_HOST/SQL_USER/SQL_PASSWORD/SQL_DB_NAME) or FIREBASE_ADMIN_PERSISTENCE=true; refusing in-memory or JSON fallback in production.',
        );
    }

    // Non-production persistent disk ledger (falls back to os.tmpdir() if container storage path is read-only)
    storeState.backend = 'file-ledger';
    let initialSnap = null;
    if (fs.existsSync(storeState.dataFilePath)) {
        const raw = fs.readFileSync(storeState.dataFilePath, 'utf8');
        initialSnap = JSON.parse(raw);
    }
    if (initialSnap) {
        hydrateMapsFromSnapshot(initialSnap);
    } else {
        hydrateMapsFromSnapshot(createInitialCatalogSeed());
    }

    try {
        writeAtomicFileSync(storeState.dataFilePath, serializeStoreSnapshot());
    } catch (err) {
        const tmpLedgerPath = path.join(os.tmpdir(), 'nexora-db.json');
        console.warn(`[Persistence] Storage path not writable (${err.message}); using ${tmpLedgerPath}`);
        storeState.dataFilePath = tmpLedgerPath;
        if (fs.existsSync(tmpLedgerPath)) {
            hydrateMapsFromSnapshot(JSON.parse(fs.readFileSync(tmpLedgerPath, 'utf8')));
        } else {
            writeAtomicFileSync(tmpLedgerPath, serializeStoreSnapshot());
        }
    }

    await applyEnvAdminBootstrap();
    return { backend: 'file-ledger', file: storeState.dataFilePath };
}

export async function checkPersistenceHealth() {
    try {
        if (storeState.backend === 'postgres' && storeState.pool) {
            await storeState.pool.query('SELECT 1');
            return {
                ok: true,
                connected: true,
                backend: 'postgres',
                ssl: storeState.pgSslEnabled,
                migrationsApplied: storeState.appliedMigrations.length,
            };
        }
        if (storeState.backend === 'firestore-admin' && storeState.firestoreDb) {
            await storeState.firestoreDb.collection('test').doc('connection').get();
            return { ok: true, connected: true, backend: 'firestore-admin' };
        }
        if (storeState.backend === 'file-ledger') {
            return { ok: true, connected: true, backend: 'file-ledger', devOnly: true };
        }
        return { ok: false, connected: false, backend: storeState.backend };
    } catch {
        console.error('[Health] Database connectivity probe failed.');
        return { ok: false, connected: false, backend: storeState.backend };
    }
}
