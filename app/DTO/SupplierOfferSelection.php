<?php

namespace App\DTO;

use App\Models\SupplierOffer;

final readonly class SupplierOfferSelection
{
    public function __construct(
        public SupplierOffer $offer,
        public string $reason,
    ) {
    }
}
