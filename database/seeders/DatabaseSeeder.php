<?php

namespace Database\Seeders;

use App\Models\User;
use App\Models\Supplier;
use Illuminate\Database\Console\Seeds\WithoutModelEvents;
use Illuminate\Database\Seeder;

class DatabaseSeeder extends Seeder
{
    use WithoutModelEvents;

    /**
     * Seed the application's database.
     */
    public function run(): void
    {
        // User::factory(10)->create();

        User::factory()->create([
            'name' => 'Test User',
            'email' => 'test@example.com',
        ]);

        foreach ([
            ['name' => 'TUNVN', 'code' => 'TUNVN', 'integration_type' => 'manual', 'priority' => 10],
            ['name' => 'Birgen', 'code' => 'BIRGEN', 'integration_type' => 'manual', 'priority' => 20],
        ] as $supplier) {
            Supplier::query()->updateOrCreate(
                ['code' => $supplier['code']],
                [
                    'name' => $supplier['name'],
                    'integration_type' => $supplier['integration_type'],
                    'status' => 'inactive',
                    'priority' => $supplier['priority'],
                    'configuration' => [],
                    'encrypted_credentials' => [],
                ],
            );
        }
    }
}
