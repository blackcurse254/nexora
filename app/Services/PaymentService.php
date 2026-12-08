<?php

namespace App\Services;

use App\Enums\PaymentStatus;
use App\Enums\OrderStatus;
use App\Models\Order;
use App\Models\Payment;
use Illuminate\Support\Facades\DB;
use InvalidArgumentException;

class PaymentService
{
    public function createPending(
        Order $order,
        string $gateway,
        ?string $idempotencyKey = null,
    ): Payment {
        if ($idempotencyKey) {
            $existing = Payment::query()->where('idempotency_key', $idempotencyKey)->first();
            if ($existing) {
                return $existing;
            }
        }

        return DB::transaction(function () use ($order, $gateway, $idempotencyKey) {
            return Payment::query()->create([
                'order_id' => $order->id,
                'amount' => $order->total_amount,
                'currency' => $order->currency,
                'gateway' => $gateway,
                'status' => PaymentStatus::PENDING,
                'idempotency_key' => $idempotencyKey,
            ]);
        });
    }

    public function confirmVerified(
        Payment $payment,
        string $transactionReference,
        array $verificationInformation,
    ): Payment {
        if (($verificationInformation['verified'] ?? false) !== true) {
            throw new InvalidArgumentException('A payment can only be confirmed from verified gateway confirmation.');
        }

        return DB::transaction(function () use ($payment, $transactionReference, $verificationInformation) {
            $locked = Payment::query()->lockForUpdate()->findOrFail($payment->id);

            if ($locked->status === PaymentStatus::PAID) {
                return $locked;
            }

            $locked->transaction_reference = $transactionReference;
            $locked->verification_information = $verificationInformation;
            $locked->status = PaymentStatus::PAID;
            $locked->save();

            $order = $locked->order()->lockForUpdate()->firstOrFail();
            $order->payment_status = PaymentStatus::PAID;
            if ($order->order_status === OrderStatus::PENDING) {
                $order->order_status = OrderStatus::CONFIRMED;
            }
            $order->save();

            return $locked->refresh();
        });
    }
}
