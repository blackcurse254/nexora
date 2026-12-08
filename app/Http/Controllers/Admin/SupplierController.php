<?php

namespace App\Http\Controllers\Admin;

use App\Enums\CommonStatus;
use App\Enums\SupplierIntegrationType;
use App\Http\Controllers\Controller;
use App\Models\Supplier;
use App\Services\AdminSupplierService;
use Illuminate\Contracts\View\View;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class SupplierController extends Controller
{
    public function index(): View
    {
        return view('admin.suppliers.index', [
            'suppliers' => Supplier::query()->withCount(['offers', 'transactions'])->orderBy('priority')->paginate(30),
        ]);
    }

    public function create(): View
    {
        return view('admin.suppliers.form');
    }

    public function store(Request $request, AdminSupplierService $service): RedirectResponse
    {
        $data = $this->validated($request);
        $service->create($data);

        return redirect()->route('admin.suppliers.index')->with('status', 'تأمین‌کننده ثبت شد.');
    }

    public function edit(Supplier $supplier): View
    {
        return view('admin.suppliers.form', compact('supplier'));
    }

    public function update(Request $request, Supplier $supplier, AdminSupplierService $service): RedirectResponse
    {
        $data = $this->validated($request, $supplier);
        $service->update($supplier, $data);

        return redirect()->route('admin.suppliers.index')->with('status', 'تأمین‌کننده به‌روزرسانی شد.');
    }

    public function destroy(Supplier $supplier, AdminSupplierService $service): RedirectResponse
    {
        $service->deactivate($supplier);

        return redirect()->route('admin.suppliers.index')->with('status', 'تأمین‌کننده غیرفعال شد و سوابق آن حفظ شد.');
    }

    private function validated(Request $request, ?Supplier $supplier = null): array
    {
        $rules = [
            'name' => ['required', 'string', 'max:255'],
            'description' => ['nullable', 'string'],
            'integration_type' => ['required', Rule::in(array_column(SupplierIntegrationType::cases(), 'value'))],
            'status' => ['required', Rule::in(array_column(CommonStatus::cases(), 'value'))],
            'priority' => ['required', 'integer', 'min:0', 'max:4294967295'],
            'contact_information' => ['nullable', 'array'],
            'contact_information.*' => ['nullable', 'string', 'max:1000'],
        ];

        if (! $supplier) {
            $rules['code'] = ['required', 'string', Rule::in(['TUNVN', 'BIRGEN']), 'unique:suppliers,code'];
        }

        return $request->validate($rules);
    }
}
