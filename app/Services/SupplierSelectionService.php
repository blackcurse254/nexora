<?php

namespace App\Services;

use App\DTO\SupplierOfferSelection;
use App\Enums\CommonStatus;
use App\Enums\InventoryType;
use App\Enums\StockStatus;
use App\Models\ProductVariant;
use App\Models\SupplierOffer;

class SupplierSelectionService
{
    public function __construct(
        private readonly bool $preferReliability = true,
    ) {
    }

    public function select(ProductVariant $variant, int $quantity = 1): ?SupplierOfferSelection
    {
        /** @var list<SupplierOffer> $offers */
        $offers = SupplierOffer::query()
            ->with('supplier')
            ->where('product_variant_id', $variant->id)
            ->where('status', CommonStatus::ACTIVE)
            ->whereHas('supplier', fn ($query) => $query->where('status', CommonStatus::ACTIVE))
            ->get()
            ->filter(function (SupplierOffer $offer) use ($quantity) {
                if ($offer->stock_status === StockStatus::OUT_OF_STOCK) {
                    return false;
                }

                if ($offer->inventory_type === InventoryType::UNLIMITED) {
                    return true;
                }

                return $offer->available_quantity >= $quantity;
            })
            ->values()
            ->all();

        if ($offers === []) {
            return null;
        }

        usort($offers, function (SupplierOffer $left, SupplierOffer $right) {
            $supplierPriority = $left->supplier->priority <=> $right->supplier->priority;
            if ($supplierPriority !== 0) {
                return $supplierPriority;
            }

            $offerPriority = $left->priority <=> $right->priority;
            if ($offerPriority !== 0) {
                return $offerPriority;
            }

            if ($left->currency === $right->currency) {
                $cost = $this->compareDecimal((string) $left->wholesale_cost, (string) $right->wholesale_cost);
                if ($cost !== 0) {
                    return $cost;
                }
            }

            return $left->id <=> $right->id;
        });

        $selected = $offers[0];

        return new SupplierOfferSelection(
            $selected,
            $this->preferReliability
                ? 'Selected by supplier and offer reliability priority.'
                : 'Selected by configured priority and wholesale cost policy.',
        );
    }

    private function compareDecimal(string $left, string $right): int
    {
        [$leftWhole, $leftFraction] = array_pad(explode('.', $left, 2), 2, '0');
        [$rightWhole, $rightFraction] = array_pad(explode('.', $right, 2), 2, '0');
        $leftFraction = str_pad($leftFraction, 4, '0');
        $rightFraction = str_pad($rightFraction, 4, '0');
        $leftWhole = str_pad(ltrim($leftWhole, '0') ?: '0', 20, '0', STR_PAD_LEFT);
        $rightWhole = str_pad(ltrim($rightWhole, '0') ?: '0', 20, '0', STR_PAD_LEFT);

        $leftNormalized = $leftWhole.'.'.$leftFraction;
        $rightNormalized = $rightWhole.'.'.$rightFraction;

        return $leftNormalized === $rightNormalized ? 0 : ($leftNormalized < $rightNormalized ? -1 : 1);
    }
}
