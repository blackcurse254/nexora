<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <meta name="description" content="NEXORA؛ تجربه‌ای مدرن برای کشف اشتراک‌ها، ابزارهای هوش مصنوعی و محصولات دیجیتال.">
    <meta name="theme-color" content="#080910">
    <title>NEXORA — فروشگاه محصولات دیجیتال</title>
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link href="https://fonts.googleapis.com/css2?family=Vazirmatn:wght@400;500;600;700;800;900&display=swap" rel="stylesheet">
    @vite(['resources/css/store.css', 'resources/js/app.js'])
</head>
<body>
    <a class="skip-link" href="#main-content">رفتن به محتوای اصلی</a>

    <header class="site-header">
        <div class="container header-inner">
            <a class="brand" href="{{ route('home') }}" aria-label="NEXORA، صفحه اصلی">
                <span class="brand-mark" aria-hidden="true">N</span>
                <span class="brand-word">NEXORA<span class="brand-dot">.</span></span>
            </a>

            <nav class="desktop-nav" aria-label="ناوبری اصلی">
                <a href="{{ route('home') }}">خانه</a>
                <a href="#categories">دسته‌بندی‌ها</a>
                <a href="#products">محصولات</a>
                <a href="#benefits">مزایای ما</a>
            </nav>

            <div class="header-actions">
                <button class="icon-button search-toggle" type="button" aria-label="باز کردن جست‌وجو" aria-expanded="false" aria-controls="search-panel">
                    <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"></circle><path d="m16 16 4.3 4.3"></path></svg>
                </button>
                <a class="icon-button cart-link" href="#products" aria-label="مشاهده محصولات؛ سبد خرید هنوز فعال نیست">
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 4h2l2.2 11.1a2 2 0 0 0 2 1.6h8.5a2 2 0 0 0 1.9-1.4L21 9H6"></path><circle cx="10" cy="20" r="1"></circle><circle cx="18" cy="20" r="1"></circle></svg>
                    <span class="cart-count" aria-hidden="true">۰</span>
                </a>
                @auth
                    <a class="button button-quiet account-link" href="{{ route('dashboard') }}">حساب کاربری</a>
                    <form class="logout-form" method="POST" action="{{ route('logout') }}">
                        @csrf
                        <button class="button button-quiet account-link" type="submit">خروج</button>
                    </form>
                @else
                    <a class="button button-quiet account-link" href="{{ route('login') }}">ورود</a>
                    <a class="button button-primary account-link" href="{{ route('register') }}">ثبت‌نام</a>
                @endauth
                <button class="icon-button menu-toggle" type="button" aria-label="باز کردن منو" aria-expanded="false" aria-controls="mobile-menu">
                    <svg class="menu-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"></path></svg>
                    <svg class="close-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"></path></svg>
                </button>
            </div>
        </div>

        <div class="search-panel" id="search-panel" hidden>
            <div class="container">
                <label for="store-search">جست‌وجو در محصولات نمایشی</label>
                <div class="search-field">
                    <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"></circle><path d="m16 16 4.3 4.3"></path></svg>
                    <input id="store-search" type="search" placeholder="مثلاً هوش مصنوعی یا VPN" autocomplete="off">
                    <button class="search-close" type="button" aria-label="بستن جست‌وجو">بستن</button>
                </div>
                <p class="search-feedback" aria-live="polite"></p>
            </div>
        </div>

        <nav class="mobile-menu" id="mobile-menu" aria-label="ناوبری موبایل" hidden>
            <a href="{{ route('home') }}">خانه</a>
            <a href="#categories">دسته‌بندی‌ها</a>
            <a href="#products">محصولات</a>
            <a href="#offers">پیشنهادهای ویژه</a>
            <a href="#benefits">مزایای ما</a>
            @guest
                <div class="mobile-account-actions">
                    <a class="button button-quiet" href="{{ route('login') }}">ورود</a>
                    <a class="button button-primary" href="{{ route('register') }}">ثبت‌نام</a>
                </div>
            @else
                <div class="mobile-account-actions">
                    <a class="button button-quiet" href="{{ route('dashboard') }}">حساب کاربری</a>
                    <form method="POST" action="{{ route('logout') }}">
                        @csrf
                        <button class="button button-quiet" type="submit">خروج</button>
                    </form>
                </div>
            @endguest
        </nav>
    </header>

    <main id="main-content">
        <section class="hero">
            <div class="hero-grid-pattern" aria-hidden="true"></div>
            <div class="container hero-layout">
                <div class="hero-copy">
                    <span class="eyebrow"><span class="eyebrow-spark" aria-hidden="true">✦</span> تجربه‌ای تازه از دنیای دیجیتال</span>
                    <h1>دنیای دیجیتال تو،<br><span>یک قدم جلوتر</span></h1>
                    <p class="hero-description">دسترسی به اشتراک‌های حرفه‌ای، ابزارهای هوش مصنوعی، خدمات گیمینگ و محصولات دیجیتال در یک پلتفرم مدرن.</p>
                    <div class="hero-actions">
                        <a class="button button-primary button-large" href="#categories">مشاهده فروشگاه <span aria-hidden="true">←</span></a>
                        <a class="button button-outline button-large" href="#products">محصولات منتخب</a>
                    </div>
                    <div class="hero-note">
                        <span class="status-pulse" aria-hidden="true"></span>
                        <span>فروشگاه در حال آماده‌سازی است</span>
                    </div>
                </div>

                <div class="hero-art" aria-hidden="true">
                    <div class="art-glow"></div>
                    <div class="orbit orbit-one"></div>
                    <div class="orbit orbit-two"></div>
                    <div class="orbit orbit-three"></div>
                    <div class="orbit-node node-one"></div>
                    <div class="orbit-node node-two"></div>
                    <div class="hero-core">
                        <div class="core-inner">
                            <span class="core-glyph">N</span>
                            <span class="core-caption">NEXT / NOW</span>
                        </div>
                    </div>
                    <div class="float-chip chip-ai"><span class="chip-icon">✳</span><span>هوش مصنوعی</span></div>
                    <div class="float-chip chip-cloud"><span class="chip-icon">◈</span><span>اشتراک‌های ویژه</span></div>
                    <div class="float-chip chip-secure"><span class="chip-icon">⌁</span><span>دنیای متصل</span></div>
                    <div class="art-coordinate">36° 17' N&nbsp; / &nbsp;59° 36' E</div>
                </div>
            </div>
            <div class="hero-bottom-line" aria-hidden="true"><span></span></div>
        </section>

        <section class="section categories-section" id="categories">
            <div class="container">
                <div class="section-heading">
                    <div class="heading-copy">
                        <span class="section-kicker">EXPLORE THE ECOSYSTEM</span>
                        <h2>از کجا شروع کنیم؟</h2>
                        <p>دنیای دیجیتال، دسته‌بندی‌شده برای تو</p>
                    </div>
                    <span class="section-index" aria-hidden="true">۰۱ <i>/</i> ۰۶</span>
                </div>

                <div class="category-grid">
                    <a class="category-card" href="#products" data-filter="ai">
                        <span class="category-icon icon-violet" aria-hidden="true"><svg viewBox="0 0 32 32"><path d="M16 5v4m0 14v4M5 16h4m14 0h4M8.2 8.2l2.9 2.9m9.8 9.8 2.9 2.9m0-15.6-2.9 2.9m-9.8 9.8-2.9 2.9"></path><circle cx="16" cy="16" r="6"></circle><circle cx="16" cy="16" r="2"></circle></svg></span>
                        <span class="category-title">هوش مصنوعی</span><span class="category-subtitle">AI &amp; Intelligence</span>
                        <span class="category-arrow" aria-hidden="true">↙</span>
                    </a>
                    <a class="category-card" href="#products" data-filter="subscription">
                        <span class="category-icon icon-blue" aria-hidden="true"><svg viewBox="0 0 32 32"><path d="m16 4 3.7 7.5 8.3 1.2-6 5.8 1.4 8.2-7.4-3.9-7.4 3.9 1.4-8.2-6-5.8 8.3-1.2L16 4Z"></path></svg></span>
                        <span class="category-title">اشتراک‌های ویژه</span><span class="category-subtitle">Premium Subscriptions</span>
                        <span class="category-arrow" aria-hidden="true">↙</span>
                    </a>
                    <a class="category-card" href="#products" data-filter="vpn">
                        <span class="category-icon icon-cyan" aria-hidden="true"><svg viewBox="0 0 32 32"><path d="M16 4 26 8v7c0 6.1-4.1 10.2-10 13-5.9-2.8-10-6.9-10-13V8l10-4Z"></path><path d="M12.5 16.2 15 18.7l5-5"></path></svg></span>
                        <span class="category-title">خدمات VPN</span><span class="category-subtitle">VPN Services</span>
                        <span class="category-arrow" aria-hidden="true">↙</span>
                    </a>
                    <a class="category-card" href="#products" data-filter="gaming">
                        <span class="category-icon icon-pink" aria-hidden="true"><svg viewBox="0 0 32 32"><path d="M9 10h14a5 5 0 0 1 4.8 6.4l-1.5 5.2a3 3 0 0 1-4.8 1.4L18 20h-4l-3.5 3a3 3 0 0 1-4.8-1.4l-1.5-5.2A5 5 0 0 1 9 10Z"></path><path d="M10 14v5m-2.5-2.5h5m8-1h.1m3 3h.1"></path></svg></span>
                        <span class="category-title">گیمینگ و آیتم‌ها</span><span class="category-subtitle">Gaming &amp; Game Items</span>
                        <span class="category-arrow" aria-hidden="true">↙</span>
                    </a>
                    <a class="category-card" href="#products" data-filter="gift">
                        <span class="category-icon icon-gold" aria-hidden="true"><svg viewBox="0 0 32 32"><path d="M5 14h22v14H5zM3 9h26v5H3zM16 9v19"></path><path d="M16 9H9.8a3.3 3.3 0 1 1 3.3-3.3C13.1 8 16 9 16 9Zm0 0h6.2a3.3 3.3 0 1 0-3.3-3.3C18.9 8 16 9 16 9Z"></path></svg></span>
                        <span class="category-title">گیفت کارت</span><span class="category-subtitle">Gift Cards</span>
                        <span class="category-arrow" aria-hidden="true">↙</span>
                    </a>
                    <a class="category-card" href="#products" data-filter="digital">
                        <span class="category-icon icon-green" aria-hidden="true"><svg viewBox="0 0 32 32"><rect x="5" y="5" width="22" height="22" rx="5"></rect><path d="M12 12h8v8h-8zM12 5v4m8-4v4M12 23v4m8-4v4M5 12h4m14 0h4M5 20h4m14 0h4"></path></svg></span>
                        <span class="category-title">خدمات دیجیتال</span><span class="category-subtitle">Digital Services</span>
                        <span class="category-arrow" aria-hidden="true">↙</span>
                    </a>
                </div>
            </div>
        </section>

        <section class="section products-section" id="products">
            <div class="container">
                <div class="section-heading">
                    <div class="heading-copy">
                        <span class="section-kicker">CURATED FOR YOUR NEXT</span>
                        <h2>محصولات منتخب</h2>
                        <p>پیش‌نمایش دسته‌های محصول؛ اطلاعات خرید هنوز فعال نیست.</p>
                    </div>
                    <span class="demo-label"><span aria-hidden="true">✳</span> محتوای نمایشی</span>
                </div>

                <div class="product-grid">
                    <article class="product-card" data-category="ai" data-search="هوش مصنوعی ابزارهای هوشمند AI">
                        <div class="product-art product-art-ai">
                            <span class="product-art-index">NX / 01</span><span class="product-art-symbol" aria-hidden="true">✳</span>
                            <span class="product-art-word">INTELLIGENCE</span>
                            <span class="product-badge">نمونه نمایشی</span>
                        </div>
                        <div class="product-content">
                            <div class="product-meta"><span>هوش مصنوعی</span><span class="availability"><i></i> دمو</span></div>
                            <h3>ابزارهای هوشمند</h3>
                            <p>پیش‌نمایش جایگاه اشتراک‌ها و سرویس‌های AI.</p>
                            <div class="product-footer"><span class="product-price">قیمت‌گذاری نشده</span><a href="#offers" class="text-link">جزئیات <span aria-hidden="true">←</span></a></div>
                        </div>
                    </article>
                    <article class="product-card" data-category="subscription" data-search="اشتراک حرفه‌ای نرم افزار premium">
                        <div class="product-art product-art-subscription">
                            <span class="product-art-index">NX / 02</span><span class="product-art-symbol" aria-hidden="true">◈</span>
                            <span class="product-art-word">PREMIUM</span>
                            <span class="product-badge">نمونه نمایشی</span>
                        </div>
                        <div class="product-content">
                            <div class="product-meta"><span>اشتراک‌ها</span><span class="availability"><i></i> دمو</span></div>
                            <h3>اشتراک‌های حرفه‌ای</h3>
                            <p>جایگاهی برای سرویس‌ها و ابزارهای منتخب.</p>
                            <div class="product-footer"><span class="product-price">قیمت‌گذاری نشده</span><a href="#offers" class="text-link">جزئیات <span aria-hidden="true">←</span></a></div>
                        </div>
                    </article>
                    <article class="product-card" data-category="vpn" data-search="VPN وی پی ان اتصال امن">
                        <div class="product-art product-art-vpn">
                            <span class="product-art-index">NX / 03</span><span class="product-art-symbol" aria-hidden="true">⌁</span>
                            <span class="product-art-word">PRIVATE ACCESS</span>
                            <span class="product-badge">نمونه نمایشی</span>
                        </div>
                        <div class="product-content">
                            <div class="product-meta"><span>خدمات VPN</span><span class="availability"><i></i> دمو</span></div>
                            <h3>دسترسی خصوصی</h3>
                            <p>پیش‌نمایش دسته خدمات دسترسی و اتصال.</p>
                            <div class="product-footer"><span class="product-price">قیمت‌گذاری نشده</span><a href="#offers" class="text-link">جزئیات <span aria-hidden="true">←</span></a></div>
                        </div>
                    </article>
                    <article class="product-card" data-category="gift" data-search="گیفت کارت هدیه اعتبار دیجیتال">
                        <div class="product-art product-art-gift">
                            <span class="product-art-index">NX / 04</span><span class="product-art-symbol" aria-hidden="true">✧</span>
                            <span class="product-art-word">DIGITAL GIFT</span>
                            <span class="product-badge">نمونه نمایشی</span>
                        </div>
                        <div class="product-content">
                            <div class="product-meta"><span>گیفت کارت</span><span class="availability"><i></i> دمو</span></div>
                            <h3>اعتبار دیجیتال</h3>
                            <p>جایگاهی برای کارت‌های هدیه و اعتبار سرویس‌ها.</p>
                            <div class="product-footer"><span class="product-price">قیمت‌گذاری نشده</span><a href="#offers" class="text-link">جزئیات <span aria-hidden="true">←</span></a></div>
                        </div>
                    </article>
                </div>
                <p class="empty-results" role="status" hidden>برای این دسته نمونه‌ای در پیش‌نمایش موجود نیست.</p>
                <p class="catalog-note">این موارد فقط برای نمایش رابط کاربری هستند؛ قیمت، موجودی و امکان سفارش پس از اتصال کاتالوگ واقعی نمایش داده می‌شود.</p>
            </div>
        </section>

        <section class="offers-section" id="offers">
            <div class="container offers-layout">
                <div class="offers-copy">
                    <span class="section-kicker">A PLACE FOR WHAT'S NEXT</span>
                    <h2>پیشنهادهای ویژه،<br><span>در راه‌اند.</span></h2>
                    <p>این بخش برای نمایش پیشنهادهای آینده طراحی شده است. هنوز محصول تخفیف‌خورده یا پیشنهاد واقعی در فروشگاه ثبت نشده.</p>
                    <a class="button button-outline" href="#products">مرور پیش‌نمایش محصولات <span aria-hidden="true">←</span></a>
                </div>
                <div class="offer-preview" aria-label="پیش‌نمایش نمایشی پیشنهادها">
                    <div class="offer-preview-top"><span>COMING INTO FOCUS</span><span>NX—004</span></div>
                    <div class="offer-orbit" aria-hidden="true"><span class="offer-orbit-core">N</span><i></i><b></b></div>
                    <div class="offer-preview-bottom"><strong>انتخاب بعدی تو</strong><span>پیشنهادهای آینده NEXORA</span></div>
                    <span class="offer-preview-tag">پیش‌نمایش طراحی</span>
                </div>
            </div>
        </section>

        <section class="section popular-section">
            <div class="container popular-layout">
                <div class="popular-copy">
                    <span class="section-kicker">DISCOVER YOUR NEXT TOOL</span>
                    <h2>یک انتخاب،<br><span>برای قدم بعدی.</span></h2>
                    <p>از یک ابزار تازه تا تجربه‌ای تازه؛ محصول مناسب را در دسته‌های فروشگاه پیدا کن.</p>
                    <a class="text-link" href="#categories">کشف دسته‌بندی‌ها <span aria-hidden="true">←</span></a>
                </div>
                <div class="popular-list">
                    <a class="popular-item" href="#products" data-filter="ai"><span class="popular-number">۰۱</span><span class="popular-item-icon">✳</span><span class="popular-item-copy"><strong>ابزارهای هوشمند</strong><small>AI &amp; Intelligence</small></span><span class="popular-arrow" aria-hidden="true">↙</span></a>
                    <a class="popular-item" href="#products" data-filter="gaming"><span class="popular-number">۰۲</span><span class="popular-item-icon">⌘</span><span class="popular-item-copy"><strong>دنیای گیمینگ</strong><small>Gaming &amp; Game Items</small></span><span class="popular-arrow" aria-hidden="true">↙</span></a>
                    <a class="popular-item" href="#products" data-filter="digital"><span class="popular-number">۰۳</span><span class="popular-item-icon">◈</span><span class="popular-item-copy"><strong>خدمات دیجیتال</strong><small>Digital Services</small></span><span class="popular-arrow" aria-hidden="true">↙</span></a>
                    <p class="popular-note">پیشنهادهای این بخش نمونه طراحی‌اند؛ رتبه‌بندی یا آمار فروش نمایش داده نمی‌شود.</p>
                </div>
            </div>
        </section>

        <section class="section benefits-section" id="benefits">
            <div class="container">
                <div class="section-heading">
                    <div class="heading-copy">
                        <span class="section-kicker">BUILT FOR A BETTER EXPERIENCE</span>
                        <h2>تجربه‌ای که با تو رشد می‌کند</h2>
                        <p>زیرساختی برای خرید دیجیتال ساده‌تر و شفاف‌تر</p>
                    </div>
                    <span class="section-index" aria-hidden="true">۰۲ <i>/</i> ۰۴</span>
                </div>
                <div class="benefit-grid">
                    <article class="benefit-item"><span class="benefit-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M13 2 4 14h7l-1 8 10-13h-7l1-7Z"></path></svg></span><h3>تحویل سریع</h3><p>طراحی جریان سفارش با قابلیت پشتیبانی از تحویل خودکار یا پردازش دستی، پس از راه‌اندازی فروشگاه.</p></article>
                    <article class="benefit-item"><span class="benefit-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><rect x="4" y="10" width="16" height="11" rx="2"></rect><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4v3"></path></svg></span><h3>پرداخت امن</h3><p>تجربه‌ای شفاف و امن برای پرداخت، آماده اتصال به درگاه و زیرساخت پرداخت در مرحله بعد.</p></article>
                    <article class="benefit-item"><span class="benefit-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4 7h16M4 12h16M4 17h16"></path><circle cx="8" cy="7" r="2"></circle><circle cx="16" cy="12" r="2"></circle><circle cx="10" cy="17" r="2"></circle></svg></span><h3>چندین تأمین‌کننده</h3><p>ساختار آینده برای مدیریت موجودی و پیشنهادهای متفاوت، بدون وابستگی رابط کاربری به یک تأمین‌کننده.</p></article>
                    <article class="benefit-item"><span class="benefit-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M4 5h16v12H9l-5 4V5Z"></path><path d="M8 9h8m-8 4h5"></path></svg></span><h3>پشتیبانی مشتریان</h3><p>جایگاهی برای راهنمایی و پیگیری سفارش‌ها؛ مسیرهای ارتباطی پس از آماده‌شدن خدمات تکمیل می‌شوند.</p></article>
                </div>
            </div>
        </section>

        <section class="cta-section">
            <div class="container cta-panel">
                <div class="cta-mark" aria-hidden="true"><span>N</span><i></i></div>
                <div class="cta-copy"><span class="section-kicker">YOUR NEXT DIGITAL MOVE</span><h2>آماده‌ای یک قدم جلوتر باشی؟</h2><p>مسیرت را با نگاهی به دسته‌های فروشگاه شروع کن.</p></div>
                <a class="button button-primary button-large" href="#categories">کشف فروشگاه <span aria-hidden="true">←</span></a>
            </div>
        </section>

        <section class="newsletter-section" aria-labelledby="newsletter-title">
            <div class="container newsletter-layout">
                <div><span class="section-kicker">STAY IN THE LOOP</span><h2 id="newsletter-title">خبرهای تازه، به‌زودی.</h2><p>رابط خبرنامه آماده است؛ ثبت ایمیل هنوز فعال نشده و اطلاعاتی ذخیره نمی‌شود.</p></div>
                <form class="newsletter-form">
                    <label class="sr-only" for="newsletter-email">آدرس ایمیل</label>
                    <input id="newsletter-email" name="email" type="email" placeholder="ایمیل شما" autocomplete="email" required>
                    <button class="button button-primary" type="submit">به‌زودی <span aria-hidden="true">←</span></button>
                    <p class="newsletter-feedback" aria-live="polite"></p>
                </form>
            </div>
        </section>
    </main>

    <footer class="site-footer">
        <div class="container footer-main">
            <div class="footer-brand">
                <a class="brand" href="{{ route('home') }}" aria-label="NEXORA، صفحه اصلی"><span class="brand-mark" aria-hidden="true">N</span><span class="brand-word">NEXORA<span class="brand-dot">.</span></span></a>
                <p>دنیای دیجیتال، یک قدم جلوتر.<br>بازار محصولات دیجیتال NEXORA در حال آماده‌سازی است.</p>
            </div>
            <div class="footer-column"><h2>کاوش</h2><a href="#categories">دسته‌بندی‌ها</a><a href="#products">محصولات منتخب</a><a href="#offers">پیشنهادهای ویژه</a></div>
            <div class="footer-column"><h2>حساب کاربری</h2><a href="{{ route('login') }}">ورود</a><a href="{{ route('register') }}">ساخت حساب</a><a href="{{ route('dashboard') }}">داشبورد</a></div>
            <div class="footer-column"><h2>راهنما</h2><a href="#benefits">درباره تجربه NEXORA</a><a href="#newsletter-title">خبرنامه</a><span>پشتیبانی: به‌زودی</span></div>
        </div>
        <div class="container footer-bottom"><span>© {{ date('Y') }} NEXORA. همه حقوق محفوظ است.</span><span>ساخته‌شده برای قدم بعدی دنیای دیجیتال.</span></div>
    </footer>
</body>
</html>
