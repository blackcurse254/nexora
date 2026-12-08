# NEXORA Production Upgrade — Walkthrough & Security Audit

# Security Summary

- **Credential & Privilege Escalation Hardening**:
  - Removed all hardcoded demo user/admin credentials and plaintext passwords from catalog seed data (`src/store/seed-catalog.js`) and public login templates (`views/auth/login.ejs`).
  - Removed hardcoded personal email administrator escalation (`shayan.usefi6@gmail.com`) from both Express (`/api/auth/firebase-session`) and Firestore security rules (`firestore.rules`).
  - Implemented explicit one-time administrator provisioning (`/admin/bootstrap`) gated by `ADMIN_BOOTSTRAP_TOKEN` in production and permanently locked once the first admin exists, alongside environment-based seeding (`ADMIN_BOOTSTRAP_EMAIL` / `ADMIN_BOOTSTRAP_PASSWORD`).
  - Added RBAC enforcement (`customer`, `staff`, `admin`) across Express routes (`requireAuth`, `requireStaffOrAdmin`, `requireAdmin`) and trusted Firebase Admin custom claims (`admin == true` / `role == 'admin'`).
  - Stripped mass-assignment privilege fields (`role`, `is_admin`) on registration (`/register`) and profile updates (`/account/profile`).

- **Session, Cryptography, CSRF & SSRF Protection**:
  - Upgraded password hashing to **Argon2id** (`argon2.argon2id`, 64 MiB memory cost, time cost 3) with seamless legacy `scrypt` verification compatibility (`src/utils/crypto.js`).
  - Upgraded sessions (`src/app.js`) to persistent storage (`storeState.sessions`) with configurable expiration (`SESSION_TTL_SECONDS`), HMAC-SHA256 cookie signing, `HttpOnly`, production `Secure`, `SameSite`, session ID regeneration (`rotateSession`) upon login/register/bootstrap/password-change, and server-side session destruction on logout.
  - Enforced CSRF token and `Origin`/`Host` verification on all state-changing routes—including `/api/auth/firebase-session` (with `X-CSRF-Token` client header integration).
  - Enforced fail-closed `APP_ENCRYPTION_KEY` (32+ chars) and `SESSION_SECRET` checks in `NODE_ENV=production` for AES-256-GCM supplier credentials and encrypted digital delivery payloads.
  - Added `redactSensitive()` recursive scrubber and `assertSafeExternalUrl()` SSRF protection blocking localhost, loopback, cloud metadata (`169.254.169.254`), private RFC1918 subnets, and unsafe schemes.

- **Database Persistence, Payment & Fulfillment Integrity**:
  - Replaced ephemeral in-memory Maps with a persistent repository (`src/db/persistence.js`) supporting parameterized PostgreSQL (`src/db/postgres-adapter.js` + `src/db/migrations/001_initial_commerce_schema.sql`), optional user-owned Firebase Admin Firestore (`FIREBASE_ADMIN_PERSISTENCE=true`), and atomic development file-ledger persistence (`storage/nexora-db.json`); fails closed if `NODE_ENV=production` has no persistent DB configured.
  - Added mutex-serialized (`dbLock`) stock reservations preventing concurrent overselling, automatic expired-reservation release (`releaseExpiredReservations`), state-machine transition validation (`ALLOWED_ORDER_TRANSITIONS`), and wholesale cost stripping on customer responses.
  - Implemented real Zarinpal v4 & IDPay v1.1 request/callback verification with Rial (`* 10`) conversion, idempotency, HMAC-verified webhooks, and production disablement (`404`) of development sandbox payment routes.
  - Replaced simulated auto-fulfillment with real TUNVN/Birgen HTTP adapters and honest `processing` manual queue routing when supplier APIs are unconfigured.

## PoC Verification

All security invariants and Tier 3 Dirty Dozen protections were verified via automated tests executed against live HTTP routes and persistence layers:

1. **Privilege Escalation Prevention (Customer -> Admin / Mass Assignment)**:
   - *PoC*: Submitted `POST /register` and `POST /account/profile` with `role=admin&is_admin=true`, signed in with a non-admin Firebase token (`shayan.usefi6@gmail.com` without custom claims), and requested `/admin`, `/admin/products`, `/admin/settings`, `/admin/suppliers`.
   - *Result*: Passed — mass-assignment fields stripped, user stayed `customer`, Firebase email escalation ignored, and all `/admin*` endpoints returned HTTP `403`. Staff role permitted `/admin/orders` and `/admin/inventory` while receiving `403` on `/admin/settings` and `/admin/coupons`.
2. **One-Time Admin Bootstrap Lockout**:
   - *PoC*: Completed initial `/admin/bootstrap`, then re-requested `GET /admin/bootstrap` and re-posted `POST /admin/bootstrap`.
   - *Result*: Passed — `GET` returned `404` and `POST` returned `403`.
3. **Price Tampering, Payment Bypass, and Webhook Idempotency**:
   - *PoC*: Sent `retail_price=1` on `POST /cart/add`, `total_toman=10&discount=9999999` on `POST /checkout`, sent unsigned webhook to `/api/payments/webhook` (`401`), sent valid HMAC webhook twice, and verified Zarinpal/IDPay amount verification rejection.
   - *Result*: Passed — authoritative server catalog prices enforced, wholesale cost stripped from customer JSON/HTML, unsigned webhook blocked with `401`, duplicate callback returned `{ idempotent: true }` without double-selling, and IDPay amount mismatch rejected.
4. **Concurrent Oversell & Expiration Recovery**:
   - *PoC*: Fired two concurrent `createOrderFromCart()` checkouts against `available_quantity = 1`, and expired a reservation timestamp to run `releaseExpiredReservations()`.
   - *Result*: Passed — exactly 1 checkout succeeded and 1 failed (`available_quantity === 0`, never negative); expiration sweep cancelled overdue order and restored reserved inventory.
5. **CSRF, Session Rotation, and Logout Invalidation**:
   - *PoC*: Submitted `POST /cart/add` and `POST /api/auth/firebase-session` without `X-CSRF-Token`, captured cookie before/after `/login` and `/register`, logged out, and replayed old cookie to `GET /dashboard`.
   - *Result*: Passed — missing CSRF returned `403`, session cookie rotated cleanly on login/register, and replayed post-logout session cookie was rejected and redirected to `/login`.
6. **Firestore Rules Security Linter & Static Audit**:
   - *Result*: `npx eslint firestore.rules` and `tests/firestore-rules.test.mjs` passed with 0 errors. (Runtime emulator execution is skipped where Java JVM is unavailable and documented in `tests/firestore-rules.test.mjs`.)
