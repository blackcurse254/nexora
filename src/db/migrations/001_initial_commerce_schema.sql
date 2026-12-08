-- NEXORA PostgreSQL Schema Migration 001
-- Ready for Cloud SQL / external PostgreSQL when POSTGRES_URL or SQL_* credentials are configured.

CREATE TABLE IF NOT EXISTS users (
    id BIGSERIAL PRIMARY KEY,
    firebase_uid VARCHAR(128) UNIQUE,
    name VARCHAR(255) NOT NULL,
    email VARCHAR(255) NOT NULL UNIQUE,
    phone VARCHAR(32),
    password_hash TEXT NOT NULL,
    role VARCHAR(20) NOT NULL DEFAULT 'customer' CHECK (role IN ('customer', 'staff', 'admin')),
    is_admin BOOLEAN NOT NULL DEFAULT FALSE,
    preferred_locale VARCHAR(5) NOT NULL DEFAULT 'fa',
    email_verified_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS sessions (
    sid VARCHAR(128) PRIMARY KEY,
    user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
    data JSONB NOT NULL DEFAULT '{}'::jsonb,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS carts (
    cart_key VARCHAR(160) PRIMARY KEY,
    items JSONB NOT NULL DEFAULT '[]'::jsonb,
    coupon_code VARCHAR(64),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS categories (
    id BIGSERIAL PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    name_en VARCHAR(255),
    slug VARCHAR(128) NOT NULL UNIQUE,
    description TEXT,
    description_en TEXT,
    parent_id BIGINT REFERENCES categories(id) ON DELETE SET NULL,
    image_path VARCHAR(512),
    status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'draft')),
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_categories_status_sort ON categories(status, sort_order);

CREATE TABLE IF NOT EXISTS products (
    id BIGSERIAL PRIMARY KEY,
    category_id BIGINT NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
    name VARCHAR(255) NOT NULL,
    name_en VARCHAR(255),
    slug VARCHAR(128) NOT NULL UNIQUE,
    short_description TEXT,
    short_description_en TEXT,
    description TEXT,
    description_en TEXT,
    image VARCHAR(512),
    gallery JSONB NOT NULL DEFAULT '[]'::jsonb,
    specs JSONB NOT NULL DEFAULT '[]'::jsonb,
    status VARCHAR(20) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'active', 'inactive', 'archived')),
    is_featured BOOLEAN NOT NULL DEFAULT FALSE,
    is_new_arrival BOOLEAN NOT NULL DEFAULT FALSE,
    sales_count INTEGER NOT NULL DEFAULT 0,
    deleted_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_products_category_status ON products(category_id, status);

CREATE TABLE IF NOT EXISTS product_variants (
    id BIGSERIAL PRIMARY KEY,
    product_id BIGINT NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
    name VARCHAR(255) NOT NULL,
    name_en VARCHAR(255),
    sku VARCHAR(128) NOT NULL UNIQUE,
    attributes JSONB NOT NULL DEFAULT '{}'::jsonb,
    retail_price NUMERIC(16, 2) NOT NULL,
    compare_at_price NUMERIC(16, 2),
    currency CHAR(3) NOT NULL DEFAULT 'IRT',
    delivery_mode VARCHAR(20) NOT NULL DEFAULT 'manual' CHECK (delivery_mode IN ('instant', 'manual')),
    status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('draft', 'active', 'inactive')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS suppliers (
    id BIGSERIAL PRIMARY KEY,
    name VARCHAR(255) NOT NULL,
    code VARCHAR(32) NOT NULL UNIQUE,
    description TEXT,
    integration_type VARCHAR(20) NOT NULL DEFAULT 'manual' CHECK (integration_type IN ('manual', 'api')),
    status VARCHAR(20) NOT NULL DEFAULT 'inactive' CHECK (status IN ('active', 'inactive', 'draft')),
    priority INTEGER NOT NULL DEFAULT 100,
    reliability_score NUMERIC(5, 2) NOT NULL DEFAULT 100.00,
    contact_information JSONB NOT NULL DEFAULT '{}'::jsonb,
    encrypted_credentials TEXT,
    configuration JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS supplier_offers (
    id BIGSERIAL PRIMARY KEY,
    supplier_id BIGINT NOT NULL REFERENCES suppliers(id) ON DELETE RESTRICT,
    product_variant_id BIGINT NOT NULL REFERENCES product_variants(id) ON DELETE RESTRICT,
    external_product_id VARCHAR(255),
    wholesale_cost NUMERIC(16, 4) NOT NULL,
    currency CHAR(3) NOT NULL,
    inventory_type VARCHAR(24) NOT NULL DEFAULT 'supplier_managed' CHECK (inventory_type IN ('locally_owned', 'supplier_managed', 'unlimited')),
    stock_quantity INTEGER NOT NULL DEFAULT 0,
    available_quantity INTEGER NOT NULL DEFAULT 0 CHECK (available_quantity >= 0),
    reserved_quantity INTEGER NOT NULL DEFAULT 0 CHECK (reserved_quantity >= 0),
    sold_quantity INTEGER NOT NULL DEFAULT 0 CHECK (sold_quantity >= 0),
    stock_status VARCHAR(20) NOT NULL DEFAULT 'out_of_stock',
    fulfillment_type VARCHAR(20) NOT NULL DEFAULT 'manual' CHECK (fulfillment_type IN ('manual', 'automatic')),
    priority INTEGER NOT NULL DEFAULT 100,
    status VARCHAR(20) NOT NULL DEFAULT 'inactive' CHECK (status IN ('active', 'inactive', 'draft')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (supplier_id, product_variant_id)
);

CREATE TABLE IF NOT EXISTS inventory_movements (
    id BIGSERIAL PRIMARY KEY,
    supplier_offer_id BIGINT NOT NULL REFERENCES supplier_offers(id) ON DELETE RESTRICT,
    type VARCHAR(30) NOT NULL,
    quantity INTEGER NOT NULL,
    available_after INTEGER NOT NULL,
    reserved_after INTEGER NOT NULL,
    sold_after INTEGER NOT NULL,
    reason VARCHAR(255),
    created_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS supplier_transactions (
    id VARCHAR(128) PRIMARY KEY,
    supplier_id BIGINT NOT NULL REFERENCES suppliers(id) ON DELETE RESTRICT,
    order_item_id BIGINT NOT NULL,
    reference VARCHAR(255),
    status VARCHAR(40) NOT NULL,
    mode VARCHAR(40) NOT NULL,
    error_message TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS coupons (
    id BIGSERIAL PRIMARY KEY,
    code VARCHAR(64) NOT NULL UNIQUE,
    type VARCHAR(20) NOT NULL CHECK (type IN ('percent', 'fixed')),
    value NUMERIC(16, 2) NOT NULL,
    min_order_toman NUMERIC(16, 2) NOT NULL DEFAULT 0,
    max_discount_toman NUMERIC(16, 2),
    max_uses INTEGER,
    used_count INTEGER NOT NULL DEFAULT 0,
    status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
    description VARCHAR(255),
    expires_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS orders (
    id BIGSERIAL PRIMARY KEY,
    order_number VARCHAR(64) NOT NULL UNIQUE,
    user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
    idempotency_key VARCHAR(128) NOT NULL UNIQUE,
    customer_name VARCHAR(255) NOT NULL,
    customer_email VARCHAR(255) NOT NULL,
    target_account VARCHAR(255),
    status VARCHAR(30) NOT NULL DEFAULT 'pending_payment' CHECK (status IN ('pending_payment', 'paid', 'processing', 'fulfilled', 'cancelled', 'refunded')),
    payment_status VARCHAR(30) NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid', 'pending', 'paid', 'failed', 'refunded')),
    subtotal_toman NUMERIC(16, 2) NOT NULL,
    discount_toman NUMERIC(16, 2) NOT NULL DEFAULT 0,
    total_toman NUMERIC(16, 2) NOT NULL,
    coupon_code VARCHAR(64),
    notes TEXT,
    reservation_expires_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS order_items (
    id BIGSERIAL PRIMARY KEY,
    order_id BIGINT NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
    product_id BIGINT NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
    product_variant_id BIGINT NOT NULL REFERENCES product_variants(id) ON DELETE RESTRICT,
    supplier_offer_id BIGINT REFERENCES supplier_offers(id) ON DELETE RESTRICT,
    supplier_id BIGINT REFERENCES suppliers(id) ON DELETE RESTRICT,
    supplier_code_snapshot VARCHAR(32),
    product_name_snapshot VARCHAR(255) NOT NULL,
    variant_name_snapshot VARCHAR(255) NOT NULL,
    sku_snapshot VARCHAR(128) NOT NULL,
    unit_retail_price NUMERIC(16, 2) NOT NULL,
    unit_wholesale_cost_snapshot NUMERIC(16, 4),
    wholesale_currency_snapshot CHAR(3),
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    line_total_toman NUMERIC(16, 2) NOT NULL,
    delivery_mode VARCHAR(20) NOT NULL DEFAULT 'manual',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS payments (
    id BIGSERIAL PRIMARY KEY,
    order_id BIGINT NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
    gateway VARCHAR(40) NOT NULL,
    authority VARCHAR(128) NOT NULL UNIQUE,
    ref_id VARCHAR(128),
    card_pan VARCHAR(32),
    amount_toman NUMERIC(16, 2) NOT NULL,
    amount_rial BIGINT NOT NULL DEFAULT 0,
    status VARCHAR(30) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'failed', 'refunded')),
    is_test_mode BOOLEAN NOT NULL DEFAULT TRUE,
    paid_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS fulfillments (
    id BIGSERIAL PRIMARY KEY,
    order_id BIGINT NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
    order_item_id BIGINT NOT NULL REFERENCES order_items(id) ON DELETE RESTRICT,
    mode VARCHAR(20) NOT NULL DEFAULT 'manual',
    status VARCHAR(30) NOT NULL DEFAULT 'pending_payment',
    encrypted_payload TEXT,
    notes TEXT,
    fulfilled_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS newsletter_subscribers (
    id BIGSERIAL PRIMARY KEY,
    email VARCHAR(255) NOT NULL UNIQUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS store_settings (
    id INTEGER PRIMARY KEY DEFAULT 1,
    store_name VARCHAR(120) NOT NULL,
    store_name_en VARCHAR(120) NOT NULL,
    support_email VARCHAR(255),
    support_phone VARCHAR(64),
    support_telegram VARCHAR(64),
    payment_test_mode BOOLEAN NOT NULL DEFAULT FALSE,
    prefer_supplier_reliability BOOLEAN NOT NULL DEFAULT TRUE,
    newsletter_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    admin_bootstrapped BOOLEAN NOT NULL DEFAULT FALSE,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
