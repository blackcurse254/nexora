# Phase 3: admin catalog operations

## Granting initial access

After deploying and applying pending migrations, promote a verified existing account from the server CLI:

```text
php artisan admin:access admin@example.com grant
```

Revoke access with `php artisan admin:access admin@example.com revoke`. New accounts are non-admin by default; `is_admin` is not mass assignable. Admin routes require authentication, verified email, and the `access-admin` gate.

## Catalog workflow

1. Create or activate categories.
2. Register the TUNVN and BIRGEN suppliers and set their status.
3. Create products and active variants with Toman retail prices.
4. Add supplier offers. Wholesale cost and supplier currency are admin-only.
5. For locally owned stock, use Inventory to post adjustments; each change creates an inventory movement. Supplier-managed quantities are informational and cannot be manually reserved or adjusted.
6. Publish products by setting the product, category, and at least one variant to active.

Product images are stored on Laravel's `public` disk under `products/`; ensure the public storage link exists (`php artisan storage:link`) in each deployment. Product archival uses soft deletion; category and offer removal preserve relationships by rejecting deletion or setting the offer inactive.

Supplier API synchronization, customer checkout, and payment gateway operations are not enabled in Phase 3.
