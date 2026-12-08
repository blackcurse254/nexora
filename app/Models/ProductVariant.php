<?php

namespace App\Models;

use App\Enums\CommonStatus;
use InvalidArgumentException;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

class ProductVariant extends Model
{
    use HasFactory;

    protected static function booted(): void
    {
        static::saving(function (ProductVariant $variant): void {
            if ($variant->currency !== config('commerce.retail_currency')) {
                throw new InvalidArgumentException('Retail prices must use the configured Toman currency.');
            }
        });
    }

    protected $fillable = [
        'product_id', 'name', 'sku', 'attributes', 'retail_price', 'currency', 'status',
    ];

    protected function casts(): array
    {
        return [
            'attributes' => 'array',
            'retail_price' => 'decimal:2',
            'status' => CommonStatus::class,
        ];
    }

    public function product(): BelongsTo
    {
        return $this->belongsTo(Product::class);
    }

    public function supplierOffers(): HasMany
    {
        return $this->hasMany(SupplierOffer::class);
    }

    public function orderItems(): HasMany
    {
        return $this->hasMany(OrderItem::class);
    }
}
