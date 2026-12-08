<?php

namespace App\Http\Controllers\Admin;

use App\Enums\CommonStatus;
use App\Http\Controllers\Controller;
use App\Models\Category;
use App\Services\AdminCategoryService;
use Illuminate\Contracts\View\View;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Log;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

class CategoryController extends Controller
{
    public function index(): View
    {
        return view('admin.categories.index', [
            'categories' => Category::query()->with('parent')->withCount(['children', 'products'])->orderBy('sort_order')->paginate(30),
        ]);
    }

    public function create(): View
    {
        return view('admin.categories.form', ['categories' => Category::query()->orderBy('name')->get()]);
    }

    public function store(Request $request, AdminCategoryService $service): RedirectResponse
    {
        $validated = $this->validated($request);
        $service->save($validated, image: $validated['image'] ?? null);

        return redirect()->route('admin.categories.index')->with('status', 'دسته‌بندی ایجاد شد.');
    }

    public function edit(Category $category): View
    {
        return view('admin.categories.form', [
            'category' => $category,
            'categories' => Category::query()->where('id', '!=', $category->id)->orderBy('name')->get(),
        ]);
    }

    public function update(Request $request, Category $category, AdminCategoryService $service): RedirectResponse
    {
        $validated = $this->validated($request, $category);
        $service->save($validated, $category, $validated['image'] ?? null);

        return redirect()->route('admin.categories.index')->with('status', 'دسته‌بندی به‌روزرسانی شد.');
    }

    public function destroy(Category $category, AdminCategoryService $service): RedirectResponse
    {
        $service->delete($category);

        return redirect()->route('admin.categories.index')->with('status', 'دسته‌بندی حذف شد.');
    }

    private function validated(Request $request, ?Category $category = null): array
    {
        $image = $request->file('image');
        if ($image instanceof UploadedFile && ! $image->isValid()) {
            Log::warning('Category image upload failed before validation.', [
                'category_id' => $category?->getKey(),
                'upload_error_code' => $image->getError(),
                'upload_max_filesize' => ini_get('upload_max_filesize'),
                'post_max_size' => ini_get('post_max_size'),
                'temporary_directory_writable' => is_writable(sys_get_temp_dir()),
            ]);

            throw ValidationException::withMessages([
                'image' => 'بارگذاری تصویر در سرور کامل نشد. لطفاً دوباره تلاش کنید یا با پشتیبانی تماس بگیرید.',
            ]);
        }

        return $request->validate([
            'name' => ['required', 'string', 'max:255'],
            'slug' => ['required', 'string', 'max:255', Rule::unique('categories', 'slug')->ignore($category?->id)],
            'description' => ['nullable', 'string'],
            'parent_id' => ['nullable', 'integer', 'exists:categories,id', Rule::notIn([$category?->id])],
            'icon' => ['nullable', 'string', 'max:255'],
            'image' => ['nullable', 'image', 'mimes:jpg,jpeg,png,webp', 'max:5120', 'dimensions:min_width=640,min_height=360,max_width=6000,max_height=4000'],
            'remove_image' => ['sometimes', 'boolean'],
            'status' => ['required', Rule::in(array_column(CommonStatus::cases(), 'value'))],
            'sort_order' => ['required', 'integer', 'min:0', 'max:4294967295'],
        ]);
    }
}
