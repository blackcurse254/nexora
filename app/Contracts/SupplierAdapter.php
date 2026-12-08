<?php

namespace App\Contracts;

use App\Models\Order;
use App\Models\SupplierOffer;

interface SupplierAdapter
{
    public function fetchProducts(): array;

    public function fetchPrices(SupplierOffer $offer): array;

    public function checkStock(SupplierOffer $offer): int|array|null;

    public function createOrder(Order $order, SupplierOffer $offer): array;

    public function checkOrderStatus(Order $order): array;

    public function receiveDeliveryInformation(Order $order): array;
}
