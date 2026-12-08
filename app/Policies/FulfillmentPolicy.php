<?php

namespace App\Policies;

use App\Models\Fulfillment;
use App\Models\User;

class FulfillmentPolicy
{
    public function view(User $user, Fulfillment $fulfillment): bool
    {
        return $fulfillment->orderItem->order->user_id === $user->id;
    }

    public function update(User $user, Fulfillment $fulfillment): bool
    {
        return false;
    }
}
