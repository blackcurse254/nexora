import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import multer from 'multer';
import { getApps, initializeApp as initializeAdminApp } from 'firebase-admin/app';
import { getAuth as getAdminAuth } from 'firebase-admin/auth';
import {
    categories,
    coupons,
    fulfillments,
    getPublicStorageUrl,
    inventoryMovements,
    newsletterSubscribers,
    nextId,
    orderItems,
    orders,
    payments,
    products,
    productVariants,
    storeSettings,
    supplierOffers,
    suppliers,
    supplierTransactions,
    users,
} from './src/store/data.js';
import {
    addItemToCart,
    applyCouponToCart,
    cancelOrderAndReleaseStock,
    confirmPaymentByAuthority,
    createOrderFromCart,
    getAdminMetrics,
    getCartForSession,
    getStorefrontCatalog,
    hydrateOrderDetails,
    queryCatalogProducts,
    removeCartItem,
    subscribeNewsletter,
    syncCatalogToFirestore,
    syncOrderToFirestore,
    updateCartItemQty,
} from './src/services/commerce.js';
import { getFirebaseClientConfig } from './src/db/firestore-rest.js';
import { getPostgresStatus } from './src/db/postgres-adapter.js';
import { PAYMENT_GATEWAYS, verifyWebhookSignature } from './src/services/payments.js';
import {
    ensureCsrfToken,
    isSafeContainedPath,
    rateLimit,
    setSessionCookie,
    verifyCsrfAndOrigin,
    verifyImageMagicBytes,
} from './src/middleware/security.js';
import { encryptSecret, hashPassword, verifyPassword } from './src/utils/crypto.js';
import { formatToman, toPersianDigits } from './src/utils/money.js';
import { getDictionary, pickLocalized } from './src/utils/i18n.js';
import { cleanStr, isValidEmail, isValidSlug, parseMoneyInput, parsePositiveInt } from './src/utils/validators.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = Number(process.env.PORT) || 3000;
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

const firebaseClientConfig = getFirebaseClientConfig();
if (firebaseClientConfig?.projectId && getApps().length === 0) {
    initializeAdminApp({ projectId: firebaseClientConfig.projectId });
}

const sessions = new Map();

const uploadDirCategories = path.join(__dirname, 'public/storage/categories');
const uploadDirProducts = path.join(__dirname, 'public/storage/products');
fs.mkdirSync(uploadDirCategories, { recursive: true });
fs.mkdirSync(uploadDirProducts, { recursive: true });

function makeUploader(subdir) {
    const baseDir = path.join(__dirname, 'public/storage', subdir);
    return multer({
        storage: multer.diskStorage({
            destination: (_req, _file, cb) => cb(null, baseDir),
            filename: (_req, file, cb) => {
                const rawExt = path.extname(file.originalname || '').toLowerCase();
                const allowedExts = new Set(['.jpg', '.jpeg', '.png', '.webp']);
                const ext = allowedExts.has(rawExt) ? rawExt : '.jpg';
                cb(null, `${crypto.randomBytes(16).toString('hex')}${ext}`);
            },
        }),
        limits: { fileSize: 5 * 1024 * 1024 },
    });
}

const uploadCategoryImage = makeUploader('categories').single('image');
const uploadProductImage = makeUploader('products').single('image');

function validateUploadedImageFile(req, subdir) {
    if (!req.file) return { ok: true, relativePath: null };
    const baseDir = path.join(__dirname, 'public/storage', subdir);
    if (!isSafeContainedPath(baseDir, req.file.path)) {
        try { fs.unlinkSync(req.file.path); } catch {}
        return { ok: false, error: 'مسیر فایل نامعتبر است.' };
    }
    const mime = verifyImageMagicBytes(req.file.path);
    if (!mime) {
        try { fs.unlinkSync(req.file.path); } catch {}
        return { ok: false, error: 'فقط تصاویر معتبر JPEG، PNG یا WebP مجاز هستند.' };
    }
    return { ok: true, relativePath: `${subdir}/${req.file.filename}` };
}

app.set('trust proxy', true);
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));

// Security headers (no X-Frame-Options to preserve iframe embedding)
app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    next();
});

app.use(express.static(path.join(__dirname, 'public')));
app.use(express.urlencoded({ extended: true }));
app.use(express.json());

// Method override via query ?_method= or body._method
app.use((req, _res, next) => {
    const override = req.query?._method || req.body?._method;
    if (override && typeof override === 'string') {
        const upper = override.toUpperCase();
        if (['PUT', 'PATCH', 'DELETE'].includes(upper)) {
            req.method = upper;
        }
    }
    next();
});

function parseCookies(header) {
    const out = {};
    if (!header) return out;
    for (const part of header.split(';')) {
        const idx = part.indexOf('=');
        if (idx === -1) continue;
        const k = part.slice(0, idx).trim();
        try {
            out[k] = decodeURIComponent(part.slice(idx + 1).trim());
        } catch {
            out[k] = part.slice(idx + 1).trim();
        }
    }
    return out;
}

function signSessionId(id) {
    const sig = crypto.createHmac('sha256', SESSION_SECRET).update(id).digest('hex');
    return `${id}.${sig}`;
}

function verifySignedSessionId(token) {
    if (!token || !token.includes('.')) return null;
    const [id, sig] = token.split('.');
    if (!id || !sig) return null;
    const expected = crypto.createHmac('sha256', SESSION_SECRET).update(id).digest('hex');
    if (sig.length !== expected.length) return null;
    return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected)) ? id : null;
}

function getBaseUrl(req) {
    if (process.env.APP_URL) return process.env.APP_URL.replace(/\/+$/, '');
    const proto = req.headers['x-forwarded-proto']?.split(',')[0]?.trim() || req.protocol || 'http';
    const host = req.headers['x-forwarded-host'] || req.headers.host || `127.0.0.1:${PORT}`;
    return `${proto}://${host}`;
}

// Session + Localization + Template Locals
app.use((req, res, next) => {
    const cookies = parseCookies(req.headers.cookie);
    let sid = verifySignedSessionId(cookies.nexora_session);
    if (!sid || !sessions.has(sid)) {
        sid = crypto.randomBytes(18).toString('hex');
        sessions.set(sid, {
            id: sid,
            userId: null,
            firebaseUid: null,
            firebaseIdToken: null,
            lang: 'fa',
            flash: {},
            guestOrderNumbers: [],
        });
        setSessionCookie(req, res, 'nexora_session', signSessionId(sid));
    }

    const session = sessions.get(sid);
    if (req.query.lang === 'fa' || req.query.lang === 'en') {
        session.lang = req.query.lang;
    }

    req.session = session;
    req.user = session.userId ? users.get(session.userId) ?? null : null;
    req.cartKey = req.user ? `user:${req.user.id}` : `sess:${sid}`;

    const csrfToken = ensureCsrfToken(session);
    const flash = session.flash || {};
    session.flash = {};

    const lang = session.lang || 'fa';
    const dict = getDictionary(lang);
    const cartSummary = getCartForSession(req.cartKey);

    res.locals.user = req.user;
    res.locals.lang = lang;
    res.locals.dir = dict.dir;
    res.locals.t = dict;
    res.locals.pick = (item, field) => pickLocalized(item, field, lang);
    res.locals.csrfToken = csrfToken;
    res.locals.cartCount = cartSummary.itemCount;
    res.locals.cartSummary = cartSummary;
    res.locals.storeSettings = storeSettings;
    res.locals.status = flash.status ?? null;
    res.locals.errors = flash.errors ?? [];
    res.locals.old = flash.old ?? {};
    res.locals.currentPath = req.path;
    res.locals.baseUrl = getBaseUrl(req);
    res.locals.formatToman = (amt) => formatToman(amt, lang);
    res.locals.persianDigits = toPersianDigits;
    res.locals.storageUrl = getPublicStorageUrl;

    req.flashRedirect = (url, { status, errors, old } = {}) => {
        session.flash = { status, errors, old };
        return res.redirect(url);
    };

    next();
});

// Global CSRF + Origin guard on state-changing requests (safe bypass for signed webhook & Firebase JWT session exchange)
app.use(verifyCsrfAndOrigin);

function requireAuth(req, res, next) {
    if (!req.user) {
        return req.flashRedirect('/login', { errors: ['برای دسترسی به این بخش ابتدا وارد حساب خود شوید.'] });
    }
    next();
}

function requireAdmin(req, res, next) {
    if (!req.user) {
        return res.redirect('/login');
    }
    if (!req.user.is_admin) {
        return res.status(403).render('errors/403', { message: 'دسترسی غیرمجاز — این بخش فقط برای مدیران فعال است.' });
    }
    next();
}

const authRateLimit = rateLimit({ windowMs: 60_000, max: 25, keyPrefix: 'auth' });
const checkoutRateLimit = rateLimit({ windowMs: 60_000, max: 20, keyPrefix: 'checkout' });

// ==========================================
// SEO: Sitemap & Robots
// ==========================================
app.get('/sitemap.xml', (req, res) => {
    const baseUrl = getBaseUrl(req);
    const { categories: rootCats, products: visibleProducts } = getStorefrontCatalog();
    const urls = [
        { loc: `${baseUrl}/`, priority: '1.0' },
        { loc: `${baseUrl}/catalog`, priority: '0.9' },
        { loc: `${baseUrl}/orders`, priority: '0.5' },
    ];
    for (const c of rootCats) {
        urls.push({ loc: `${baseUrl}/catalog?category=${encodeURIComponent(c.slug)}`, priority: '0.8' });
    }
    for (const p of visibleProducts) {
        urls.push({ loc: `${baseUrl}/products/${encodeURIComponent(p.slug)}`, priority: '0.8' });
    }
    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
        .map((u) => `  <url><loc>${u.loc}</loc><priority>${u.priority}</priority></url>`)
        .join('\n')}\n</urlset>`;
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.send(xml);
});

app.get('/robots.txt', (req, res) => {
    const baseUrl = getBaseUrl(req);
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.send(`User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /checkout\nDisallow: /payments/\nSitemap: ${baseUrl}/sitemap.xml\n`);
});

// ==========================================
// Storefront, Catalog & Product Detail
// ==========================================
app.get('/', (_req, res) => {
    const { categories: rootCategories, products: visibleProducts } = getStorefrontCatalog();
    const featuredProducts = visibleProducts.filter((p) => p.is_featured).slice(0, 6);
    const bestSellers = [...visibleProducts].sort((a, b) => (b.sales_count || 0) - (a.sales_count || 0)).slice(0, 4);
    const newArrivals = [...visibleProducts]
        .filter((p) => p.is_new_arrival)
        .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
        .slice(0, 4);
    const specialOffers = visibleProducts.filter((p) => p.has_discount).slice(0, 4);

    res.render('store', {
        pageTitle: `${storeSettings.store_name} | فروشگاه تخصصی محصولات دیجیتال`,
        pageDescription: 'فروشگاه ممتاز ابزارهای هوش مصنوعی، اشتراک‌های پریمیوم، VPN اختصاصی، گیفت‌کارت و گیمینگ با تحویل آنی.',
        categories: rootCategories,
        products: visibleProducts,
        featuredProducts,
        bestSellers,
        newArrivals,
        specialOffers,
    });
});

app.get('/catalog', (req, res) => {
    const q = cleanStr(req.query.q, 100);
    const categorySlug = cleanStr(req.query.category, 100);
    const minPrice = req.query.min_price ? Number(req.query.min_price) : null;
    const maxPrice = req.query.max_price ? Number(req.query.max_price) : null;
    const inStockOnly = req.query.in_stock === '1';
    const instantOnly = req.query.instant === '1';
    const discountedOnly = req.query.discount === '1';
    const sort = ['featured', 'price_asc', 'price_desc', 'bestselling', 'newest'].includes(req.query.sort)
        ? req.query.sort
        : 'featured';
    const page = parsePositiveInt(req.query.page, 1);

    const catalog = queryCatalogProducts({
        q,
        categorySlug,
        minPrice,
        maxPrice,
        inStockOnly,
        instantOnly,
        discountedOnly,
        sort,
        page,
        perPage: 9,
    });

    const activeCategory = categorySlug
        ? [...categories.values()].find((c) => c.slug === categorySlug) || null
        : null;

    res.render('catalog', {
        pageTitle: activeCategory ? `${activeCategory.name} | کاتالوگ نکسورا` : 'کاتالوگ محصولات دیجیتال | نکسورا',
        pageDescription: activeCategory?.description || 'جستجو و فیلتر تخصصی اشتراک‌ها، ابزارهای AI و گیفت‌کارت‌ها در نکسورا.',
        ...catalog,
        filters: {
            q,
            category: categorySlug,
            min_price: req.query.min_price || '',
            max_price: req.query.max_price || '',
            in_stock: inStockOnly,
            instant: instantOnly,
            discount: discountedOnly,
            sort,
        },
        activeCategory,
    });
});

app.get('/products/:slug', (req, res) => {
    const { products: visibleProducts, categories: rootCategories } = getStorefrontCatalog();
    const product = visibleProducts.find((p) => p.slug === req.params.slug);
    if (!product) {
        return res.status(404).render('errors/404', { message: 'محصول مورد نظر یافت نشد.' });
    }

    const parentCat = product.category?.parent_id ? categories.get(product.category.parent_id) : null;
    const relatedProducts = visibleProducts
        .filter((p) => p.id !== product.id && (p.category_id === product.category_id || p.is_featured))
        .slice(0, 4);

    res.render('product', {
        pageTitle: `${product.name} | نکسورا`,
        pageDescription: product.short_description || product.description || product.name,
        product,
        parentCat,
        rootCategories,
        relatedProducts,
    });
});

// ==========================================
// Cart & Coupon Routes
// ==========================================
app.get('/cart', (req, res) => {
    res.render('cart', {
        pageTitle: 'سبد خرید | نکسورا',
        pageDescription: 'بررسی اقلام دیجیتال و اعمال کد تخفیف پیش از تسویه حساب.',
        cart: res.locals.cartSummary,
    });
});

app.post('/cart/add', (req, res) => {
    const variantId = Number(req.body.variant_id);
    const qty = parsePositiveInt(req.body.quantity, 1);
    const result = addItemToCart(req.cartKey, variantId, qty);

    if (req.headers.accept?.includes('application/json')) {
        const cart = getCartForSession(req.cartKey);
        return res.status(result.ok ? 200 : 400).json({ ...result, cartCount: cart.itemCount, cart });
    }

    if (!result.ok) {
        return req.flashRedirect(req.get('referer') || '/catalog', { errors: [result.error] });
    }
    return req.flashRedirect('/cart', { status: 'محصول به سبد خرید اضافه شد.' });
});

app.post('/cart/update', (req, res) => {
    const variantId = Number(req.body.variant_id);
    const quantity = Number(req.body.quantity);
    const result = updateCartItemQty(req.cartKey, variantId, quantity);
    if (!result.ok) {
        return req.flashRedirect('/cart', { errors: [result.error] });
    }
    return req.flashRedirect('/cart', { status: 'سبد خرید به‌روزرسانی شد.' });
});

app.post('/cart/remove', (req, res) => {
    removeCartItem(req.cartKey, Number(req.body.variant_id));
    return req.flashRedirect('/cart', { status: 'آیتم از سبد خرید حذف شد.' });
});

app.post('/cart/coupon', (req, res) => {
    const code = cleanStr(req.body.code, 64);
    const result = applyCouponToCart(req.cartKey, code);
    if (!result.ok) {
        return req.flashRedirect('/cart', { errors: [result.error] });
    }
    return req.flashRedirect('/cart', { status: `کد تخفیف ${result.coupon.code} با موفقیت اعمال شد.` });
});

app.post('/cart/coupon/remove', (req, res) => {
    const raw = carts.get(req.cartKey);
    if (raw) raw.couponCode = null;
    return req.flashRedirect('/cart', { status: 'کد تخفیف حذف شد.' });
});

// ==========================================
// Checkout, Payment Sandbox & Order Lifecycle
// ==========================================
app.get('/checkout', (req, res) => {
    const cart = getCartForSession(req.cartKey);
    if (!cart.items.length) {
        return req.flashRedirect('/cart', { errors: ['برای تسویه حساب ابتدا محصولی به سبد خرید اضافه کنید.'] });
    }
    res.render('checkout', {
        pageTitle: 'تکمیل سفارش و پرداخت | نکسورا',
        pageDescription: 'نهایی‌سازی سفارش و انتخاب درگاه پرداخت آزمایشی نکسورا.',
        cart,
        gateways: Object.values(PAYMENT_GATEWAYS),
        idempotencyKey: crypto.randomBytes(12).toString('hex'),
    });
});

app.post('/checkout', checkoutRateLimit, (req, res) => {
    const customerName = cleanStr(req.body.customer_name || req.user?.name, 120);
    const customerEmail = cleanStr(req.body.customer_email || req.user?.email, 255).toLowerCase();
    const targetAccount = cleanStr(req.body.target_account || customerEmail, 255);
    const gateway = ['zarinpal', 'idpay'].includes(req.body.gateway) ? req.body.gateway : 'zarinpal';
    const idempotencyKey = cleanStr(req.body.idempotency_key, 128);

    const errors = [];
    if (!customerName) errors.push('نام و نام خانوادگی الزامی است.');
    if (!isValidEmail(customerEmail)) errors.push('ایمیل معتبر وارد کنید.');

    if (errors.length) {
        return req.flashRedirect('/checkout', { errors, old: req.body });
    }

    const result = createOrderFromCart({
        cartKey: req.cartKey,
        user: req.user,
        customerName,
        customerEmail,
        targetAccount,
        gateway,
        idempotencyKey,
        baseUrl: getBaseUrl(req),
    });

    if (!result.ok) {
        return req.flashRedirect('/checkout', { errors: [result.error], old: req.body });
    }

    req.session.guestOrderNumbers = [...new Set([...(req.session.guestOrderNumbers || []), result.order.order_number])];
    return res.redirect(result.redirectUrl);
});

app.get('/payments/sandbox/:authority', (req, res) => {
    const payment = [...payments.values()].find((p) => p.authority === req.params.authority);
    if (!payment) {
        return res.status(404).render('errors/404', { message: 'تراکنش پرداخت درگاه آزمایشی یافت نشد.' });
    }
    const order = orders.get(payment.order_id);
    res.render('payment-sandbox', {
        pageTitle: `درگاه پرداخت آزمایشی ${payment.gateway.toUpperCase()} | نکسورا`,
        payment,
        order,
        gateway: PAYMENT_GATEWAYS[payment.gateway] || PAYMENT_GATEWAYS.zarinpal,
    });
});

app.post('/payments/sandbox/:authority/complete', async (req, res) => {
    const outcome = req.body.outcome === 'failed' ? 'failed' : 'paid';
    const result = await confirmPaymentByAuthority(req.params.authority, outcome);
    if (!result.ok) {
        return res.status(404).render('errors/404', { message: result.error });
    }

    if (req.session.firebaseIdToken && req.session.firebaseUid) {
        await syncOrderToFirestore(result.order, req.session.firebaseUid, req.session.firebaseIdToken);
    }

    req.session.guestOrderNumbers = [...new Set([...(req.session.guestOrderNumbers || []), result.order.order_number])];
    const msg = outcome === 'paid'
        ? 'پرداخت آزمایشی با موفقیت تأیید شد و تحویل دیجیتال ثبت گردید.'
        : 'پرداخت آزمایشی ناموفق علامت‌گذاری شد.';
    return req.flashRedirect(`/orders/${encodeURIComponent(result.order.order_number)}`, {
        status: outcome === 'paid' ? msg : null,
        errors: outcome === 'paid' ? [] : [msg],
    });
});

app.post('/api/payments/webhook', async (req, res) => {
    const signature = req.headers['x-nexora-signature'];
    if (!verifyWebhookSignature(req.body || {}, String(signature || ''))) {
        return res.status(401).json({ ok: false, error: 'Invalid webhook HMAC signature' });
    }
    const { authority, status } = req.body || {};
    const result = await confirmPaymentByAuthority(String(authority || ''), status === 'paid' ? 'paid' : 'failed');
    return res.status(result.ok ? 200 : 404).json({
        ok: result.ok,
        idempotent: Boolean(result.idempotent),
        orderStatus: result.order?.status || null,
    });
});

app.get('/orders', (req, res) => {
    const queryOrder = cleanStr(req.query.order_number, 64).toUpperCase();
    const queryEmail = cleanStr(req.query.email, 255).toLowerCase();
    let matchedOrder = null;

    if (queryOrder && queryEmail) {
        const found = [...orders.values()].find(
            (o) => o.order_number.toUpperCase() === queryOrder && o.customer_email.toLowerCase() === queryEmail,
        );
        if (found) {
            req.session.guestOrderNumbers = [...new Set([...(req.session.guestOrderNumbers || []), found.order_number])];
            return res.redirect(`/orders/${encodeURIComponent(found.order_number)}`);
        }
    }

    const userOrders = req.user
        ? [...orders.values()]
              .filter((o) => o.user_id === req.user.id || o.customer_email.toLowerCase() === req.user.email.toLowerCase())
              .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
              .map((o) => hydrateOrderDetails(o))
        : [];

    res.render('orders', {
        pageTitle: 'پیگیری سفارش | نکسورا',
        pageDescription: 'مشاهده وضعیت سفارش، پرداخت و تحویل کدهای دیجیتال در نکسورا.',
        userOrders,
        searched: Boolean(queryOrder || queryEmail),
        matchedOrder,
        queryOrder,
        queryEmail,
    });
});

app.get('/orders/:orderNumber', (req, res) => {
    const order = [...orders.values()].find((o) => o.order_number === req.params.orderNumber);
    if (!order) {
        return res.status(404).render('errors/404', { message: 'سفارش یافت نشد.' });
    }

    const isOwner = Boolean(
        req.user && (req.user.is_admin || order.user_id === req.user.id || order.customer_email.toLowerCase() === req.user.email.toLowerCase()),
    );
    const hasGuestAccess = (req.session.guestOrderNumbers || []).includes(order.order_number);

    if (!isOwner && !hasGuestAccess) {
        return req.flashRedirect('/orders', { errors: ['برای مشاهده جزئیات این سفارش، شماره سفارش و ایمیل ثبت‌شده را وارد کنید.'] });
    }

    const hydrated = hydrateOrderDetails(order, {
        includeWholesaleCost: false,
        includeDecryptedFulfillment: true,
    });

    res.render('order-detail', {
        pageTitle: `سفارش ${order.order_number} | نکسورا`,
        order: hydrated,
    });
});

app.post('/orders/:id/cancel', (req, res) => {
    const order = orders.get(Number(req.params.id));
    if (!order) return res.status(404).render('errors/404', { message: 'سفارش یافت نشد.' });

    const isOwner = Boolean(
        req.user && (req.user.is_admin || order.user_id === req.user.id || order.customer_email.toLowerCase() === req.user.email.toLowerCase()),
    );
    const hasGuestAccess = (req.session.guestOrderNumbers || []).includes(order.order_number);
    if (!isOwner && !hasGuestAccess) {
        return res.status(403).render('errors/403', { message: 'مجاز به لغو این سفارش نیستید.' });
    }

    const result = cancelOrderAndReleaseStock(order.id, req.user?.id || null);
    if (!result.ok) {
        return req.flashRedirect(`/orders/${encodeURIComponent(order.order_number)}`, { errors: [result.error] });
    }
    return req.flashRedirect(`/orders/${encodeURIComponent(order.order_number)}`, {
        status: 'سفارش لغو شد و موجودی رزروشده با موفقیت آزاد گردید.',
    });
});

// ==========================================
// Newsletter
// ==========================================
app.post('/newsletter', rateLimit({ windowMs: 60_000, max: 15, keyPrefix: 'news' }), (req, res) => {
    const email = cleanStr(req.body.email, 255).toLowerCase();
    if (!isValidEmail(email)) {
        return req.flashRedirect('/#newsletter', { errors: ['لطفاً یک آدرس ایمیل معتبر وارد کنید.'] });
    }
    const result = subscribeNewsletter(email);
    return req.flashRedirect('/#newsletter', {
        status: result.already
            ? 'این ایمیل پیش‌تر در خبرنامه نکسورا عضو شده است.'
            : 'عضویت شما در خبرنامه نکسورا با موفقیت ثبت شد.',
    });
});

// ==========================================
// Auth & Customer Account
// ==========================================
app.get('/login', (req, res) => {
    if (req.user) return res.redirect('/dashboard');
    res.render('auth/login', { pageTitle: 'ورود به حساب | نکسورا' });
});

app.post('/login', authRateLimit, (req, res) => {
    const email = cleanStr(req.body.email, 255).toLowerCase();
    const password = String(req.body.password || '');

    const user = [...users.values()].find((u) => u.email.toLowerCase() === email);
    if (!user || !verifyPassword(password, user.password_hash)) {
        return req.flashRedirect('/login', {
            errors: ['ایمیل یا رمز عبور نامعتبر است.'],
            old: { email },
        });
    }

    req.session.userId = user.id;
    return res.redirect(user.is_admin ? '/admin' : '/dashboard');
});

app.post('/api/auth/firebase-session', authRateLimit, async (req, res) => {
    try {
        const idToken = String(req.body?.idToken || '');
        if (!idToken) return res.status(400).send('توکن Firebase ارسال نشده است.');

        const decoded = await getAdminAuth().verifyIdToken(idToken);
        const email = String(decoded.email || '').toLowerCase();
        if (!email || !decoded.email_verified) {
            return res.status(403).send('حساب ایمیل باید تأیید شده باشد.');
        }

        let user = [...users.values()].find((u) => u.email.toLowerCase() === email);
        if (!user) {
            const id = nextId('user');
            user = {
                id,
                uid: decoded.uid,
                name: decoded.name || email.split('@')[0],
                email,
                phone: null,
                password_hash: hashPassword(crypto.randomBytes(24).toString('hex')),
                is_admin: email === 'shayan.usefi6@gmail.com',
                preferred_locale: req.session.lang || 'fa',
                email_verified_at: new Date().toISOString(),
                created_at: new Date().toISOString(),
            };
            users.set(id, user);
        } else {
            user.uid = decoded.uid;
            if (email === 'shayan.usefi6@gmail.com') user.is_admin = true;
        }

        req.session.userId = user.id;
        req.session.firebaseUid = decoded.uid;
        req.session.firebaseIdToken = idToken;

        return res.json({
            ok: true,
            redirectTo: user.is_admin ? '/admin' : '/dashboard',
        });
    } catch (err) {
        return res.status(401).send(`اعتبارسنجی توکن Firebase ناموفق بود: ${err.message}`);
    }
});

app.get('/register', (req, res) => {
    if (req.user) return res.redirect('/dashboard');
    res.render('auth/register', { pageTitle: 'ثبت‌نام در نکسورا' });
});

app.post('/register', authRateLimit, (req, res) => {
    const name = cleanStr(req.body.name, 120);
    const email = cleanStr(req.body.email, 255).toLowerCase();
    const password = String(req.body.password || '');
    const confirmation = String(req.body.password_confirmation || '');

    const errors = [];
    if (!name) errors.push('نام الزامی است.');
    if (!isValidEmail(email)) errors.push('ایمیل معتبر وارد کنید.');
    if (password.length < 8) errors.push('رمز عبور باید حداقل ۸ کاراکتر باشد.');
    if (password !== confirmation) errors.push('تکرار رمز عبور مطابقت ندارد.');
    if ([...users.values()].some((u) => u.email.toLowerCase() === email)) {
        errors.push('این ایمیل قبلاً ثبت شده است.');
    }

    if (errors.length) {
        return req.flashRedirect('/register', { errors, old: { name, email } });
    }

    const id = nextId('user');
    const newUser = {
        id,
        uid: `local-user-${id}`,
        name,
        email,
        phone: null,
        password_hash: hashPassword(password),
        is_admin: false,
        preferred_locale: req.session.lang || 'fa',
        email_verified_at: new Date().toISOString(),
        created_at: new Date().toISOString(),
    };
    users.set(id, newUser);
    req.session.userId = id;
    return res.redirect('/dashboard');
});

app.post('/logout', (req, res) => {
    req.session.userId = null;
    req.session.firebaseUid = null;
    req.session.firebaseIdToken = null;
    return res.redirect('/');
});

app.get('/dashboard', requireAuth, (req, res) => {
    const userOrders = [...orders.values()]
        .filter((o) => o.user_id === req.user.id || o.customer_email.toLowerCase() === req.user.email.toLowerCase())
        .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
        .map((o) => hydrateOrderDetails(o, { includeDecryptedFulfillment: true }));

    res.render('dashboard', {
        pageTitle: 'حساب کاربری و سفارش‌ها | نکسورا',
        userOrders,
    });
});

app.get('/account/profile', requireAuth, (_req, res) => {
    res.render('account/profile', { pageTitle: 'ویرایش پروفایل و امنیت | نکسورا' });
});

app.post('/account/profile', requireAuth, (req, res) => {
    const name = cleanStr(req.body.name, 120);
    const phone = cleanStr(req.body.phone, 32);
    const locale = ['fa', 'en'].includes(req.body.preferred_locale) ? req.body.preferred_locale : 'fa';

    if (!name) {
        return req.flashRedirect('/account/profile', { errors: ['نام نمی‌تواند خالی باشد.'] });
    }
    req.user.name = name;
    req.user.phone = phone || null;
    req.user.preferred_locale = locale;
    req.session.lang = locale;
    return req.flashRedirect('/account/profile', { status: 'اطلاعات پروفایل با موفقیت ذخیره شد.' });
});

app.post('/account/password', requireAuth, (req, res) => {
    const currentPassword = String(req.body.current_password || '');
    const newPassword = String(req.body.new_password || '');
    const confirmPassword = String(req.body.confirm_password || '');

    if (!verifyPassword(currentPassword, req.user.password_hash)) {
        return req.flashRedirect('/account/profile', { errors: ['رمز عبور فعلی صحیح نیست.'] });
    }
    if (newPassword.length < 8) {
        return req.flashRedirect('/account/profile', { errors: ['رمز عبور جدید باید حداقل ۸ کاراکتر باشد.'] });
    }
    if (newPassword !== confirmPassword) {
        return req.flashRedirect('/account/profile', { errors: ['تکرار رمز عبور جدید مطابقت ندارد.'] });
    }

    req.user.password_hash = hashPassword(newPassword);
    return req.flashRedirect('/account/profile', { status: 'رمز عبور با موفقیت تغییر یافت.' });
});

// ==========================================
// Admin Dashboard & Operations
// ==========================================
app.get('/admin', requireAdmin, (_req, res) => {
    const metrics = getAdminMetrics();
    res.render('admin/dashboard', {
        pageTitle: 'پیشخوان مدیریت | نکسورا',
        metrics,
        postgresStatus: getPostgresStatus(),
        firestoreConfigured: Boolean(firebaseClientConfig?.firestoreDatabaseId),
    });
});

app.post('/admin/firestore-sync', requireAdmin, async (req, res) => {
    const result = await syncCatalogToFirestore(req.session.firebaseIdToken);
    if (!result.ok) {
        return req.flashRedirect('/admin', {
            errors: ['برای همگام‌سازی مستقیم با Firestore، از دکمه ورود با حساب Google مدیر (Firebase Auth) استفاده کنید.'],
        });
    }
    return req.flashRedirect('/admin', {
        status: `${result.syncedDocuments} سند کاتالوگ با موفقیت در Firestore همگام‌سازی شد.`,
    });
});

// Admin Products
app.get('/admin/products', requireAdmin, (_req, res) => {
    const list = [...products.values()]
        .sort((a, b) => b.id - a.id)
        .map((p) => ({
            ...p,
            category: categories.get(p.category_id) || null,
            variants_count: [...productVariants.values()].filter((v) => v.product_id === p.id).length,
        }));
    res.render('admin/products/index', { pageTitle: 'مدیریت محصولات | نکسورا', products: list });
});

app.get('/admin/products/create', requireAdmin, (_req, res) => {
    const allCategories = [...categories.values()].sort((a, b) => a.name.localeCompare(b.name));
    res.render('admin/products/form', { pageTitle: 'ایجاد محصول جدید | نکسورا', categories: allCategories });
});

app.post('/admin/products', requireAdmin, uploadProductImage, (req, res) => {
    const imgCheck = validateUploadedImageFile(req, 'products');
    if (!imgCheck.ok) {
        return req.flashRedirect('/admin/products/create', { errors: [imgCheck.error], old: req.body });
    }

    const body = req.body || {};
    const name = cleanStr(body.name, 255);
    const nameEn = cleanStr(body.name_en, 255);
    const slug = cleanStr(body.slug, 128);
    const categoryId = Number(body.category_id);
    const status = ['draft', 'active', 'inactive'].includes(body.status) ? body.status : 'draft';

    const errors = [];
    if (!name) errors.push('نام محصول الزامی است.');
    if (!slug || !isValidSlug(slug)) errors.push('شناسه URL باید فقط شامل حروف کوچک انگلیسی، عدد و خط تیره باشد.');
    if ([...products.values()].some((p) => p.slug === slug)) errors.push('شناسه URL تکراری است.');
    if (!categories.has(categoryId)) errors.push('دسته‌بندی معتبر انتخاب کنید.');

    const nv = body.new_variant || {};
    if (nv.sku && [...productVariants.values()].some((v) => v.sku === String(nv.sku).trim())) {
        errors.push('SKU گونه جدید تکراری است.');
    }

    if (errors.length) {
        return req.flashRedirect('/admin/products/create', { errors, old: body });
    }

    const id = nextId('product');
    const product = {
        id,
        category_id: categoryId,
        name,
        name_en: nameEn || name,
        slug,
        short_description: cleanStr(body.short_description, 1000) || null,
        short_description_en: cleanStr(body.short_description_en, 1000) || null,
        description: cleanStr(body.description, 5000) || null,
        description_en: cleanStr(body.description_en, 5000) || null,
        image: imgCheck.relativePath ? `/storage/${imgCheck.relativePath}` : cleanStr(body.image_url, 512) || '/images/product_ai_subscription_1796766967755.jpg',
        gallery: [],
        specs: [],
        status,
        is_featured: Boolean(body.is_featured),
        is_new_arrival: Boolean(body.is_new_arrival),
        sales_count: 0,
        deleted_at: null,
        created_at: new Date().toISOString(),
    };
    products.set(id, product);

    if (nv.name && nv.sku && nv.retail_price) {
        const retailParsed = parseMoneyInput(nv.retail_price);
        if (retailParsed) {
            const vid = nextId('variant');
            const compareParsed = nv.compare_at_price ? parseMoneyInput(nv.compare_at_price) : null;
            productVariants.set(vid, {
                id: vid,
                product_id: id,
                name: cleanStr(nv.name, 255),
                name_en: cleanStr(nv.name_en, 255) || cleanStr(nv.name, 255),
                sku: cleanStr(nv.sku, 128),
                attributes: { duration: '1 month' },
                retail_price: retailParsed,
                compare_at_price: compareParsed,
                currency: 'IRT',
                delivery_mode: nv.delivery_mode === 'instant' ? 'instant' : 'manual',
                status: 'active',
            });
        }
    }

    return req.flashRedirect('/admin/products', { status: 'محصول با موفقیت ایجاد شد.' });
});

app.get('/admin/products/:id/edit', requireAdmin, (req, res) => {
    const product = products.get(Number(req.params.id));
    if (!product) return res.status(404).render('errors/404', { message: 'محصول پیدا نشد.' });
    const allCategories = [...categories.values()].sort((a, b) => a.name.localeCompare(b.name));
    const variants = [...productVariants.values()].filter((v) => v.product_id === product.id);
    res.render('admin/products/form', {
        pageTitle: `ویرایش ${product.name} | نکسورا`,
        product: { ...product, variants },
        categories: allCategories,
    });
});

app.put('/admin/products/:id', requireAdmin, uploadProductImage, (req, res) => {
    const product = products.get(Number(req.params.id));
    if (!product) return res.status(404).render('errors/404', { message: 'محصول پیدا نشد.' });

    const imgCheck = validateUploadedImageFile(req, 'products');
    if (!imgCheck.ok) {
        return req.flashRedirect(`/admin/products/${product.id}/edit`, { errors: [imgCheck.error], old: req.body });
    }

    const body = req.body || {};
    const name = cleanStr(body.name, 255);
    const slug = cleanStr(body.slug, 128);
    const categoryId = Number(body.category_id);
    const status = ['draft', 'active', 'inactive'].includes(body.status) ? body.status : product.status;

    const errors = [];
    if (!name) errors.push('نام محصول الزامی است.');
    if (!slug || !isValidSlug(slug)) errors.push('شناسه URL نامعتبر است.');
    if ([...products.values()].some((p) => p.slug === slug && p.id !== product.id)) {
        errors.push('شناسه URL تکراری است.');
    }
    if (!categories.has(categoryId)) errors.push('دسته‌بندی معتبر انتخاب کنید.');

    const variantList = Array.isArray(body.variants) ? body.variants : Object.values(body.variants || {});
    for (const v of variantList) {
        const vid = Number(v.id);
        const existing = productVariants.get(vid);
        if (!existing || existing.product_id !== product.id) {
            return res.status(404).render('errors/404', { message: 'گونه نامعتبر است.' });
        }
        if ([...productVariants.values()].some((other) => other.sku === String(v.sku).trim() && other.id !== vid)) {
            errors.push('SKU هر گونه باید یکتا باشد.');
        }
    }

    if (errors.length) {
        return req.flashRedirect(`/admin/products/${product.id}/edit`, { errors, old: body });
    }

    product.name = name;
    product.name_en = cleanStr(body.name_en, 255) || product.name_en;
    product.slug = slug;
    product.category_id = categoryId;
    product.status = status;
    product.short_description = cleanStr(body.short_description, 1000) || null;
    product.description = cleanStr(body.description, 5000) || null;
    product.is_featured = Boolean(body.is_featured);
    product.is_new_arrival = Boolean(body.is_new_arrival);
    if (imgCheck.relativePath) {
        product.image = `/storage/${imgCheck.relativePath}`;
    } else if (body.image_url && cleanStr(body.image_url, 512).startsWith('/')) {
        product.image = cleanStr(body.image_url, 512);
    }

    for (const v of variantList) {
        const existing = productVariants.get(Number(v.id));
        if (existing) {
            existing.name = cleanStr(v.name, 255);
            existing.sku = cleanStr(v.sku, 128);
            const retailParsed = parseMoneyInput(v.retail_price);
            if (retailParsed) existing.retail_price = retailParsed;
            existing.compare_at_price = v.compare_at_price ? parseMoneyInput(v.compare_at_price) : null;
            existing.delivery_mode = v.delivery_mode === 'instant' ? 'instant' : 'manual';
            existing.status = ['active', 'inactive', 'draft'].includes(v.status) ? v.status : existing.status;
        }
    }

    const nv = body.new_variant || {};
    if (nv.name && nv.sku && nv.retail_price && ![...productVariants.values()].some((v) => v.sku === cleanStr(nv.sku, 128))) {
        const retailParsed = parseMoneyInput(nv.retail_price);
        if (retailParsed) {
            const vid = nextId('variant');
            productVariants.set(vid, {
                id: vid,
                product_id: product.id,
                name: cleanStr(nv.name, 255),
                name_en: cleanStr(nv.name_en, 255) || cleanStr(nv.name, 255),
                sku: cleanStr(nv.sku, 128),
                attributes: null,
                retail_price: retailParsed,
                compare_at_price: nv.compare_at_price ? parseMoneyInput(nv.compare_at_price) : null,
                currency: 'IRT',
                delivery_mode: nv.delivery_mode === 'instant' ? 'instant' : 'manual',
                status: 'active',
            });
        }
    }

    return req.flashRedirect('/admin/products', { status: 'محصول به‌روزرسانی شد.' });
});

app.delete('/admin/products/:id', requireAdmin, (req, res) => {
    const product = products.get(Number(req.params.id));
    if (!product) return res.status(404).render('errors/404', { message: 'محصول پیدا نشد.' });
    product.deleted_at = new Date().toISOString();
    return req.flashRedirect('/admin/products', { status: 'محصول بایگانی شد.' });
});

app.post('/admin/products/:id/restore', requireAdmin, (req, res) => {
    const product = products.get(Number(req.params.id));
    if (!product) return res.status(404).render('errors/404', { message: 'محصول پیدا نشد.' });
    product.deleted_at = null;
    return req.flashRedirect('/admin/products', { status: 'محصول بازیابی شد.' });
});

// Admin Categories
app.get('/admin/categories', requireAdmin, (_req, res) => {
    const allCats = [...categories.values()].sort((a, b) => a.sort_order - b.sort_order);
    const list = allCats.map((cat) => ({
        ...cat,
        parent: cat.parent_id ? categories.get(cat.parent_id) || null : null,
        children_count: allCats.filter((c) => c.parent_id === cat.id).length,
        products_count: [...products.values()].filter((p) => !p.deleted_at && p.category_id === cat.id).length,
    }));
    res.render('admin/categories/index', { pageTitle: 'دسته‌بندی‌ها | نکسورا', categories: list });
});

app.get('/admin/categories/create', requireAdmin, (_req, res) => {
    const allCats = [...categories.values()].sort((a, b) => a.name.localeCompare(b.name));
    res.render('admin/categories/form', { pageTitle: 'ایجاد دسته‌بندی | نکسورا', categories: allCats });
});

function wouldCreateCategoryCycle(categoryId, candidateParentId) {
    let curr = candidateParentId;
    const seen = new Set([categoryId]);
    while (curr) {
        if (seen.has(curr)) return true;
        seen.add(curr);
        curr = categories.get(curr)?.parent_id ?? null;
    }
    return false;
}

app.post('/admin/categories', requireAdmin, uploadCategoryImage, (req, res) => {
    const imgCheck = validateUploadedImageFile(req, 'categories');
    if (!imgCheck.ok) {
        return req.flashRedirect('/admin/categories/create', { errors: [imgCheck.error], old: req.body });
    }

    const body = req.body || {};
    const name = cleanStr(body.name, 255);
    const slug = cleanStr(body.slug, 128);
    const parentId = body.parent_id ? Number(body.parent_id) : null;
    const status = ['active', 'inactive', 'draft'].includes(body.status) ? body.status : 'active';
    const sortOrder = Math.max(0, Number(body.sort_order || 0));

    const errors = [];
    if (!name) errors.push('نام دسته‌بندی الزامی است.');
    if (!slug || !isValidSlug(slug)) errors.push('شناسه URL نامعتبر است.');
    if ([...categories.values()].some((c) => c.slug === slug)) errors.push('شناسه URL تکراری است.');
    if (parentId && !categories.has(parentId)) errors.push('دسته والد نامعتبر است.');

    if (errors.length) {
        return req.flashRedirect('/admin/categories/create', { errors, old: body });
    }

    const id = nextId('category');
    categories.set(id, {
        id,
        name,
        name_en: cleanStr(body.name_en, 255) || name,
        slug,
        description: cleanStr(body.description, 2000) || null,
        parent_id: parentId,
        image_path: parentId ? null : imgCheck.relativePath,
        status,
        sort_order: sortOrder,
    });

    return req.flashRedirect('/admin/categories', { status: 'دسته‌بندی ایجاد شد.' });
});

app.get('/admin/categories/:id/edit', requireAdmin, (req, res) => {
    const category = categories.get(Number(req.params.id));
    if (!category) return res.status(404).render('errors/404', { message: 'دسته‌بندی پیدا نشد.' });
    const otherCats = [...categories.values()]
        .filter((c) => c.id !== category.id)
        .sort((a, b) => a.name.localeCompare(b.name));
    res.render('admin/categories/form', {
        pageTitle: `ویرایش ${category.name} | نکسورا`,
        category,
        categories: otherCats,
    });
});

app.put('/admin/categories/:id', requireAdmin, uploadCategoryImage, (req, res) => {
    const category = categories.get(Number(req.params.id));
    if (!category) return res.status(404).render('errors/404', { message: 'دسته‌بندی پیدا نشد.' });

    const imgCheck = validateUploadedImageFile(req, 'categories');
    if (!imgCheck.ok) {
        return req.flashRedirect(`/admin/categories/${category.id}/edit`, { errors: [imgCheck.error], old: req.body });
    }

    const body = req.body || {};
    const name = cleanStr(body.name, 255);
    const slug = cleanStr(body.slug, 128);
    const parentId = body.parent_id ? Number(body.parent_id) : null;
    const status = ['active', 'inactive', 'draft'].includes(body.status) ? body.status : category.status;
    const sortOrder = Math.max(0, Number(body.sort_order || 0));

    const errors = [];
    if (!name) errors.push('نام دسته‌بندی الزامی است.');
    if (!slug || !isValidSlug(slug)) errors.push('شناسه URL نامعتبر است.');
    if ([...categories.values()].some((c) => c.slug === slug && c.id !== category.id)) {
        errors.push('شناسه URL تکراری است.');
    }
    if (parentId && (!categories.has(parentId) || wouldCreateCategoryCycle(category.id, parentId))) {
        errors.push('انتخاب این دسته والد باعث ایجاد حلقه می‌شود.');
    }

    if (errors.length) {
        return req.flashRedirect(`/admin/categories/${category.id}/edit`, { errors, old: body });
    }

    category.name = name;
    category.name_en = cleanStr(body.name_en, 255) || category.name_en;
    category.slug = slug;
    category.parent_id = parentId;
    category.description = cleanStr(body.description, 2000) || null;
    category.status = status;
    category.sort_order = sortOrder;

    if (body.remove_image || parentId) {
        category.image_path = null;
    } else if (imgCheck.relativePath) {
        category.image_path = imgCheck.relativePath;
    }

    return req.flashRedirect('/admin/categories', { status: 'دسته‌بندی به‌روزرسانی شد.' });
});

app.delete('/admin/categories/:id', requireAdmin, (req, res) => {
    const id = Number(req.params.id);
    if (!categories.has(id)) return res.status(404).render('errors/404', { message: 'دسته‌بندی پیدا نشد.' });
    const hasProducts = [...products.values()].some((p) => p.category_id === id);
    const hasChildren = [...categories.values()].some((c) => c.parent_id === id);
    if (hasProducts || hasChildren) {
        return req.flashRedirect('/admin/categories', {
            errors: ['دسته‌ای که دارای محصول یا زیردسته است قابل حذف نیست.'],
        });
    }
    categories.delete(id);
    return req.flashRedirect('/admin/categories', { status: 'دسته‌بندی حذف شد.' });
});

// Admin Suppliers
app.get('/admin/suppliers', requireAdmin, (_req, res) => {
    const list = [...suppliers.values()]
        .sort((a, b) => a.priority - b.priority)
        .map((s) => ({
            ...s,
            offers_count: [...supplierOffers.values()].filter((o) => o.supplier_id === s.id).length,
            transactions_count: [...supplierTransactions.values()].filter((t) => t.supplier_id === s.id).length,
            has_credentials: Boolean(s.encrypted_credentials),
        }));
    res.render('admin/suppliers/index', { pageTitle: 'تأمین‌کنندگان | نکسورا', suppliers: list });
});

app.get('/admin/suppliers/create', requireAdmin, (_req, res) => {
    res.render('admin/suppliers/form', { pageTitle: 'افزودن تأمین‌کننده | نکسورا' });
});

app.post('/admin/suppliers', requireAdmin, (req, res) => {
    const body = req.body || {};
    const code = cleanStr(body.code, 32).toUpperCase();
    const name = cleanStr(body.name, 255);
    const errors = [];
    if (!['TUNVN', 'BIRGEN'].includes(code)) errors.push('شناسه تأمین‌کننده باید TUNVN یا BIRGEN باشد.');
    if ([...suppliers.values()].some((s) => s.code === code)) errors.push('این تأمین‌کننده قبلاً ثبت شده است.');
    if (!name) errors.push('نام تأمین‌کننده الزامی است.');

    if (errors.length) {
        return req.flashRedirect('/admin/suppliers/create', { errors, old: body });
    }

    const id = nextId('supplier');
    const apiKey = cleanStr(body.api_key, 255);
    suppliers.set(id, {
        id,
        name,
        code,
        description: cleanStr(body.description, 1000) || null,
        integration_type: body.integration_type === 'api' ? 'api' : 'manual',
        status: ['active', 'inactive', 'draft'].includes(body.status) ? body.status : 'inactive',
        priority: Math.max(0, Number(body.priority ?? 100)),
        reliability_score: Math.min(100, Math.max(1, Number(body.reliability_score ?? 95))),
        contact_information: { contact: cleanStr(body.contact_information?.contact, 255) },
        encrypted_credentials: apiKey ? encryptSecret({ apiKey }) : null,
        configuration: { sandbox_mode: body.integration_type !== 'api' },
    });

    return req.flashRedirect('/admin/suppliers', { status: 'تأمین‌کننده ثبت شد.' });
});

app.get('/admin/suppliers/:id/edit', requireAdmin, (req, res) => {
    const supplier = suppliers.get(Number(req.params.id));
    if (!supplier) return res.status(404).render('errors/404', { message: 'تأمین‌کننده پیدا نشد.' });
    res.render('admin/suppliers/form', { pageTitle: `ویرایش ${supplier.name} | نکسورا`, supplier });
});

app.put('/admin/suppliers/:id', requireAdmin, (req, res) => {
    const supplier = suppliers.get(Number(req.params.id));
    if (!supplier) return res.status(404).render('errors/404', { message: 'تأمین‌کننده پیدا نشد.' });

    const body = req.body || {};
    const name = cleanStr(body.name, 255);
    if (!name) {
        return req.flashRedirect(`/admin/suppliers/${supplier.id}/edit`, {
            errors: ['نام تأمین‌کننده الزامی است.'],
            old: body,
        });
    }

    supplier.name = name;
    supplier.description = cleanStr(body.description, 1000) || null;
    supplier.integration_type = body.integration_type === 'api' ? 'api' : 'manual';
    supplier.status = ['active', 'inactive', 'draft'].includes(body.status) ? body.status : supplier.status;
    supplier.priority = Math.max(0, Number(body.priority ?? supplier.priority));
    supplier.reliability_score = Math.min(100, Math.max(1, Number(body.reliability_score ?? supplier.reliability_score ?? 95)));
    supplier.contact_information = { contact: cleanStr(body.contact_information?.contact, 255) };
    const apiKey = cleanStr(body.api_key, 255);
    if (apiKey) {
        supplier.encrypted_credentials = encryptSecret({ apiKey });
    }

    return req.flashRedirect('/admin/suppliers', { status: 'تأمین‌کننده به‌روزرسانی شد.' });
});

app.delete('/admin/suppliers/:id', requireAdmin, (req, res) => {
    const supplier = suppliers.get(Number(req.params.id));
    if (!supplier) return res.status(404).render('errors/404', { message: 'تأمین‌کننده پیدا نشد.' });
    supplier.status = 'inactive';
    return req.flashRedirect('/admin/suppliers', { status: 'تأمین‌کننده غیرفعال شد و سوابق آن حفظ شد.' });
});

// Admin Supplier Offers
function hydrateOffer(offer) {
    const supplier = suppliers.get(offer.supplier_id) || { name: '—', code: '—' };
    const variant = productVariants.get(offer.product_variant_id) || null;
    const product = variant ? products.get(variant.product_id) || null : null;
    return {
        ...offer,
        supplier,
        variant: variant ? { ...variant, product: product && !product.deleted_at ? product : null } : null,
    };
}

function offerFormData() {
    return {
        suppliers: [...suppliers.values()].sort((a, b) => a.name.localeCompare(b.name)),
        variants: [...productVariants.values()]
            .sort((a, b) => a.sku.localeCompare(b.sku))
            .map((v) => ({ ...v, product: products.get(v.product_id) || null })),
    };
}

app.get('/admin/supplier-offers', requireAdmin, (_req, res) => {
    const list = [...supplierOffers.values()].sort((a, b) => b.id - a.id).map(hydrateOffer);
    res.render('admin/offers/index', { pageTitle: 'پیشنهادهای تأمین‌کنندگان | نکسورا', offers: list });
});

app.get('/admin/supplier-offers/create', requireAdmin, (_req, res) => {
    res.render('admin/offers/form', { pageTitle: 'ثبت پیشنهاد تأمین‌کننده | نکسورا', ...offerFormData() });
});

app.post('/admin/supplier-offers', requireAdmin, (req, res) => {
    const body = req.body || {};
    const supplierId = Number(body.supplier_id);
    const variantId = Number(body.product_variant_id);
    const currency = cleanStr(body.currency || 'USD', 3).toUpperCase();

    const errors = [];
    if (!suppliers.has(supplierId)) errors.push('تأمین‌کننده معتبر نیست.');
    if (!productVariants.has(variantId)) errors.push('گونه محصول معتبر نیست.');
    if (!/^[A-Z]{3}$/.test(currency)) errors.push('کد ارز باید ۳ حرفی باشد.');
    if ([...supplierOffers.values()].some((o) => o.supplier_id === supplierId && o.product_variant_id === variantId)) {
        errors.push('برای این تأمین‌کننده و گونه قبلاً پیشنهاد ثبت شده است.');
    }

    if (errors.length) {
        return req.flashRedirect('/admin/supplier-offers/create', { errors, old: body });
    }

    const id = nextId('offer');
    const inventoryType = ['locally_owned', 'supplier_managed', 'unlimited'].includes(body.inventory_type)
        ? body.inventory_type
        : 'supplier_managed';
    supplierOffers.set(id, {
        id,
        supplier_id: supplierId,
        product_variant_id: variantId,
        external_product_id: cleanStr(body.external_product_id, 128) || null,
        wholesale_cost: Number(body.wholesale_cost || 0).toFixed(4),
        currency,
        inventory_type: inventoryType,
        stock_quantity: 0,
        available_quantity: 0,
        reserved_quantity: 0,
        sold_quantity: 0,
        stock_status: inventoryType === 'unlimited' ? 'in_stock' : 'out_of_stock',
        fulfillment_type: body.fulfillment_type === 'automatic' ? 'automatic' : 'manual',
        priority: Math.max(0, Number(body.priority ?? 100)),
        status: ['active', 'inactive', 'draft'].includes(body.status) ? body.status : 'inactive',
    });

    return req.flashRedirect('/admin/supplier-offers', { status: 'پیشنهاد تأمین‌کننده ثبت شد.' });
});

app.get('/admin/supplier-offers/:id/edit', requireAdmin, (req, res) => {
    const offer = supplierOffers.get(Number(req.params.id));
    if (!offer) return res.status(404).render('errors/404', { message: 'پیشنهاد پیدا نشد.' });
    res.render('admin/offers/form', { pageTitle: 'ویرایش پیشنهاد تأمین‌کننده | نکسورا', ...offerFormData(), offer });
});

app.put('/admin/supplier-offers/:id', requireAdmin, (req, res) => {
    const offer = supplierOffers.get(Number(req.params.id));
    if (!offer) return res.status(404).render('errors/404', { message: 'پیشنهاد پیدا نشد.' });

    const body = req.body || {};
    const supplierId = Number(body.supplier_id);
    const variantId = Number(body.product_variant_id);
    const currency = cleanStr(body.currency || offer.currency, 3).toUpperCase();

    const errors = [];
    if (!suppliers.has(supplierId)) errors.push('تأمین‌کننده معتبر نیست.');
    if (!productVariants.has(variantId)) errors.push('گونه محصول معتبر نیست.');
    if (!/^[A-Z]{3}$/.test(currency)) errors.push('کد ارز باید ۳ حرفی باشد.');
    if ([...supplierOffers.values()].some((o) => o.id !== offer.id && o.supplier_id === supplierId && o.product_variant_id === variantId)) {
        errors.push('برای این تأمین‌کننده و گونه قبلاً پیشنهاد ثبت شده است.');
    }

    if (errors.length) {
        return req.flashRedirect(`/admin/supplier-offers/${offer.id}/edit`, { errors, old: body });
    }

    offer.supplier_id = supplierId;
    offer.product_variant_id = variantId;
    offer.external_product_id = cleanStr(body.external_product_id, 128) || null;
    offer.wholesale_cost = Number(body.wholesale_cost || 0).toFixed(4);
    offer.currency = currency;
    offer.inventory_type = ['locally_owned', 'supplier_managed', 'unlimited'].includes(body.inventory_type)
        ? body.inventory_type
        : offer.inventory_type;
    offer.fulfillment_type = body.fulfillment_type === 'automatic' ? 'automatic' : 'manual';
    offer.priority = Math.max(0, Number(body.priority ?? offer.priority));
    offer.status = ['active', 'inactive', 'draft'].includes(body.status) ? body.status : offer.status;

    return req.flashRedirect('/admin/supplier-offers', { status: 'پیشنهاد به‌روزرسانی شد.' });
});

app.delete('/admin/supplier-offers/:id', requireAdmin, (req, res) => {
    const offer = supplierOffers.get(Number(req.params.id));
    if (!offer) return res.status(404).render('errors/404', { message: 'پیشنهاد پیدا نشد.' });
    offer.status = 'inactive';
    return req.flashRedirect('/admin/supplier-offers', { status: 'پیشنهاد غیرفعال شد؛ سابقهٔ موجودی حفظ شد.' });
});

// Admin Inventory & Ledger
app.get('/admin/inventory', requireAdmin, (_req, res) => {
    const list = [...supplierOffers.values()].sort((a, b) => a.supplier_id - b.supplier_id).map(hydrateOffer);
    const movements = [...inventoryMovements.values()]
        .sort((a, b) => b.id - a.id)
        .slice(0, 30)
        .map((m) => ({ ...m, offer: hydrateOffer(supplierOffers.get(m.supplier_offer_id) || { id: m.supplier_offer_id }) }));
    res.render('admin/inventory/index', { pageTitle: 'مدیریت موجودی | نکسورا', offers: list, movements });
});

app.post('/admin/inventory/:id/adjust', requireAdmin, (req, res) => {
    const offer = supplierOffers.get(Number(req.params.id));
    if (!offer) return res.status(404).render('errors/404', { message: 'پیشنهاد پیدا نشد.' });

    const adjustment = Number(req.body.adjustment);
    const reason = cleanStr(req.body.reason, 500);

    if (offer.inventory_type !== 'locally_owned') {
        return req.flashRedirect('/admin/inventory', {
            errors: ['فقط موجودی متعلق به فروشگاه قابل تغییر است؛ موجودی تأمین‌کننده صرفاً گزارش‌شده است.'],
        });
    }

    if (!Number.isInteger(adjustment) || adjustment === 0 || adjustment < -1000000 || adjustment > 1000000 || !reason) {
        return req.flashRedirect('/admin/inventory', {
            errors: ['مقدار تغییر (غیر صفر) و دلیل تغییر الزامی است.'],
        });
    }

    const nextAvailable = offer.available_quantity + adjustment;
    if (nextAvailable < 0) {
        return req.flashRedirect('/admin/inventory', {
            errors: ['موجودی قابل دسترس نمی‌تواند منفی شود.'],
        });
    }

    offer.available_quantity = nextAvailable;
    offer.stock_quantity = nextAvailable + offer.reserved_quantity;
    offer.stock_status = nextAvailable > 0 ? 'in_stock' : 'out_of_stock';

    const mid = nextId('movement');
    inventoryMovements.set(mid, {
        id: mid,
        supplier_offer_id: offer.id,
        type: 'manual_adjustment',
        quantity: adjustment,
        available_after: offer.available_quantity,
        reserved_after: offer.reserved_quantity,
        sold_after: offer.sold_quantity,
        reason,
        created_by: req.user.id,
        created_at: new Date().toISOString(),
    });

    return req.flashRedirect('/admin/inventory', { status: 'تغییر موجودی با موفقیت ثبت شد.' });
});

// Admin Orders, Payments & Fulfillments
app.get('/admin/orders', requireAdmin, (req, res) => {
    const statusFilter = cleanStr(req.query.status, 32);
    let list = [...orders.values()]
        .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
        .map((o) => hydrateOrderDetails(o, { includeWholesaleCost: true }));
    if (statusFilter) {
        list = list.filter((o) => o.status === statusFilter);
    }
    res.render('admin/orders/index', { pageTitle: 'مدیریت سفارش‌ها | نکسورا', orders: list, statusFilter });
});

app.get('/admin/orders/:id', requireAdmin, (req, res) => {
    const order = orders.get(Number(req.params.id));
    if (!order) return res.status(404).render('errors/404', { message: 'سفارش یافت نشد.' });
    const hydrated = hydrateOrderDetails(order, {
        includeWholesaleCost: true,
        includeDecryptedFulfillment: true,
    });
    res.render('admin/orders/detail', { pageTitle: `سفارش ${order.order_number} | مدیریت نکسورا`, order: hydrated });
});

app.post('/admin/orders/:id/status', requireAdmin, (req, res) => {
    const order = orders.get(Number(req.params.id));
    if (!order) return res.status(404).render('errors/404', { message: 'سفارش یافت نشد.' });
    const nextStatus = cleanStr(req.body.status, 32);

    if (nextStatus === 'cancelled') {
        const result = cancelOrderAndReleaseStock(order.id, req.user.id);
        if (!result.ok) return req.flashRedirect(`/admin/orders/${order.id}`, { errors: [result.error] });
        return req.flashRedirect(`/admin/orders/${order.id}`, { status: 'سفارش لغو شد و موجودی رزرو آزاد گردید.' });
    }

    if (['pending_payment', 'paid', 'processing', 'fulfilled', 'refunded'].includes(nextStatus)) {
        order.status = nextStatus;
        if (nextStatus === 'refunded') order.payment_status = 'refunded';
        order.updated_at = new Date().toISOString();
    }
    return req.flashRedirect(`/admin/orders/${order.id}`, { status: 'وضعیت سفارش به‌روزرسانی شد.' });
});

app.post('/admin/fulfillments/:id/deliver', requireAdmin, (req, res) => {
    const f = fulfillments.get(Number(req.params.id));
    if (!f) return res.status(404).render('errors/404', { message: 'رکورد تحویل یافت نشد.' });

    const licenseKey = cleanStr(req.body.license_key, 500);
    const accountEmail = cleanStr(req.body.account_email, 255);
    const configText = cleanStr(req.body.config_text, 4000);
    const instructions = cleanStr(req.body.instructions, 1000);

    f.encrypted_payload = encryptSecret({
        type: configText ? 'config_file' : accountEmail ? 'account_credentials' : 'license_key',
        license_key: licenseKey || null,
        account_email: accountEmail || null,
        config_text: configText || null,
        instructions: instructions || 'سفارش شما با موفقیت فعال و تحویل شد.',
    });
    f.status = 'fulfilled';
    f.fulfilled_at = new Date().toISOString();
    f.updated_at = f.fulfilled_at;
    f.notes = cleanStr(req.body.notes, 500) || 'تحویل توسط مدیر انجام شد.';

    const order = orders.get(f.order_id);
    if (order) {
        const orderFulfillments = [...fulfillments.values()].filter((fl) => fl.order_id === order.id);
        if (orderFulfillments.every((fl) => fl.status === 'fulfilled')) {
            order.status = 'fulfilled';
            order.updated_at = new Date().toISOString();
        }
    }

    return req.flashRedirect(`/admin/orders/${f.order_id}`, { status: 'اطلاعات تحویل دیجیتال به‌صورت رمزنگاری‌شده ثبت و ارسال شد.' });
});

app.get('/admin/payments', requireAdmin, (_req, res) => {
    const list = [...payments.values()]
        .sort((a, b) => b.id - a.id)
        .map((p) => ({ ...p, order: orders.get(p.order_id) || null }));
    res.render('admin/payments/index', { pageTitle: 'گزارش پرداخت‌ها | نکسورا', payments: list });
});

app.post('/admin/payments/:id/refund', requireAdmin, (req, res) => {
    const p = payments.get(Number(req.params.id));
    if (!p) return res.status(404).render('errors/404', { message: 'تراکنش یافت نشد.' });
    p.status = 'refunded';
    const order = orders.get(p.order_id);
    if (order) {
        order.payment_status = 'refunded';
        order.status = 'refunded';
        order.updated_at = new Date().toISOString();
    }
    return req.flashRedirect('/admin/payments', { status: 'وضعیت تراکنش به بازپرداخت‌شده تغییر یافت.' });
});

// Admin Coupons
app.get('/admin/coupons', requireAdmin, (_req, res) => {
    res.render('admin/coupons/index', {
        pageTitle: 'کدهای تخفیف | نکسورا',
        coupons: [...coupons.values()].sort((a, b) => b.id - a.id),
    });
});

app.post('/admin/coupons', requireAdmin, (req, res) => {
    const code = cleanStr(req.body.code, 64).toUpperCase();
    const type = req.body.type === 'fixed' ? 'fixed' : 'percent';
    const value = Number(req.body.value || 0);
    const minOrder = Math.max(0, Number(req.body.min_order_toman || 0));
    const maxUses = Math.max(1, Number(req.body.max_uses || 100));

    if (!code || value <= 0) {
        return req.flashRedirect('/admin/coupons', { errors: ['کد تخفیف و مقدار معتبر الزامی است.'] });
    }
    if ([...coupons.values()].some((c) => c.code === code)) {
        return req.flashRedirect('/admin/coupons', { errors: ['این کد تخفیف قبلاً ثبت شده است.'] });
    }

    const id = nextId('coupon');
    coupons.set(id, {
        id,
        code,
        type,
        value,
        min_order_toman: minOrder,
        max_discount_toman: type === 'percent' ? 500000 : value,
        max_uses: maxUses,
        used_count: 0,
        expires_at: '2027-03-20T23:59:59.000Z',
        status: 'active',
        description: cleanStr(req.body.description, 255) || `کد تخفیف ${code}`,
    });
    return req.flashRedirect('/admin/coupons', { status: `کد تخفیف ${code} ایجاد شد.` });
});

app.post('/admin/coupons/:id/toggle', requireAdmin, (req, res) => {
    const coupon = coupons.get(Number(req.params.id));
    if (!coupon) return res.status(404).render('errors/404', { message: 'کد تخفیف یافت نشد.' });
    coupon.status = coupon.status === 'active' ? 'inactive' : 'active';
    return req.flashRedirect('/admin/coupons', { status: 'وضعیت کد تخفیف تغییر یافت.' });
});

// Admin Customers, Reports & Settings
app.get('/admin/customers', requireAdmin, (_req, res) => {
    const list = [...users.values()].map((u) => {
        const uOrders = [...orders.values()].filter((o) => o.user_id === u.id);
        return {
            ...u,
            orders_count: uOrders.length,
            total_spent: uOrders.filter((o) => o.payment_status === 'paid').reduce((a, o) => a + Number(o.total_toman), 0),
        };
    });
    res.render('admin/customers/index', { pageTitle: 'مشتریان و کاربران | نکسورا', customers: list });
});

app.get('/admin/reports', requireAdmin, (_req, res) => {
    const metrics = getAdminMetrics();
    const supplierSummary = [...suppliers.values()].map((s) => {
        const items = [...orderItems.values()].filter((oi) => oi.supplier_id === s.id);
        return {
            ...s,
            items_sold: items.reduce((a, i) => a + i.quantity, 0),
            gross_revenue_toman: items.reduce((a, i) => a + Number(i.line_total_toman), 0),
        };
    });
    res.render('admin/reports/index', {
        pageTitle: 'گزارش‌های فروش و مالی | نکسورا',
        metrics,
        supplierSummary,
        newsletterCount: newsletterSubscribers.size,
    });
});

app.get('/admin/settings', requireAdmin, (_req, res) => {
    res.render('admin/settings/index', {
        pageTitle: 'تنظیمات فروشگاه | نکسورا',
        settings: storeSettings,
        postgresStatus: getPostgresStatus(),
    });
});

app.post('/admin/settings', requireAdmin, (req, res) => {
    storeSettings.store_name = cleanStr(req.body.store_name, 120) || storeSettings.store_name;
    storeSettings.store_name_en = cleanStr(req.body.store_name_en, 120) || storeSettings.store_name_en;
    storeSettings.support_email = cleanStr(req.body.support_email, 255) || storeSettings.support_email;
    storeSettings.support_phone = cleanStr(req.body.support_phone, 64) || storeSettings.support_phone;
    storeSettings.support_telegram = cleanStr(req.body.support_telegram, 64) || storeSettings.support_telegram;
    storeSettings.prefer_supplier_reliability = Boolean(req.body.prefer_supplier_reliability);
    storeSettings.payment_test_mode = Boolean(req.body.payment_test_mode);
    return req.flashRedirect('/admin/settings', { status: 'تنظیمات فروشگاه با موفقیت ذخیره شد.' });
});

app.get('/forgot-password', (_req, res) => {
    res.render('auth/forgot-password', { pageTitle: 'بازیابی رمز عبور | نکسورا' });
});

// Fallback 404
app.use((_req, res) => {
    res.status(404).render('errors/404', { message: 'صفحه مورد نظر در نکسورا یافت نشد.' });
});

app.listen(PORT, '0.0.0.0', () => {
    console.log(`NEXORA server running at http://0.0.0.0:${PORT}`);
});
