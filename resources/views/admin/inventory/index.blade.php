@extends('admin.layout', ['title' => 'موجودی'])

@section('content')
    <div class="mb-6"><h1 class="text-2xl font-bold">نمای موجودی</h1><p class="mt-1 text-sm text-slate-400">تغییرهای موجودی محلی تراکنشی و دارای سابقهٔ حرکت هستند؛ موجودی تأمین‌کننده فقط گزارش می‌شود.</p></div>
    <div class="space-y-4">
        @forelse ($offers as $offer)
            <article class="rounded-2xl border border-white/10 bg-[#111321] p-5">
                <div class="flex flex-wrap items-start justify-between gap-4">
                    <div><h2 class="font-semibold">{{ $offer->variant?->product?->name ?? 'محصول بایگانی‌شده' }} — {{ $offer->variant?->name }}</h2><p class="mt-1 text-xs text-slate-400">{{ $offer->supplier->name }} · {{ $offer->inventory_type->value }} · وضعیت: {{ $offer->stock_status->value }}</p></div>
                    <div class="flex flex-wrap gap-4 text-sm"><span>موجود: <b>{{ $offer->available_quantity }}</b></span><span>رزرو: <b>{{ $offer->reserved_quantity }}</b></span><span>فروخته‌شده: <b>{{ $offer->sold_quantity }}</b></span></div>
                </div>
                @if ($offer->inventory_type === \App\Enums\InventoryType::LOCALLY_OWNED)
                    <form class="mt-4 grid gap-3 border-t border-white/5 pt-4 sm:grid-cols-[1fr_2fr_auto]" method="POST" action="{{ route('admin.inventory.adjust', $offer) }}">
                        @csrf
                        <label class="grid gap-1 text-xs text-slate-400">تغییر موجودی (+/-)<input class="rounded-lg border border-white/10 bg-[#080910] px-3 py-2 text-sm text-white" type="number" name="adjustment" required></label>
                        <label class="grid gap-1 text-xs text-slate-400">دلیل تغییر<input class="rounded-lg border border-white/10 bg-[#080910] px-3 py-2 text-sm text-white" name="reason" maxlength="255" required></label>
                        <button class="self-end rounded-lg bg-violet-600 px-4 py-2 text-sm font-semibold">ثبت حرکت</button>
                    </form>
                @else
                    <p class="mt-4 border-t border-white/5 pt-3 text-xs text-amber-200">مقدار گزارش‌شده از سوی تأمین‌کننده قابل رزرو یا تغییر دستی در این پنل نیست.</p>
                @endif
            </article>
        @empty
            <div class="rounded-2xl border border-white/10 bg-[#111321] p-8 text-center text-slate-400">برای این کاتالوگ پیشنهاد تأمین‌کننده‌ای ثبت نشده است.</div>
        @endforelse
    </div>
    <div class="mt-4">{{ $offers->links() }}</div>
@endsection
