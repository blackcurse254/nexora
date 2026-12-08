<?php

namespace App\Models;

use App\Enums\CommonStatus;
use App\Enums\CouponType;
use InvalidArgumentException;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;

class Coupon extends Model
{
    use HasFactory;

    protected static function booted(): void
    {
        static::saving(function (Coupon $coupon): void {
            if ($coupon->currency !== config('commerce.retail_currency')) {
                throw new InvalidArgumentException('Customer coupons must use the configured Toman currency.');
            }
        });
    }

    protected $fillable = [
        'code', 'type', 'value', 'currency', 'minimum_subtotal', 'usage_limit',
        'used_count', 'starts_at', 'expires_at', 'status',
    ];

    protected function casts(): array
    {
        return [
            'type' => CouponType::class,
            'value' => 'decimal:2',
            'minimum_subtotal' => 'decimal:2',
            'usage_limit' => 'integer',
            'used_count' => 'integer',
            'starts_at' => 'datetime',
            'expires_at' => 'datetime',
            'status' => CommonStatus::class,
        ];
    }
}
