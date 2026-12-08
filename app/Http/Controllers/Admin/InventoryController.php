<?php

namespace App\Http\Controllers\Admin;

use App\Enums\InventoryType;
use App\Exceptions\InsufficientInventoryException;
use App\Http\Controllers\Controller;
use App\Models\SupplierOffer;
use App\Services\InventoryService;
use Illuminate\Contracts\View\View;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;

class InventoryController extends Controller
{
    public function index(): View
    {
        return view('admin.inventory.index', [
            'offers' => SupplierOffer::query()
                ->with(['supplier:id,name,code', 'variant:id,product_id,name,sku', 'variant.product:id,name'])
                ->orderBy('supplier_id')
                ->paginate(30),
        ]);
    }

    public function adjust(Request $request, SupplierOffer $offer, InventoryService $inventory): RedirectResponse
    {
        $data = $request->validate([
            'adjustment' => ['required', 'integer', 'between:-1000000,1000000', 'not_in:0'],
            'reason' => ['required', 'string', 'max:255'],
        ]);

        if ($offer->inventory_type !== InventoryType::LOCALLY_OWNED) {
            return back()->withErrors([
                'adjustment' => 'فقط موجودی متعلق به فروشگاه قابل تغییر است؛ موجودی تأمین‌کننده صرفاً گزارش‌شده است.',
            ]);
        }

        try {
            $inventory->adjust($offer, (int) $data['adjustment'], $data['reason'], $request->user()->id);
        } catch (InsufficientInventoryException $exception) {
            return back()->withErrors(['adjustment' => $exception->getMessage()]);
        }

        return back()->with('status', 'تغییر موجودی ثبت شد.');
    }
}
