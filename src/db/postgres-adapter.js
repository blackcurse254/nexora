/**
 * PostgreSQL Adapter Status & Connection Descriptor.
 * Supports POSTGRES_URL or discrete SQL_HOST / SQL_USER / SQL_PASSWORD / SQL_DB_NAME variables.
 */
export function getPostgresConfig() {
    if (process.env.POSTGRES_URL) {
        return {
            configured: true,
            connectionString: process.env.POSTGRES_URL,
            ssl: process.env.SQL_SSL === 'true' ? { rejectUnauthorized: false } : false,
        };
    }

    if (process.env.SQL_HOST && process.env.SQL_USER && process.env.SQL_PASSWORD && process.env.SQL_DB_NAME) {
        return {
            configured: true,
            host: process.env.SQL_HOST,
            port: Number(process.env.SQL_PORT) || 5432,
            user: process.env.SQL_USER,
            password: process.env.SQL_PASSWORD,
            database: process.env.SQL_DB_NAME,
            ssl: process.env.SQL_SSL === 'true' ? { rejectUnauthorized: false } : false,
        };
    }

    return { configured: false };
}

export function getPostgresStatus() {
    const cfg = getPostgresConfig();
    return {
        configured: cfg.configured,
        dialect: 'postgresql',
        migrationFile: 'src/db/migrations/001_initial_commerce_schema.sql',
        note: cfg.configured
            ? 'PostgreSQL connection variables configured.'
            : 'PostgreSQL credentials (POSTGRES_URL / SQL_HOST) not configured; Cloud SQL Developer Edition quota was exhausted in this GCP project.',
    };
}
