<?php

namespace App\Models;

use App\Enums\SupplierTransactionStatus;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class SupplierTransaction extends Model
{
    use HasFactory;

    protected $fillable = [
        'supplier_id', 'supplier_offer_id', 'order_id', 'operation', 'status',
        'reference', 'request_summary', 'response_summary', 'error_message',
    ];

    protected $hidden = ['request_summary', 'response_summary', 'error_message'];

    protected function casts(): array
    {
        return [
            'status' => SupplierTransactionStatus::class,
        ];
    }

    public function supplier(): BelongsTo
    {
        return $this->belongsTo(Supplier::class);
    }

    public function offer(): BelongsTo
    {
        return $this->belongsTo(SupplierOffer::class, 'supplier_offer_id');
    }

    public function order(): BelongsTo
    {
        return $this->belongsTo(Order::class);
    }
}
