@extends('admin.layout', ['title' => 'نمای کلی'])

@section('content')
    <div class="mb-7 flex flex-wrap items-end justify-between gap-4">
        <div><p class="text-sm text-violet-300">NEXORA COMMERCE</p><h1 class="mt-1 text-3xl font-bold">نمای کلی مدیریت</h1><p class="mt-2 text-sm text-slate-400">مدیریت کاتالوگ، قیمت خرده‌فروشی، تأمین‌کنندگان و موجودی</p></div>
        <a class="rounded-xl bg-gradient-to-l from-violet-600 to-blue-600 px-4 py-3 text-sm font-semibold" href="{{ route('admin.products.create') }}">افزودن محصول</a>
    </div>
    <div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        @foreach (['محصولات فعال' => $productCount, 'محصولات بایگانی‌شده' => $archivedProductCount, 'دسته‌بندی‌ها' => $categoryCount, 'تأمین‌کنندگان' => $supplierCount, 'پیشنهادهای فعال' => $activeOfferCount] as $label => $value)
            <article class="rounded-2xl border border-white/10 bg-[#111321] p-5"><p class="text-sm text-slate-400">{{ $label }}</p><p class="mt-3 text-3xl font-bold text-white">{{ number_format($value) }}</p></article>
        @endforeach
    </div>
    <section class="mt-7 rounded-2xl border border-white/10 bg-[#111321] p-5">
        <h2 class="text-lg font-semibold">نکات اجرایی</h2>
        <ul class="mt-3 grid gap-2 text-sm leading-7 text-slate-400 md:grid-cols-2">
            <li>قیمت‌های مشتری به تومان ثبت می‌شوند؛ قیمت خرید تأمین‌کننده فقط در بخش مدیریت دیده می‌شود.</li>
            <li>حذف محصول در این پنل به معنی بایگانی نرم است و سوابق سفارش را حذف نمی‌کند.</li>
            <li>موجودی تأمین‌کننده گزارش‌شده، رزرو تضمین‌شده نیست.</li>
            <li>درگاه پرداخت و اتصال واقعی API تأمین‌کنندگان فعال نیست.</li>
        </ul>
    </section>
@endsection
