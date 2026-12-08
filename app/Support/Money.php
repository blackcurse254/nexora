<?php

namespace App\Support;

use InvalidArgumentException;

final class Money
{
    public static function toMinorUnits(string $amount): int
    {
        $amount = trim($amount);
        if (! preg_match('/^(?:0|[1-9]\d*)(?:\.(\d{1,2}))?$/', $amount, $matches)) {
            throw new InvalidArgumentException('Monetary values must use decimal notation with at most two places.');
        }

        $wholeDigits = ltrim(strtok($amount, '.'), '0') ?: '0';
        $fraction = isset($matches[1]) ? (int) str_pad($matches[1], 2, '0') : 0;
        $maxWhole = (string) intdiv(PHP_INT_MAX, 100);

        if (
            strlen($wholeDigits) > strlen($maxWhole)
            || (strlen($wholeDigits) === strlen($maxWhole) && strcmp($wholeDigits, $maxWhole) > 0)
        ) {
            throw new InvalidArgumentException('Monetary value exceeds the supported integer range.');
        }

        $whole = (int) $wholeDigits;
        if ($whole > intdiv(PHP_INT_MAX - $fraction, 100)) {
            throw new InvalidArgumentException('Monetary value exceeds the supported integer range.');
        }

        return ($whole * 100) + $fraction;
    }

    public static function fromMinorUnits(int $minorUnits): string
    {
        if ($minorUnits === PHP_INT_MIN) {
            throw new InvalidArgumentException('Monetary value exceeds the supported integer range.');
        }

        $sign = $minorUnits < 0 ? '-' : '';
        $absolute = abs($minorUnits);

        return $sign.intdiv($absolute, 100).'.'.str_pad((string) ($absolute % 100), 2, '0', STR_PAD_LEFT);
    }

    public static function multiply(string $amount, int $quantity): string
    {
        $minorUnits = self::toMinorUnits($amount);
        if ($quantity < 0 || ($minorUnits > 0 && $quantity > intdiv(PHP_INT_MAX, $minorUnits))) {
            throw new InvalidArgumentException('Monetary multiplication exceeds the supported integer range.');
        }

        return self::fromMinorUnits($minorUnits * $quantity);
    }

    public static function subtract(string $amount, string $discount): string
    {
        $result = self::toMinorUnits($amount) - self::toMinorUnits($discount);

        return self::fromMinorUnits(max(0, $result));
    }

    public static function formatToman(string $amount): string
    {
        $minorUnits = self::toMinorUnits($amount);
        $wholeDigits = (string) intdiv($minorUnits, 100);
        $whole = preg_replace('/\B(?=(\d{3})+(?!\d))/', ',', $wholeDigits);
        $fraction = $minorUnits % 100;
        $formatted = $whole.($fraction === 0 ? '' : '.'.str_pad((string) $fraction, 2, '0', STR_PAD_LEFT));

        return strtr($formatted, [
            '0' => '۰', '1' => '۱', '2' => '۲', '3' => '۳', '4' => '۴',
            '5' => '۵', '6' => '۶', '7' => '۷', '8' => '۸', '9' => '۹',
        ]);
    }
}
