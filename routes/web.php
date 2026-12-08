
<?php

use Illuminate\Support\Facades\Route;
use App\Http\Controllers\Admin\CategoryController as AdminCategoryController;
use App\Http\Controllers\Admin\DashboardController as AdminDashboardController;
use App\Http\Controllers\Admin\InventoryController as AdminInventoryController;
use App\Http\Controllers\Admin\ProductController as AdminProductController;
use App\Http\Controllers\Admin\SupplierController as AdminSupplierController;
use App\Http\Controllers\Admin\SupplierOfferController as AdminSupplierOfferController;
use App\Http\Controllers\StorefrontController;

Route::get('/', StorefrontController::class)->name('home');

Route::middleware(['auth', 'verified'])->group(function () {
    Route::view('dashboard', 'dashboard')->name('dashboard');
});

Route::middleware(['auth', 'verified', 'can:access-admin'])
    ->prefix('admin')
    ->name('admin.')
    ->group(function () {
        Route::get('/', AdminDashboardController::class)->name('dashboard');
        Route::resource('products', AdminProductController::class)->except(['show']);
        Route::post('products/{product}/restore', [AdminProductController::class, 'restore'])->name('products.restore');
        Route::resource('categories', AdminCategoryController::class)->except(['show']);
        Route::resource('suppliers', AdminSupplierController::class)->except(['show']);
        Route::resource('supplier-offers', AdminSupplierOfferController::class)->except(['show']);
        Route::get('inventory', [AdminInventoryController::class, 'index'])->name('inventory.index');
        Route::post('inventory/{offer}/adjust', [AdminInventoryController::class, 'adjust'])->name('inventory.adjust');
    });

require __DIR__.'/settings.php';
