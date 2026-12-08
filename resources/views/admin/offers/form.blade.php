@extends('admin.layout', ['title' => isset($offer) ? 'ویرایش پیشنهاد' : 'پیشنهاد جدید'])

@section('content')
    @php($editing = isset($offer))
    <div class="mb-6"><a class="text-sm text-cyan-300" href="{{ route('admin.supplier-offers.index') }}">← بازگشت به پیشنهادها</a><h1 class="mt-3 text-2xl font-bold">{{ $editing ? 'ویرایش پیشنهاد' : 'ثبت پیشنهاد' }}</h1></div>
    <form method="POST" action="{{ $editing ? route('admin.supplier-offers.update', $offer) : route('admin.supplier-offers.store') }}" class="max-w-3xl space-y-5 rounded-2xl border border-white/10 bg-[#111321] p-5">
        @csrf @if ($editing) @method('PUT') @endif
        <label class="grid gap-2 text-sm">تأمین‌کننده<select class="rounded-xl border border-white/10 bg-[#080910] px-3 py-2.5" name="supplier_id" required>@foreach ($suppliers as $supplier)<option value="{{ $supplier->id }}" @selected(old('supplier_id', $offer->supplier_id ?? '') == $supplier->id)>{{ $supplier->name }} — {{ $supplier->code }}</option>@endforeach</select></label>
        <label class="grid gap-2 text-sm">گونه محصول<select class="rounded-xl border border-white/10 bg-[#080910] px-3 py-2.5" name="product_variant_id" required>@foreach ($variants as $variant)<option value="{{ $variant->id }}" @selected(old('product_variant_id', $offer->product_variant_id ?? '') == $variant->id)>{{ $variant->product?->name }} / {{ $variant->name }} ({{ $variant->sku }})</option>@endforeach</select></label>
        <label class="grid gap-2 text-sm">شناسهٔ محصول نزد تأمین‌کننده (اختیاری)<input class="rounded-xl border border-white/10 bg-[#080910] px-3 py-2.5" name="external_product_id" value="{{ old('external_product_id', $offer->external_product_id ?? '') }}" dir="ltr"></label>
        <div class="grid gap-4 sm:grid-cols-2">
            <label class="grid gap-2 text-sm">هزینهٔ خرید<input class="rounded-xl border border-white/10 bg-[#080910] px-3 py-2.5" name="wholesale_cost" value="{{ old('wholesale_cost', $offer->wholesale_cost ?? '') }}" inputmode="decimal" required></label>
            <label class="grid gap-2 text-sm">ارز سه‌حرفی<input class="rounded-xl border border-white/10 bg-[#080910] px-3 py-2.5" name="currency" value="{{ old('currency', $offer->currency ?? 'USD') }}" maxlength="3" dir="ltr" required></label>
            <label class="grid gap-2 text-sm">نوع موجودی<select class="rounded-xl border border-white/10 bg-[#080910] px-3 py-2.5" name="inventory_type" required>@foreach ($inventoryTypes as $type)<option value="{{ $type->value }}" @selected(old('inventory_type', $offer->inventory_type->value ?? 'supplier_managed') === $type->value)>{{ match ($type->value) {'locally_owned' => 'متعلق به فروشگاه', 'supplier_managed' => 'مدیریت‌شده توسط تأمین‌کننده', default => 'نامحدود'} }}</option>@endforeach</select></label>
            <label class="grid gap-2 text-sm">نوع تحویل<select class="rounded-xl border border-white/10 bg-[#080910] px-3 py-2.5" name="fulfillment_type">@foreach ($fulfillmentTypes as $type)<option value="{{ $type->value }}" @selected(old('fulfillment_type', $offer->fulfillment_type->value ?? 'manual') === $type->value)>{{ $type->value === 'manual' ? 'دستی' : 'خودکار' }}</option>@endforeach</select></label>
            <label class="grid gap-2 text-sm">اولویت<input class="rounded-xl border border-white/10 bg-[#080910] px-3 py-2.5" type="number" min="0" name="priority" value="{{ old('priority', $offer->priority ?? 100) }}" required></label>
            <label class="grid gap-2 text-sm">وضعیت<select class="rounded-xl border border-white/10 bg-[#080910] px-3 py-2.5" name="status">@foreach ($statuses as $status)<option value="{{ $status->value }}" @selected(old('status', $offer->status->value ?? 'inactive') === $status->value)>{{ $status->value }}</option>@endforeach</select></label>
        </div>
        <p class="rounded-xl border border-amber-400/20 bg-amber-400/5 p-3 text-xs leading-6 text-amber-200">این فرم قیمت عمده را فقط برای مدیران ذخیره می‌کند. موجودی محلی در بخش «موجودی» ثبت می‌شود؛ موجودی تأمین‌کننده تضمین/رزرو نمی‌شود و API به این مرحله متصل نیست.</p>
        <button class="rounded-xl bg-violet-600 px-5 py-3 text-sm font-semibold" type="submit">{{ $editing ? 'ذخیره تغییرات' : 'ثبت پیشنهاد' }}</button>
    </form>
@endsection
