<?php

namespace App\Integrations\Suppliers;

use App\Contracts\SupplierAdapter;
use App\Exceptions\SupplierAdapterNotConfiguredException;
use App\Models\Order;
use App\Models\SupplierOffer;

class BirgenSupplierAdapter implements SupplierAdapter
{
    public function fetchProducts(): array
    {
        throw new SupplierAdapterNotConfiguredException('The Birgen supplier adapter is not configured.');
    }

    public function fetchPrices(SupplierOffer $offer): array
    {
        throw new SupplierAdapterNotConfiguredException('The Birgen supplier adapter is not configured.');
    }

    public function checkStock(SupplierOffer $offer): int|array|null
    {
        throw new SupplierAdapterNotConfiguredException('The Birgen supplier adapter is not configured.');
    }

    public function createOrder(Order $order, SupplierOffer $offer): array
    {
        throw new SupplierAdapterNotConfiguredException('The Birgen supplier adapter is not configured.');
    }

    public function checkOrderStatus(Order $order): array
    {
        throw new SupplierAdapterNotConfiguredException('The Birgen supplier adapter is not configured.');
    }

    public function receiveDeliveryInformation(Order $order): array
    {
        throw new SupplierAdapterNotConfiguredException('The Birgen supplier adapter is not configured.');
    }
}
