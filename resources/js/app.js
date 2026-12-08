document.addEventListener('DOMContentLoaded', () => {
    // Mobile menu drawer toggle
    const menuBtn = document.querySelector('[data-mobile-menu-toggle]');
    const drawer = document.querySelector('[data-mobile-drawer]');
    if (menuBtn && drawer) {
        menuBtn.addEventListener('click', () => {
            drawer.classList.toggle('is-open');
        });
    }

    // AJAX Add-to-Cart enhancement (falls back seamlessly to standard form POST)
    document.querySelectorAll('form[data-ajax-cart]').forEach((form) => {
        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            const submitBtn = form.querySelector('button[type="submit"]');
            const origText = submitBtn ? submitBtn.textContent : '';
            if (submitBtn) submitBtn.disabled = true;

            try {
                const body = new URLSearchParams(new FormData(form));
                const res = await fetch(form.action, {
                    method: 'POST',
                    headers: {
                        Accept: 'application/json',
                        'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
                    },
                    body: body.toString(),
                });
                const data = await res.json();
                if (res.ok && data.ok) {
                    document.querySelectorAll('[data-cart-badge]').forEach((el) => {
                        el.textContent = String(data.cartCount ?? 0);
                    });
                    showToast('محصول با موفقیت به سبد خرید اضافه شد.');
                } else {
                    showToast(data.error || 'خطا در افزودن محصول به سبد خرید.', true);
                }
            } catch {
                form.submit();
            } finally {
                if (submitBtn) {
                    submitBtn.disabled = false;
                    submitBtn.textContent = origText;
                }
            }
        });
    });

    // Product Detail Page variant selector
    const variantRadios = document.querySelectorAll('[data-variant-option]');
    if (variantRadios.length) {
        const priceEl = document.querySelector('[data-pdp-price]');
        const compareEl = document.querySelector('[data-pdp-compare]');
        const skuEl = document.querySelector('[data-pdp-sku]');
        const deliveryEl = document.querySelector('[data-pdp-delivery]');
        const stockEl = document.querySelector('[data-pdp-stock]');
        const hiddenInput = document.querySelector('[data-pdp-variant-input]');
        const addBtn = document.querySelector('[data-pdp-add-btn]');

        const updateVariantDisplay = (radio) => {
            if (!radio) return;
            if (priceEl) priceEl.textContent = radio.dataset.priceFormatted;
            if (compareEl) {
                if (radio.dataset.compareFormatted) {
                    compareEl.textContent = radio.dataset.compareFormatted;
                    compareEl.style.display = 'inline';
                } else {
                    compareEl.style.display = 'none';
                }
            }
            if (skuEl) skuEl.textContent = radio.dataset.sku;
            if (deliveryEl) deliveryEl.textContent = radio.dataset.deliveryLabel;
            if (stockEl) stockEl.textContent = radio.dataset.stockLabel;
            if (hiddenInput) hiddenInput.value = radio.value;
            if (addBtn) {
                const available = radio.dataset.inStock === 'true';
                addBtn.disabled = !available;
                addBtn.classList.toggle('opacity-50', !available);
            }
        };

        variantRadios.forEach((r) => {
            r.addEventListener('change', () => updateVariantDisplay(r));
        });
    }

    // PDP Thumbnail gallery switch
    document.querySelectorAll('[data-gallery-thumb]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const target = document.querySelector('[data-gallery-main]');
            if (target && btn.dataset.src) {
                target.src = btn.dataset.src;
            }
        });
    });
});

function showToast(message, isError = false) {
    document.querySelectorAll('.nx-toast').forEach((el) => el.remove());
    const toast = document.createElement('div');
    toast.className = 'nx-toast';
    if (isError) toast.style.borderColor = '#EF4444';
    toast.innerHTML = `<span>${escapeHtml(message)}</span>`;
    document.body.appendChild(toast);
    setTimeout(() => toast.remove(), 3500);
}

function escapeHtml(str) {
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}