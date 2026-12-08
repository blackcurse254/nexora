@extends('admin.layout', ['title' => 'محصولات'])

@section('content')
    <div class="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div><h1 class="text-2xl font-bold">محصولات</h1><p class="mt-1 text-sm text-slate-400">قیمت‌های خرده‌فروشی در تومان هستند.</p></div>
        <a class="rounded-xl bg-violet-600 px-4 py-2.5 text-sm font-semibold hover:bg-violet-500" href="{{ route('admin.products.create') }}">محصول جدید</a>
    </div>
    <div class="overflow-x-auto rounded-2xl border border-white/10 bg-[#111321]">
        <table class="w-full min-w-[760px] text-right text-sm">
            <thead class="text-slate-400"><tr class="border-b border-white/10"><th class="p-4">محصول</th><th class="p-4">دسته</th><th class="p-4">گونه‌ها</th><th class="p-4">وضعیت</th><th class="p-4">مدیریت</th></tr></thead>
            <tbody class="divide-y divide-white/5">
            @forelse ($products as $product)
                <tr>
                    <td class="p-4"><span class="font-semibold">{{ $product->name }}</span><span class="mt-1 block text-xs text-slate-500" dir="ltr">{{ $product->slug }}</span></td>
                    <td class="p-4">{{ $product->category->name }}</td><td class="p-4">{{ $product->variants_count }}</td>
                    <td class="p-4">{{ $product->trashed() ? 'بایگانی' : $product->status->value }}</td>
                    <td class="p-4"><div class="flex flex-wrap gap-2">
                        @unless ($product->trashed())
                            <a class="rounded-lg border border-white/10 px-3 py-1.5 hover:bg-white/5" href="{{ route('admin.products.edit', $product) }}">ویرایش</a>
                            <form method="POST" action="{{ route('admin.products.destroy', $product) }}" onsubmit="return confirm('محصول بایگانی شود؟')">@csrf @method('DELETE')<button class="rounded-lg border border-rose-500/20 px-3 py-1.5 text-rose-300 hover:bg-rose-500/10">بایگانی</button></form>
                        @else
                            <form method="POST" action="{{ route('admin.products.restore', $product->id) }}">@csrf<button class="rounded-lg border border-emerald-500/20 px-3 py-1.5 text-emerald-300 hover:bg-emerald-500/10">بازیابی</button></form>
                        @endunless
                    </div></td>
                </tr>
            @empty
                <tr><td class="p-8 text-center text-slate-400" colspan="5">هنوز محصولی ثبت نشده است.</td></tr>
            @endforelse
            </tbody>
        </table>
    </div>
    <div class="mt-4">{{ $products->links() }}</div>
@endsection
