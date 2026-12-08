export const TRANSLATIONS = {
    fa: {
        dir: 'rtl',
        lang: 'fa',
        brand: 'نکسورا',
        brandSub: 'NEXORA DIGITAL',
        navHome: 'خانه',
        navCatalog: 'فروشگاه',
        navCategories: 'دسته‌بندی‌ها',
        navOrders: 'پیگیری سفارش',
        navFaq: 'پرسش‌های متداول',
        navAdmin: 'پنل مدیریت',
        navAccount: 'حساب کاربری',
        login: 'ورود',
        register: 'ثبت‌نام',
        logout: 'خروج',
        cart: 'سبد خرید',
        toman: 'تومان',
        inStock: 'موجود',
        outOfStock: 'ناموجود',
        instantDelivery: 'تحویل خودکار آنی',
        manualDelivery: 'تحویل توسط تیم عملیات',
        addToCart: 'افزودن به سبد خرید',
        viewDetails: 'مشاهده جزئیات',
        searchPlaceholder: 'جستجوی اشتراک، ابزار AI، گیفت‌کارت...',
        currencyLabel: 'تومان (IRT)',
        langSwitchLabel: 'EN',
        langSwitchTarget: 'en',
    },
    en: {
        dir: 'ltr',
        lang: 'en',
        brand: 'NEXORA',
        brandSub: 'DIGITAL COMMERCE',
        navHome: 'Home',
        navCatalog: 'Catalog',
        navCategories: 'Categories',
        navOrders: 'Track Order',
        navFaq: 'FAQ',
        navAdmin: 'Admin',
        navAccount: 'Account',
        login: 'Sign In',
        register: 'Register',
        logout: 'Sign Out',
        cart: 'Cart',
        toman: 'IRT',
        inStock: 'In Stock',
        outOfStock: 'Out of Stock',
        instantDelivery: 'Instant Delivery',
        manualDelivery: 'Operator Delivery',
        addToCart: 'Add to Cart',
        viewDetails: 'View Details',
        searchPlaceholder: 'Search AI tools, subscriptions, gift cards...',
        currencyLabel: 'Iranian Toman (IRT)',
        langSwitchLabel: 'فا',
        langSwitchTarget: 'fa',
    },
};

export function getDictionary(lang = 'fa') {
    return TRANSLATIONS[lang === 'en' ? 'en' : 'fa'];
}

export function pickLocalized(item, field, lang = 'fa') {
    if (!item) return '';
    if (lang === 'en' && item[`${field}_en`]) return item[`${field}_en`];
    return item[field] || '';
}
