import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createNexoraApp } from '../src/app.js';
import { signWebhookPayload } from '../src/services/payments.js';

function createHttpClient(baseUrl) {
    const cookies = new Map();

    async function request(reqPath, { method = 'GET', headers = {}, body = null, redirect = 'manual' } = {}) {
        const cookieHeader = [...cookies.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
        const finalHeaders = { ...headers };
        if (cookieHeader) finalHeaders.Cookie = cookieHeader;

        const res = await fetch(`${baseUrl}${reqPath}`, {
            method,
            headers: finalHeaders,
            body,
            redirect,
        });

        const setCookies = typeof res.headers.getSetCookie === 'function'
            ? res.headers.getSetCookie()
            : (res.headers.get('set-cookie') ? [res.headers.get('set-cookie')] : []);

        for (const sc of setCookies) {
            if (!sc) continue;
            const [nv] = sc.split(';');
            const eq = nv.indexOf('=');
            if (eq > 0) {
                const name = nv.slice(0, eq).trim();
                const val = nv.slice(eq + 1).trim();
                if (!val) cookies.delete(name);
                else cookies.set(name, val);
            }
        }

        return {
            status: res.status,
            headers: res.headers,
            text: await res.text(),
            cookieValue(name = 'nexora_session') {
                return cookies.get(name) || null;
            },
        };
    }

    async function getCsrf(reqPath = '/login') {
        const r = await request(reqPath);
        const match = r.text.match(/name="_csrf"\s+value="([^"]+)"/) || r.text.match(/name="csrf-token"\s+content="([^"]+)"/);
        assert.ok(match, `Expected CSRF token on ${reqPath} (status ${r.status})`);
        return match[1];
    }

    function form(params) {
        return new URLSearchParams(params).toString();
    }

    return {
        request,
        getCsrf,
        cookies,
        cookieValue(name = 'nexora_session') {
            return cookies.get(name) || null;
        },
        async postForm(reqPath, data, extraHeaders = {}) {
            return request(reqPath, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/x-www-form-urlencoded',
                    ...extraHeaders,
                },
                body: form(data),
            });
        },
        async postJson(reqPath, data, extraHeaders = {}) {
            return request(reqPath, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Accept: 'application/json',
                    ...extraHeaders,
                },
                body: JSON.stringify(data),
            });
        },
    };
}

test('NEXORA Security Suite & Full E2E Customer/Admin Lifecycle', async (t) => {
    const tmpDb = path.join(os.tmpdir(), `nexora-e2e-${Date.now()}-${Math.random().toString(36).slice(2)}.json`);
    const prevWebhookSecret = process.env.PAYMENT_WEBHOOK_SECRET;
    process.env.PAYMENT_WEBHOOK_SECRET = 'test-webhook-secret-32chars-minimum!!';

    const mockTokenDecoder = async (idToken) => {
        if (idToken === 'valid-customer-token') {
            return { uid: 'fb-cust-1', email: 'shayan.usefi6@gmail.com', email_verified: true, name: 'Regular Google User' };
        }
        if (idToken === 'valid-admin-claim-token') {
            return { uid: 'fb-adm-1', email: 'claimed-admin@nexora.test', email_verified: true, admin: true, name: 'Claimed Admin' };
        }
        throw new Error('Invalid Firebase ID token');
    };

    const app = await createNexoraApp({
        dataFilePath: tmpDb,
        verifyFirebaseToken: mockTokenDecoder,
        authRateLimitMax: 200,
        checkoutRateLimitMax: 200,
    });

    const server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();
    const baseUrl = `http://127.0.0.1:${port}`;

    t.after(async () => {
        await new Promise((resolve) => server.close(resolve));
        try { fs.unlinkSync(tmpDb); } catch {}
        if (prevWebhookSecret === undefined) delete process.env.PAYMENT_WEBHOOK_SECRET;
        else process.env.PAYMENT_WEBHOOK_SECRET = prevWebhookSecret;
    });

    // ---------------------------------------------------------
    // 1. Login template & SEO checks (no demo credentials leaked)
    // ---------------------------------------------------------
    const guest = createHttpClient(baseUrl);
    const loginPage = await guest.request('/login');
    assert.equal(loginPage.status, 200);
    assert.equal(loginPage.text.includes('test@example.com'), false, 'Demo user credentials must never be rendered');
    assert.equal(loginPage.text.includes('admin@nexora.test'), false, 'Demo admin credentials must never be rendered');
    assert.ok(loginPage.text.includes('/admin/bootstrap'), 'Bootstrap link allowed only before initial admin created');

    const home = await guest.request('/');
    assert.equal(home.status, 200);
    assert.match(home.text, /<link rel="canonical" href="https?:\/\//);
    assert.match(home.text, /property="og:site_name"/);

    const healthRes = await guest.request('/health');
    assert.equal(healthRes.status, 200);
    assert.equal(JSON.parse(healthRes.text).status, 'ok');

    const sitemap = await guest.request('/sitemap.xml');
    assert.equal(sitemap.status, 200);
    assert.match(sitemap.text, /<urlset/);

    const robots = await guest.request('/robots.txt');
    assert.equal(robots.status, 200);
    assert.match(robots.text, /Disallow: \/admin/);

    // ---------------------------------------------------------
    // 2. Admin Bootstrap once -> locks permanently afterwards
    // ---------------------------------------------------------
    const adminClient = createHttpClient(baseUrl);
    const bootCsrf = await adminClient.getCsrf('/admin/bootstrap');
    const bootRes = await adminClient.postForm('/admin/bootstrap', {
        _csrf: bootCsrf,
        name: 'Primary Root Admin',
        email: 'root@nexora.test',
        password: 'SuperSecureAdmin!2026',
        password_confirmation: 'SuperSecureAdmin!2026',
    });
    assert.equal(bootRes.status, 302);
    assert.equal(bootRes.headers.get('location'), '/admin');

    // Second attempt to open or post /admin/bootstrap must fail closed
    const lockGet = await guest.request('/admin/bootstrap');
    assert.equal(lockGet.status, 404);
    const lockPost = await guest.postForm('/admin/bootstrap', {
        _csrf: await guest.getCsrf('/login'),
        name: 'Attacker',
        email: 'attacker@nexora.test',
        password: 'Password12345!',
        password_confirmation: 'Password12345!',
    });
    assert.equal(lockPost.status, 403);

    // ---------------------------------------------------------
    // 3. Registration strips privilege fields & rotates session
    // ---------------------------------------------------------
    const alice = createHttpClient(baseUrl);
    const regCsrf = await alice.getCsrf('/register');
    const sidBeforeRegister = alice.cookieValue();
    const regRes = await alice.postForm('/register', {
        _csrf: regCsrf,
        name: 'Alice Customer',
        email: 'alice@example.com',
        password: 'AlicePassword123!',
        password_confirmation: 'AlicePassword123!',
        role: 'admin',
        is_admin: 'true',
    });
    assert.equal(regRes.status, 302);
    assert.equal(regRes.headers.get('location'), '/dashboard');
    const sidAfterRegister = alice.cookieValue();
    assert.notEqual(sidBeforeRegister, sidAfterRegister, 'Session ID must rotate upon registration');
    assert.match(regRes.headers.getSetCookie().join(';'), /HttpOnly/i);

    // Profile update attempt to escalate privilege fails cleanly
    const profCsrf = await alice.getCsrf('/account/profile');
    await alice.postForm('/account/profile', {
        _csrf: profCsrf,
        name: 'Alice Updated',
        role: 'admin',
        is_admin: '1',
    });

    // Customer denied on all admin routes (403)
    for (const adminPath of ['/admin', '/admin/products', '/admin/orders', '/admin/suppliers', '/admin/settings', '/admin/coupons']) {
        const denied = await alice.request(adminPath);
        assert.equal(denied.status, 403, `Customer must get 403 on GET ${adminPath}`);
    }
    const aliceCsrf = await alice.getCsrf('/dashboard');
    assert.equal(
        (await alice.postForm('/admin/suppliers', { _csrf: aliceCsrf, name: 'Rogue', code: 'TUNVN' })).status,
        403,
    );
    assert.equal(
        (await alice.postForm('/admin/settings', { _csrf: aliceCsrf, store_name: 'Hacked' })).status,
        403,
    );

    // ---------------------------------------------------------
    // 4. CSRF protection on all mutations including Firebase Session endpoint
    // ---------------------------------------------------------
    const csrfFailReg = await alice.postForm('/cart/add', { variant_id: '1', quantity: '1' });
    assert.equal(csrfFailReg.status, 403, 'Missing CSRF token on /cart/add must return 403');

    const csrfFailFirebase = await alice.postJson('/api/auth/firebase-session', { idToken: 'valid-customer-token' });
    assert.equal(csrfFailFirebase.status, 403, 'Missing CSRF token on /api/auth/firebase-session must return 403');

    // Hardcoded personal email on Firebase Sign-In NO LONGER escalates to admin!
    const fbUser = createHttpClient(baseUrl);
    const fbCsrf = await fbUser.getCsrf('/login');
    const fbResp = await fbUser.postJson(
        '/api/auth/firebase-session',
        { idToken: 'valid-customer-token' },
        { 'X-CSRF-Token': fbCsrf },
    );
    assert.equal(fbResp.status, 200);
    assert.equal(JSON.parse(fbResp.text).redirectTo, '/dashboard', 'Email without custom admin claim must redirect to /dashboard');
    assert.equal((await fbUser.request('/admin')).status, 403);

    // Custom admin claim IS trusted
    const fbAdmin = createHttpClient(baseUrl);
    const fbAdmCsrf = await fbAdmin.getCsrf('/login');
    const fbAdmResp = await fbAdmin.postJson(
        '/api/auth/firebase-session',
        { idToken: 'valid-admin-claim-token' },
        { 'X-CSRF-Token': fbAdmCsrf },
    );
    assert.equal(fbAdmResp.status, 200);
    assert.equal(JSON.parse(fbAdmResp.text).redirectTo, '/admin');

    // ---------------------------------------------------------
    // 5. E2E Purchase, Price Tampering Protection, Webhook Idempotency & Manual Fulfillment
    // ---------------------------------------------------------
    const cartAdd = await alice.postJson(
        '/cart/add',
        { variant_id: '1', quantity: '1', retail_price: '1', unit_price: '1' },
        { 'X-CSRF-Token': aliceCsrf },
    );
    assert.equal(cartAdd.status, 200);

    const couponRes = await alice.postForm('/cart/coupon', { _csrf: await alice.getCsrf('/cart'), code: 'NEXORA10' });
    assert.equal(couponRes.status, 302);

    const checkoutCsrf = await alice.getCsrf('/checkout');
    const checkoutRes = await alice.postJson(
        '/checkout',
        {
            customer_name: 'Alice',
            customer_email: 'alice@example.com',
            target_account: 'alice@openai.com',
            gateway: 'zarinpal',
            idempotency_key: 'e2e-order-1',
            total_toman: '10',
            discount: '9999999',
        },
        { 'X-CSRF-Token': checkoutCsrf },
    );
    assert.equal(checkoutRes.status, 200);
    const orderPayload = JSON.parse(checkoutRes.text);
    assert.ok(orderPayload.orderNumber);
    assert.ok(orderPayload.authority);

    // Inspect order BEFORE fulfillment — verify authoritative server price (> 100000) & no wholesale leak
    const aliceOrderBefore = JSON.parse((await alice.request(`/orders/${orderPayload.orderNumber}`, { headers: { Accept: 'application/json' } })).text);
    assert.ok(Number(aliceOrderBefore.order.total_toman) > 100000, 'Client total_toman tampering must be ignored');
    assert.equal(aliceOrderBefore.order.items[0].unit_wholesale_cost_snapshot, undefined, 'Wholesale cost must never leak to customer');

    // Bob (another customer) cannot read Alice's order!
    const bob = createHttpClient(baseUrl);
    await bob.postForm('/register', {
        _csrf: await bob.getCsrf('/register'),
        name: 'Bob',
        email: 'bob@example.com',
        password: 'BobPassword123!',
        password_confirmation: 'BobPassword123!',
    });
    const bobReadAlice = await bob.request(`/orders/${orderPayload.orderNumber}`);
    assert.equal(bobReadAlice.status, 403, 'Customer B must receive 403 when accessing Customer A order');

    // Unsigned webhook rejected with 401
    const badWebhook = await guest.postJson('/api/payments/webhook', { authority: orderPayload.authority, status: 'paid' });
    assert.equal(badWebhook.status, 401);

    // Valid signed webhook marks paid & routes to 'processing' (NOT fake-fulfilled!)
    const hookBody = { authority: orderPayload.authority, status: 'paid', refId: 'ZP-REF-777' };
    const sig = signWebhookPayload(hookBody);
    const hook1 = await guest.postJson('/api/payments/webhook', hookBody, { 'X-Nexora-Signature': sig });
    assert.equal(hook1.status, 200);
    const hook1Json = JSON.parse(hook1.text);
    assert.equal(hook1Json.idempotent, false);
    assert.equal(hook1Json.orderStatus, 'processing', 'Unconfigured supplier API must queue into processing rather than faking delivery');

    // Duplicate webhook callback is safely idempotent
    const hook2 = await guest.postJson('/api/payments/webhook', hookBody, { 'X-Nexora-Signature': sig });
    assert.equal(hook2.status, 200);
    assert.equal(JSON.parse(hook2.text).idempotent, true);

    // Admin inspects order and delivers encrypted payload
    const adminOrderDetail = await adminClient.request(`/admin/orders/${aliceOrderBefore.order.id}`);
    assert.equal(adminOrderDetail.status, 200);
    const fulfillmentId = aliceOrderBefore.order.items[0].fulfillment.id;
    const admCsrf = await adminClient.getCsrf(`/admin/orders/${aliceOrderBefore.order.id}`);
    const deliverRes = await adminClient.postForm(`/admin/fulfillments/${fulfillmentId}/deliver`, {
        _csrf: admCsrf,
        license_key: 'NX-GPT-PRO-ACTIVATED-99',
        account_email: 'alice@openai.com',
        instructions: 'اکانت شما فعال شد.',
    });
    assert.equal(deliverRes.status, 302);

    // Alice views order and sees decrypted fulfillment while wholesale cost remains hidden
    const aliceOrderAfter = JSON.parse((await alice.request(`/orders/${orderPayload.orderNumber}`, { headers: { Accept: 'application/json' } })).text);
    assert.equal(aliceOrderAfter.order.status, 'fulfilled');
    assert.equal(aliceOrderAfter.order.items[0].fulfillment.payload.license_key, 'NX-GPT-PRO-ACTIVATED-99');
    assert.equal(aliceOrderAfter.order.items[0].unit_wholesale_cost_snapshot, undefined);

    // ---------------------------------------------------------
    // 6. Session rotation on login & complete invalidation on logout
    // ---------------------------------------------------------
    const oldAliceCookie = alice.cookieValue();
    await alice.postForm('/logout', { _csrf: await alice.getCsrf('/dashboard') });
    assert.equal(alice.cookieValue(), null, 'Logout must clear session cookie');

    // Replaying old session cookie must be rejected / unauthenticated
    const replayAttempt = await fetch(`${baseUrl}/dashboard`, {
        headers: { Cookie: `nexora_session=${oldAliceCookie}` },
        redirect: 'manual',
    });
    assert.equal(replayAttempt.status, 302, 'Invalidated session must no longer grant /dashboard access');
    assert.equal(replayAttempt.headers.get('location'), '/login');

    // Fresh login rotates session ID cleanly
    const loginCsrf = await alice.getCsrf('/login');
    const sidBeforeLogin = alice.cookieValue();
    const relogin = await alice.postForm('/login', {
        _csrf: loginCsrf,
        email: 'alice@example.com',
        password: 'AlicePassword123!',
    });
    assert.equal(relogin.status, 302);
    assert.notEqual(alice.cookieValue(), sidBeforeLogin, 'Login must regenerate session ID');

    // ---------------------------------------------------------
    // 7. Staff RBAC restriction check (can handle orders/inventory, blocked from settings/coupons)
    // ---------------------------------------------------------
    const custPage = await adminClient.request('/admin/customers');
    const bobIdMatch = custPage.text.match(/bob@example\.com[\s\S]{0,600}action="\/admin\/customers\/(\d+)\/role"/);
    assert.ok(bobIdMatch, 'Expected Bob customer row in /admin/customers');
    const bobId = bobIdMatch[1];
    const bobCsrfForAdmin = await adminClient.getCsrf('/admin/customers');
    const staffPromo = await adminClient.postForm(`/admin/customers/${bobId}/role`, {
        _csrf: bobCsrfForAdmin,
        role: 'staff',
    });
    assert.equal(staffPromo.status, 302);

    assert.equal((await bob.request('/admin/orders')).status, 200, 'Staff can access /admin/orders');
    assert.equal((await bob.request('/admin/inventory')).status, 200, 'Staff can access /admin/inventory');
    assert.equal((await bob.request('/admin/settings')).status, 403, 'Staff must receive 403 on /admin/settings');
    assert.equal((await bob.request('/admin/coupons')).status, 403, 'Staff must receive 403 on /admin/coupons');
});
