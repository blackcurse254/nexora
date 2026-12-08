export function toMinorUnits(amount) {
    const trimmed = String(amount ?? '').trim();
    const match = trimmed.match(/^(?:0|[1-9]\d*)(?:\.(\d{1,2}))?$/);
    if (!match) {
        throw new Error('Monetary values must use decimal notation with at most two places.');
    }

    const [wholePart] = trimmed.split('.');
    const wholeDigits = wholePart.replace(/^0+/, '') || '0';
    const fraction = match[1] ? Number(match[1].padEnd(2, '0')) : 0;

    return BigInt(wholeDigits) * 100n + BigInt(fraction);
}

export function toPersianDigits(str) {
    const persianDigits = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
    return String(str).replace(/[0-9]/g, (d) => persianDigits[Number(d)]);
}

export function formatToman(amount, lang = 'fa') {
    const minorUnits = toMinorUnits(amount);
    const wholeDigits = (minorUnits / 100n).toString();
    const whole = wholeDigits.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    const fraction = Number(minorUnits % 100n);
    const formatted = whole + (fraction === 0 ? '' : '.' + String(fraction).padStart(2, '0'));

    return lang === 'en' ? formatted : toPersianDigits(formatted);
}
