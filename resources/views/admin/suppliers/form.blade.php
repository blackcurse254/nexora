@extends('admin.layout', ['title' => isset($supplier) ? 'ویرایش تأمین‌کننده' : 'تأمین‌کننده جدید'])

@section('content')
    @php($editing = isset($supplier))
    <div class="mb-6"><a class="text-sm text-cyan-300" href="{{ route('admin.suppliers.index') }}">← بازگشت به تأمین‌کنندگان</a><h1 class="mt-3 text-2xl font-bold">{{ $editing ? 'ویرایش '.$supplier->name : 'ثبت تأمین‌کننده' }}</h1>@if ($editing)<p class="mt-1 text-sm text-slate-400" dir="ltr">{{ $supplier->code }}</p>@endif</div>
    <form method="POST" action="{{ $editing ? route('admin.suppliers.update', $supplier) : route('admin.suppliers.store') }}" class="max-w-3xl space-y-5 rounded-2xl border border-white/10 bg-[#111321] p-5">
        @csrf @if ($editing) @method('PUT') @endif
        @unless ($editing)<label class="grid gap-2 text-sm">شناسهٔ تأمین‌کننده<select class="rounded-xl border border-white/10 bg-[#080910] px-3 py-2.5" name="code" required><option value="">انتخاب کنید</option><option value="TUNVN" @selected(old('code') === 'TUNVN')>TUNVN</option><option value="BIRGEN" @selected(old('code') === 'BIRGEN')>Birgen (BIRGEN)</option></select></label>@endunless
        <label class="grid gap-2 text-sm">نام<input class="rounded-xl border border-white/10 bg-[#080910] px-3 py-2.5" name="name" value="{{ old('name', $supplier->name ?? '') }}" required></label>
        <label class="grid gap-2 text-sm">توضیحات<textarea class="rounded-xl border border-white/10 bg-[#080910] px-3 py-2.5" name="description" rows="3">{{ old('description', $supplier->description ?? '') }}</textarea></label>
        <div class="grid gap-4 sm:grid-cols-3">
            <label class="grid gap-2 text-sm">نوع اتصال<select class="rounded-xl border border-white/10 bg-[#080910] px-3 py-2.5" name="integration_type"><option value="manual" @selected(old('integration_type', $supplier->integration_type->value ?? 'manual') === 'manual')>دستی</option><option value="api" @selected(old('integration_type', $supplier->integration_type->value ?? '') === 'api')>API (اتصال غیرفعال)</option></select></label>
            <label class="grid gap-2 text-sm">وضعیت<select class="rounded-xl border border-white/10 bg-[#080910] px-3 py-2.5" name="status"><option value="active" @selected(old('status', $supplier->status->value ?? 'inactive') === 'active')>فعال</option><option value="inactive" @selected(old('status', $supplier->status->value ?? 'inactive') === 'inactive')>غیرفعال</option><option value="draft" @selected(old('status', $supplier->status->value ?? '') === 'draft')>پیش‌نویس</option></select></label>
            <label class="grid gap-2 text-sm">اولویت<input class="rounded-xl border border-white/10 bg-[#080910] px-3 py-2.5" type="number" min="0" name="priority" value="{{ old('priority', $supplier->priority ?? 100) }}" required></label>
        </div>
        <p class="rounded-xl border border-amber-400/20 bg-amber-400/5 p-3 text-xs leading-6 text-amber-200">اطلاعات تماس قابل ویرایش است. اعتبارنامه‌های رمزگذاری‌شده عمداً در این فرم نمایش داده یا تغییر داده نمی‌شوند.</p>
        <label class="grid gap-2 text-sm">اطلاعات تماس<input class="rounded-xl border border-white/10 bg-[#080910] px-3 py-2.5" name="contact_information[contact]" value="{{ old('contact_information.contact', $supplier->contact_information['contact'] ?? '') }}"></label>
        <button class="rounded-xl bg-violet-600 px-5 py-3 text-sm font-semibold" type="submit">{{ $editing ? 'ذخیره تغییرات' : 'ثبت تأمین‌کننده' }}</button>
    </form>
@endsection
