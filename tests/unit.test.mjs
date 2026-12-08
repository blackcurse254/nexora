import assert from 'node:assert/strict';
import test from 'node:test';
import crypto from 'node:crypto';
import { decryptSecret, encryptSecret, hashPassword, redactSensitive, verifyPassword } from '../src/utils/crypto.js';
import { formatToman } from '../src/utils/money.js';
import { assertSafeExternalUrl } from '../src/middleware/security.js';
import { BirgenSupplierAdapter, TunvnSupplierAdapter } from '../src/integrations/suppliers.js';
import { initiateGatewayPayment, tomanToRial, verifyGatewayCallback } from '../src/services/payments.js';

test('Crypto: Argon2id password hashing verifies valid password and rejects invalid', async () => {
    const hash = await hashPassword('StrongPass!2026');
    assert.ok(hash.startsWith('$argon2id$'), 'Expected Argon2id PHC string format');
    assert.equal(await verifyPassword('StrongPass!2026', hash), true);
    assert.equal(await verifyPassword('WrongPass!2026', hash), false);
});

test('Crypto: backward-compatible verification for legacy scrypt hashes', async () => {
    const salt = '00112233445566778899aabbccddeeff';
    const derived = crypto.scryptSync('LegacySecret!', salt, 64).toString('hex');
    const legacyHash = `${salt}:${derived}`;
    assert.equal(await verifyPassword('LegacySecret!', legacyHash), true);
    assert.equal(await verifyPassword('WrongSecret!', legacyHash), false);
});

test('Crypto: AES-256-GCM encryption roundtrip and tamper detection', () => {
    const sealed = encryptSecret({ license_key: 'NX-AAAA-BBBB-1234', note: 'secret' });
    assert.ok(sealed && sealed.split('.').length === 3);
    const opened = JSON.parse(decryptSecret(sealed));
    assert.equal(opened.license_key, 'NX-AAAA-BBBB-1234');

    const parts = sealed.split('.');
    parts[2] = parts[2].slice(0, -2) + (parts[2].endsWith('aa') ? 'bb' : 'aa');
    assert.equal(decryptSecret(parts.join('.')), null, 'Tampered ciphertext must fail authentication tag');
});

test('Crypto: redactSensitive strips passwords, tokens, API keys, and encrypted fields', () => {
    const scrubbed = redactSensitive({
        email: 'user@example.com',
        password: 'plain-password',
        nested: {
            api_key: 'secret-key',
            idToken: 'eyJ...',
            safeNote: 'ok',
        },
        credentials: [{ token: 'abc', name: 'TUNVN' }],
    });
    assert.equal(scrubbed.email, 'user@example.com');
    assert.equal(scrubbed.password, '[REDACTED]');
    assert.equal(scrubbed.nested.api_key, '[REDACTED]');
    assert.equal(scrubbed.nested.idToken, '[REDACTED]');
    assert.equal(scrubbed.nested.safeNote, 'ok');
    assert.equal(scrubbed.credentials[0].token, '[REDACTED]');
    assert.equal(scrubbed.credentials[0].name, 'TUNVN');
});

test('Money: tomanToRial converts IRT to IRR accurately and validates inputs', () => {
    assert.equal(tomanToRial(50000), 500000);
    assert.equal(tomanToRial('125000.00'), 1250000);
    assert.throws(() => tomanToRial(-100));
    assert.ok(formatToman(120000, 'en').includes('120'));
});

test('SSRF Guard: blocks localhost, loopback, metadata, private LAN ranges, and unsafe schemes', () => {
    assert.ok(assertSafeExternalUrl('https://api.tunvn.example/v1/orders'));
    assert.throws(() => assertSafeExternalUrl('http://127.0.0.1:8080/internal'));
    assert.throws(() => assertSafeExternalUrl('http://localhost/admin'));
    assert.throws(() => assertSafeExternalUrl('https://169.254.169.254/latest/meta-data'));
    assert.throws(() => assertSafeExternalUrl('https://10.0.0.5/secret'));
    assert.throws(() => assertSafeExternalUrl('https://192.168.1.1/router'));
    assert.throws(() => assertSafeExternalUrl('file:///etc/passwd'));
});

test('Supplier Adapters: unconfigured supplier queues honestly for manual review (never fakes delivery)', async () => {
    const adapter = new TunvnSupplierAdapter({
        id: 1,
        code: 'TUNVN',
        integration_type: 'manual',
        configuration: {},
        encrypted_credentials: null,
    });
    assert.equal(adapter.isLiveConfigured(), false);
    const res = await adapter.submitFulfillment(
        { id: 10, external_product_id: 'gpt-1m' },
        { id: 20, sku_snapshot: 'GPT-1M', quantity: 1 },
        { order_number: 'NX-2026-1001', customer_email: 'buyer@example.com' },
    );
    assert.equal(res.submitted, false);
    assert.equal(res.state, 'pending_manual_fulfillment');
    assert.equal(res.payload, undefined);
});

test('Supplier Adapters: live HTTP adapter submits fulfillment and syncs stock via encrypted credentials', async () => {
    const originalFetch = globalThis.fetch;
    let calledUrls = [];
    let attemptCount = 0;
    globalThis.fetch = async (url, init) => {
        calledUrls.push({ url: String(url), auth: init.headers.Authorization || init.headers.authorization });
        attemptCount += 1;
        if (attemptCount === 1) {
            return new Response(JSON.stringify({ error: 'temporary' }), { status: 503 });
        }
        if (String(url).endsWith('/availability')) {
            return new Response(JSON.stringify({ available: true, stock: 42, wholesale_cost: '16.5000' }), { status: 200 });
        }
        return new Response(
            JSON.stringify({ delivered: true, reference: 'BG-9988', payload: { license_key: 'LIVE-KEY-8899' } }),
            { status: 200 },
        );
    };

    try {
        const adapter = new BirgenSupplierAdapter({
            id: 2,
            code: 'BIRGEN',
            integration_type: 'api',
            configuration: { api_base_url: 'https://api.birgen.example/v1' },
            encrypted_credentials: encryptSecret({ apiKey: 'birgen-live-secret' }),
        });

        assert.equal(adapter.isLiveConfigured(), true);
        const sync = await adapter.syncOfferFromSupplier({ id: 5, external_product_id: 'nord-1y', inventory_type: 'supplier_managed' });
        assert.equal(sync.synced, true);
        assert.equal(sync.reportedStock, 42);
        assert.equal(sync.wholesaleCost, '16.5000');

        const delivery = await adapter.submitFulfillment(
            { external_product_id: 'nord-1y' },
            { id: 77, sku_snapshot: 'NORD-1Y', quantity: 1 },
            { order_number: 'NX-2026-2001', customer_email: 'buyer@example.com' },
        );
        assert.equal(delivery.submitted, true);
        assert.equal(delivery.state, 'fulfilled');
        assert.equal(delivery.reference, 'BG-9988');
        assert.equal(delivery.payload.license_key, 'LIVE-KEY-8899');
        assert.ok(calledUrls.every((c) => c.auth === 'Bearer birgen-live-secret'));
    } finally {
        globalThis.fetch = originalFetch;
    }
});

test('Payment Gateways: Zarinpal & IDPay live request/verify convert Toman->Rial and fail closed in production without keys', async () => {
    const prevZarinpal = process.env.ZARINPAL_MERCHANT_ID;
    const prevIdpay = process.env.IDPAY_API_KEY;
    const prevNodeEnv = process.env.NODE_ENV;

    try {
        process.env.ZARINPAL_MERCHANT_ID = '11111111-1111-1111-1111-111111111111';
        process.env.ZARINPAL_SANDBOX = 'true';

        const zFetch = async (url, init) => {
            const body = JSON.parse(init.body);
            if (String(url).includes('request.json')) {
                assert.equal(body.amount, 500000);
                assert.equal(body.currency, 'IRR');
                return new Response(JSON.stringify({ data: { code: 100, authority: 'A00000000000000000000000000001234' } }), { status: 200 });
            }
            return new Response(JSON.stringify({ data: { code: 100, ref_id: 987654321, card_pan: '603799******1234' } }), { status: 200 });
        };

        const initRes = await initiateGatewayPayment({
            order: { order_number: 'NX-2026-10', customer_email: 'a@b.com', total_toman: '50000.00' },
            gatewayCode: 'zarinpal',
            baseUrl: 'https://nexora.ir',
            fetchImpl: zFetch,
        });
        assert.equal(initRes.amountRial, 500000);
        assert.ok(initRes.redirectUrl.includes('StartPay/A000'));

        const verRes = await verifyGatewayCallback({
            payment: { gateway: 'zarinpal', authority: initRes.authority, amount_rial: 500000, amount_toman: '50000.00' },
            order: { order_number: 'NX-2026-10' },
            callbackParams: { Status: 'OK', Authority: initRes.authority },
            fetchImpl: zFetch,
        });
        assert.equal(verRes.verified, true);
        assert.equal(verRes.refId, '987654321');
        assert.equal(verRes.cardPan, '603799******1234');

        // IDPay amount mismatch guard
        process.env.IDPAY_API_KEY = 'idpay-test-key';
        const idpayMismatch = await verifyGatewayCallback({
            payment: { gateway: 'idpay', authority: 'tx-id-1', amount_rial: 500000, amount_toman: '50000.00' },
            order: { order_number: 'NX-2026-11' },
            callbackParams: { status: '10', id: 'tx-id-1' },
            fetchImpl: async () => new Response(JSON.stringify({ status: 100, amount: 100, track_id: '777' }), { status: 200 }),
        });
        assert.equal(idpayMismatch.verified, false);

        // Fail closed in NODE_ENV=production without merchant keys
        delete process.env.ZARINPAL_MERCHANT_ID;
        delete process.env.IDPAY_API_KEY;
        process.env.NODE_ENV = 'production';
        await assert.rejects(() =>
            initiateGatewayPayment({
                order: { order_number: 'NX-2026-12', customer_email: 'a@b.com', total_toman: '50000.00' },
                gatewayCode: 'zarinpal',
                baseUrl: 'https://nexora.ir',
            }),
        );
    } finally {
        if (prevZarinpal === undefined) delete process.env.ZARINPAL_MERCHANT_ID; else process.env.ZARINPAL_MERCHANT_ID = prevZarinpal;
        if (prevIdpay === undefined) delete process.env.IDPAY_API_KEY; else process.env.IDPAY_API_KEY = prevIdpay;
        if (prevNodeEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = prevNodeEnv;
        delete process.env.ZARINPAL_SANDBOX;
    }
});
