# Phase 2 commerce data conventions

## Money and currency

- `IRT` is the application's canonical code for customer-facing Toman amounts. Retail variant prices, order totals, payment amounts, and coupon amounts use this currency.
- Supplier costs keep their own explicit three-character currency code and may be foreign currencies. Supplier costs are not compared numerically across different currencies.
- Monetary values remain decimal strings in application code. Calculations use integer minor units through `App\Support\Money`; floating-point arithmetic is not used.
- `order_items.exchange_rate_snapshot` is `1` when supplier and retail currencies match. It remains `null` when no conversion occurred. If a future checkout converts a supplier cost, it must store the rate as retail-currency units per one supplier-currency unit alongside the supplier and retail currency codes.

## Inventory

- `locally_owned` quantities are controlled by this application. Reservations use a conditional database update inside a transaction, and movements record each accepted reservation.
- `supplier_managed` quantities are supplier reports, not guaranteed reservations. Until a supplier adapter can confirm/reserve stock, attempting to accept an order against such an offer fails and changes neither the reported quantity nor local movement history.
- `unlimited` inventory does not use quantity reservations.

## Retention and deletion

Restrictive foreign keys prevent deleting orders, order items, suppliers, offers, or products while retained financial and operational records depend on them. Optional references to users, suppliers, products, and offers use `SET NULL` where the audit row can remain meaningful without that relation. Catalog and supplier records with dependent offers or history should be deactivated instead of hard-deleted. Snapshot fields on order items preserve product names, SKU, retail price, supplier cost, and both currencies independently of later catalog edits.

Migration rollback order is the reverse of creation: the order migration first removes its added foreign keys before dropping order tables; supplier tables are dropped before the catalog tables they reference.
