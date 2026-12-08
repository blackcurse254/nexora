<?php

namespace Tests\Feature;

use App\Exceptions\InsufficientInventoryException;
use App\Exceptions\InvalidFulfillmentTransitionException;
use App\Exceptions\SupplierAdapterNotConfiguredException;
use App\Models\Category;
use App\Models\Coupon;
use App\Models\Fulfillment;
use App\Models\Order;
use App\Models\Product;
use App\Models\ProductVariant;
use App\Models\Supplier;
use App\Models\SupplierOffer;
use App\Models\User;
use App\Services\FulfillmentService;
use App\Services\InventoryService;
use App\Services\OrderService;
use App\Services\PaymentService;
use App\Services\SupplierSelectionService;
use App\Support\Money;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Gate;
use InvalidArgumentException;
use Tests\TestCase;

class MultiSupplierCommerceTest extends TestCase
{
    use RefreshDatabase;

    public function test_category_hierarchy_and_product_variant_relationships(): void
    {
        $parent = $this->category(['name' => 'Digital', 'slug' => 'digital']);
        $child = $this->category(['name' => 'AI', 'slug' => 'ai', 'parent_id' => $parent->id]);
        $product = $this->product($child);
        $variant = $this->variant($product);

        $this->assertTrue($child->parent->is($parent));
        $this->assertTrue($parent->children->first()->is($child));
        $this->assertTrue($product->category->is($child));
        $this->assertTrue($variant->product->is($product));
    }

    public function test_variant_supports_multiple_supplier_offers(): void
    {
        $variant = $this->variant();
        $tunvn = $this->supplier('TUNVN', 'tunvn', 10);
        $birgen = $this->supplier('Birgen', 'birgen', 20);

        $first = $this->offer($tunvn, $variant, '10.5000');
        $second = $this->offer($birgen, $variant, '11.2500');

        $this->assertCount(2, $variant->supplierOffers);
        $this->assertEquals('10.5000', $first->wholesale_cost);
        $this->assertEquals('11.2500', $second->wholesale_cost);
        $this->assertNotEquals((string) $variant->retail_price, (string) $first->wholesale_cost);
    }

    public function test_supplier_activation_and_offer_availability_are_enforced(): void
    {
        $variant = $this->variant();
        $supplier = $this->supplier('TUNVN', 'tunvn', 10, 'inactive');
        $offer = $this->offer($supplier, $variant, '10.0000', 'inactive');

        $selected = app(SupplierSelectionService::class)->select($variant);
        $this->assertNull($selected);

        $supplier->status = 'active';
        $supplier->save();
        $offer->status = 'active';
        $offer->stock_status = 'out_of_stock';
        $offer->save();

        $this->assertNull(app(SupplierSelectionService::class)->select($variant));

        $offer->stock_status = 'in_stock';
        $offer->available_quantity = 1;
        $offer->save();

        $this->assertNotNull(app(SupplierSelectionService::class)->select($variant));
    }

    public function test_supplier_priority_is_used_before_reliability_ordering(): void
    {
        $variant = $this->variant();
        $higherPriority = $this->supplier('Priority High', 'priority-high', 10);
        $lowerPriority = $this->supplier('Priority Low', 'priority-low', 50);
        $this->offer($higherPriority, $variant, '12.0000');
        $this->offer($lowerPriority, $variant, '8.0000');

        $selected = app(SupplierSelectionService::class)->select($variant);

        $this->assertTrue($selected->offer->supplier->is($higherPriority));
        $this->assertStringContainsString('reliability priority', $selected->reason);
    }

    public function test_foreign_supplier_cost_is_preserved_without_implicit_conversion(): void
    {
        $variant = $this->variant();
        $supplier = $this->supplier();
        $this->offer($supplier, $variant, '10.0000', currency: 'USD');

        $order = app(OrderService::class)->create(
            null,
            [['variant_id' => $variant->id, 'quantity' => 1]],
        );

        $item = $order->items()->firstOrFail();
        $this->assertSame('IRT', $item->currency);
        $this->assertSame('USD', $item->supplier_currency);
        $this->assertSame('10.0000', (string) $item->supplier_cost_snapshot);
        $this->assertNull($item->exchange_rate_snapshot);
    }

    public function test_inventory_reservation_prevents_overselling_and_release_restores_stock(): void
    {
        $variant = $this->variant();
        $supplier = $this->supplier();
        $offer = $this->offer($supplier, $variant, '10.0000');
        $offer->available_quantity = 1;
        $offer->save();
        $inventory = app(InventoryService::class);

        $inventory->reserve($offer, 1);
        $offer->refresh();
        $this->assertSame(0, $offer->available_quantity);
        $this->assertSame(1, $offer->reserved_quantity);

        try {
            $inventory->reserve($offer, 1);
            $this->fail('Overselling should be prevented.');
        } catch (InsufficientInventoryException) {
            $this->assertTrue(true);
        }

        $inventory->release($offer, 1);
        $offer->refresh();
        $this->assertSame(1, $offer->available_quantity);
        $this->assertSame(0, $offer->reserved_quantity);
    }

    public function test_unlimited_inventory_is_not_reserved(): void
    {
        $variant = $this->variant();
        $supplier = $this->supplier();
        $offer = $this->offer($supplier, $variant, '10.0000');
        $offer->inventory_type = 'unlimited';
        $offer->stock_status = 'unlimited';
        $offer->save();

        app(InventoryService::class)->reserve($offer, 100);
        $offer->refresh();

        $this->assertSame(0, $offer->reserved_quantity);
        $this->assertSame(0, $offer->sold_quantity);
    }

    public function test_supplier_managed_reported_stock_is_not_locally_reserved(): void
    {
        $variant = $this->variant();
        $supplier = $this->supplier();
        $offer = $this->offer($supplier, $variant);
        $offer->inventory_type = 'supplier_managed';
        $offer->available_quantity = 2;
        $offer->save();

        try {
            app(InventoryService::class)->reserve($offer, 2);
            $this->fail('Supplier-reported stock must be confirmed before accepting an order.');
        } catch (SupplierAdapterNotConfiguredException) {
            $this->assertTrue(true);
        }

        $offer->refresh();
        $this->assertSame(2, $offer->available_quantity);
        $this->assertSame(0, $offer->reserved_quantity);
        $this->assertSame(0, $offer->movements()->count());

        try {
            app(OrderService::class)->create(
                null,
                [['variant_id' => $variant->id, 'quantity' => 1]],
            );
            $this->fail('An order must not be accepted against unconfirmed supplier stock.');
        } catch (SupplierAdapterNotConfiguredException) {
            $this->assertSame(0, Order::query()->count());
        }
    }

    public function test_order_items_store_immutable_price_and_supplier_snapshots(): void
    {
        $user = User::factory()->create();
        $variant = $this->variant(retailPrice: '199.00');
        $supplier = $this->supplier();
        $offer = $this->offer($supplier, $variant, '120.5000');

        $order = app(OrderService::class)->create(
            $user->id,
            [['variant_id' => $variant->id, 'quantity' => 2]],
            'IRT',
            '10.00',
            'order-idempotency-test',
        );

        $item = $order->items()->firstOrFail();
        $this->assertSame('398.00', (string) $order->subtotal);
        $this->assertSame('388.00', (string) $order->total_amount);
        $this->assertSame('199.00', (string) $item->retail_unit_price);
        $this->assertSame('120.5000', (string) $item->supplier_cost_snapshot);
        $this->assertTrue($item->supplier->is($supplier));

        $variant->update(['retail_price' => '299.00']);
        $offer->update(['wholesale_cost' => '220.5000']);

        $item->refresh();
        $this->assertSame('199.00', (string) $item->retail_unit_price);
        $this->assertSame('120.5000', (string) $item->supplier_cost_snapshot);
    }

    public function test_order_idempotency_returns_the_existing_order(): void
    {
        $variant = $this->variant();
        $supplier = $this->supplier();
        $this->offer($supplier, $variant, '10.0000');
        $service = app(OrderService::class);

        $first = $service->create(null, [['variant_id' => $variant->id, 'quantity' => 1]], idempotencyKey: 'same-order-key');
        $second = $service->create(null, [['variant_id' => $variant->id, 'quantity' => 1]], idempotencyKey: 'same-order-key');

        $this->assertTrue($first->is($second));
        $this->assertSame(1, Order::query()->where('idempotency_key', 'same-order-key')->count());
    }

    public function test_payment_idempotency_and_verified_confirmation(): void
    {
        $order = $this->order();
        $service = app(PaymentService::class);

        $first = $service->createPending($order, 'test-gateway', 'payment-key');
        $second = $service->createPending($order, 'test-gateway', 'payment-key');
        $this->assertTrue($first->is($second));

        try {
            $service->confirmVerified($first, 'ref-1', ['verified' => false]);
            $this->fail('Unverified payment confirmation should be rejected.');
        } catch (InvalidArgumentException) {
            $this->assertTrue(true);
        }

        $confirmed = $service->confirmVerified($first, 'ref-1', ['verified' => true, 'gateway' => 'test']);
        $order->refresh();

        $this->assertSame('paid', $confirmed->status->value);
        $this->assertSame('paid', $order->payment_status->value);
    }

    public function test_fulfillment_state_transitions_and_secure_payload_storage(): void
    {
        $order = $this->order();
        $item = $order->items()->firstOrFail();
        $fulfillment = $item->fulfillments()->create([
            'supplier_id' => $item->supplier_id,
            'method' => 'manual',
            'status' => 'pending',
        ]);
        $service = app(FulfillmentService::class);

        $processing = $service->markProcessing($fulfillment);
        $completed = $service->complete($processing, ['code' => 'SECRET-CODE'], 'manual-ref');

        $this->assertSame('completed', $completed->status->value);
        $rawPayload = DB::table('fulfillments')->where('id', $completed->id)->value('delivery_payload');
        $this->assertNotSame(json_encode(['code' => 'SECRET-CODE']), $rawPayload);
        $this->assertStringContainsString('SECRET-CODE', (string) $completed->delivery_payload);

        try {
            $service->markProcessing($completed);
            $this->fail('An invalid fulfillment transition should be rejected.');
        } catch (InvalidFulfillmentTransitionException) {
            $this->assertTrue(true);
        }
    }

    public function test_supplier_credentials_are_encrypted_and_hidden(): void
    {
        $supplier = $this->supplier();
        $supplier->encrypted_credentials = ['api_key' => 'super-secret'];
        $supplier->save();
        $supplier->refresh();

        $raw = DB::table('suppliers')->where('id', $supplier->id)->value('encrypted_credentials');
        $this->assertNotSame('super-secret', $raw);
        $this->assertSame('super-secret', $supplier->encrypted_credentials['api_key']);
        $this->assertArrayNotHasKey('encrypted_credentials', $supplier->toArray());
    }

    public function test_authorization_prevents_other_users_from_viewing_orders_and_fulfillments(): void
    {
        $owner = User::factory()->create();
        $other = User::factory()->create();
        $order = $this->order($owner);
        $fulfillment = $order->items()->firstOrFail()->fulfillments()->create([
            'supplier_id' => $order->items()->firstOrFail()->supplier_id,
            'method' => 'manual',
            'status' => 'pending',
        ]);

        $this->assertTrue(Gate::forUser($owner)->allows('view', $order));
        $this->assertFalse(Gate::forUser($other)->allows('view', $order));
        $this->assertTrue(Gate::forUser($owner)->allows('view', $fulfillment));
        $this->assertFalse(Gate::forUser($other)->allows('view', $fulfillment));
    }

    public function test_coupon_can_be_created_with_explicit_currency(): void
    {
        $coupon = Coupon::create([
            'code' => 'WELCOME10',
            'type' => 'fixed',
            'value' => '10.00',
            'currency' => 'IRT',
            'minimum_subtotal' => '50.00',
            'status' => 'active',
        ]);

        $this->assertSame('IRT', $coupon->currency);
        $this->assertSame('10.00', (string) $coupon->value);
    }

    public function test_customer_retail_prices_and_orders_reject_non_toman_currency(): void
    {
        $this->expectException(InvalidArgumentException::class);
        $this->variant(currency: 'USD');
    }

    public function test_money_multiplication_rejects_integer_overflow(): void
    {
        $this->expectException(InvalidArgumentException::class);
        Money::multiply('100000000000000.00', PHP_INT_MAX);
    }

    public function test_audit_history_restricts_deletion_of_orders_suppliers_offers_and_products(): void
    {
        $order = $this->order();
        $item = $order->items()->firstOrFail();
        $supplier = Supplier::query()->findOrFail($item->supplier_id);
        $offer = SupplierOffer::query()->findOrFail($item->supplier_offer_id);
        $product = $item->variant->product;

        app(PaymentService::class)->createPending($order, 'audit-gateway');
        $supplier->transactions()->create([
            'supplier_offer_id' => $offer->id,
            'order_id' => $order->id,
            'operation' => 'order',
            'status' => 'pending',
        ]);

        $this->assertDeletionRestricted(fn () => DB::table('orders')->where('id', $order->id)->delete());
        $this->assertDeletionRestricted(fn () => DB::table('order_items')->where('id', $item->id)->delete());
        $this->assertDeletionRestricted(fn () => DB::table('suppliers')->where('id', $supplier->id)->delete());
        $this->assertDeletionRestricted(fn () => DB::table('supplier_offers')->where('id', $offer->id)->delete());
        $this->assertDeletionRestricted(fn () => DB::table('products')->where('id', $product->id)->delete());

        $this->assertDatabaseHas('payments', ['order_id' => $order->id]);
        $this->assertDatabaseHas('fulfillments', ['order_item_id' => $item->id]);
        $this->assertDatabaseHas('inventory_movements', ['supplier_offer_id' => $offer->id]);
        $this->assertDatabaseHas('supplier_transactions', ['supplier_id' => $supplier->id]);
    }

    private function category(array $attributes = []): Category
    {
        return Category::create(array_merge([
            'name' => 'Digital',
            'slug' => 'digital-'.uniqid(),
            'status' => 'active',
        ], $attributes));
    }

    private function product(?Category $category = null): Product
    {
        $category ??= $this->category();

        return Product::create([
            'category_id' => $category->id,
            'name' => 'NEXORA Product',
            'slug' => 'nexora-product-'.uniqid(),
            'status' => 'active',
            'is_featured' => false,
        ]);
    }

    private function variant(
        ?Product $product = null,
        string $currency = 'IRT',
        string $retailPrice = '100.00',
    ): ProductVariant {
        $product ??= $this->product();

        return ProductVariant::create([
            'product_id' => $product->id,
            'name' => 'One Month',
            'sku' => 'SKU-'.uniqid(),
            'attributes' => ['duration' => '1 month'],
            'retail_price' => $retailPrice,
            'currency' => $currency,
            'status' => 'active',
        ]);
    }

    private function supplier(
        string $name = 'Test Supplier',
        string $code = 'test-supplier',
        int $priority = 100,
        string $status = 'active',
    ): Supplier {
        return Supplier::create([
            'name' => $name,
            'code' => $code.'-'.uniqid(),
            'integration_type' => 'manual',
            'status' => $status,
            'priority' => $priority,
            'configuration' => [],
            'encrypted_credentials' => [],
        ]);
    }

    private function offer(
        Supplier $supplier,
        ProductVariant $variant,
        string $wholesaleCost = '80.0000',
        string $status = 'active',
        string $currency = 'IRT',
    ): SupplierOffer {
        return SupplierOffer::create([
            'supplier_id' => $supplier->id,
            'product_variant_id' => $variant->id,
            'external_product_id' => 'EXT-'.uniqid(),
            'wholesale_cost' => $wholesaleCost,
            'currency' => $currency,
            'inventory_type' => 'locally_owned',
            'stock_quantity' => 10,
            'available_quantity' => 10,
            'stock_status' => 'in_stock',
            'fulfillment_type' => 'manual',
            'priority' => 100,
            'status' => $status,
        ]);
    }

    private function order(?User $user = null): Order
    {
        $user ??= User::factory()->create();
        $variant = $this->variant(retailPrice: '100.00');
        $supplier = $this->supplier();
        $this->offer($supplier, $variant, '80.0000');

        return app(OrderService::class)->create(
            $user->id,
            [['variant_id' => $variant->id, 'quantity' => 1]],
        );
    }

    private function assertDeletionRestricted(callable $delete): void
    {
        try {
            $delete();
            $this->fail('Deleting a record with retained audit history must be restricted.');
        } catch (QueryException) {
            $this->assertTrue(true);
        }
    }
}
