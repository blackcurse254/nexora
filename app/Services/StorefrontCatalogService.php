<?php

namespace App\Services;

use App\Enums\CommonStatus;
use App\Models\Category;
use App\Models\Product;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Relations\HasMany;

class StorefrontCatalogService
{
    public function data(): array
    {
        $visibleProducts = fn (Builder $query) => $query
            ->where('status', CommonStatus::ACTIVE)
            ->whereHas('variants', fn (Builder $variants) => $variants
                ->where('status', CommonStatus::ACTIVE)
                ->where('currency', config('commerce.retail_currency')));

        $categories = Category::query()
            ->where('status', CommonStatus::ACTIVE)
            ->whereNull('parent_id')
            ->withCount(['products' => $visibleProducts])
            ->with(['children' => fn (HasMany $query) => $query
                ->where('status', CommonStatus::ACTIVE)
                ->withCount(['products' => $visibleProducts])
                ->orderBy('sort_order')
                ->orderBy('name')])
            ->orderBy('sort_order')
            ->orderBy('name')
            ->get();

        $products = Product::query()
            ->where('status', CommonStatus::ACTIVE)
            ->whereHas('category', fn (Builder $query) => $query->where('status', CommonStatus::ACTIVE))
            ->whereHas('variants', fn (Builder $query) => $query
                ->where('status', CommonStatus::ACTIVE)
                ->where('currency', config('commerce.retail_currency')))
            ->with([
                'category:id,name,slug',
                'variants' => fn ($query) => $query
                    ->select(['id', 'product_id', 'name', 'retail_price', 'currency'])
                    ->where('status', CommonStatus::ACTIVE)
                    ->where('currency', config('commerce.retail_currency'))
                    ->orderBy('retail_price'),
            ])
            ->orderByDesc('is_featured')
            ->orderBy('name')
            ->get(['id', 'category_id', 'name', 'slug', 'short_description', 'image', 'is_featured']);

        return compact('categories', 'products');
    }
}
