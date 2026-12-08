<?php

namespace App\Enums;

enum InventoryType: string
{
    case LOCALLY_OWNED = 'locally_owned';
    case SUPPLIER_MANAGED = 'supplier_managed';
    case UNLIMITED = 'unlimited';
}
