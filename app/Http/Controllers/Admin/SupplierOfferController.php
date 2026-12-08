<?php

namespace App\Http\Controllers\Admin;

use App\Enums\CommonStatus;
use App\Enums\FulfillmentType;
use App\Enums\InventoryType;
use App\Http\Controllers\Controller;
use App\Models\ProductVariant;
use App\Models\Supplier;
use App\Models\SupplierOffer;
use App\Services\AdminSupplierOfferService;
use Illuminate\Contracts\View\View;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class SupplierOfferController extends Controller
{
    public function index(): View
    {
        return view('admin.offers.index', [
            'offers' => SupplierOffer::query()->with(['supplier:id,name,code', 'variant:id,product_id,name,sku', 'variant.product:id,name'])
                ->latest()->paginate(30),
        ]);
    }

    public function create(): View
    {
        return view('admin.offers.form', $this->formData());
    }

    public function store(Request $request, AdminSupplierOfferService $service): RedirectResponse
    {
        $service->save($this->validated($request));

        return redirect()->route('admin.supplier-offers.index')->with('status', 'پیشنهاد تأمین‌کننده ثبت شد.');
    }

    public function edit(SupplierOffer $supplierOffer): View
    {
        return view('admin.offers.form', $this->formData() + ['offer' => $supplierOffer]);
    }

    public function update(Request $request, SupplierOffer $supplierOffer, AdminSupplierOfferService $service): RedirectResponse
    {
        $service->save($this->validated($request, $supplierOffer), $supplierOffer);

        return redirect()->route('admin.supplier-offers.index')->with('status', 'پیشنهاد به‌روزرسانی شد.');
    }

    public function destroy(SupplierOffer $supplierOffer): RedirectResponse
    {
        $supplierOffer->update(['status' => CommonStatus::INACTIVE]);

        return redirect()->route('admin.supplier-offers.index')->with('status', 'پیشنهاد غیرفعال شد؛ سابقهٔ موجودی حفظ شد.');
    }

    private function formData(): array
    {
        return [
            'suppliers' => Supplier::query()->orderBy('name')->get(['id', 'name', 'code']),
            'variants' => ProductVariant::query()->with('product:id,name')->orderBy('sku')->get(['id', 'product_id', 'name', 'sku']),
            'inventoryTypes' => InventoryType::cases(),
            'fulfillmentTypes' => FulfillmentType::cases(),
            'statuses' => CommonStatus::cases(),
        ];
    }

    private function validated(Request $request, ?SupplierOffer $offer = null): array
    {
        return $request->validate([
            'supplier_id' => ['required', 'integer', 'exists:suppliers,id'],
            'product_variant_id' => [
                'required',
                'integer',
                'exists:product_variants,id',
                Rule::unique('supplier_offers', 'product_variant_id')
                    ->where(fn ($query) => $query->where('supplier_id', $request->input('supplier_id')))
                    ->ignore($offer?->id),
            ],
            'external_product_id' => [
                'nullable',
                'string',
                'max:255',
                Rule::unique('supplier_offers', 'external_product_id')
                    ->where(fn ($query) => $query->where('supplier_id', $request->input('supplier_id')))
                    ->ignore($offer?->id),
            ],
            'wholesale_cost' => ['required', 'regex:/^\d{1,12}(?:\.\d{1,4})?$/'],
            'currency' => ['required', 'regex:/^[A-Za-z]{3}$/'],
            'inventory_type' => ['required', Rule::in(array_column(InventoryType::cases(), 'value'))],
            'fulfillment_type' => ['required', Rule::in(array_column(FulfillmentType::cases(), 'value'))],
            'priority' => ['required', 'integer', 'min:0', 'max:4294967295'],
            'status' => ['required', Rule::in(array_column(CommonStatus::cases(), 'value'))],
        ]);
    }
}
