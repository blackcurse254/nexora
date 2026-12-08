import crypto from 'node:crypto';

const ENCRYPTION_KEY_RAW = process.env.APP_ENCRYPTION_KEY || process.env.SESSION_SECRET || '';
const RUNTIME_KEY = ENCRYPTION_KEY_RAW.length >= 32
    ? crypto.createHash('sha256').update(ENCRYPTION_KEY_RAW).digest()
    : crypto.randomBytes(32);

export function hashPassword(password) {
    const salt = crypto.randomBytes(16).toString('hex');
    const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
    return `${salt}:${derived}`;
}

export function verifyPassword(password, storedHash) {
    const [salt, key] = String(storedHash || '').split(':');
    if (!salt || !key) return false;
    const derived = crypto.scryptSync(String(password), salt, 64);
    const keyBuf = Buffer.from(key, 'hex');
    if (derived.length !== keyBuf.length) return false;
    return crypto.timingSafeEqual(derived, keyBuf);
}

export function encryptSecret(plaintext) {
    if (plaintext === null || plaintext === undefined) return null;
    const text = typeof plaintext === 'string' ? plaintext : JSON.stringify(plaintext);
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', RUNTIME_KEY, iv);
    const encrypted = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `${iv.toString('hex')}.${tag.toString('hex')}.${encrypted.toString('hex')}`;
}

export function decryptSecret(ciphertext) {
    if (!ciphertext || typeof ciphertext !== 'string') return null;
    const parts = ciphertext.split('.');
    if (parts.length !== 3) return null;
    try {
        const [ivHex, tagHex, dataHex] = parts;
        const decipher = crypto.createDecipheriv('aes-256-gcm', RUNTIME_KEY, Buffer.from(ivHex, 'hex'));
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
    if (!signature || typeof signature !== 'string') return false;
    const expected = signHmac(payload, secret);
    if (signature.length !== expected.length) return false;
    return crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
}
