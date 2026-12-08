import crypto from 'node:crypto';
import { signHmac, verifyHmac } from '../utils/crypto.js';

const WEBHOOK_SECRET = process.env.PAYMENT_WEBHOOK_SECRET || crypto.randomBytes(32).toString('hex');

export const PAYMENT_GATEWAYS = {
    zarinpal: {
        code: 'zarinpal',
        name: 'زرین‌پال (حالت آزمایشی)',
        description: 'آماده اتصال به درگاه زرین‌پال — در محیط توسعه در حالت آزمایشی اجرا می‌شود.',
        liveConfigured: Boolean(process.env.ZARINPAL_MERCHANT_ID),
    },
    idpay: {
        code: 'idpay',
        name: 'آیدی‌پی (حالت آزمایشی)',
        description: 'آماده اتصال به درگاه آیدی‌پی — در محیط توسعه در حالت آزمایشی اجرا می‌شود.',
        liveConfigured: Boolean(process.env.IDPAY_API_KEY),
    },
};

export function initiateGatewayPayment({ order, gatewayCode, baseUrl }) {
    const gateway = PAYMENT_GATEWAYS[gatewayCode] || PAYMENT_GATEWAYS.zarinpal;
    const authority = `NX-${gateway.code.toUpperCase()}-${crypto.randomBytes(8).toString('hex')}`;
    const isTestMode = !gateway.liveConfigured;

    return {
        gateway: gateway.code,
        authority,
        isTestMode,
        redirectUrl: `${baseUrl}/payments/sandbox/${encodeURIComponent(authority)}`,
    };
}

export function signWebhookPayload(payload) {
    return signHmac(JSON.stringify(payload), WEBHOOK_SECRET);
}

export function verifyWebhookSignature(payload, signature) {
    return verifyHmac(JSON.stringify(payload), signature, WEBHOOK_SECRET);
}
