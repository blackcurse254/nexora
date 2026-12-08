@extends('admin.layout', ['title' => isset($product) ? 'ویرایش محصول' : 'محصول جدید'])

@section('content')
    @php($editing = isset($product))
    <div class="mb-6"><a class="text-sm text-cyan-300" href="{{ route('admin.products.index') }}">← بازگشت به محصولات</a><h1 class="mt-3 text-2xl font-bold">{{ $editing ? 'ویرایش محصول' : 'ایجاد محصول' }}</h1></div>
    <form method="POST" enctype="multipart/form-data" action="{{ $editing ? route('admin.products.update', $product) : route('admin.products.store') }}" class="space-y-6">
        @csrf
        @if ($editing) @method('PUT') @endif
        <section class="grid gap-4 rounded-2xl border border-white/10 bg-[#111321] p-5 md:grid-cols-2">
            <label class="grid gap-2 text-sm">نام محصول<input class="rounded-xl border border-white/10 bg-[#080910] px-3 py-2.5" name="name" value="{{ old('name', $product->name ?? '') }}" required></label>
            <label class="grid gap-2 text-sm">شناسهٔ URL<input class="rounded-xl border border-white/10 bg-[#080910] px-3 py-2.5" name="slug" value="{{ old('slug', $product->slug ?? '') }}" required dir="ltr"></label>
            <label class="grid gap-2 text-sm">دسته‌بندی<select class="rounded-xl border border-white/10 bg-[#080910] px-3 py-2.5" name="category_id" required><option value="">انتخاب کنید</option>@foreach ($categories as $category)<option value="{{ $category->id }}" @selected(old('category_id', $product->category_id ?? '') == $category->id)>{{ $category->name }}{{ $category->status->value === 'inactive' ? ' (غیرفعال)' : '' }}</option>@endforeach</select></label>
            <label class="grid gap-2 text-sm">وضعیت<select class="rounded-xl border border-white/10 bg-[#080910] px-3 py-2.5" name="status" required>@foreach (['draft' => 'پیش‌نویس', 'active' => 'فعال', 'inactive' => 'غیرفعال'] as $value => $label)<option value="{{ $value }}" @selected(old('status', $product->status->value ?? 'draft') === $value)>{{ $label }}</option>@endforeach</select></label>
            <label class="grid gap-2 text-sm md:col-span-2">توضیح کوتاه<textarea class="rounded-xl border border-white/10 bg-[#080910] px-3 py-2.5" name="short_description" rows="2">{{ old('short_description', $product->short_description ?? '') }}</textarea></label>
            <label class="grid gap-2 text-sm md:col-span-2">توضیحات<textarea class="rounded-xl border border-white/10 bg-[#080910] px-3 py-2.5" name="description" rows="5">{{ old('description', $product->description ?? '') }}</textarea></label>
            <label class="grid gap-2 text-sm">تصویر محصول<input class="rounded-xl border border-white/10 bg-[#080910] px-3 py-2.5" type="file" name="image" accept="image/*"><span class="text-xs text-slate-500">JPG، PNG، WebP یا فرمت‌های تصویر مجاز؛ حداکثر ۵ مگابایت.</span></label>
            <label class="flex items-center gap-2 self-center text-sm"><input type="checkbox" name="is_featured" value="1" @checked(old('is_featured', $product->is_featured ?? false))> محصول منتخب</label>
            @if ($editing && $product->image)<div class="text-xs text-slate-400 md:col-span-2">تصویر فعلی: <a class="text-cyan-300" href="{{ \Illuminate\Support\Facades\Storage::disk('public')->url($product->image) }}" target="_blank" rel="noreferrer">مشاهده تصویر</a></div>@endif
        </section>
        <section class="rounded-2xl border border-white/10 bg-[#111321] p-5">
            <div class="mb-4"><h2 class="text-lg font-semibold">گونه‌ها و قیمت خرده‌فروشی</h2><p class="mt-1 text-xs text-slate-400">ارز به‌صورت ثابت تومان (IRT) است؛ هزینهٔ تأمین‌کننده در بخش پیشنهادها ثبت می‌شود.</p></div>
            @if ($editing && $product->variants->isNotEmpty())
                <div class="space-y-4">
                    @foreach (old('variants', $product->variants->map(fn ($variant) => ['id' => $variant->id, 'name' => $variant->name, 'sku' => $variant->sku, 'attributes' => $variant->getAttribute('attributes') ? json_encode($variant->getAttribute('attributes'), JSON_UNESCAPED_UNICODE) : '', 'retail_price' => $variant->retail_price, 'status' => $variant->status->value])->all()) as $index => $variant)
                        <div class="grid gap-3 rounded-xl border border-white/5 p-4 md:grid-cols-2">
                            <input type="hidden" name="variants[{{ $index }}][id]" value="{{ $variant['id'] }}">
                            <label class="grid gap-2 text-xs text-slate-400">نام گونه<input class="rounded-lg border border-white/10 bg-[#080910] px-3 py-2 text-sm text-white" name="variants[{{ $index }}][name]" value="{{ $variant['name'] }}" required></label>
                            <label class="grid gap-2 text-xs text-slate-400">SKU<input class="rounded-lg border border-white/10 bg-[#080910] px-3 py-2 text-sm text-white" name="variants[{{ $index }}][sku]" value="{{ $variant['sku'] }}" required dir="ltr"></label>
                            <label class="grid gap-2 text-xs text-slate-400">ویژگی‌ها (JSON اختیاری)<input class="rounded-lg border border-white/10 bg-[#080910] px-3 py-2 text-sm text-white" name="variants[{{ $index }}][attributes]" value="{{ $variant['attributes'] ?? '' }}" dir="ltr"></label>
                            <div class="grid grid-cols-2 gap-3">
                                <label class="grid gap-2 text-xs text-slate-400">قیمت (تومان)<input class="rounded-lg border border-white/10 bg-[#080910] px-3 py-2 text-sm text-white" name="variants[{{ $index }}][retail_price]" value="{{ $variant['retail_price'] }}" inputmode="decimal" required></label>
                                <label class="grid gap-2 text-xs text-slate-400">وضعیت<select class="rounded-lg border border-white/10 bg-[#080910] px-3 py-2 text-sm text-white" name="variants[{{ $index }}][status]"><option value="active" @selected($variant['status'] === 'active')>فعال</option><option value="inactive" @selected($variant['status'] === 'inactive')>غیرفعال</option><option value="draft" @selected($variant['status'] === 'draft')>پیش‌نویس</option></select></label>
                            </div>
                        </div>
                    @endforeach
                </div>
            @endif
            <div class="mt-4 grid gap-3 rounded-xl border border-violet-500/20 bg-violet-500/5 p-4 md:grid-cols-2">
                <h3 class="text-sm font-semibold md:col-span-2">افزودن یک گونه</h3>
                <label class="grid gap-2 text-xs text-slate-400">نام گونه<input class="rounded-lg border border-white/10 bg-[#080910] px-3 py-2 text-sm text-white" name="new_variant[name]" value="{{ old('new_variant.name') }}"></label>
                <label class="grid gap-2 text-xs text-slate-400">SKU یکتا<input class="rounded-lg border border-white/10 bg-[#080910] px-3 py-2 text-sm text-white" name="new_variant[sku]" value="{{ old('new_variant.sku') }}" dir="ltr"></label>
                <label class="grid gap-2 text-xs text-slate-400">ویژگی‌ها (JSON اختیاری)<input class="rounded-lg border border-white/10 bg-[#080910] px-3 py-2 text-sm text-white" name="new_variant[attributes]" value="{{ old('new_variant.attributes') }}" dir="ltr"></label>
                <label class="grid gap-2 text-xs text-slate-400">قیمت (تومان)<input class="rounded-lg border border-white/10 bg-[#080910] px-3 py-2 text-sm text-white" name="new_variant[retail_price]" value="{{ old('new_variant.retail_price') }}" inputmode="decimal"></label>
            </div>
        </section>
        <div class="flex flex-wrap gap-3"><button class="rounded-xl bg-violet-600 px-5 py-3 text-sm font-semibold hover:bg-violet-500" type="submit">{{ $editing ? 'ذخیره تغییرات' : 'ایجاد محصول' }}</button><a class="rounded-xl border border-white/10 px-5 py-3 text-sm" href="{{ route('admin.products.index') }}">انصراف</a></div>
    </form>
@endsection
