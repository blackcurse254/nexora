<?php

namespace App\Models;

use App\Enums\FulfillmentStatus;
use App\Enums\FulfillmentType;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class Fulfillment extends Model
{
    use HasFactory;

    protected $fillable = [
        'order_item_id', 'supplier_id', 'method', 'status', 'delivery_payload',
        'delivery_reference', 'failure_reason', 'started_at', 'completed_at',
    ];

    protected $hidden = ['delivery_payload', 'delivery_reference', 'failure_reason'];

    protected function casts(): array
    {
        return [
            'method' => FulfillmentType::class,
            'status' => FulfillmentStatus::class,
            'delivery_payload' => 'encrypted',
            'delivery_reference' => 'encrypted',
            'started_at' => 'datetime',
            'completed_at' => 'datetime',
        ];
    }

    public function orderItem(): BelongsTo
    {
        return $this->belongsTo(OrderItem::class);
    }

    public function supplier(): BelongsTo
    {
        return $this->belongsTo(Supplier::class);
    }
}
