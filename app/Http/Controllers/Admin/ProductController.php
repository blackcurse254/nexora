<?php

namespace App\Http\Controllers\Admin;

use App\Enums\CommonStatus;
use App\Http\Controllers\Controller;
use App\Models\Category;
use App\Models\Product;
use App\Models\ProductVariant;
use App\Services\AdminProductService;
use Illuminate\Contracts\View\View;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

class ProductController extends Controller
{
    public function index(): View
    {
        return view('admin.products.index', [
            'products' => Product::withTrashed()->with('category')->withCount('variants')->latest()->paginate(20),
        ]);
    }

    public function create(): View
    {
        return view('admin.products.form', ['categories' => $this->categories()]);
    }

    public function store(Request $request, AdminProductService $products): RedirectResponse
    {
        $data = $this->validated($request);
        $products->create($data, $request->file('image'));

        return redirect()->route('admin.products.index')->with('status', 'محصول با موفقیت ایجاد شد.');
    }

    public function edit(Product $product): View
    {
        return view('admin.products.form', [
            'product' => $product->load('variants'),
            'categories' => $this->categories(),
        ]);
    }

    public function update(Request $request, Product $product, AdminProductService $products): RedirectResponse
    {
        $data = $this->validated($request, $product);
        $products->update($product, $data, $request->file('image'));

        return redirect()->route('admin.products.index')->with('status', 'محصول به‌روزرسانی شد.');
    }

    public function destroy(Product $product, AdminProductService $products): RedirectResponse
    {
        $products->delete($product);

        return redirect()->route('admin.products.index')->with('status', 'محصول بایگانی شد.');
    }

    public function restore(int $product, AdminProductService $products): RedirectResponse
    {
        $products->restore($product);

        return redirect()->route('admin.products.index')->with('status', 'محصول بازیابی شد.');
    }

    private function categories()
    {
        return Category::query()->orderBy('name')->get();
    }

    private function validated(Request $request, ?Product $product = null): array
    {
        $data = $request->validate([
            'category_id' => ['required', 'integer', 'exists:categories,id'],
            'name' => ['required', 'string', 'max:255'],
            'slug' => ['required', 'string', 'max:255', Rule::unique('products', 'slug')->ignore($product?->id)],
            'description' => ['nullable', 'string'],
            'short_description' => ['nullable', 'string', 'max:1000'],
            'image' => ['nullable', 'image', 'max:5120'],
            'status' => ['required', Rule::in(array_column(CommonStatus::cases(), 'value'))],
            'is_featured' => ['nullable', 'boolean'],
            'seo_title' => ['nullable', 'string', 'max:255'],
            'seo_description' => ['nullable', 'string'],
            'variants' => ['nullable', 'array'],
            'variants.*.id' => ['required', 'integer'],
            'variants.*.name' => ['required', 'string', 'max:255'],
            'variants.*.sku' => ['required', 'string', 'max:255'],
            'variants.*.attributes' => ['nullable', 'string', 'max:1000'],
            'variants.*.retail_price' => ['required', 'regex:/^\d{1,14}(?:\.\d{1,2})?$/'],
            'variants.*.status' => ['required', Rule::in(array_column(CommonStatus::cases(), 'value'))],
            'new_variant.name' => ['nullable', 'required_with:new_variant.sku,new_variant.retail_price', 'string', 'max:255'],
            'new_variant.sku' => ['nullable', 'required_with:new_variant.name,new_variant.retail_price', 'string', 'max:255', 'unique:product_variants,sku'],
            'new_variant.attributes' => ['nullable', 'string', 'max:1000'],
            'new_variant.retail_price' => ['nullable', 'required_with:new_variant.name,new_variant.sku', 'regex:/^\d{1,14}(?:\.\d{1,2})?$/'],
            'new_variant.status' => ['nullable', Rule::in(array_column(CommonStatus::cases(), 'value'))],
        ]);

        foreach ($data['variants'] ?? [] as $variant) {
            if ($product && ! $product->variants()->whereKey($variant['id'])->exists()) {
                abort(404);
            }

            if (ProductVariant::query()->where('sku', $variant['sku'])->where('id', '!=', $variant['id'])->exists()) {
                throw ValidationException::withMessages([
                    'variants' => 'SKU هر گونه باید یکتا باشد.',
                ]);
            }
        }

        foreach ($data['variants'] ?? [] as $key => $variant) {
            if (isset($variant['attributes'])) {
                $data['variants'][$key]['attributes'] = $this->decodeAttributes(
                    $variant['attributes'],
                    'variants.'.$key.'.attributes',
                );
            }
        }

        if (isset($data['new_variant']['attributes'])) {
            $data['new_variant']['attributes'] = $this->decodeAttributes(
                $data['new_variant']['attributes'],
                'new_variant.attributes',
            );
        }

        return $data;
    }

    private function decodeAttributes(string $attributes, string $field): array
    {
        $decoded = json_decode($attributes, true);
        if (! is_array($decoded)) {
            throw ValidationException::withMessages([
                $field => 'ویژگی‌ها باید یک شیء JSON معتبر باشند.',
            ]);
        }

        return $decoded;
    }
}
