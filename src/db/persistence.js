import fs from 'node:fs';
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

async function syncPostgresSnapshot(pool, snap) {
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        await client.query(`
            CREATE TABLE IF NOT EXISTS nexora_kv_state (
                id INTEGER PRIMARY KEY,
                snapshot JSONB NOT NULL,
                updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )
        `);
        await client.query(
            `INSERT INTO nexora_kv_state (id, snapshot, updated_at)
             VALUES ($1, $2::jsonb, NOW())
             ON CONFLICT (id) DO UPDATE SET snapshot = EXCLUDED.snapshot, updated_at = NOW()`,
            [1, JSON.stringify(snap)],
        );
        // Also persist relational users, sessions, orders, and inventory tables for direct SQL tooling
        for (const u of snap.users) {
            await client.query(
                `INSERT INTO users (id, firebase_uid, name, email, phone, password_hash, role, is_admin, preferred_locale, email_verified_at, created_at)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
                 ON CONFLICT (id) DO UPDATE SET
                    name = EXCLUDED.name, phone = EXCLUDED.phone, password_hash = EXCLUDED.password_hash,
                    role = EXCLUDED.role, is_admin = EXCLUDED.is_admin, preferred_locale = EXCLUDED.preferred_locale, updated_at = NOW()`,
                [u.id, u.uid || null, u.name, u.email, u.phone || null, u.password_hash, u.role || (u.is_admin ? 'admin' : 'customer'), Boolean(u.is_admin), u.preferred_locale || 'fa', u.email_verified_at || null, u.created_at || new Date().toISOString()],
            );
        }
        await client.query('COMMIT');
    } catch (err) {
        await client.query('ROLLBACK');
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

export async function initializePersistence() {
    const isProduction = process.env.NODE_ENV === 'production';
    const pgConfig = getPostgresConfig();
    const useFirestoreAdmin = process.env.FIREBASE_ADMIN_PERSISTENCE === 'true';

    if (pgConfig.configured) {
        const pool = new Pool(pgConfig);
        const sqlPath = path.resolve(__dirname, './migrations/001_initial_commerce_schema.sql');
        const migrationSql = fs.readFileSync(sqlPath, 'utf8');
        await pool.query(migrationSql);
        await pool.query(`
            CREATE TABLE IF NOT EXISTS nexora_kv_state (
                id INTEGER PRIMARY KEY,
                snapshot JSONB NOT NULL,
                updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
            )
        `);
        const existing = await pool.query('SELECT snapshot FROM nexora_kv_state WHERE id = 1');
        storeState.pool = pool;
        storeState.backend = 'postgres';
        if (existing.rows.length && existing.rows[0].snapshot) {
            hydrateMapsFromSnapshot(existing.rows[0].snapshot);
        } else {
            hydrateMapsFromSnapshot(createInitialCatalogSeed());
            await persistChanges();
        }
        await applyEnvAdminBootstrap();
        return { backend: 'postgres' };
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
            'FATAL: NODE_ENV=production requires persistent database configuration. Configure POSTGRES_URL (or SQL_HOST/SQL_USER/SQL_PASSWORD/SQL_DB_NAME) or FIREBASE_ADMIN_PERSISTENCE=true on a user-owned GCP project.',
        );
    }

    // Non-production persistent disk ledger (survives server restarts, blocked in production)
    storeState.backend = 'file-ledger';
    if (fs.existsSync(storeState.dataFilePath)) {
        const raw = fs.readFileSync(storeState.dataFilePath, 'utf8');
        hydrateMapsFromSnapshot(JSON.parse(raw));
    } else {
        hydrateMapsFromSnapshot(createInitialCatalogSeed());
        writeAtomicFileSync(storeState.dataFilePath, serializeStoreSnapshot());
    }
    await applyEnvAdminBootstrap();
    return { backend: 'file-ledger', file: storeState.dataFilePath };
}

export async function checkPersistenceHealth() {
    try {
        if (storeState.backend === 'postgres' && storeState.pool) {
            await storeState.pool.query('SELECT 1');
            return { ok: true, backend: 'postgres' };
        }
        if (storeState.backend === 'firestore-admin' && storeState.firestoreDb) {
            await storeState.firestoreDb.collection('test').doc('connection').get();
            return { ok: true, backend: 'firestore-admin' };
        }
        if (storeState.backend === 'file-ledger') {
            return { ok: true, backend: 'file-ledger', devOnly: true };
        }
        return { ok: false, backend: storeState.backend };
    } catch (err) {
        return { ok: false, backend: storeState.backend, error: err.message };
    }
}
