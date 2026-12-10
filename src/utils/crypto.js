import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import argon2 from 'argon2';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const isProduction = process.env.NODE_ENV === 'production';

let ephemeralProdKey = null;

function resolveEncryptionKey() {
    const raw = String(process.env.APP_ENCRYPTION_KEY || '').trim();
    if (raw.length >= 32) {
        return {
            key: crypto.createHash('sha256').update(raw).digest(),
            configured: true,
            usable: true,
            ephemeralDevFallback: false,
            ephemeralRuntimeFallback: false,
        };
    }

    if (isProduction) {
        if (!ephemeralProdKey) {
            ephemeralProdKey = crypto.randomBytes(32);
            console.warn(
                '[Security] APP_ENCRYPTION_KEY (32+ chars) is not set; using an ephemeral instance key. Configure APP_ENCRYPTION_KEY for persistent decryption across restarts.',
            );
        }
        return {
            key: ephemeralProdKey,
            configured: false,
            usable: true,
            ephemeralDevFallback: false,
            ephemeralRuntimeFallback: true,
        };
    }

    // In non-production dev/preview, derive a stable workspace-scoped fallback so encrypted
    // fulfillment payloads remain decryptable across dev server restarts without storing a secret file.
    let appFingerprint = process.env.SESSION_SECRET || '';
    if (!appFingerprint) {
        try {
            const cfgPath = path.resolve(__dirname, '../../firebase-applet-config.json');
            const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
            appFingerprint = `${cfg.projectId || 'nexora'}:${cfg.appId || 'dev'}`;
        } catch {
            appFingerprint = 'nexora-local-dev-context';
        }
    }
    return {
        key: crypto.createHash('sha256').update(`dev-only:${appFingerprint}:${process.cwd()}`).digest(),
        configured: false,
        usable: true,
        ephemeralDevFallback: true,
        ephemeralRuntimeFallback: false,
    };
}

const keyState = resolveEncryptionKey();

export function getEncryptionKeyStatus() {
    return {
        configured: keyState.configured,
        usable: Boolean(keyState.usable),
        ephemeralDevFallback: keyState.ephemeralDevFallback,
        ephemeralRuntimeFallback: Boolean(keyState.ephemeralRuntimeFallback),
    };
}

export async function hashPassword(password) {
    return argon2.hash(String(password), {
        type: argon2.argon2id,
        memoryCost: 65536,
        timeCost: 3,
        parallelism: 1,
    });
}

export async function verifyPassword(password, storedHash) {
    const hash = String(storedHash || '');
    if (!hash) return false;

    if (hash.startsWith('$argon2')) {
        try {
            return await argon2.verify(hash, String(password));
        } catch {
            return false;
        }
    }

    // Legacy scrypt format (salt:hex) support during seamless migration
    const [salt, key] = hash.split(':');
    if (!salt || !key) return false;
    try {
        const derived = crypto.scryptSync(String(password), salt, 64);
        const keyBuf = Buffer.from(key, 'hex');
        if (derived.length !== keyBuf.length) return false;
        return crypto.timingSafeEqual(derived, keyBuf);
    } catch {
        return false;
    }
}

export function encryptSecret(plaintext) {
    if (plaintext === null || plaintext === undefined) return null;
    if (!keyState.key) {
        throw new Error('APP_ENCRYPTION_KEY (32+ chars) must be configured in production before encrypting sensitive payloads.');
    }
    const text = typeof plaintext === 'string' ? plaintext : JSON.stringify(plaintext);
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', keyState.key, iv);
    const encrypted = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `${iv.toString('hex')}.${tag.toString('hex')}.${encrypted.toString('hex')}`;
}

export function decryptSecret(ciphertext) {
    if (!ciphertext || typeof ciphertext !== 'string') return null;
    if (!keyState.key) return null;
    const parts = ciphertext.split('.');
    if (parts.length !== 3) return null;
    try {
        const [ivHex, tagHex, dataHex] = parts;
        const decipher = crypto.createDecipheriv('aes-256-gcm', keyState.key, Buffer.from(ivHex, 'hex'));
        decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
        const decrypted = Buffer.concat([
            decipher.update(Buffer.from(dataHex, 'hex')),
            decipher.final(),
        ]);
        return decrypted.toString('utf8');
    } catch {
        return null;
    }
}

export function signHmac(payload, secret) {
    return crypto.createHmac('sha256', secret).update(String(payload)).digest('hex');
}

export function verifyHmac(payload, signature, secret) {
    if (!signature || typeof signature !== 'string' || !secret) return false;
    const expected = signHmac(payload, secret);
    if (signature.length !== expected.length) return false;
    return crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
}

const SENSITIVE_KEYS = new Set([
    'password',
    'password_hash',
    'current_password',
    'new_password',
    'confirm_password',
    'password_confirmation',
    'api_key',
    'apikey',
    'secret',
    'token',
    'idtoken',
    'csrf',
    '_csrf',
    'encrypted_credentials',
    'encrypted_payload',
    'merchant_id',
    'authorization',
]);

export function redactSensitive(value) {
    if (value === null || value === undefined) return value;
    if (Array.isArray(value)) return value.map(redactSensitive);
    if (typeof value === 'object') {
        const out = {};
        for (const [k, v] of Object.entries(value)) {
            if (SENSITIVE_KEYS.has(k.toLowerCase())) {
                out[k] = '[REDACTED]';
            } else {
                out[k] = redactSensitive(v);
            }
        }
        return out;
    }
    return value;
}
