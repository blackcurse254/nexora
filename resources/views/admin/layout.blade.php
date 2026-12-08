<!DOCTYPE html>
<html lang="fa" dir="rtl">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="csrf-token" content="{{ csrf_token() }}">
    <title>{{ $title ?? 'مدیریت' }} | NEXORA</title>
    @vite('resources/css/app.css')
</head>
<body class="dark min-h-screen bg-[#080910] text-[#f5f4ff] antialiased">
    <header class="border-b border-white/10 bg-[#111321]">
        <div class="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6">
            <a href="{{ route('admin.dashboard') }}" class="text-xl font-bold tracking-widest" dir="ltr">NEXORA<span class="text-cyan-400">.</span><span class="mr-3 text-xs font-normal tracking-normal text-violet-300">مدیریت</span></a>
            <nav class="flex flex-wrap gap-2 text-sm text-slate-300" aria-label="ناوبری مدیریت">
                <a class="rounded-lg px-3 py-2 hover:bg-white/5" href="{{ route('admin.dashboard') }}">نمای کلی</a>
                <a class="rounded-lg px-3 py-2 hover:bg-white/5" href="{{ route('admin.products.index') }}">محصولات</a>
                <a class="rounded-lg px-3 py-2 hover:bg-white/5" href="{{ route('admin.categories.index') }}">دسته‌بندی‌ها</a>
                <a class="rounded-lg px-3 py-2 hover:bg-white/5" href="{{ route('admin.suppliers.index') }}">تأمین‌کنندگان</a>
                <a class="rounded-lg px-3 py-2 hover:bg-white/5" href="{{ route('admin.supplier-offers.index') }}">پیشنهادها</a>
                <a class="rounded-lg px-3 py-2 hover:bg-white/5" href="{{ route('admin.inventory.index') }}">موجودی</a>
                <a class="rounded-lg px-3 py-2 text-cyan-300 hover:bg-white/5" href="{{ route('home') }}">نمای فروشگاه</a>
            </nav>
            <form method="POST" action="{{ route('logout') }}">
                @csrf
                <button class="rounded-lg border border-white/10 px-3 py-2 text-sm text-slate-300 hover:bg-white/5" type="submit">خروج</button>
            </form>
        </div>
    </header>
    <main class="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        @if (session('status'))
            <div class="mb-5 rounded-xl border border-emerald-500/20 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-200" role="status">{{ session('status') }}</div>
        @endif
        @if ($errors->any())
            <div class="mb-5 rounded-xl border border-rose-500/20 bg-rose-500/10 px-4 py-3 text-sm text-rose-200" role="alert">
                <p class="mb-1 font-semibold">لطفاً موارد زیر را بررسی کنید:</p>
                <ul class="list-inside list-disc">@foreach ($errors->all() as $error)<li>{{ $error }}</li>@endforeach</ul>
            </div>
        @endif
        @yield('content')
    </main>
</body>
</html>
