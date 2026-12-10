/**
 * PostgreSQL Adapter Status & Connection Pool Descriptor.
 * Supports POSTGRES_URL (e.g. Neon Serverless PostgreSQL) or discrete SQL_* variables.
 */

function parseBooleanFlag(raw) {
    if (raw === undefined || raw === null || raw === '') return null;
    const normalized = String(raw).trim().toLowerCase();
    if (['true', '1', 'yes', 'require', 'on'].includes(normalized)) return true;
    if (['false', '0', 'no', 'disable', 'off'].includes(normalized)) return false;
    return null;
}

function parseSslModeFromUrl(connectionString) {
    try {
        const parsed = new URL(connectionString);
        const sslMode = (parsed.searchParams.get('sslmode') || '').trim().toLowerCase();
        const hostname = (parsed.hostname || '').trim().toLowerCase();
        const isLocal = hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1';
        return { sslMode, isLocal };
    } catch {
        return { sslMode: '', isLocal: false };
    }
}

function buildSslConfig({ explicitSsl, sslMode, isLocal }) {
    if (explicitSsl === false && !['require', 'verify-ca', 'verify-full'].includes(sslMode)) {
        return false;
    }
    if (sslMode === 'disable') {
        return explicitSsl === true ? { rejectUnauthorized: process.env.SQL_SSL_REJECT_UNAUTHORIZED !== 'false' } : false;
    }

    const shouldEnableSsl =
        explicitSsl === true ||
        ['require', 'verify-ca', 'verify-full', 'no-verify'].includes(sslMode) ||
        (!isLocal && explicitSsl !== false);

    if (!shouldEnableSsl) return false;

    const rejectUnauthorized =
        sslMode === 'no-verify' || process.env.SQL_SSL_REJECT_UNAUTHORIZED === 'false'
            ? false
            : true;

    return { rejectUnauthorized };
}

function buildPoolOptions() {
    const max = Math.min(25, Math.max(1, Number(process.env.PG_POOL_MAX) || 10));
    const idleTimeoutMillis = Math.max(5_000, Number(process.env.PG_IDLE_TIMEOUT_MS) || 30_000);
    const connectionTimeoutMillis = Math.max(2_000, Number(process.env.PG_CONNECT_TIMEOUT_MS) || 10_000);
    const statementTimeout = Math.max(2_000, Number(process.env.PG_STATEMENT_TIMEOUT_MS) || 15_000);
    const queryTimeout = Math.max(2_000, Number(process.env.PG_QUERY_TIMEOUT_MS) || 15_000);

    return {
        max,
        min: 0,
        idleTimeoutMillis,
        connectionTimeoutMillis,
        statement_timeout: statementTimeout,
        query_timeout: queryTimeout,
        application_name: 'nexora-commerce',
    };
}

export function getPostgresConfig() {
    const explicitSsl = parseBooleanFlag(process.env.SQL_SSL);
    const poolOpts = buildPoolOptions();
    const rawUrl = String(process.env.POSTGRES_URL || '').trim();

    if (rawUrl) {
        const { sslMode, isLocal } = parseSslModeFromUrl(rawUrl);
        return {
            configured: true,
            connectionString: rawUrl,
            ssl: buildSslConfig({ explicitSsl, sslMode, isLocal }),
            ...poolOpts,
        };
    }

    const host = String(process.env.SQL_HOST || '').trim();
    const user = String(process.env.SQL_USER || '').trim();
    const password = String(process.env.SQL_PASSWORD || '');
    const database = String(process.env.SQL_DB_NAME || '').trim();

    if (host && user && password && database) {
        const isLocal = host === 'localhost' || host === '127.0.0.1' || host === '::1';
        return {
            configured: true,
            host,
            port: Number(process.env.SQL_PORT) || 5432,
            user,
            password,
            database,
            ssl: buildSslConfig({ explicitSsl, sslMode: '', isLocal }),
            ...poolOpts,
        };
    }

    return { configured: false };
}

export function getPostgresStatus() {
    const cfg = getPostgresConfig();
    return {
        configured: cfg.configured,
        dialect: 'postgresql',
        sslEnabled: Boolean(cfg.ssl),
        poolMax: cfg.configured ? cfg.max : 0,
        migrationDir: 'src/db/migrations',
        note: cfg.configured
            ? 'PostgreSQL connection pool configured.'
            : 'POSTGRES_URL (or SQL_HOST/SQL_USER/SQL_PASSWORD/SQL_DB_NAME) not configured.',
    };
}
