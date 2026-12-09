document.addEventListener('DOMContentLoaded', () => {
    const isEn = document.documentElement.lang === 'en';
    const prefersReducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    // Progressive Scroll-Reveal Observer
    const revealEls = document.querySelectorAll('[data-reveal]');
    if (revealEls.length && !prefersReducedMotion && 'IntersectionObserver' in window) {
        document.documentElement.classList.add('has-reveal');
        const revealObserver = new IntersectionObserver((entries, obs) => {
            entries.forEach((entry) => {
                if (entry.isIntersecting) {
                    const delay = Number(entry.target.getAttribute('data-reveal-delay') || 0);
                    if (delay > 0) {
                        entry.target.style.transitionDelay = `${Math.min(delay, 180)}ms`;
                    }
                    entry.target.classList.add('is-revealed');
                    obs.unobserve(entry.target);
                }
            });
        }, { threshold: 0.08, rootMargin: '0px 0px -30px 0px' });

        revealEls.forEach((el) => revealObserver.observe(el));
    } else {
        revealEls.forEach((el) => el.classList.add('is-revealed'));
    }

    // Subtle Hero Parallax on desktop pointers (compositor-only translate3d)
    const parallaxStage = document.querySelector('[data-parallax-stage]');
    const parallaxTarget = document.querySelector('[data-parallax-target]');
    const canHover = window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    if (parallaxStage && parallaxTarget && canHover && !prefersReducedMotion) {
        let rafId = null;
        parallaxStage.addEventListener('mousemove', (e) => {
            const rect = parallaxStage.getBoundingClientRect();
            const nx = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
            const ny = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
            if (rafId) cancelAnimationFrame(rafId);
            rafId = requestAnimationFrame(() => {
                parallaxTarget.style.transform = `translate3d(${(nx * -6).toFixed(2)}px, ${(ny * -6).toFixed(2)}px, 0)`;
            });
        });
        parallaxStage.addEventListener('mouseleave', () => {
            if (rafId) cancelAnimationFrame(rafId);
            parallaxTarget.style.transform = 'translate3d(0, 0, 0)';
        });
    }

    // Storefront mobile menu drawer toggle
    const menuBtn = document.querySelector('[data-mobile-menu-toggle]');
    const drawer = document.querySelector('[data-mobile-drawer]');
    if (menuBtn && drawer) {
        menuBtn.addEventListener('click', () => {
            const isOpen = drawer.classList.toggle('is-open');
            menuBtn.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
        });
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && drawer.classList.contains('is-open')) {
                drawer.classList.remove('is-open');
                menuBtn.setAttribute('aria-expanded', 'false');
            }
        });
    }

    // Catalog mobile filter drawer toggle
    const filterToggle = document.querySelector('[data-filter-toggle]');
    const filterPanel = document.querySelector('[data-filter-panel]');
    if (filterToggle && filterPanel) {
        filterToggle.addEventListener('click', () => {
            const isOpen = filterPanel.classList.toggle('is-open');
            filterToggle.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
        });
    }

    // Admin mobile sidebar slide-over toggle
    const adminToggle = document.querySelector('[data-admin-menu-toggle]');
    const adminSidebar = document.querySelector('[data-admin-sidebar]');
    const adminBackdrop = document.querySelector('[data-admin-backdrop]');
    const closeAdminSidebar = () => {
        if (adminSidebar) adminSidebar.classList.remove('is-open');
        if (adminBackdrop) adminBackdrop.classList.remove('is-open');
        if (adminToggle) adminToggle.setAttribute('aria-expanded', 'false');
    };
    if (adminToggle && adminSidebar) {
        adminToggle.addEventListener('click', () => {
            const isOpen = adminSidebar.classList.toggle('is-open');
            if (adminBackdrop) adminBackdrop.classList.toggle('is-open', isOpen);
            adminToggle.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
        });
        if (adminBackdrop) adminBackdrop.addEventListener('click', closeAdminSidebar);
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && adminSidebar.classList.contains('is-open')) {
                closeAdminSidebar();
            }
        });
    }

    // Password show/hide toggles
    document.querySelectorAll('[data-password-toggle]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const wrap = btn.closest('.nx-password-wrap');
            const input = wrap ? wrap.querySelector('input') : null;
            if (!input) return;
            const show = input.type === 'password';
            input.type = show ? 'text' : 'password';
            btn.setAttribute('aria-pressed', show ? 'true' : 'false');
        });
    });

    // Quantity steppers (PDP & Cart)
    document.querySelectorAll('[data-qty-dec]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const input = btn.closest('[data-qty-control]')?.querySelector('input[type="number"]');
            if (!input) return;
            const min = Number(input.min || 1);
            const val = Number(input.value || 1);
            if (val > min) input.value = String(val - 1);
        });
    });
    document.querySelectorAll('[data-qty-inc]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const input = btn.closest('[data-qty-control]')?.querySelector('input[type="number"]');
            if (!input) return;
            const max = Number(input.max || 99);
            const val = Number(input.value || 1);
            if (val < max) input.value = String(val + 1);
        });
    });

    // AJAX Add-to-Cart enhancement (falls back seamlessly to standard form POST)
    document.querySelectorAll('form[data-ajax-cart]').forEach((form) => {
        form.addEventListener('submit', async (e) => {
            e.preventDefault();
            const submitBtn = form.querySelector('button[type="submit"]');
            const origHtml = submitBtn ? submitBtn.innerHTML : '';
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
                    showToast(isEn ? 'Item added to your cart.' : 'محصول با موفقیت به سبد خرید اضافه شد.');
                } else {
                    showToast(data.error || (isEn ? 'Failed to add item to cart.' : 'خطا در افزودن محصول به سبد خرید.'), true);
                }
            } catch {
                form.submit();
            } finally {
                if (submitBtn) {
                    submitBtn.disabled = false;
                    submitBtn.innerHTML = origHtml;
                }
            }
        });
    });

    // Product Detail Page variant selector + Sticky mobile buy bar sync
    const variantRadios = document.querySelectorAll('[data-variant-option]');
    if (variantRadios.length) {
        const priceEl = document.querySelector('[data-pdp-price]');
        const compareEl = document.querySelector('[data-pdp-compare]');
        const skuEl = document.querySelector('[data-pdp-sku]');
        const deliveryEl = document.querySelector('[data-pdp-delivery]');
        const stockEl = document.querySelector('[data-pdp-stock]');
        const hiddenInput = document.querySelector('[data-pdp-variant-input]');
        const addBtn = document.querySelector('[data-pdp-add-btn]');
        const mobilePriceEl = document.querySelector('[data-mobile-buy-price]');
        const mobileAddBtn = document.querySelector('[data-mobile-buy-btn]');

        const updateVariantDisplay = (radio) => {
            if (!radio) return;
            if (priceEl) priceEl.textContent = radio.dataset.priceFormatted;
            if (mobilePriceEl) mobilePriceEl.textContent = radio.dataset.priceFormatted;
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
            if (stockEl) {
                stockEl.textContent = radio.dataset.stockLabel;
                const available = radio.dataset.inStock === 'true';
                stockEl.classList.toggle('nx-status-ok', available);
                stockEl.classList.toggle('nx-status-err', !available);
            }
            if (hiddenInput) hiddenInput.value = radio.value;
            const available = radio.dataset.inStock === 'true';
            [addBtn, mobileAddBtn].forEach((btn) => {
                if (!btn) return;
                btn.disabled = !available;
                btn.classList.toggle('opacity-50', !available);
            });
            document.querySelectorAll('.nx-variant-card').forEach((card) => {
                const input = card.querySelector('[data-variant-option]');
                card.classList.toggle('is-selected', Boolean(input && input.checked));
            });
        };

        variantRadios.forEach((r) => {
            r.addEventListener('change', () => updateVariantDisplay(r));
        });

        const pdpForm = document.querySelector('[data-pdp-form]');
        const mobileBuyBar = document.querySelector('[data-mobile-buy-bar]');
        if (mobileAddBtn && pdpForm) {
            mobileAddBtn.addEventListener('click', () => {
                pdpForm.requestSubmit();
            });
        }
        if (pdpForm && mobileBuyBar && 'IntersectionObserver' in window) {
            const observer = new IntersectionObserver((entries) => {
                entries.forEach((entry) => {
                    mobileBuyBar.classList.toggle('is-visible', !entry.isIntersecting);
                });
            }, { threshold: 0.1 });
            observer.observe(pdpForm);
        }
    }

    // PDP Thumbnail gallery switch & Zoom Lightbox
    const mainGalleryImg = document.querySelector('[data-gallery-main]');
    document.querySelectorAll('[data-gallery-thumb]').forEach((btn) => {
        btn.addEventListener('click', () => {
            if (mainGalleryImg && btn.dataset.src) {
                mainGalleryImg.src = btn.dataset.src;
            }
            document.querySelectorAll('[data-gallery-thumb]').forEach((el) => {
                el.classList.remove('border-cyan-400');
            });
            btn.classList.add('border-cyan-400');
        });
    });

    const lightbox = document.querySelector('[data-lightbox]');
    const lightboxImg = document.querySelector('[data-lightbox-img]');
    const zoomTrigger = document.querySelector('[data-gallery-zoom]');
    if (lightbox && lightboxImg && zoomTrigger && mainGalleryImg) {
        const closeLightbox = () => lightbox.classList.remove('is-open');
        zoomTrigger.addEventListener('click', () => {
            lightboxImg.src = mainGalleryImg.src;
            lightbox.classList.add('is-open');
        });
        lightbox.addEventListener('click', (e) => {
            if (e.target === lightbox || e.target.closest('[data-lightbox-close]')) {
                closeLightbox();
            }
        });
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && lightbox.classList.contains('is-open')) {
                closeLightbox();
            }
        });
    }

    // Copy to clipboard buttons (Order Vault codes, WireGuard configs)
    document.querySelectorAll('[data-copy-text]').forEach((btn) => {
        btn.addEventListener('click', async () => {
            const text = btn.getAttribute('data-copy-text') || '';
            if (!text) return;
            try {
                await navigator.clipboard.writeText(text);
                showToast(isEn ? 'Copied to clipboard.' : 'در حافظه کپی شد.');
            } catch {
                showToast(isEn ? 'Copy failed. Select text manually.' : 'کپی خودکار انجام نشد؛ متن را دستی انتخاب کنید.', true);
            }
        });
    });

    // Submit loading state for forms with data-loading-submit
    document.querySelectorAll('form[data-loading-submit]').forEach((form) => {
        form.addEventListener('submit', () => {
            const btn = form.querySelector('button[type="submit"]');
            if (btn && !btn.disabled) {
                btn.disabled = true;
                btn.dataset.originalText = btn.textContent || '';
                btn.textContent = btn.getAttribute('data-loading-label') || (isEn ? 'Processing...' : 'در حال پردازش...');
            }
        });
    });

    // Admin live table search/filter
    document.querySelectorAll('[data-table-filter]').forEach((input) => {
        const targetSelector = input.getAttribute('data-table-filter');
        const table = targetSelector ? document.querySelector(targetSelector) : null;
        if (!table) return;
        const rows = table.querySelectorAll('tbody tr');
        const emptyRow = table.querySelector('[data-filter-empty]');

        input.addEventListener('input', () => {
            const q = input.value.trim().toLowerCase();
            let visible = 0;
            rows.forEach((row) => {
                if (row.hasAttribute('data-filter-empty')) return;
                const match = !q || row.textContent.toLowerCase().includes(q);
                row.style.display = match ? '' : 'none';
                if (match) visible++;
            });
            if (emptyRow) {
                emptyRow.style.display = visible === 0 ? '' : 'none';
            }
        });
    });

    // Admin live file upload preview
    document.querySelectorAll('[data-image-preview-input]').forEach((input) => {
        const preview = document.querySelector(input.getAttribute('data-image-preview-input'));
        if (!preview) return;
        input.addEventListener('change', () => {
            const file = input.files && input.files[0];
            if (!file) return;
            const reader = new FileReader();
            reader.onload = (ev) => {
                if (ev.target?.result) {
                    preview.src = String(ev.target.result);
                    preview.classList.remove('hidden');
                }
            };
            reader.readAsDataURL(file);
        });
    });

    // Non-blocking Confirmation Modal (Replaces window.confirm)
    const confirmModal = document.querySelector('[data-confirm-modal]');
    const confirmMsgEl = document.querySelector('[data-confirm-message-text]');
    const confirmOkBtn = document.querySelector('[data-confirm-ok]');
    const confirmCancelBtn = document.querySelector('[data-confirm-cancel]');
    let pendingForm = null;

    if (confirmModal && confirmMsgEl && confirmOkBtn) {
        const closeConfirm = () => {
            confirmModal.classList.remove('is-open');
            pendingForm = null;
        };

        document.querySelectorAll('form[data-confirm-form]').forEach((form) => {
            form.addEventListener('submit', (e) => {
                if (form.dataset.confirmed === 'true') return;
                e.preventDefault();
                pendingForm = form;
                confirmMsgEl.textContent = form.getAttribute('data-confirm-form') || (isEn ? 'Are you sure?' : 'آیا از انجام این عملیات مطمئن هستید؟');
                confirmModal.classList.add('is-open');
                confirmOkBtn.focus();
            });
        });

        confirmOkBtn.addEventListener('click', () => {
            if (!pendingForm) return closeConfirm();
            pendingForm.dataset.confirmed = 'true';
            const f = pendingForm;
            closeConfirm();
            f.submit();
        });

        if (confirmCancelBtn) confirmCancelBtn.addEventListener('click', closeConfirm);
        confirmModal.addEventListener('click', (e) => {
            if (e.target === confirmModal) closeConfirm();
        });
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && confirmModal.classList.contains('is-open')) {
                closeConfirm();
            }
        });
    }
});

function showToast(message, isError = false) {
    document.querySelectorAll('.nx-toast').forEach((el) => el.remove());
    const toast = document.createElement('div');
    toast.className = 'nx-toast';
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', 'polite');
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