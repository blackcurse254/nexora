<?php

namespace App\Services;

use App\Enums\InventoryMovementType;
use App\Enums\InventoryType;
use App\Enums\StockStatus;
use App\Exceptions\InsufficientInventoryException;
use App\Exceptions\SupplierAdapterNotConfiguredException;
use App\Models\InventoryMovement;
use App\Models\OrderItem;
use App\Models\SupplierOffer;
use Illuminate\Support\Facades\DB;

class InventoryService
{
    public function reserve(SupplierOffer $offer, int $quantity, ?OrderItem $orderItem = null, ?int $createdBy = null): SupplierOffer
    {
        if ($quantity < 1) {
            throw new \InvalidArgumentException('Reservation quantity must be positive.');
        }

        return DB::transaction(function () use ($offer, $quantity, $orderItem, $createdBy) {
            /** @var SupplierOffer $lockedOffer */
            $lockedOffer = SupplierOffer::query()->lockForUpdate()->findOrFail($offer->id);

            if ($lockedOffer->inventory_type === InventoryType::SUPPLIER_MANAGED) {
                throw new SupplierAdapterNotConfiguredException(
                    'Supplier-managed stock must be confirmed by its supplier before an order can be accepted.',
                );
            }

            if ($lockedOffer->inventory_type === InventoryType::LOCALLY_OWNED) {
                if ($lockedOffer->available_quantity < $quantity) {
                    throw new InsufficientInventoryException('Not enough available inventory to reserve.');
                }

                $reserved = SupplierOffer::query()
                    ->whereKey($lockedOffer->id)
                    ->where('inventory_type', InventoryType::LOCALLY_OWNED->value)
                    ->where('available_quantity', '>=', $quantity)
                    ->update([
                        'available_quantity' => DB::raw('available_quantity - '.$quantity),
                        'reserved_quantity' => DB::raw('reserved_quantity + '.$quantity),
                    ]);

                if ($reserved !== 1) {
                    throw new InsufficientInventoryException('Not enough available inventory to reserve.');
                }

                $lockedOffer->refresh();
                $lockedOffer->stock_status = $lockedOffer->available_quantity > 0
                    ? StockStatus::LIMITED
                    : StockStatus::OUT_OF_STOCK;
                $lockedOffer->save();

                $this->movement(
                    $lockedOffer,
                    InventoryMovementType::RESERVED,
                    $quantity,
                    $orderItem?->id,
                    $createdBy,
                    'Order inventory reservation',
                );
            }

            return $lockedOffer->refresh();
        });
    }

    public function release(SupplierOffer $offer, int $quantity, ?OrderItem $orderItem = null, ?int $createdBy = null): SupplierOffer
    {
        if ($quantity < 1) {
            throw new \InvalidArgumentException('Release quantity must be positive.');
        }

        return DB::transaction(function () use ($offer, $quantity, $orderItem, $createdBy) {
            /** @var SupplierOffer $lockedOffer */
            $lockedOffer = SupplierOffer::query()->lockForUpdate()->findOrFail($offer->id);

            if ($lockedOffer->inventory_type !== InventoryType::LOCALLY_OWNED) {
                return $lockedOffer;
            }

            if ($lockedOffer->reserved_quantity < $quantity) {
                throw new InsufficientInventoryException('Cannot release more reserved inventory than exists.');
            }

            $lockedOffer->reserved_quantity -= $quantity;
            $lockedOffer->available_quantity += $quantity;
            $lockedOffer->stock_status = StockStatus::LIMITED;
            $lockedOffer->save();

            $this->movement(
                $lockedOffer,
                InventoryMovementType::RELEASED,
                $quantity,
                $orderItem?->id,
                $createdBy,
                'Order reservation released',
            );

            return $lockedOffer->refresh();
        });
    }

    public function sell(SupplierOffer $offer, int $quantity, ?OrderItem $orderItem = null, ?int $createdBy = null): SupplierOffer
    {
        if ($quantity < 1) {
            throw new \InvalidArgumentException('Sale quantity must be positive.');
        }

        return DB::transaction(function () use ($offer, $quantity, $orderItem, $createdBy) {
            /** @var SupplierOffer $lockedOffer */
            $lockedOffer = SupplierOffer::query()->lockForUpdate()->findOrFail($offer->id);

            if ($lockedOffer->inventory_type === InventoryType::LOCALLY_OWNED) {
                if ($lockedOffer->reserved_quantity < $quantity) {
                    throw new InsufficientInventoryException('No matching reservation exists for this sale.');
                }

                $lockedOffer->reserved_quantity -= $quantity;
                $lockedOffer->sold_quantity += $quantity;
                $lockedOffer->save();

                $this->movement(
                    $lockedOffer,
                    InventoryMovementType::SOLD,
                    $quantity,
                    $orderItem?->id,
                    $createdBy,
                    'Reserved inventory converted to sale',
                );
            }

            return $lockedOffer->refresh();
        });
    }

    public function adjust(SupplierOffer $offer, int $adjustment, string $reason, ?int $createdBy = null): SupplierOffer
    {
        return DB::transaction(function () use ($offer, $adjustment, $reason, $createdBy) {
            /** @var SupplierOffer $lockedOffer */
            $lockedOffer = SupplierOffer::query()->lockForUpdate()->findOrFail($offer->id);

            if ($lockedOffer->inventory_type !== InventoryType::LOCALLY_OWNED) {
                throw new \InvalidArgumentException('Only locally owned inventory can be adjusted.');
            }

            $newAvailable = $lockedOffer->available_quantity + $adjustment;
            if ($newAvailable < 0 || $newAvailable + $lockedOffer->reserved_quantity + $lockedOffer->sold_quantity > 4294967295) {
                throw new InsufficientInventoryException('Inventory adjustment would create an invalid stock quantity.');
            }

            $lockedOffer->available_quantity = $newAvailable;
            $lockedOffer->stock_quantity = $newAvailable + $lockedOffer->reserved_quantity + $lockedOffer->sold_quantity;
            $lockedOffer->stock_status = $newAvailable > 0 ? StockStatus::IN_STOCK : StockStatus::OUT_OF_STOCK;
            $lockedOffer->save();

            $this->movement(
                $lockedOffer,
                InventoryMovementType::ADJUSTMENT,
                $adjustment,
                null,
                $createdBy,
                $reason,
            );

            return $lockedOffer->refresh();
        });
    }

    private function movement(
        SupplierOffer $offer,
        InventoryMovementType $type,
        int $quantity,
        ?int $orderItemId,
        ?int $createdBy,
        string $reason,
    ): InventoryMovement {
        return $offer->movements()->create([
            'order_item_id' => $orderItemId,
            'type' => $type,
            'quantity' => $quantity,
            'available_after' => $offer->available_quantity,
            'reserved_after' => $offer->reserved_quantity,
            'sold_after' => $offer->sold_quantity,
            'reason' => $reason,
            'created_by' => $createdBy,
        ]);
    }
}
