@extends('admin.layout', ['title' => 'پیشنهادهای تأمین‌کننده'])

@section('content')
    <div class="mb-6 flex flex-wrap items-center justify-between gap-3"><div><h1 class="text-2xl font-bold">پیشنهادهای تأمین‌کننده</h1><p class="mt-1 text-sm text-slate-400">اطلاعات قیمت خرید فقط در محیط مدیریت نمایش داده می‌شود.</p></div><a class="rounded-xl bg-violet-600 px-4 py-2.5 text-sm font-semibold" href="{{ route('admin.supplier-offers.create') }}">پیشنهاد جدید</a></div>
    <div class="overflow-x-auto rounded-2xl border border-white/10 bg-[#111321]">
        <table class="w-full min-w-[900px] text-right text-sm">
            <thead class="text-slate-400"><tr class="border-b border-white/10"><th class="p-4">محصول/گونه</th><th class="p-4">تأمین‌کننده</th><th class="p-4">هزینه خرید</th><th class="p-4">نوع موجودی</th><th class="p-4">وضعیت گزارش‌شده</th><th class="p-4">وضعیت پیشنهاد</th><th class="p-4">مدیریت</th></tr></thead>
            <tbody class="divide-y divide-white/5">@forelse ($offers as $offer)
                <tr><td class="p-4"><span class="font-semibold">{{ $offer->variant?->product?->name ?? 'محصول بایگانی‌شده' }}</span><span class="mt-1 block text-xs text-slate-500">{{ $offer->variant?->name }} · {{ $offer->variant?->sku }}</span></td><td class="p-4">{{ $offer->supplier->name }} <span dir="ltr">({{ $offer->supplier->code }})</span></td><td class="p-4" dir="ltr">{{ $offer->wholesale_cost }} {{ $offer->currency }}</td><td class="p-4">{{ $offer->inventory_type->value }}</td><td class="p-4">موجود: {{ $offer->available_quantity }} · رزرو: {{ $offer->reserved_quantity }} · فروخته: {{ $offer->sold_quantity }}</td><td class="p-4">{{ $offer->status->value }}</td><td class="p-4"><div class="flex gap-2"><a class="rounded-lg border border-white/10 px-3 py-1.5" href="{{ route('admin.supplier-offers.edit', $offer) }}">ویرایش</a>@if ($offer->status->value !== 'inactive')<form method="POST" action="{{ route('admin.supplier-offers.destroy', $offer) }}">@csrf @method('DELETE')<button class="rounded-lg border border-rose-500/20 px-3 py-1.5 text-rose-300">غیرفعال‌سازی</button></form>@endif</div></td></tr>
            @empty
                <tr><td colspan="7" class="p-8 text-center text-slate-400">پیشنهادی ثبت نشده است.</td></tr>
            @endforelse</tbody>
        </table>
    </div>
    <div class="mt-4">{{ $offers->links() }}</div>
@endsection
