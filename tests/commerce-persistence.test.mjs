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

test('Production Fail-Closed: refuses file-ledger fallback in NODE_ENV=production without PostgreSQL/Firestore Admin', async () => {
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
