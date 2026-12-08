<?php

namespace App\Services;

use App\Models\Category;
use App\Models\Product;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\ValidationException;
use League\Flysystem\UnableToSetVisibility;
use League\Flysystem\UnableToWriteFile;

class AdminCategoryService
{
    public function save(array $data, ?Category $category = null, ?UploadedFile $image = null): Category
    {
        $parentId = $data['parent_id'] ?? null;
        if ($category && $parentId) {
            $parent = Category::query()->findOrFail($parentId);
            while ($parent) {
                if ($parent->is($category)) {
                    throw ValidationException::withMessages([
                        'parent_id' => 'یک دسته نمی‌تواند والد خودش یا یکی از والدهایش باشد.',
                    ]);
                }

                $parent = $parent->parent;
            }
        }

        $attributes = [
            'name' => $data['name'],
            'slug' => $data['slug'],
            'description' => $data['description'] ?? null,
            'parent_id' => $parentId,
            'icon' => $data['icon'] ?? null,
            'status' => $data['status'],
            'sort_order' => $data['sort_order'] ?? 0,
        ];

        $previousImage = $category?->image_path;
        $imagePath = $this->storeImage($image);

        if ($imagePath !== null) {
            $attributes['image_path'] = $imagePath;
        } elseif ($category && ($data['remove_image'] ?? false)) {
            $attributes['image_path'] = null;
        }

        $saved = false;
        try {
            $savedCategory = DB::transaction(function () use ($category, $attributes): Category {
                if ($category) {
                    $category->update($attributes);

                    return $category->refresh();
                }

                return Category::query()->create($attributes);
            });
            $saved = true;
        } finally {
            if (! $saved) {
                $this->deleteImage($imagePath);
            }
        }

        if ($previousImage !== null && $previousImage !== $savedCategory->image_path) {
            $this->deleteImageIfUnreferenced($previousImage);
        }

        return $savedCategory;
    }

    public function delete(Category $category): void
    {
        if ($category->products()->exists() || $category->children()->exists()) {
            throw ValidationException::withMessages([
                'category' => 'دستهٔ دارای محصول یا زیردسته حذف نمی‌شود؛ ابتدا آن‌ها را منتقل یا غیرفعال کنید.',
            ]);
        }

        $category->delete();
        $this->deleteImageIfUnreferenced($category->image_path);
    }

    private function storeImage(?UploadedFile $image): ?string
    {
        if ($image === null) {
            return null;
        }

        try {
            $path = $image->store('categories', 'public');
        } catch (UnableToWriteFile|UnableToSetVisibility $exception) {
            Log::error('Category image storage failed.', [
                'disk' => 'public',
                'directory' => 'categories',
                'exception' => $exception,
            ]);

            throw new \RuntimeException('Category image could not be stored. Check application logs for details.');
        }

        if ($path === false) {
            Log::error('Category image storage returned no path.', [
                'disk' => 'public',
                'directory' => 'categories',
            ]);

            throw new \RuntimeException('Category image could not be stored.');
        }

        return $path;
    }

    private function deleteImageIfUnreferenced(?string $path): void
    {
        if ($path === null || ! preg_match('#\Acategories/[^/]+\.(?:jpe?g|png|webp)\z#i', $path)) {
            return;
        }

        $categoryReferenceExists = Category::query()
            ->where('image_path', $path)
            ->orWhere('image', $path)
            ->exists();
        $productReferenceExists = Product::withTrashed()
            ->where('image', $path)
            ->orWhereJsonContains('gallery', $path)
            ->exists();

        if (! $categoryReferenceExists && ! $productReferenceExists) {
            $this->deleteImage($path);
        }
    }

    private function deleteImage(?string $path): void
    {
        if ($path !== null) {
            Storage::disk('public')->delete($path);
        }
    }
}
