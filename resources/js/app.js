const menuToggle = document.querySelector('.menu-toggle');
const mobileMenu = document.querySelector('#mobile-menu');
const searchToggle = document.querySelector('.search-toggle');
const searchPanel = document.querySelector('#search-panel');
const searchInput = document.querySelector('#store-search');
const searchFeedback = document.querySelector('.search-feedback');
const productCards = [...document.querySelectorAll('.product-card')];
const emptyResults = document.querySelector('.empty-results');
let selectedCategory = '';

function setExpanded(button, expanded) {
    button?.setAttribute('aria-expanded', String(expanded));
}

function closeMobileMenu() {
    if (!menuToggle || !mobileMenu) return;

    menuToggle.setAttribute('aria-expanded', 'false');
    menuToggle.setAttribute('aria-label', 'باز کردن منو');
    mobileMenu.hidden = true;
}

function closeSearch() {
    if (!searchToggle || !searchPanel) return;

    setExpanded(searchToggle, false);
    searchToggle.setAttribute('aria-label', 'باز کردن جست‌وجو');
    searchPanel.hidden = true;
}

menuToggle?.addEventListener('click', () => {
    const expanded = menuToggle.getAttribute('aria-expanded') === 'true';
    const nextExpanded = !expanded;

    menuToggle.setAttribute('aria-expanded', String(nextExpanded));
    menuToggle.setAttribute('aria-label', nextExpanded ? 'بستن منو' : 'باز کردن منو');
    mobileMenu.hidden = !nextExpanded;
    if (nextExpanded) closeSearch();
});

mobileMenu?.querySelectorAll('a').forEach((link) => {
    link.addEventListener('click', closeMobileMenu);
});

searchToggle?.addEventListener('click', () => {
    const expanded = searchToggle.getAttribute('aria-expanded') === 'true';
    const nextExpanded = !expanded;

    setExpanded(searchToggle, nextExpanded);
    searchToggle.setAttribute('aria-label', nextExpanded ? 'بستن جست‌وجو' : 'باز کردن جست‌وجو');
    searchPanel.hidden = !nextExpanded;
    if (nextExpanded) {
        closeMobileMenu();
        searchInput.focus();
    }
});

document.querySelector('.search-close')?.addEventListener('click', closeSearch);

function filterProducts() {
    const query = searchInput?.value.trim().toLocaleLowerCase('fa') ?? '';
    let visibleCount = 0;

    productCards.forEach((card) => {
        const categoryMatches = !selectedCategory || card.dataset.category === selectedCategory;
        const searchMatches = !query || `${card.dataset.search} ${card.textContent}`.toLocaleLowerCase('fa').includes(query);
        const visible = categoryMatches && searchMatches;

        card.hidden = !visible;
        if (visible) visibleCount += 1;
    });

    if (emptyResults) emptyResults.hidden = visibleCount > 0;
    if (searchFeedback) {
        searchFeedback.textContent = query
            ? (visibleCount ? `${visibleCount} نتیجه` : 'نتیجه‌ای پیدا نشد.')
            : '';
    }
}

searchInput?.addEventListener('input', filterProducts);

document.querySelectorAll('[data-filter]').forEach((link) => {
    link.addEventListener('click', () => {
        selectedCategory = link.dataset.filter ?? '';
        if (searchInput) searchInput.value = '';
        filterProducts();
        closeMobileMenu();
        closeSearch();
    });
});

const categoryToggles = [...document.querySelectorAll('[data-category-toggle]')];

categoryToggles.forEach((toggle) => {
    toggle.addEventListener('click', (event) => {
        event.preventDefault();
        const subcategories = document.getElementById(toggle.getAttribute('aria-controls'));
        if (!subcategories) return;

        const expanded = toggle.getAttribute('aria-expanded') === 'true';
        categoryToggles.forEach((otherToggle) => {
            const otherSubcategories = document.getElementById(otherToggle.getAttribute('aria-controls'));
            if (otherSubcategories) otherSubcategories.hidden = true;
            otherToggle.setAttribute('aria-expanded', 'false');
        });

        subcategories.hidden = expanded;
        toggle.setAttribute('aria-expanded', String(!expanded));
        selectedCategory = '';
        if (searchInput) searchInput.value = '';
        filterProducts();
        if (!expanded) subcategories.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
});

document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
        closeMobileMenu();
        closeSearch();
    }
});

document.querySelector('.newsletter-form')?.addEventListener('submit', (event) => {
    event.preventDefault();
    const feedback = document.querySelector('.newsletter-feedback');

    if (feedback) feedback.textContent = 'خبرنامه هنوز فعال نشده؛ ایمیلی ذخیره نشد.';
});