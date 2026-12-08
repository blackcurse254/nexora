<?php

namespace App\Http\Controllers;

use App\Services\StorefrontCatalogService;
use Illuminate\Contracts\View\View;

class StorefrontController extends Controller
{
    public function __invoke(StorefrontCatalogService $catalog): View
    {
        return view('store', $catalog->data());
    }
}
