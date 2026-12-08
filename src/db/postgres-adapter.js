/**
 * PostgreSQL Adapter Abstraction (Object Method for Cloud SQL / External Postgres).
 * Cloud SQL provisioning in this AI Studio project encountered:
 * DEVELOPER_EDITION_QUOTA_PER_PROJECT_EXHAUSTED (max 2 apps per project).
 * Persistence is routed through provisioned Firebase Firestore; this adapter remains
 * ready whenever SQL_HOST / SQL_USER / SQL_PASSWORD / SQL_DB_NAME are configured.
 */
export function getPostgresStatus() {
    const configured = Boolean(
        process.env.SQL_HOST &&
        process.env.SQL_USER &&
        process.env.SQL_PASSWORD &&
        process.env.SQL_DB_NAME,
    );

    return {
        configured,
        dialect: 'postgresql',
        migrationFile: 'src/db/migrations/001_initial_commerce_schema.sql',
        blocker: configured
            ? null
            : 'Cloud SQL Developer Edition quota exhausted (DEVELOPER_EDITION_QUOTA_PER_PROJECT_EXHAUSTED); Firebase Firestore provisioned as active persistence backend.',
    };
}
