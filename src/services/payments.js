import crypto from 'node:crypto';
import { signHmac, verifyHmac } from '../utils/crypto.js';

function getWebhookSecret() {
    if (process.env.PAYMENT_WEBHOOK_SECRET) return process.env.PAYMENT_WEBHOOK_SECRET;
    if (process.env.NODE_ENV === 'production') return null;
    return crypto.createHash('sha256').update(`dev-webhook:${process.cwd()}`).digest('hex');
}

export function tomanToRial(tomanAmount) {
    const num = Number(tomanAmount);
    if (!Number.isFinite(num) || num < 0) {
        throw new Error('Invalid Toman monetary amount');
    }
    return Math.round(num * 10);
}

export function getPaymentGateways() {
    const isProd = process.env.NODE_ENV === 'production';
    const zarinpalMerchant = String(process.env.ZARINPAL_MERCHANT_ID || '').trim();
    const idpayKey = String(process.env.IDPAY_API_KEY || '').trim();

    return {
        zarinpal: {
            code: 'zarinpal',
            name: zarinpalMerchant ? 'زرین‌پال (Zarinpal)' : 'زرین‌پال (حالت آزمایشی توسعه)',
            description: zarinpalMerchant
                ? 'پرداخت امن از طریق شبکه شتاب (درگاه زرین‌پال).'
                : 'مرچنت‌کد زرین‌پال تنظیم نشده است — فقط در محیط توسعه با شبیه‌ساز اجرا می‌شود.',
            liveConfigured: Boolean(zarinpalMerchant),
            sandboxFlag: process.env.ZARINPAL_SANDBOX === 'true',
            usable: Boolean(zarinpalMerchant) || !isProd,
        },
        idpay: {
            code: 'idpay',
            name: idpayKey ? 'آیدی‌پی (IDPay)' : 'آیدی‌پی (حالت آزمایشی توسعه)',
            description: idpayKey
                ? 'پرداخت آنلاین ریالی از طریق درگاه آیدی‌پی.'
                : 'کلید API آیدی‌پی تنظیم نشده است — فقط در محیط توسعه با شبیه‌ساز اجرا می‌شود.',
            liveConfigured: Boolean(idpayKey),
            sandboxFlag: process.env.IDPAY_SANDBOX === 'true',
            usable: Boolean(idpayKey) || !isProd,
        },
    };
}

export async function initiateGatewayPayment({ order, gatewayCode, baseUrl, fetchImpl = fetch }) {
    const gateways = getPaymentGateways();
    const gateway = gateways[gatewayCode] || gateways.zarinpal;
    const isProd = process.env.NODE_ENV === 'production';
    const amountRial = tomanToRial(order.total_toman);

    if (amountRial <= 0) {
        throw new Error('مبلغ قابل پرداخت باید بیشتر از صفر باشد.');
    }

    if (gateway.code === 'zarinpal' && gateway.liveConfigured) {
        const merchantId = process.env.ZARINPAL_MERCHANT_ID.trim();
        const useSandboxEndpoint = process.env.ZARINPAL_SANDBOX === 'true';
        const host = useSandboxEndpoint ? 'https://sandbox.zarinpal.com' : 'https://payment.zarinpal.com';
        const callbackUrl = `${baseUrl}/payments/callback/zarinpal`;

        const res = await fetchImpl(`${host}/pg/v4/payment/request.json`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify({
                merchant_id: merchantId,
                amount: amountRial,
                currency: 'IRR',
                description: `پرداخت سفارش ${order.order_number} در نکسورا`,
                callback_url: callbackUrl,
                metadata: { email: order.customer_email, order_id: order.order_number },
            }),
            signal: AbortSignal.timeout(10000),
        });

        const payload = await res.json();
        const authority = payload?.data?.authority;
        if (!res.ok || payload?.data?.code !== 100 || !authority) {
            throw new Error(`خطا در ایجاد تراکنش زرین‌پال: ${payload?.errors?.message || res.status}`);
        }

        return {
            gateway: 'zarinpal',
            authority,
            amountRial,
            isTestMode: useSandboxEndpoint,
            redirectUrl: `${host}/pg/StartPay/${encodeURIComponent(authority)}`,
        };
    }

    if (gateway.code === 'idpay' && gateway.liveConfigured) {
        const apiKey = process.env.IDPAY_API_KEY.trim();
        const useSandboxHeader = process.env.IDPAY_SANDBOX === 'true';
        const callbackUrl = `${baseUrl}/payments/callback/idpay`;

        const res = await fetchImpl('https://api.idpay.ir/v1.1/payment', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'X-API-KEY': apiKey,
                'X-SANDBOX': useSandboxHeader ? '1' : '0',
            },
            body: JSON.stringify({
                order_id: order.order_number,
                amount: amountRial,
                name: order.customer_name,
                mail: order.customer_email,
                desc: `پرداخت سفارش ${order.order_number}`,
                callback: callbackUrl,
            }),
            signal: AbortSignal.timeout(10000),
        });

        const payload = await res.json();
        if (!res.ok || !payload?.id || !payload?.link) {
            throw new Error(`خطا در ایجاد تراکنش آیدی‌پی: ${payload?.error_message || res.status}`);
        }

        return {
            gateway: 'idpay',
            authority: String(payload.id),
            amountRial,
            isTestMode: useSandboxHeader,
            redirectUrl: String(payload.link),
        };
    }

    // Fail closed in production if live gateway credentials are missing
    if (isProd) {
        throw new Error(`درگاه پرداخت زنده ${gateway.code.toUpperCase()} در محیط Production پیکربندی نشده است.`);
    }

    // Development-only sandbox flow (explicitly marked test mode)
    const authority = `NX-${gateway.code.toUpperCase()}-${crypto.randomBytes(8).toString('hex')}`;
    return {
        gateway: gateway.code,
        authority,
        amountRial,
        isTestMode: true,
        redirectUrl: `${baseUrl}/payments/sandbox/${encodeURIComponent(authority)}`,
    };
}

export async function verifyGatewayCallback({ payment, order, callbackParams, fetchImpl = fetch }) {
    if (payment.gateway === 'zarinpal') {
        const statusParam = String(callbackParams.Status || '').toUpperCase();
        if (statusParam !== 'OK') {
            return { verified: false, status: 'failed', reason: 'پرداخت توسط کاربر لغو شد یا در درگاه ناموفق بود.' };
        }
        const merchantId = String(process.env.ZARINPAL_MERCHANT_ID || '').trim();
        if (!merchantId) {
            return { verified: false, status: 'failed', reason: 'مرچنت‌کد زرین‌پال تنظیم نشده است.' };
        }
        const useSandbox = process.env.ZARINPAL_SANDBOX === 'true';
        const host = useSandbox ? 'https://sandbox.zarinpal.com' : 'https://payment.zarinpal.com';

        const res = await fetchImpl(`${host}/pg/v4/payment/verify.json`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify({
                merchant_id: merchantId,
                amount: payment.amount_rial || tomanToRial(payment.amount_toman),
                authority: payment.authority,
            }),
            signal: AbortSignal.timeout(10000),
        });

        const body = await res.json();
        const code = body?.data?.code;
        if (!res.ok || (code !== 100 && code !== 101)) {
            return {
                verified: false,
                status: 'failed',
                reason: `تأیید تراکنش در سرور زرین‌پال ناموفق بود (کد ${code ?? res.status}).`,
            };
        }

        return {
            verified: true,
            alreadyVerified: code === 101,
            refId: String(body.data.ref_id || ''),
            cardPan: body.data.card_pan ? String(body.data.card_pan) : null,
        };
    }

    if (payment.gateway === 'idpay') {
        const cbStatus = Number(callbackParams.status);
        if (cbStatus !== 10 && cbStatus !== 100 && cbStatus !== 101) {
            return { verified: false, status: 'failed', reason: `پرداخت آیدی‌پی ناموفق بود (وضعیت ${cbStatus}).` };
        }
        const apiKey = String(process.env.IDPAY_API_KEY || '').trim();
        if (!apiKey) {
            return { verified: false, status: 'failed', reason: 'کلید API آیدی‌پی تنظیم نشده است.' };
        }
        const useSandbox = process.env.IDPAY_SANDBOX === 'true';

        const res = await fetchImpl('https://api.idpay.ir/v1.1/payment/verify', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'X-API-KEY': apiKey,
                'X-SANDBOX': useSandbox ? '1' : '0',
            },
            body: JSON.stringify({
                id: payment.authority,
                order_id: order.order_number,
            }),
            signal: AbortSignal.timeout(10000),
        });

        const body = await res.json();
        const verifiedStatus = Number(body?.status);
        const expectedRial = payment.amount_rial || tomanToRial(payment.amount_toman);
        if (!res.ok || (verifiedStatus !== 100 && verifiedStatus !== 101)) {
            return {
                verified: false,
                status: 'failed',
                reason: `تأیید تراکنش آیدی‌پی ناموفق بود (کد ${verifiedStatus || res.status}).`,
            };
        }
        if (body.amount !== undefined && Number(body.amount) !== expectedRial) {
            return {
                verified: false,
                status: 'failed',
                reason: 'مبلغ بازگشتی از درگاه با مبلغ سفارش مطابقت ندارد.',
            };
        }

        return {
            verified: true,
            alreadyVerified: verifiedStatus === 101,
            refId: String(body.track_id || body.payment?.track_id || ''),
            cardPan: body.payment?.card_no ? String(body.payment.card_no) : null,
        };
    }

    return { verified: false, status: 'failed', reason: 'درگاه نامعتبر است.' };
}

export function signWebhookPayload(payload) {
    const secret = getWebhookSecret();
    if (!secret) throw new Error('PAYMENT_WEBHOOK_SECRET is required in production.');
    return signHmac(JSON.stringify(payload), secret);
}

export function verifyWebhookSignature(payload, signature) {
    const secret = getWebhookSecret();
    if (!secret) return false;
    return verifyHmac(JSON.stringify(payload), signature, secret);
}
