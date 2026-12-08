import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import crypto from 'node:crypto';

const rateBuckets = new Map();

export function rateLimit({
    windowMs = Number(process.env.RATE_LIMIT_WINDOW_MS) || 60_000,
    max = 30,
    keyPrefix = 'global',
} = {}) {
    return (req, res, next) => {
        const ip = req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.socket?.remoteAddress || 'unknown';
        const key = `${keyPrefix}:${ip}`;
        const now = Date.now();
        let entry = rateBuckets.get(key);
        if (!entry || entry.resetAt <= now) {
            entry = { count: 0, resetAt: now + windowMs };
            rateBuckets.set(key, entry);
        }
        entry.count += 1;

        if (rateBuckets.size > 10_000) {
            for (const [k, v] of rateBuckets.entries()) {
                if (v.resetAt <= now) rateBuckets.delete(k);
            }
        }

        const remaining = Math.max(0, max - entry.count);
        res.setHeader('X-RateLimit-Limit', String(max));
        res.setHeader('X-RateLimit-Remaining', String(remaining));

        if (entry.count > max) {
            const retryAfterSec = Math.max(1, Math.ceil((entry.resetAt - now) / 1000));
            res.setHeader('Retry-After', String(retryAfterSec));
            if (req.headers.accept?.includes('application/json') || req.path.startsWith('/api/')) {
                return res.status(429).json({
                    ok: false,
                    error: 'تعداد درخواست‌های شما بیش از حد مجاز است. لطفاً کمی بعد دوباره تلاش کنید.',
                });
            }
            return res.status(429).send('تعداد درخواست‌های شما بیش از حد مجاز است. لطفاً کمی بعد دوباره تلاش کنید.');
        }
        next();
    };
}

export function ensureCsrfToken(session) {
    if (!session.csrfToken) {
        session.csrfToken = crypto.randomBytes(24).toString('hex');
    }
    return session.csrfToken;
}

export function verifyCsrfAndOrigin(req, res, next) {
    const method = req.method.toUpperCase();
    if (['GET', 'HEAD', 'OPTIONS'].includes(method)) {
        return next();
    }

    // External server-to-server webhook uses HMAC signature verification.
    // External bank gateway POST callbacks verify authority + amount server-to-server.
    if (req.path.startsWith('/api/payments/webhook') || req.path.startsWith('/payments/callback/')) {
        return next();
    }

    const origin = req.headers.origin;
    const host = req.headers['x-forwarded-host']?.split(',')[0]?.trim() || req.headers.host;
    if (origin && host) {
        try {
            const originHost = new URL(origin).host;
            if (originHost !== host) {
                return res.status(403).send('درخواست نامعتبر (Origin mismatch).');
            }
        } catch {
            return res.status(403).send('درخواست نامعتبر.');
        }
    }

    const tokenFromReq = req.body?._csrf || req.headers['x-csrf-token'] || req.query?._csrf;
    const expectedToken = req.session?.csrfToken;

    if (!expectedToken || !tokenFromReq || typeof tokenFromReq !== 'string') {
        if (req.headers.accept?.includes('application/json') || req.path.startsWith('/api/')) {
            return res.status(403).json({ ok: false, error: 'توکن امنیتی CSRF نامعتبر یا منقضی است.' });
        }
        return res.status(403).send('توکن امنیتی CSRF نامعتبر یا منقضی است. صفحه را بازآوری کنید.');
    }

    const a = Buffer.from(tokenFromReq);
    const b = Buffer.from(expectedToken);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        if (req.headers.accept?.includes('application/json') || req.path.startsWith('/api/')) {
            return res.status(403).json({ ok: false, error: 'توکن امنیتی CSRF مطابقت ندارد.' });
        }
        return res.status(403).send('توکن امنیتی CSRF مطابقت ندارد. صفحه را بازآوری کنید.');
    }

    next();
}

export function setSessionCookie(req, res, name, value, ttlSeconds = 86400) {
    const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https' || process.env.NODE_ENV === 'production';
    const maxAge = Math.max(60, Number(ttlSeconds) || 86400);
    if (isHttps) {
        res.setHeader(
            'Set-Cookie',
            `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=None; Partitioned`,
        );
    } else {
        res.setHeader(
            'Set-Cookie',
            `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${maxAge}; HttpOnly; SameSite=Lax`,
        );
    }
}

export function clearSessionCookie(req, res, name) {
    const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https' || process.env.NODE_ENV === 'production';
    if (isHttps) {
        res.setHeader(
            'Set-Cookie',
            `${name}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned`,
        );
    } else {
        res.setHeader(
            'Set-Cookie',
            `${name}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`,
        );
    }
}

export function verifyImageMagicBytes(filePath) {
    try {
        const fd = fs.openSync(filePath, 'r');
        const buf = Buffer.alloc(12);
        const bytesRead = fs.readSync(fd, buf, 0, 12, 0);
        fs.closeSync(fd);
        if (bytesRead < 12) return false;

        if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
        if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
        if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') {
            return 'image/webp';
        }
        return false;
    } catch {
        return false;
    }
}

export function isSafeContainedPath(baseDir, targetPath) {
    const resolvedBase = path.resolve(baseDir);
    const resolvedTarget = path.resolve(targetPath);
    return resolvedTarget.startsWith(resolvedBase + path.sep);
}

function isPrivateIpv4(ip) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 10 || a === 127 || a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    return false;
}

export function assertSafeExternalUrl(rawUrl, { allowHttpInDev = true } = {}) {
    const parsed = new URL(String(rawUrl));
    const allowedSchemes = process.env.NODE_ENV !== 'production' && allowHttpInDev
        ? ['https:', 'http:']
        : ['https:'];
    if (!allowedSchemes.includes(parsed.protocol)) {
        throw new Error(`Disallowed URL scheme: ${parsed.protocol}`);
    }

    const hostname = parsed.hostname.toLowerCase();
    if (hostname === 'localhost' || hostname.endsWith('.local') || hostname.endsWith('.internal')) {
        throw new Error(`Blocked internal hostname: ${hostname}`);
    }

    const ipVersion = net.isIP(hostname);
    if (ipVersion === 4 && isPrivateIpv4(hostname)) {
        throw new Error(`Blocked private IPv4 address: ${hostname}`);
    }
    if (ipVersion === 6 && (hostname === '::1' || hostname.startsWith('fc') || hostname.startsWith('fd') || hostname.startsWith('fe80:'))) {
        throw new Error(`Blocked private IPv6 address: ${hostname}`);
    }

    return parsed;
}
