<?php

namespace App\Services;

use App\Enums\CommonStatus;
use App\Models\Product;
use App\Models\ProductVariant;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\ValidationException;
use Throwable;

class AdminProductService
{
    public function create(array $data, ?UploadedFile $image = null): Product
    {
        $imagePath = $this->storeImage($image);

        try {
            return DB::transaction(function () use ($data, $imagePath): Product {
                $product = Product::query()->create($this->productAttributes($data, $imagePath));
                $this->saveVariants($product, $data['variants'] ?? [], $data['new_variant'] ?? []);

                return $product->load('variants');
            });
        } catch (Throwable $exception) {
            $this->deleteImage($imagePath);
            throw $exception;
        }
    }

    public function update(Product $product, array $data, ?UploadedFile $image = null): Product
    {
        $imagePath = $this->storeImage($image);
        $previousImage = $product->image;

        try {
            $product = DB::transaction(function () use ($product, $data, $imagePath): Product {
                $product->update($this->productAttributes($data, $imagePath));
                $this->saveVariants($product, $data['variants'] ?? [], $data['new_variant'] ?? []);

                return $product->load('variants');
            });
        } catch (Throwable $exception) {
            $this->deleteImage($imagePath);
            throw $exception;
        }

        if ($imagePath && $previousImage) {
            Storage::disk('public')->delete($previousImage);
        }

        return $product;
    }

    public function delete(Product $product): void
    {
        $product->delete();
    }

    public function restore(int $productId): Product
    {
        $product = Product::withTrashed()->findOrFail($productId);
        $product->restore();

        return $product;
    }

    private function productAttributes(array $data, ?string $imagePath): array
    {
        $attributes = [
            'category_id' => $data['category_id'],
            'name' => $data['name'],
            'slug' => $data['slug'],
            'description' => $data['description'] ?? null,
            'short_description' => $data['short_description'] ?? null,
            'status' => $data['status'],
            'is_featured' => $data['is_featured'] ?? false,
            'seo_title' => $data['seo_title'] ?? null,
            'seo_description' => $data['seo_description'] ?? null,
        ];

        if ($imagePath !== null) {
            $attributes['image'] = $imagePath;
        }

        return $attributes;
    }

    private function saveVariants(Product $product, array $variants, array $newVariant): void
    {
        foreach ($variants as $variantData) {
            $variant = $product->variants()->whereKey($variantData['id'])->first();
            if (! $variant) {
                throw ValidationException::withMessages([
                    'variants' => 'یک گونهٔ نامرتبط با این محصول ارسال شده است.',
                ]);
            }

            $variant->update($this->variantAttributes($variantData));
        }

        if (($newVariant['name'] ?? '') !== '') {
            $product->variants()->create($this->variantAttributes($newVariant));
        }
    }

    private function variantAttributes(array $data): array
    {
        return [
            'name' => $data['name'],
            'sku' => $data['sku'],
            'retail_price' => $data['retail_price'],
            'currency' => config('commerce.retail_currency'),
            'status' => $data['status'] ?? CommonStatus::ACTIVE->value,
            'attributes' => filled($data['attributes'] ?? null) ? $data['attributes'] : null,
        ];
    }

    private function storeImage(?UploadedFile $image): ?string
    {
        if (! $image) {
            return null;
        }

        $path = $image->storePublicly('products', 'public');
        if ($path === false) {
            throw new \RuntimeException('Product image could not be stored.');
        }

        return $path;
    }

    private function deleteImage(?string $path): void
    {
        if ($path) {
            Storage::disk('public')->delete($path);
        }
    }
}
