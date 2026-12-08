<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('orders', function (Blueprint $table) {
            $table->id();
            $table->string('order_number')->unique();
            $table->foreignId('user_id')->nullable()->constrained()->nullOnDelete();
            $table->decimal('subtotal', 16, 2);
            $table->decimal('discount_amount', 16, 2)->default(0);
            $table->decimal('total_amount', 16, 2);
            $table->string('currency', 3)->default('IRT');
            $table->string('payment_status', 20)->default('pending');
            $table->string('order_status', 20)->default('pending');
            $table->string('fulfillment_status', 20)->default('pending');
            $table->string('idempotency_key')->nullable()->unique();
            $table->json('metadata')->nullable();
            $table->timestamps();

            $table->index(['user_id', 'order_status']);
            $table->index(['payment_status', 'fulfillment_status']);
        });

        Schema::create('order_items', function (Blueprint $table) {
            $table->id();
            $table->foreignId('order_id')->constrained()->restrictOnDelete();
            $table->foreignId('product_variant_id')->nullable()->constrained()->nullOnDelete();
            $table->foreignId('supplier_offer_id')->nullable()->constrained()->nullOnDelete();
            $table->foreignId('supplier_id')->nullable()->constrained()->nullOnDelete();
            $table->string('product_name');
            $table->string('variant_name');
            $table->string('sku');
            $table->unsignedInteger('quantity');
            $table->decimal('retail_unit_price', 16, 2);
            $table->decimal('supplier_cost_snapshot', 16, 4);
            $table->string('currency', 3);
            $table->string('supplier_currency', 3);
            $table->decimal('exchange_rate_snapshot', 16, 8)->nullable();
            $table->timestamps();

            $table->index(['order_id', 'supplier_id']);
        });

        Schema::table('supplier_transactions', function (Blueprint $table) {
            $table->foreign('order_id')->references('id')->on('orders')->nullOnDelete();
        });

        Schema::table('inventory_movements', function (Blueprint $table) {
            $table->foreign('order_item_id')->references('id')->on('order_items')->restrictOnDelete();
        });

        Schema::create('payments', function (Blueprint $table) {
            $table->id();
            $table->foreignId('order_id')->constrained()->restrictOnDelete();
            $table->decimal('amount', 16, 2);
            $table->string('currency', 3);
            $table->string('gateway', 50)->default('pending');
            $table->string('transaction_reference')->nullable();
            $table->string('status', 20)->default('pending');
            $table->string('idempotency_key')->nullable()->unique();
            $table->json('verification_information')->nullable();
            $table->timestamps();

            $table->unique(['gateway', 'transaction_reference']);
            $table->index(['order_id', 'status']);
        });

        Schema::create('fulfillments', function (Blueprint $table) {
            $table->id();
            $table->foreignId('order_item_id')->constrained()->restrictOnDelete();
            $table->foreignId('supplier_id')->nullable()->constrained()->nullOnDelete();
            $table->string('method', 20)->default('manual');
            $table->string('status', 20)->default('pending');
            $table->text('delivery_payload')->nullable();
            $table->text('delivery_reference')->nullable();
            $table->text('failure_reason')->nullable();
            $table->timestamp('started_at')->nullable();
            $table->timestamp('completed_at')->nullable();
            $table->timestamps();

            $table->index(['supplier_id', 'status']);
            $table->index('order_item_id');
        });

        Schema::create('coupons', function (Blueprint $table) {
            $table->id();
            $table->string('code')->unique();
            $table->string('type', 20)->default('fixed');
            $table->decimal('value', 16, 2);
            $table->string('currency', 3)->default('IRT');
            $table->decimal('minimum_subtotal', 16, 2)->default(0);
            $table->unsignedInteger('usage_limit')->nullable();
            $table->unsignedInteger('used_count')->default(0);
            $table->timestamp('starts_at')->nullable();
            $table->timestamp('expires_at')->nullable();
            $table->string('status', 20)->default('active');
            $table->timestamps();

            $table->index(['status', 'starts_at', 'expires_at']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('coupons');
        Schema::dropIfExists('fulfillments');
        Schema::dropIfExists('payments');
        Schema::table('inventory_movements', function (Blueprint $table) {
            $table->dropForeign(['order_item_id']);
        });
        Schema::table('supplier_transactions', function (Blueprint $table) {
            $table->dropForeign(['order_id']);
        });
        Schema::dropIfExists('order_items');
        Schema::dropIfExists('orders');
    }
};
