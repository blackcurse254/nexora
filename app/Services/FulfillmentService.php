<?php

namespace App\Services;

use App\Enums\FulfillmentStatus;
use App\Exceptions\InvalidFulfillmentTransitionException;
use App\Models\Fulfillment;
use Illuminate\Support\Facades\DB;

class FulfillmentService
{
    public function markProcessing(Fulfillment $fulfillment): Fulfillment
    {
        return $this->transition($fulfillment, FulfillmentStatus::PROCESSING, [
            FulfillmentStatus::PENDING->value,
            FulfillmentStatus::FAILED->value,
        ], ['started_at' => now()]);
    }

    public function complete(Fulfillment $fulfillment, array $deliveryPayload, ?string $deliveryReference = null): Fulfillment
    {
        return $this->transition($fulfillment, FulfillmentStatus::COMPLETED, [
            FulfillmentStatus::PROCESSING->value,
        ], [
            'delivery_payload' => json_encode($deliveryPayload, JSON_UNESCAPED_UNICODE),
            'delivery_reference' => $deliveryReference,
            'completed_at' => now(),
        ]);
    }

    public function fail(Fulfillment $fulfillment, string $reason): Fulfillment
    {
        return $this->transition($fulfillment, FulfillmentStatus::FAILED, [
            FulfillmentStatus::PENDING->value,
            FulfillmentStatus::PROCESSING->value,
        ], ['failure_reason' => $reason, 'completed_at' => null]);
    }

    public function cancel(Fulfillment $fulfillment): Fulfillment
    {
        return $this->transition($fulfillment, FulfillmentStatus::CANCELLED, [
            FulfillmentStatus::PENDING->value,
            FulfillmentStatus::PROCESSING->value,
        ], ['completed_at' => now()]);
    }

    public function refund(Fulfillment $fulfillment): Fulfillment
    {
        return $this->transition($fulfillment, FulfillmentStatus::REFUNDED, [
            FulfillmentStatus::COMPLETED->value,
            FulfillmentStatus::CANCELLED->value,
        ], ['completed_at' => now()]);
    }

    private function transition(
        Fulfillment $fulfillment,
        FulfillmentStatus $target,
        array $allowedSourceValues,
        array $attributes,
    ): Fulfillment {
        return DB::transaction(function () use ($fulfillment, $target, $allowedSourceValues, $attributes) {
            $locked = Fulfillment::query()->lockForUpdate()->findOrFail($fulfillment->id);
            if (! in_array($locked->status->value, $allowedSourceValues, true)) {
                throw new InvalidFulfillmentTransitionException(
                    'Fulfillment cannot transition from '.$locked->status->value.' to '.$target->value.'.',
                );
            }

            $locked->status = $target;
            $locked->fill($attributes);
            $locked->save();

            $locked->orderItem->order->fulfillment_status = $target;
            $locked->orderItem->order->save();

            return $locked->refresh();
        });
    }
}
