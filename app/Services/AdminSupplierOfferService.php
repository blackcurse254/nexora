<?php

namespace App\Services;

use App\Enums\InventoryType;
use App\Enums\StockStatus;
use App\Models\SupplierOffer;
use Illuminate\Validation\ValidationException;

class AdminSupplierOfferService
{
    public function save(array $data, ?SupplierOffer $offer = null): SupplierOffer
    {
        $inventoryType = $data['inventory_type'];

        $currentInventoryType = $offer?->inventory_type?->value;
        if ($offer && $currentInventoryType !== $inventoryType) {
            if (
                $offer->available_quantity > 0
                || $offer->reserved_quantity > 0
                || $offer->sold_quantity > 0
                || $offer->movements()->exists()
            ) {
                throw ValidationException::withMessages([
                    'inventory_type' => 'نوع موجودی دارای سابقهٔ رزرو یا فروش قابل تغییر نیست.',
                ]);
            }
        }

        $attributes = [
            'supplier_id' => $data['supplier_id'],
            'product_variant_id' => $data['product_variant_id'],
            'external_product_id' => $data['external_product_id'] ?? null,
            'wholesale_cost' => $data['wholesale_cost'],
            'currency' => strtoupper($data['currency']),
            'inventory_type' => $inventoryType,
            'fulfillment_type' => $data['fulfillment_type'],
            'priority' => $data['priority'],
            'status' => $data['status'],
        ];

        if (! $offer) {
            $attributes += [
                'stock_quantity' => null,
                'available_quantity' => 0,
                'reserved_quantity' => 0,
                'sold_quantity' => 0,
                'stock_status' => $inventoryType === InventoryType::UNLIMITED->value
                    ? StockStatus::UNLIMITED->value
                    : StockStatus::OUT_OF_STOCK->value,
            ];

            return SupplierOffer::query()->create($attributes);
        }

        if ($inventoryType !== InventoryType::LOCALLY_OWNED->value) {
            $attributes['stock_quantity'] = $offer->stock_quantity;
            $attributes['available_quantity'] = $offer->available_quantity;
            $attributes['reserved_quantity'] = 0;
            $attributes['sold_quantity'] = $offer->sold_quantity;
            $attributes['stock_status'] = $inventoryType === InventoryType::UNLIMITED->value
                ? StockStatus::UNLIMITED->value
                : $offer->stock_status->value;
        }

        $offer->update($attributes);

        return $offer->refresh();
    }
}
