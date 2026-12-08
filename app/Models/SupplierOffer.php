<?php

namespace App\Models;

use App\Enums\CommonStatus;
use App\Enums\FulfillmentType;
use App\Enums\InventoryType;
use App\Enums\StockStatus;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class SupplierOffer extends Model
{
    use HasFactory;

    protected $fillable = [
        'supplier_id', 'product_variant_id', 'external_product_id', 'wholesale_cost',
        'currency', 'inventory_type', 'stock_quantity', 'available_quantity',
        'reserved_quantity', 'sold_quantity', 'stock_status', 'fulfillment_type',
        'priority', 'status', 'last_synced_at', 'last_successful_sync_at',
    ];

    protected function casts(): array
    {
        return [
            'wholesale_cost' => 'decimal:4',
            'inventory_type' => InventoryType::class,
            'stock_status' => StockStatus::class,
            'fulfillment_type' => FulfillmentType::class,
            'status' => CommonStatus::class,
            'stock_quantity' => 'integer',
            'available_quantity' => 'integer',
            'reserved_quantity' => 'integer',
            'sold_quantity' => 'integer',
            'priority' => 'integer',
            'last_synced_at' => 'datetime',
            'last_successful_sync_at' => 'datetime',
        ];
    }

    public function supplier(): BelongsTo
    {
        return $this->belongsTo(Supplier::class);
    }

    public function variant(): BelongsTo
    {
        return $this->belongsTo(ProductVariant::class, 'product_variant_id');
    }

    public function movements(): HasMany
    {
        return $this->hasMany(InventoryMovement::class);
    }

    public function transactions(): HasMany
    {
        return $this->hasMany(SupplierTransaction::class);
    }

    public function orderItems(): HasMany
    {
        return $this->hasMany(OrderItem::class);
    }
}
