@extends('admin.layout', ['title' => 'دسته‌بندی‌ها'])

@section('content')
    <div class="mb-6 flex flex-wrap items-center justify-between gap-3"><div><h1 class="text-2xl font-bold">دسته‌بندی‌ها</h1><p class="mt-1 text-sm text-slate-400">ساختار والد/فرزند کاتالوگ</p></div><a class="rounded-xl bg-violet-600 px-4 py-2.5 text-sm font-semibold" href="{{ route('admin.categories.create') }}">دستهٔ جدید</a></div>
    <div class="overflow-x-auto rounded-2xl border border-white/10 bg-[#111321]">
        <table class="w-full min-w-[700px] text-right text-sm">
            <thead class="text-slate-400"><tr class="border-b border-white/10"><th class="p-4">دسته</th><th class="p-4">والد</th><th class="p-4">محصولات</th><th class="p-4">زیردسته</th><th class="p-4">وضعیت</th><th class="p-4">مدیریت</th></tr></thead>
            <tbody class="divide-y divide-white/5">
            @forelse ($categories as $category)
                <tr><td class="p-4 font-semibold"><div class="flex items-center gap-3">@if ($category->image_path)<img class="h-12 w-20 rounded-lg border border-white/10 object-cover" src="{{ \Illuminate\Support\Facades\Storage::disk('public')->url($category->image_path) }}" alt="تصویر دسته‌بندی {{ $category->name }}" width="160" height="90" loading="lazy">@endif<div>{{ $category->name }}<span class="mt-1 block text-xs text-slate-500" dir="ltr">{{ $category->slug }}</span></div></div></td><td class="p-4">{{ $category->parent?->name ?? '—' }}</td><td class="p-4">{{ $category->products_count }}</td><td class="p-4">{{ $category->children_count }}</td><td class="p-4">{{ $category->status->value }}</td><td class="p-4"><div class="flex gap-2"><a class="rounded-lg border border-white/10 px-3 py-1.5" href="{{ route('admin.categories.edit', $category) }}">ویرایش</a><form method="POST" action="{{ route('admin.categories.destroy', $category) }}" onsubmit="return confirm('دسته حذف شود؟')">@csrf @method('DELETE')<button class="rounded-lg border border-rose-500/20 px-3 py-1.5 text-rose-300">حذف</button></form></div></td></tr>
            @empty
                <tr><td colspan="6" class="p-8 text-center text-slate-400">دسته‌ای ثبت نشده است.</td></tr>
            @endforelse
            </tbody>
        </table>
    </div>
    <div class="mt-4">{{ $categories->links() }}</div>
@endsection
