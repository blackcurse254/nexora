<?php

namespace App\Models;

use App\Enums\CommonStatus;
use App\Enums\SupplierIntegrationType;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

class Supplier extends Model
{
    use HasFactory;

    protected $fillable = [
        'name', 'code', 'description', 'integration_type', 'status', 'priority',
        'contact_information', 'encrypted_credentials', 'configuration',
    ];

    protected $hidden = ['encrypted_credentials'];

    protected function casts(): array
    {
        return [
            'integration_type' => SupplierIntegrationType::class,
            'status' => CommonStatus::class,
            'priority' => 'integer',
            'contact_information' => 'array',
            'encrypted_credentials' => 'encrypted:array',
            'configuration' => 'array',
        ];
    }

    public function offers(): HasMany
    {
        return $this->hasMany(SupplierOffer::class);
    }

    public function transactions(): HasMany
    {
        return $this->hasMany(SupplierTransaction::class);
    }

    public function fulfillments(): HasMany
    {
        return $this->hasMany(Fulfillment::class);
    }
}
