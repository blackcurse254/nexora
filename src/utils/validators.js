export function cleanStr(val, maxLen = 255) {
    return String(val ?? '').trim().slice(0, maxLen);
}

export function isValidEmail(email) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || '').trim());
}

export function isValidSlug(slug) {
    return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(String(slug || '').trim());
}

export function parsePositiveInt(val, fallback = 1) {
    const n = Number.parseInt(String(val ?? ''), 10);
    return Number.isInteger(n) && n > 0 ? n : fallback;
}

export function parseMoneyInput(val) {
    const num = Number(String(val ?? '').replace(/,/g, '').trim());
    if (!Number.isFinite(num) || num < 0) return null;
    return num.toFixed(2);
}

export function slugify(input) {
    return String(input || '')
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') || `item-${Date.now()}`;
}
