<?php

namespace App\Enums;

enum InventoryMovementType: string
{
    case STOCK_ADDED = 'stock_added';
    case STOCK_REDUCED = 'stock_reduced';
    case RESERVED = 'reserved';
    case RELEASED = 'reservation_released';
    case SOLD = 'sold';
    case ADJUSTMENT = 'adjustment';
}
