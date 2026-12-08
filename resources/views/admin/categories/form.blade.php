@extends('admin.layout', ['title' => isset($category) ? 'ویرایش دسته' : 'دستهٔ جدید'])

@section('content')
    @php($editing = isset($category))
    <div class="mb-6"><a class="text-sm text-cyan-300" href="{{ route('admin.categories.index') }}">← بازگشت به دسته‌بندی‌ها</a><h1 class="mt-3 text-2xl font-bold">{{ $editing ? 'ویرایش دسته' : 'ایجاد دسته' }}</h1></div>
    <form method="POST" enctype="multipart/form-data" action="{{ $editing ? route('admin.categories.update', $category) : route('admin.categories.store') }}" class="max-w-3xl space-y-5 rounded-2xl border border-white/10 bg-[#111321] p-5">
        @csrf @if ($editing) @method('PUT') @endif
        <label class="grid gap-2 text-sm">نام<input class="rounded-xl border border-white/10 bg-[#080910] px-3 py-2.5" name="name" value="{{ old('name', $category->name ?? '') }}" required></label>
        <label class="grid gap-2 text-sm">شناسهٔ URL<input class="rounded-xl border border-white/10 bg-[#080910] px-3 py-2.5" name="slug" value="{{ old('slug', $category->slug ?? '') }}" dir="ltr" required></label>
        <label class="grid gap-2 text-sm">دستهٔ والد<select class="rounded-xl border border-white/10 bg-[#080910] px-3 py-2.5" name="parent_id"><option value="">بدون والد</option>@foreach ($categories as $parent)<option value="{{ $parent->id }}" @selected(old('parent_id', $category->parent_id ?? '') == $parent->id)>{{ $parent->name }}</option>@endforeach</select></label>
        <label class="grid gap-2 text-sm">توضیحات<textarea class="rounded-xl border border-white/10 bg-[#080910] px-3 py-2.5" name="description" rows="3">{{ old('description', $category->description ?? '') }}</textarea></label>
        <div class="grid gap-3 text-sm">
            <label class="grid gap-2">تصویر کاور دسته‌بندی
                <input class="rounded-xl border border-white/10 bg-[#080910] px-3 py-2.5 file:ml-3 file:rounded-lg file:border-0 file:bg-violet-600 file:px-3 file:py-2" type="file" name="image" accept="image/jpeg,image/png,image/webp">
                <span class="text-xs text-slate-400">JPEG، PNG یا WebP؛ حداکثر ۵ مگابایت و حداقل ابعاد ۶۴۰×۳۶۰ پیکسل.</span>
            </label>
            @if ($editing && $category->image_path)
                <img class="aspect-video w-64 rounded-xl border border-white/10 object-cover" src="{{ \Illuminate\Support\Facades\Storage::disk('public')->url($category->image_path) }}" alt="تصویر فعلی دسته‌بندی {{ $category->name }}" width="640" height="360">
                <label class="flex items-center gap-2 text-sm text-rose-200"><input type="checkbox" name="remove_image" value="1" @checked(old('remove_image'))> حذف تصویر فعلی</label>
            @endif
        </div>
        <div class="grid gap-4 sm:grid-cols-3">
            <label class="grid gap-2 text-sm">کلاس آیکن (اختیاری)<input class="rounded-xl border border-white/10 bg-[#080910] px-3 py-2.5" name="icon" value="{{ old('icon', $category->icon ?? '') }}"></label>
            <label class="grid gap-2 text-sm">ترتیب<input class="rounded-xl border border-white/10 bg-[#080910] px-3 py-2.5" type="number" min="0" name="sort_order" value="{{ old('sort_order', $category->sort_order ?? 0) }}"></label>
            <label class="grid gap-2 text-sm">وضعیت<select class="rounded-xl border border-white/10 bg-[#080910] px-3 py-2.5" name="status"><option value="active" @selected(old('status', $category->status->value ?? 'active') === 'active')>فعال</option><option value="inactive" @selected(old('status', $category->status->value ?? '') === 'inactive')>غیرفعال</option><option value="draft" @selected(old('status', $category->status->value ?? '') === 'draft')>پیش‌نویس</option></select></label>
        </div>
        <button class="rounded-xl bg-violet-600 px-5 py-3 text-sm font-semibold" type="submit">{{ $editing ? 'ذخیره تغییرات' : 'ایجاد دسته' }}</button>
    </form>
@endsection
