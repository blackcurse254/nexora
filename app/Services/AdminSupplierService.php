<?php

namespace App\Services;

use App\Models\Supplier;

class AdminSupplierService
{
    public function create(array $data): Supplier
    {
        return Supplier::query()->create([
            'name' => $data['name'],
            'code' => strtoupper($data['code']),
            'description' => $data['description'] ?? null,
            'integration_type' => $data['integration_type'],
            'status' => $data['status'],
            'priority' => $data['priority'],
            'contact_information' => $data['contact_information'] ?? null,
            'configuration' => [],
            'encrypted_credentials' => null,
        ]);
    }

    public function update(Supplier $supplier, array $data): Supplier
    {
        $supplier->update([
            'name' => $data['name'],
            'description' => $data['description'] ?? null,
            'integration_type' => $data['integration_type'],
            'status' => $data['status'],
            'priority' => $data['priority'],
            'contact_information' => array_merge(
                $supplier->contact_information ?? [],
                $data['contact_information'] ?? [],
            ),
        ]);

        return $supplier->refresh();
    }

    public function deactivate(Supplier $supplier): void
    {
        $supplier->update(['status' => 'inactive']);
    }
}
