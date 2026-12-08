@extends('admin.layout', ['title' => 'تأمین‌کنندگان'])

@section('content')
    <div class="mb-6 flex flex-wrap items-center justify-between gap-3"><div><h1 class="text-2xl font-bold">تأمین‌کنندگان</h1><p class="mt-1 text-sm text-slate-400">مدیریت دستی تأمین‌کنندگان؛ اتصال API و اعتبارنامه‌ها در این مرحله غیرفعال‌اند.</p></div><a class="rounded-xl bg-violet-600 px-4 py-2.5 text-sm font-semibold" href="{{ route('admin.suppliers.create') }}">ثبت تأمین‌کننده</a></div>
    <div class="overflow-x-auto rounded-2xl border border-white/10 bg-[#111321]">
        <table class="w-full min-w-[760px] text-right text-sm">
            <thead class="text-slate-400"><tr class="border-b border-white/10"><th class="p-4">تأمین‌کننده</th><th class="p-4">نوع اتصال</th><th class="p-4">وضعیت</th><th class="p-4">اولویت</th><th class="p-4">پیشنهادها</th><th class="p-4">تراکنش‌ها</th><th class="p-4"></th></tr></thead>
            <tbody class="divide-y divide-white/5">@forelse ($suppliers as $supplier)
                <tr><td class="p-4 font-semibold">{{ $supplier->name }}<span class="mt-1 block text-xs text-slate-500" dir="ltr">{{ $supplier->code }}</span></td><td class="p-4">{{ $supplier->integration_type->value }}</td><td class="p-4">{{ $supplier->status->value }}</td><td class="p-4">{{ $supplier->priority }}</td><td class="p-4">{{ $supplier->offers_count }}</td><td class="p-4">{{ $supplier->transactions_count }}</td><td class="p-4"><div class="flex gap-2"><a class="rounded-lg border border-white/10 px-3 py-1.5" href="{{ route('admin.suppliers.edit', $supplier) }}">ویرایش</a>@if ($supplier->status->value !== 'inactive')<form method="POST" action="{{ route('admin.suppliers.destroy', $supplier) }}">@csrf @method('DELETE')<button class="rounded-lg border border-rose-500/20 px-3 py-1.5 text-rose-300">غیرفعال‌سازی</button></form>@endif</div></td></tr>
            @empty
                <tr><td colspan="7" class="p-8 text-center text-slate-400">تأمین‌کننده‌ای ثبت نشده است. Seeder اولیه را اجرا یا رکوردهای TUNVN و Birgen را ایجاد کنید.</td></tr>
            @endforelse</tbody>
        </table>
    </div>
    <div class="mt-4">{{ $suppliers->links() }}</div>
@endsection
