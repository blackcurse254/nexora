<?php

namespace App\Services;

use App\Enums\FulfillmentStatus;
use App\Enums\FulfillmentType;
use App\Enums\OrderStatus;
use App\Enums\PaymentStatus;
use App\Models\Order;
use App\Models\ProductVariant;
use App\Support\Money;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class OrderService
{
    public function __construct(
        private readonly SupplierSelectionService $supplierSelection,
        private readonly InventoryService $inventory,
    ) {
    }

    /**
     * @param  array<int, array{variant_id:int, quantity:int}>  $lines
     */
    public function create(
        ?int $userId,
        array $lines,
        string $currency = 'IRT',
        string $discountAmount = '0.00',
        ?string $idempotencyKey = null,
    ): Order {
        if ($currency !== config('commerce.retail_currency')) {
            throw new \InvalidArgumentException('Customer orders must use the configured Toman currency.');
        }

        if ($idempotencyKey) {
            $existing = Order::query()->where('idempotency_key', $idempotencyKey)->first();
            if ($existing) {
                return $existing;
            }
        }
        if ($lines === []) {
            throw new \InvalidArgumentException('An order must contain at least one item.');
        }

        return DB::transaction(function () use ($userId, $lines, $currency, $discountAmount, $idempotencyKey) {
            $subtotalMinor = 0;
            $snapshots = [];

            foreach ($lines as $line) {
                $quantity = (int) ($line['quantity'] ?? 0);
                if ($quantity < 1) {
                    throw new \InvalidArgumentException('Order item quantity must be positive.');
                }

                /** @var ProductVariant $variant */
                $variant = ProductVariant::query()
                    ->with(['product', 'supplierOffers.supplier'])
                    ->lockForUpdate()
                    ->findOrFail($line['variant_id']);

                if ($variant->currency !== $currency) {
                    throw new \InvalidArgumentException('Order currency must match the product variant currency.');
                }

                $selection = $this->supplierSelection->select($variant, $quantity);
                if (! $selection) {
                    throw new \RuntimeException('No eligible supplier offer is available for the selected variant.');
                }

                $offer = $selection->offer;
                $unitPriceMinor = Money::toMinorUnits((string) $variant->retail_price);
                if ($unitPriceMinor > 0 && $quantity > intdiv(PHP_INT_MAX - $subtotalMinor, $unitPriceMinor)) {
                    throw new \InvalidArgumentException('Order total exceeds the supported monetary range.');
                }

                $subtotalMinor += $unitPriceMinor * $quantity;
                $snapshots[] = [
                    'variant' => $variant,
                    'offer' => $offer,
                    'quantity' => $quantity,
                ];
            }

            $subtotal = Money::fromMinorUnits($subtotalMinor);
            $discountMinor = min(Money::toMinorUnits($discountAmount), $subtotalMinor);
            $total = Money::fromMinorUnits($subtotalMinor - $discountMinor);

            $order = Order::query()->create([
                'order_number' => $this->uniqueOrderNumber(),
                'user_id' => $userId,
                'subtotal' => $subtotal,
                'discount_amount' => Money::fromMinorUnits($discountMinor),
                'total_amount' => $total,
                'currency' => $currency,
                'payment_status' => PaymentStatus::PENDING,
                'order_status' => OrderStatus::PENDING,
                'fulfillment_status' => FulfillmentStatus::PENDING,
                'idempotency_key' => $idempotencyKey,
            ]);

            foreach ($snapshots as $snapshot) {
                /** @var ProductVariant $variant */
                $variant = $snapshot['variant'];
                $offer = $snapshot['offer'];
                $quantity = $snapshot['quantity'];

                $item = $order->items()->create([
                    'product_variant_id' => $variant->id,
                    'supplier_offer_id' => $offer->id,
                    'supplier_id' => $offer->supplier_id,
                    'product_name' => $variant->product->name,
                    'variant_name' => $variant->name,
                    'sku' => $variant->sku,
                    'quantity' => $quantity,
                    'retail_unit_price' => $variant->retail_price,
                    'supplier_cost_snapshot' => $offer->wholesale_cost,
                    'currency' => $currency,
                    'supplier_currency' => $offer->currency,
                    'exchange_rate_snapshot' => $offer->currency === $currency ? '1.00000000' : null,
                ]);

                $this->inventory->reserve($offer, $quantity, $item, $userId);

                $order->fulfillment_status = FulfillmentStatus::PENDING;
                $order->save();

                $item->fulfillments()->create([
                    'supplier_id' => $offer->supplier_id,
                    'method' => $offer->fulfillment_type,
                    'status' => FulfillmentStatus::PENDING,
                ]);
            }

            return $order->load(['items.variant.product', 'items.offer.supplier', 'items.fulfillments']);
        });
    }

    private function uniqueOrderNumber(): string
    {
        do {
            $number = 'NX'.now()->format('ymd').'-'.Str::upper(Str::random(8));
        } while (Order::query()->where('order_number', $number)->exists());

        return $number;
    }
}
