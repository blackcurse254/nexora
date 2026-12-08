import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const rateBuckets = new Map();

export function rateLimit({ windowMs = 60_000, max = 30, keyPrefix = 'global' } = {}) {
    return (req, res, next) => {
        const ip = req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.socket.remoteAddress || 'unknown';
        const key = `${keyPrefix}:${ip}`;
        const now = Date.now();
        let entry = rateBuckets.get(key);
        if (!entry || entry.resetAt <= now) {
            entry = { count: 0, resetAt: now + windowMs };
            rateBuckets.set(key, entry);
        }
        entry.count += 1;

        if (rateBuckets.size > 5000) {
            for (const [k, v] of rateBuckets.entries()) {
                if (v.resetAt <= now) rateBuckets.delete(k);
            }
        }

        if (entry.count > max) {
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

    // Webhook endpoints use HMAC signature verification instead of browser CSRF
    if (req.path.startsWith('/api/payments/webhook') || req.path === '/api/auth/firebase-session') {
        return next();
    }

    const origin = req.headers.origin;
    const host = req.headers['x-forwarded-host'] || req.headers.host;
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
        return res.status(403).send('توکن امنیتی CSRF نامعتبر یا منقضی است. صفحه را بازآوری کنید.');
    }

    const a = Buffer.from(tokenFromReq);
    const b = Buffer.from(expectedToken);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        return res.status(403).send('توکن امنیتی CSRF مطابقت ندارد. صفحه را بازآوری کنید.');
    }

    next();
}

export function setSessionCookie(req, res, name, value) {
    const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
    if (isHttps) {
        res.setHeader(
            'Set-Cookie',
            `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; Secure; SameSite=None; Partitioned`,
        );
    } else {
        res.setHeader(
            'Set-Cookie',
            `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax`,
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

        // JPEG: FF D8 FF
        if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
        // PNG: 89 50 4E 47 0D 0A 1A 0A
        if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
        // WebP: RIFF .... WEBP
        if (
            buf.slice(0, 4).toString('ascii') === 'RIFF' &&
            buf.slice(8, 12).toString('ascii') === 'WEBP'
        ) {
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
