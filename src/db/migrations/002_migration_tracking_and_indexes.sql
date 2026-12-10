-- NEXORA PostgreSQL Schema Migration 002
-- Additive, non-destructive columns, state snapshot table, and operational indexes.

CREATE TABLE IF NOT EXISTS nexora_kv_state (
    id INTEGER PRIMARY KEY,
    snapshot JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE payments
    ADD COLUMN IF NOT EXISTS redirect_url TEXT;

CREATE INDEX IF NOT EXISTS idx_orders_user_id ON orders(user_id);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
CREATE INDEX IF NOT EXISTS idx_orders_created_at ON orders(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_order_items_order_id ON order_items(order_id);
CREATE INDEX IF NOT EXISTS idx_payments_order_id ON payments(order_id);
CREATE INDEX IF NOT EXISTS idx_fulfillments_order_id ON fulfillments(order_id);
CREATE INDEX IF NOT EXISTS idx_fulfillments_order_item_id ON fulfillments(order_item_id);
CREATE INDEX IF NOT EXISTS idx_inventory_movements_offer_id ON inventory_movements(supplier_offer_id);
CREATE INDEX IF NOT EXISTS idx_supplier_transactions_order_item_id ON supplier_transactions(order_item_id);
