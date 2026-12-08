<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\Category;
use App\Models\Product;
use App\Models\Supplier;
use App\Models\SupplierOffer;
use Illuminate\Contracts\View\View;

class DashboardController extends Controller
{
    public function __invoke(): View
    {
        return view('admin.dashboard', [
            'productCount' => Product::query()->count(),
            'archivedProductCount' => Product::onlyTrashed()->count(),
            'categoryCount' => Category::query()->count(),
            'supplierCount' => Supplier::query()->count(),
            'activeOfferCount' => SupplierOffer::query()->where('status', 'active')->count(),
        ]);
    }
}
