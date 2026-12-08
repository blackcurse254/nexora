<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('suppliers', function (Blueprint $table) {
            $table->id();
            $table->string('name');
            $table->string('code')->unique();
            $table->text('description')->nullable();
            $table->string('integration_type', 20)->default('manual');
            $table->string('status', 20)->default('inactive');
            $table->unsignedInteger('priority')->default(100);
            $table->json('contact_information')->nullable();
            $table->text('encrypted_credentials')->nullable();
            $table->json('configuration')->nullable();
            $table->timestamps();

            $table->index(['status', 'priority']);
        });

        Schema::create('supplier_offers', function (Blueprint $table) {
            $table->id();
            $table->foreignId('supplier_id')->constrained()->restrictOnDelete();
            $table->foreignId('product_variant_id')->constrained()->restrictOnDelete();
            $table->string('external_product_id')->nullable();
            $table->decimal('wholesale_cost', 16, 4);
            $table->string('currency', 3);
            $table->string('inventory_type', 20)->default('supplier_managed');
            $table->unsignedInteger('stock_quantity')->nullable();
            $table->unsignedInteger('available_quantity')->default(0);
            $table->unsignedInteger('reserved_quantity')->default(0);
            $table->unsignedInteger('sold_quantity')->default(0);
            $table->string('stock_status', 20)->default('out_of_stock');
            $table->string('fulfillment_type', 20)->default('manual');
            $table->unsignedInteger('priority')->default(100);
            $table->string('status', 20)->default('inactive');
            $table->timestamp('last_synced_at')->nullable();
            $table->timestamp('last_successful_sync_at')->nullable();
            $table->timestamps();

            $table->unique(['supplier_id', 'product_variant_id']);
            $table->unique(['supplier_id', 'external_product_id']);
            $table->index(['product_variant_id', 'status', 'stock_status', 'priority']);
        });

        Schema::create('supplier_transactions', function (Blueprint $table) {
            $table->id();
            $table->foreignId('supplier_id')->constrained()->restrictOnDelete();
            $table->foreignId('supplier_offer_id')->nullable()->constrained()->nullOnDelete();
            $table->foreignId('order_id')->nullable();
            $table->string('operation', 40);
            $table->string('status', 20)->default('pending');
            $table->string('reference')->nullable();
            $table->text('request_summary')->nullable();
            $table->text('response_summary')->nullable();
            $table->text('error_message')->nullable();
            $table->timestamps();

            $table->index(['supplier_id', 'operation', 'status']);
            $table->index(['order_id', 'operation']);
        });

        Schema::create('inventory_movements', function (Blueprint $table) {
            $table->id();
            $table->foreignId('supplier_offer_id')->constrained()->restrictOnDelete();
            $table->foreignId('order_item_id')->nullable();
            $table->string('type', 30);
            $table->integer('quantity');
            $table->unsignedInteger('available_after');
            $table->unsignedInteger('reserved_after');
            $table->unsignedInteger('sold_after');
            $table->string('reason')->nullable();
            $table->json('metadata')->nullable();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();

            $table->index(['supplier_offer_id', 'type', 'created_at']);
            $table->index('order_item_id');
            $table->index('created_by');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('inventory_movements');
        Schema::dropIfExists('supplier_transactions');
        Schema::dropIfExists('supplier_offers');
        Schema::dropIfExists('suppliers');
    }
};
