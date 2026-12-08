<?php

namespace App\Integrations;

use App\Contracts\SupplierAdapter;
use App\Integrations\Suppliers\BirgenSupplierAdapter;
use App\Integrations\Suppliers\TunvnSupplierAdapter;
use App\Models\Supplier;

class SupplierAdapterFactory
{
    public function for(Supplier $supplier): SupplierAdapter
    {
        return match (strtoupper($supplier->code)) {
            'TUNVN' => new TunvnSupplierAdapter,
            'BIRGEN' => new BirgenSupplierAdapter,
            default => throw new \RuntimeException('No supplier adapter is configured for '.$supplier->code.'.'),
        };
    }
}
