import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { initializePersistence, persistChanges, storeState } from '../src/db/persistence.js';
import {
    addItemToCart,
    confirmPaymentByAuthority,
    createOrderFromCart,
    releaseExpiredReservations,
    transitionOrderStatus,
} from '../src/services/commerce.js';
import { hashPassword } from '../src/utils/crypto.js';

function createTempDbPath(name) {
    return path.join(os.tmpdir(), `nexora-${name}-${Date.now()}-${Math.random().toString(36).slice(2)}.json`);
}

function cleanupFile(p) {
    try { fs.unlinkSync(p); } catch {}
}

test('Persistence: survives server restart (cold re-hydration from storage)', async () => {
    const dbPath = createTempDbPath('persist');
    cleanupFile(dbPath);
    storeState.dataFilePath = dbPath;

    try {
        await initializePersistence();
        assert.equal(storeState.users.size, 0, 'Catalog seed must contain zero default users/credentials');

        const uid = storeState.nextIds.user++;
        storeState.users.set(uid, {
            id: uid,
            uid: `user-${uid}`,
            name: 'Persistent Buyer',
            email: 'persist@nexora.test',
            password_hash: await hashPassword('PersistPass123!'),
            role: 'customer',
            is_admin: false,
            created_at: new Date().toISOString(),
        });

        await addItemToCart(`user:${uid}`, 1, 1);
        const orderRes = await createOrderFromCart({
            cartKey: `user:${uid}`,
            user: storeState.users.get(uid),
            customerName: 'Persistent Buyer',
            customerEmail: 'persist@nexora.test',
            targetAccount: 'persist@nexora.test',
            gateway: 'zarinpal',
            idempotencyKey: 'persist-idem-1',
            baseUrl: 'http://127.0.0.1:3000',
        });
        assert.equal(orderRes.ok, true);
        await persistChanges();

        // Simulate full server wipe & cold boot
        storeState.users.clear();
        storeState.orders.clear();
        storeState.orderItems.clear();
        storeState.payments.clear();
        await initializePersistence();

        assert.equal(storeState.users.size, 1);
        assert.equal(storeState.users.get(uid).email, 'persist@nexora.test');
        assert.equal(storeState.orders.size, 1);
        const reloadedOrder = [...storeState.orders.values()][0];
        assert.equal(reloadedOrder.order_number, orderRes.order.order_number);
        assert.equal(reloadedOrder.total_toman, orderRes.order.total_toman);
    } finally {
        cleanupFile(dbPath);
    }
});

test('Inventory Concurrency: two concurrent checkouts for last 1 stock never oversell or go negative', async () => {
    const dbPath = createTempDbPath('concurrency');
    cleanupFile(dbPath);
    storeState.dataFilePath = dbPath;

    try {
        await initializePersistence();
        const offer = [...storeState.supplierOffers.values()].find((o) => o.product_variant_id === 2 && o.inventory_type === 'locally_owned');
        assert.ok(offer, 'Expected seeded locally_owned offer for variant 2');
        offer.available_quantity = 1;
        offer.reserved_quantity = 0;
        offer.stock_quantity = 1;
        offer.stock_status = 'in_stock';
        await persistChanges();

        await addItemToCart('sess:buyerA', 2, 1);
        await addItemToCart('sess:buyerB', 2, 1);

        const [resA, resB] = await Promise.all([
            createOrderFromCart({
                cartKey: 'sess:buyerA',
                customerName: 'Buyer A',
                customerEmail: 'a@example.com',
                targetAccount: 'a@example.com',
                gateway: 'zarinpal',
                idempotencyKey: 'conc-a',
                baseUrl: 'http://127.0.0.1:3000',
            }),
            createOrderFromCart({
                cartKey: 'sess:buyerB',
                customerName: 'Buyer B',
                customerEmail: 'b@example.com',
                targetAccount: 'b@example.com',
                gateway: 'zarinpal',
                idempotencyKey: 'conc-b',
                baseUrl: 'http://127.0.0.1:3000',
            }),
        ]);

        const successes = [resA, resB].filter((r) => r.ok);
        const failures = [resA, resB].filter((r) => !r.ok);
        assert.equal(successes.length, 1, 'Exactly one concurrent checkout must claim last unit');
        assert.equal(failures.length, 1, 'Second concurrent checkout must fail cleanly');
        assert.equal(offer.available_quantity, 0, 'Available stock must reach 0 and never go negative');
        assert.equal(offer.reserved_quantity, 1, 'Reserved stock must equal 1');
    } finally {
        cleanupFile(dbPath);
    }
});

test('Reservation Expiration & State Machine: expired reservation restores stock; fulfilled->cancelled blocked', async () => {
    const dbPath = createTempDbPath('expiry');
    cleanupFile(dbPath);
    storeState.dataFilePath = dbPath;

    try {
        await initializePersistence();
        const offer = [...storeState.supplierOffers.values()].find((o) => o.product_variant_id === 2 && o.inventory_type === 'locally_owned');
        const initialStock = offer.available_quantity;

        await addItemToCart('sess:expire', 2, 2);
        const created = await createOrderFromCart({
            cartKey: 'sess:expire',
            customerName: 'Expire User',
            customerEmail: 'expire@example.com',
            targetAccount: 'expire@example.com',
            gateway: 'zarinpal',
            idempotencyKey: 'exp-1',
            baseUrl: 'http://127.0.0.1:3000',
        });
        assert.equal(created.ok, true);
        assert.equal(offer.available_quantity, initialStock - 2);

        // Force expiration timestamp into the past
        created.order.reservation_expires_at = new Date(Date.now() - 60_000).toISOString();
        const sweep = await releaseExpiredReservations();
        assert.equal(sweep.releasedCount, 1);
        assert.equal(created.order.status, 'cancelled');
        assert.equal(offer.available_quantity, initialStock);
        assert.equal(offer.reserved_quantity, 0);

        // Now verify state machine on fulfilled order
        await addItemToCart('sess:done', 2, 1);
        const order2 = await createOrderFromCart({
            cartKey: 'sess:done',
            customerName: 'Fulfilled User',
            customerEmail: 'done@example.com',
            targetAccount: 'done@example.com',
            gateway: 'zarinpal',
            idempotencyKey: 'done-1',
            baseUrl: 'http://127.0.0.1:3000',
        });
        await confirmPaymentByAuthority(order2.payment.authority, 'paid');
        const toFulfilled = await transitionOrderStatus(order2.order.id, 'fulfilled', 1);
        assert.equal(toFulfilled.ok, true);

        const illegalCancel = await transitionOrderStatus(order2.order.id, 'cancelled', 1);
        assert.equal(illegalCancel.ok, false, 'Cannot cancel an already fulfilled order');
    } finally {
        cleanupFile(dbPath);
    }
});

import { checkPersistenceHealth } from '../src/db/persistence.js';
import { getPostgresConfig, getPostgresStatus } from '../src/db/postgres-adapter.js';

test('Production Fail-Closed: refuses file-ledger or in-memory fallback in NODE_ENV=production without PostgreSQL/Firestore Admin', async () => {
    const prevEnv = process.env.NODE_ENV;
    const prevPg = process.env.POSTGRES_URL;
    const prevSqlHost = process.env.SQL_HOST;
    const prevFsAdmin = process.env.FIREBASE_ADMIN_PERSISTENCE;

    try {
        process.env.NODE_ENV = 'production';
        delete process.env.POSTGRES_URL;
        delete process.env.SQL_HOST;
        delete process.env.FIREBASE_ADMIN_PERSISTENCE;

        await assert.rejects(() => initializePersistence(), /FATAL: NODE_ENV=production/);
    } finally {
        if (prevEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = prevEnv;
        if (prevPg !== undefined) process.env.POSTGRES_URL = prevPg;
        if (prevSqlHost !== undefined) process.env.SQL_HOST = prevSqlHost;
        if (prevFsAdmin !== undefined) process.env.FIREBASE_ADMIN_PERSISTENCE = prevFsAdmin;
    }
});

test('PostgreSQL Adapter & Tracked Migrations & Health Redaction', async () => {
    const prevPg = process.env.POSTGRES_URL;
    const prevSsl = process.env.SQL_SSL;
    const prevBackend = storeState.backend;
    const prevPool = storeState.pool;
    const prevApplied = storeState.appliedMigrations;

    try {
        process.env.POSTGRES_URL = 'postgresql://user:secret-pass@ep-cool-neon.us-east-2.aws.neon.tech/nexora?sslmode=require';
        process.env.SQL_SSL = 'true';

        const cfg = getPostgresConfig();
        assert.equal(cfg.configured, true);
        assert.deepEqual(cfg.ssl, { rejectUnauthorized: true });
        assert.ok(cfg.max >= 1 && cfg.max <= 25);
        assert.ok(cfg.connectionTimeoutMillis >= 2000);
        assert.ok(cfg.idleTimeoutMillis >= 5000);
        assert.ok(cfg.statement_timeout >= 2000);

        const safeStatus = getPostgresStatus();
        assert.equal(safeStatus.configured, true);
        assert.equal(safeStatus.sslEnabled, true);
        assert.equal(JSON.stringify(safeStatus).includes('secret-pass'), false);
        assert.equal(JSON.stringify(safeStatus).includes('neon.tech'), false);

        const appliedMigrations = new Map();
        let kvSnapshot = null;
        const queries = [];
        const makePool = (failSelect1 = false) => ({
            on() {},
            async query(sql, params) {
                queries.push(sql);
                if (sql === 'SELECT 1' && failSelect1) {
                    throw new Error('password authentication failed for user secret-pass@neon.tech');
                }
                if (sql.startsWith('SELECT version, checksum FROM schema_migrations')) {
                    return {
                        rows: [...appliedMigrations.entries()].map(([version, checksum]) => ({ version, checksum })),
                    };
                }
                if (sql.startsWith('SELECT snapshot FROM nexora_kv_state')) {
                    return { rows: kvSnapshot ? [{ snapshot: kvSnapshot }] : [] };
                }
                return { rows: [] };
            },
            async connect() {
                return {
                    async query(sql, params) {
                        queries.push(sql);
                        if (sql.includes('INSERT INTO schema_migrations')) {
                            appliedMigrations.set(params[0], params[1]);
                        } else if (sql.includes('INSERT INTO nexora_kv_state')) {
                            kvSnapshot = JSON.parse(params[1]);
                        }
                        return { rows: [] };
                    },
                    release() {},
                };
            },
        });

        const firstPool = makePool(false);
        const initRes = await initializePersistence({ poolOverride: firstPool });
        assert.equal(initRes.backend, 'postgres');
        assert.ok(initRes.migrationsApplied.includes('001_initial_commerce_schema.sql'));
        assert.ok(initRes.migrationsApplied.includes('002_migration_tracking_and_indexes.sql'));
        assert.ok(queries.includes('SELECT 1'));
        assert.ok(queries.some((q) => q.includes('INSERT INTO categories')));
        assert.ok(queries.some((q) => q.includes('INSERT INTO products')));
        assert.ok(queries.some((q) => q.includes('INSERT INTO suppliers')));
        assert.ok(queries.some((q) => q.includes('INSERT INTO supplier_offers')));
        assert.ok(queries.some((q) => q.includes('INSERT INTO coupons')));

        // Create an order and verify cold re-hydration from PostgreSQL snapshot
        await addItemToCart('sess:pg-buyer', 2, 1);
        const createdOrder = await createOrderFromCart({
            cartKey: 'sess:pg-buyer',
            customerName: 'PG Buyer',
            customerEmail: 'pg@example.com',
            targetAccount: 'pg@example.com',
            gateway: 'zarinpal',
            idempotencyKey: 'pg-idem-1',
            baseUrl: 'https://nexora.ir',
        });
        assert.equal(createdOrder.ok, true);
        assert.ok(queries.some((q) => q.includes('INSERT INTO orders')));
        assert.ok(queries.some((q) => q.includes('INSERT INTO order_items')));
        assert.ok(queries.some((q) => q.includes('INSERT INTO payments')));
        assert.ok(queries.some((q) => q.includes('INSERT INTO fulfillments')));

        // Cold restart: clear maps and re-run initializePersistence (migrations must be skipped as already applied!)
        storeState.orders.clear();
        storeState.products.clear();
        const prevQueryCount = queries.length;
        await initializePersistence({ poolOverride: firstPool });
        assert.equal(storeState.orders.size, 1);
        assert.equal(storeState.products.size, 10);
        const secondBootMigrationInserts = queries.slice(prevQueryCount).filter((q) => q.includes('INSERT INTO schema_migrations'));
        assert.equal(secondBootMigrationInserts.length, 0, 'Already applied migrations must not re-run');

        const healthy = await checkPersistenceHealth();
        assert.equal(healthy.ok, true);
        assert.equal(healthy.connected, true);
        assert.equal(healthy.backend, 'postgres');

        // Verify raw database error is redacted from public health response
        storeState.pool = makePool(true);
        const unhealthy = await checkPersistenceHealth();
        assert.equal(unhealthy.ok, false);
        assert.equal(unhealthy.connected, false);
        assert.equal(JSON.stringify(unhealthy).includes('secret-pass'), false);
        assert.equal(JSON.stringify(unhealthy).includes('neon.tech'), false);
    } finally {
        storeState.backend = prevBackend;
        storeState.pool = prevPool;
        storeState.appliedMigrations = prevApplied;
        if (prevPg === undefined) delete process.env.POSTGRES_URL; else process.env.POSTGRES_URL = prevPg;
        if (prevSsl === undefined) delete process.env.SQL_SSL; else process.env.SQL_SSL = prevSsl;
    }
});
