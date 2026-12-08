<?php

namespace Tests\Feature;

use App\Enums\InventoryType;
use App\Models\Category;
use App\Models\Product;
use App\Models\ProductVariant;
use App\Models\Supplier;
use App\Models\SupplierOffer;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class AdminCatalogTest extends TestCase
{
    use RefreshDatabase;

    public function test_admin_routes_are_forbidden_for_ordinary_users_and_available_to_admins(): void
    {
        $this->get(route('admin.dashboard'))->assertRedirect(route('login'));

        $this->actingAs(User::factory()->create())
            ->get(route('admin.dashboard'))
            ->assertForbidden();

        $this->actingAs($this->admin())
            ->get(route('admin.dashboard'))
            ->assertOk()
            ->assertSee('نمای کلی مدیریت');
    }

    public function test_admin_catalog_management_screens_render(): void
    {
        $admin = $this->admin();
        $product = $this->publishedProduct();
        $supplier = $this->supplier();
        $offer = $this->offer($supplier, $product->variants()->firstOrFail(), InventoryType::LOCALLY_OWNED);

        $this->actingAs($admin);

        foreach ([
            route('admin.products.index'),
            route('admin.products.create'),
            route('admin.products.edit', $product),
            route('admin.categories.index'),
            route('admin.categories.create'),
            route('admin.categories.edit', $product->category),
            route('admin.suppliers.index'),
            route('admin.suppliers.create'),
            route('admin.suppliers.edit', $supplier),
            route('admin.supplier-offers.index'),
            route('admin.supplier-offers.create'),
            route('admin.supplier-offers.edit', $offer),
            route('admin.inventory.index'),
        ] as $url) {
            $this->get($url)->assertOk();
        }
    }

    public function test_admin_can_create_product_variant_and_image_and_storefront_shows_database_catalog_only(): void
    {
        Storage::fake('public');
        $admin = $this->admin();
        $category = $this->category();
        $supplier = $this->supplier();

        $this->actingAs($admin)->post(route('admin.products.store'), [
            'category_id' => $category->id,
            'name' => 'NEXORA Real Catalog Product',
            'slug' => 'nexora-real-catalog-product',
            'short_description' => 'A real catalog item',
            'status' => 'active',
            'is_featured' => '1',
            'image' => UploadedFile::fake()->image('product.jpg'),
            'new_variant' => [
                'name' => 'ماهانه',
                'sku' => 'REAL-CATALOG-001',
                'retail_price' => '129000.50',
                'attributes' => '{"duration":"month"}',
            ],
        ])->assertRedirect(route('admin.products.index'));

        $product = Product::query()->with('variants')->firstOrFail();
        $variant = $product->variants->firstOrFail();
        $this->assertSame('129000.50', (string) $variant->retail_price);
        $this->assertSame(['duration' => 'month'], $variant->getAttribute('attributes'));
        $this->assertNotNull($product->image);
        Storage::disk('public')->assertExists($product->image);

        SupplierOffer::query()->create([
            'supplier_id' => $supplier->id,
            'product_variant_id' => $variant->id,
            'wholesale_cost' => '87654.3210',
            'currency' => 'USD',
            'inventory_type' => InventoryType::SUPPLIER_MANAGED,
            'available_quantity' => 999,
            'stock_status' => 'in_stock',
            'fulfillment_type' => 'manual',
            'status' => 'active',
        ]);
        $supplier->encrypted_credentials = ['api_key' => 'credential-must-never-be-public'];
        $supplier->save();

        $this->actingAs($admin)->put(route('admin.products.update', $product), [
            'category_id' => $category->id,
            'name' => 'NEXORA Updated Catalog Product',
            'slug' => 'nexora-real-catalog-product',
            'short_description' => 'Updated catalog item',
            'status' => 'active',
            'variants' => [
                [
                    'id' => $variant->id,
                    'name' => $variant->name,
                    'sku' => $variant->sku,
                    'attributes' => '{"duration":"month"}',
                    'retail_price' => '139000.50',
                    'status' => 'active',
                ],
            ],
        ])->assertRedirect(route('admin.products.index'));

        $this->assertSame('139000.50', (string) $variant->fresh()->retail_price);

        $this->get(route('home'))
            ->assertOk()
            ->assertSee('NEXORA Updated Catalog Product')
            ->assertSee('۱۳۹,۰۰۰.۵۰ تومان')
            ->assertDontSee('87654.3210')
            ->assertDontSee('credential-must-never-be-public')
            ->assertDontSee('ابزارهای هوشمند');
    }

    public function test_archived_products_disappear_from_storefront_and_can_be_restored_by_admin(): void
    {
        $product = $this->publishedProduct();
        $admin = $this->admin();

        $this->actingAs($admin)->delete(route('admin.products.destroy', $product))
            ->assertRedirect(route('admin.products.index'));

        $this->get(route('home'))->assertDontSee($product->name);
        $this->actingAs($admin)->post(route('admin.products.restore', $product->id))
            ->assertRedirect(route('admin.products.index'));
        $this->get(route('home'))->assertSee($product->name);
    }

    public function test_admin_can_manage_category_hierarchy_without_creating_cycles(): void
    {
        $admin = $this->admin();
        $parent = $this->category(['name' => 'Parent', 'slug' => 'parent']);
        $child = $this->category(['name' => 'Child', 'slug' => 'child', 'parent_id' => $parent->id]);

        $this->actingAs($admin)
            ->put(route('admin.categories.update', $parent), [
                'name' => 'Parent',
                'slug' => 'parent',
                'parent_id' => $child->id,
                'status' => 'active',
                'sort_order' => 0,
            ])
            ->assertSessionHasErrors('parent_id');

        $this->actingAs($admin)->get(route('admin.categories.index'))->assertOk()->assertSee('Parent')->assertSee('Child');
    }

    public function test_admin_can_upload_replace_and_remove_category_images_without_deleting_shared_files(): void
    {
        Storage::fake('public');
        $admin = $this->admin();
        $this->actingAs($admin);

        $this->post(route('admin.categories.store'), [
            'name' => 'Image category',
            'slug' => 'image-category',
            'status' => 'active',
            'sort_order' => 0,
            'image' => UploadedFile::fake()->image('first.jpg', 1600, 900),
        ])->assertRedirect(route('admin.categories.index'));

        $category = Category::query()->where('slug', 'image-category')->firstOrFail();
        $otherCategory = $this->category(['name' => 'Shared category', 'slug' => 'shared-category']);
        $firstPath = $category->fresh()->image_path;
        $this->assertStringStartsWith('categories/', $firstPath);
        Storage::disk('public')->assertExists($firstPath);
        $this->get(route('admin.categories.edit', $category))->assertOk()->assertSee(Storage::disk('public')->url($firstPath));
        $this->get(route('admin.categories.index'))->assertOk()->assertSee(Storage::disk('public')->url($firstPath));

        $this->put(route('admin.categories.update', $category), $this->categoryData($category))
            ->assertRedirect(route('admin.categories.index'));
        $this->assertSame($firstPath, $category->fresh()->image_path);
        Storage::disk('public')->assertExists($firstPath);

        $otherCategory->update(['image_path' => $firstPath]);
        $this->put(route('admin.categories.update', $category), $this->categoryData($category, [
            'image' => $this->fakeWebpImage('replacement.webp', 1280, 720),
        ]))->assertRedirect(route('admin.categories.index'));

        $replacementPath = $category->fresh()->image_path;
        $this->assertNotSame($firstPath, $replacementPath);
        Storage::disk('public')->assertExists($firstPath);
        Storage::disk('public')->assertExists($replacementPath);

        $this->put(route('admin.categories.update', $otherCategory), $this->categoryData($otherCategory, [
            'remove_image' => '1',
        ]))->assertRedirect(route('admin.categories.index'));
        $this->assertNull($otherCategory->fresh()->image_path);
        Storage::disk('public')->assertMissing($firstPath);

        $this->put(route('admin.categories.update', $category), $this->categoryData($category, [
            'remove_image' => '1',
        ]))->assertRedirect(route('admin.categories.index'));
        $this->assertNull($category->fresh()->image_path);
        Storage::disk('public')->assertMissing($replacementPath);
    }

    public function test_category_image_upload_rejects_invalid_content_and_dimensions(): void
    {
        Storage::fake('public');
        $admin = $this->admin();
        $category = $this->category(['name' => 'Image validation', 'slug' => 'image-validation']);

        $this->actingAs($admin)
            ->put(route('admin.categories.update', $category), $this->categoryData($category, [
                'image' => UploadedFile::fake()->createWithContent('fake.jpg', 'not an image'),
            ]))
            ->assertSessionHasErrors('image');

        $this->put(route('admin.categories.update', $category), $this->categoryData($category, [
            'image' => UploadedFile::fake()->image('too-small.png', 320, 180),
        ]))->assertSessionHasErrors('image');

        $this->assertNull($category->fresh()->image_path);
        $this->assertSame([], Storage::disk('public')->allFiles());
    }

    public function test_php_upload_errors_are_logged_without_exposing_server_details(): void
    {
        Storage::fake('public');
        Log::spy();

        $admin = $this->admin();
        $category = $this->category(['name' => 'Upload error', 'slug' => 'upload-error']);
        $temporaryUpload = UploadedFile::fake()->createWithContent('failed.jpg', '');
        $failedUpload = new UploadedFile(
            $temporaryUpload->getPathname(),
            'failed.jpg',
            'image/jpeg',
            UPLOAD_ERR_CANT_WRITE,
            true,
        );

        $this->actingAs($admin)
            ->put(route('admin.categories.update', $category), $this->categoryData($category, [
                'image' => $failedUpload,
            ]))
            ->assertSessionHasErrors('image');

        Log::shouldHaveReceived('warning')
            ->once()
            ->withArgs(fn (string $message, array $context): bool => $message === 'Category image upload failed before validation.'
                && $context['upload_error_code'] === UPLOAD_ERR_CANT_WRITE
                && $context['category_id'] === $category->id
                && ! array_key_exists('temporary_path', $context));

        $this->assertNull($category->fresh()->image_path);
        $this->assertSame([], Storage::disk('public')->allFiles());
    }

    public function test_storefront_renders_cover_images_for_top_level_categories_only(): void
    {
        Storage::fake('public');
        Storage::disk('public')->put('categories/root-cover.webp', 'root-image');
        $parent = $this->category([
            'name' => 'Root cover category',
            'slug' => 'root-cover-category',
            'image_path' => 'categories/root-cover.webp',
        ]);
        $this->category([
            'name' => 'Text only child',
            'slug' => 'text-only-child',
            'parent_id' => $parent->id,
            'image_path' => 'categories/child-cover.webp',
        ]);
        $this->category(['name' => 'Fallback category', 'slug' => 'fallback-category']);

        $this->get(route('home'))
            ->assertOk()
            ->assertSee(Storage::disk('public')->url('categories/root-cover.webp'))
            ->assertSee('alt="دسته‌بندی Root cover category"', escape: false)
            ->assertSee('category-cover-fallback')
            ->assertDontSee(Storage::disk('public')->url('categories/child-cover.webp'))
            ->assertDontSee('alt="دسته‌بندی Text only child"', escape: false)
            ->assertSee('category-subcategory-link')
            ->assertSee('data-category-toggle', escape: false)
            ->assertDontSee('category-card--text');
    }

    public function test_storefront_separates_active_roots_and_subcategories_and_links_products_to_the_selected_category(): void
    {
        $parent = $this->category(['name' => 'Main category', 'slug' => 'main-category']);
        $child = $this->category([
            'name' => 'Active child',
            'slug' => 'active-child',
            'parent_id' => $parent->id,
        ]);
        $this->category([
            'name' => 'Inactive child',
            'slug' => 'inactive-child',
            'parent_id' => $parent->id,
            'status' => 'inactive',
        ]);
        $standalone = $this->category(['name' => 'Standalone category', 'slug' => 'standalone-category']);
        $this->category(['name' => 'Inactive root', 'slug' => 'inactive-root', 'status' => 'inactive']);
        $childProduct = $this->productInCategory($child, 'Child category product');
        $standaloneProduct = $this->productInCategory($standalone, 'Standalone category product');

        $this->get(route('home'))
            ->assertOk()
            ->assertSee('Main category')
            ->assertSee('Standalone category')
            ->assertDontSee('Inactive root')
            ->assertDontSee('Inactive child')
            ->assertSee('aria-controls="category-subcategories-'.$parent->id.'"', escape: false)
            ->assertSee('data-filter="active-child"', escape: false)
            ->assertSee('href="#products"', escape: false)
            ->assertSee('data-filter="standalone-category"', escape: false)
            ->assertSee('data-category="'.$child->slug.'"', escape: false)
            ->assertSee('data-category="'.$standalone->slug.'"', escape: false)
            ->assertSee($childProduct->name)
            ->assertSee($standaloneProduct->name);
    }

    public function test_inventory_changes_are_recorded_and_supplier_reported_stock_is_read_only(): void
    {
        $admin = $this->admin();
        $product = $this->publishedProduct();
        $variant = $product->variants()->firstOrFail();
        $supplier = $this->supplier();
        $localOffer = $this->offer($supplier, $variant, InventoryType::LOCALLY_OWNED);
        $remoteOffer = $this->offer($this->supplier('Birgen', 'BIRGEN'), $variant, InventoryType::SUPPLIER_MANAGED);

        $this->actingAs($admin)->post(route('admin.inventory.adjust', $localOffer), [
            'adjustment' => 4,
            'reason' => 'Initial stock',
        ])->assertRedirect();
        $this->assertDatabaseHas('supplier_offers', ['id' => $localOffer->id, 'available_quantity' => 4, 'stock_quantity' => 4]);
        $this->assertDatabaseHas('inventory_movements', ['supplier_offer_id' => $localOffer->id, 'quantity' => 4, 'created_by' => $admin->id]);

        $this->post(route('admin.inventory.adjust', $remoteOffer), [
            'adjustment' => 4,
            'reason' => 'Invalid local adjustment',
        ])->assertSessionHasErrors('adjustment');
        $this->assertDatabaseHas('supplier_offers', ['id' => $remoteOffer->id, 'available_quantity' => 0]);
    }

    public function test_supplier_management_never_overwrites_or_exposes_encrypted_credentials(): void
    {
        $supplier = $this->supplier();
        $supplier->encrypted_credentials = ['api_key' => 'secret-value'];
        $supplier->save();
        $admin = $this->admin();

        $this->actingAs($admin)->get(route('admin.suppliers.edit', $supplier))
            ->assertOk()
            ->assertDontSee('secret-value');

        $this->put(route('admin.suppliers.update', $supplier), [
            'name' => 'Updated supplier',
            'integration_type' => 'manual',
            'status' => 'inactive',
            'priority' => 5,
            'contact_information' => ['contact' => 'ops@example.test'],
        ])->assertRedirect(route('admin.suppliers.index'));

        $this->assertSame('secret-value', $supplier->fresh()->encrypted_credentials['api_key']);
    }

    public function test_supplier_creation_is_limited_to_the_initial_suppliers_and_deactivation_preserves_offers(): void
    {
        $admin = $this->admin();
        $supplier = $this->supplier('TUNVN', 'TUNVN');
        $product = $this->publishedProduct();
        $offer = $this->offer($supplier, $product->variants()->firstOrFail(), InventoryType::LOCALLY_OWNED);

        $this->actingAs($admin)->post(route('admin.suppliers.store'), [
            'name' => 'Birgen',
            'code' => 'BIRGEN',
            'integration_type' => 'manual',
            'status' => 'inactive',
            'priority' => 20,
        ])->assertRedirect(route('admin.suppliers.index'));

        $this->assertDatabaseHas('suppliers', ['code' => 'BIRGEN', 'status' => 'inactive']);
        $this->delete(route('admin.suppliers.destroy', $supplier))
            ->assertRedirect(route('admin.suppliers.index'));
        $this->assertDatabaseHas('supplier_offers', ['id' => $offer->id, 'supplier_id' => $supplier->id]);
        $this->assertDatabaseHas('suppliers', ['id' => $supplier->id, 'status' => 'inactive']);
    }

    private function admin(): User
    {
        $user = User::factory()->create();
        $user->forceFill(['is_admin' => true])->save();

        return $user;
    }

    private function category(array $attributes = []): Category
    {
        return Category::query()->create(array_merge([
            'name' => 'Catalog category',
            'slug' => 'category-'.uniqid(),
            'status' => 'active',
        ], $attributes));
    }

    private function categoryData(Category $category, array $overrides = []): array
    {
        return array_merge([
            'name' => $category->name,
            'slug' => $category->slug,
            'parent_id' => $category->parent_id,
            'description' => $category->description,
            'icon' => $category->icon,
            'status' => $category->status->value,
            'sort_order' => $category->sort_order ?? 0,
        ], $overrides);
    }

    private function fakeWebpImage(string $name, int $width, int $height): UploadedFile
    {
        $image = imagecreatetruecolor($width, $height);
        ob_start();
        imagewebp($image);
        $contents = ob_get_clean();
        imagedestroy($image);

        return UploadedFile::fake()->createWithContent($name, $contents);
    }

    private function publishedProduct(): Product
    {
        $product = Product::query()->create([
            'category_id' => $this->category()->id,
            'name' => 'Published product',
            'slug' => 'published-'.uniqid(),
            'status' => 'active',
        ]);
        $product->variants()->create([
            'name' => 'One month',
            'sku' => 'SKU-'.uniqid(),
            'retail_price' => '250.00',
            'currency' => 'IRT',
            'status' => 'active',
        ]);

        return $product;
    }

    private function productInCategory(Category $category, string $name): Product
    {
        $product = Product::query()->create([
            'category_id' => $category->id,
            'name' => $name,
            'slug' => str($name)->slug().'-'.uniqid(),
            'status' => 'active',
        ]);
        $product->variants()->create([
            'name' => 'One month',
            'sku' => 'SKU-'.uniqid(),
            'retail_price' => '250.00',
            'currency' => config('commerce.retail_currency'),
            'status' => 'active',
        ]);

        return $product;
    }

    private function supplier(string $name = 'TUNVN', string $code = 'TUNVN'): Supplier
    {
        return Supplier::query()->create([
            'name' => $name,
            'code' => $code.'-'.uniqid(),
            'integration_type' => 'manual',
            'status' => 'active',
            'priority' => 10,
            'configuration' => [],
            'encrypted_credentials' => [],
        ]);
    }

    private function offer(Supplier $supplier, ProductVariant $variant, InventoryType $inventoryType): SupplierOffer
    {
        return SupplierOffer::query()->create([
            'supplier_id' => $supplier->id,
            'product_variant_id' => $variant->id,
            'wholesale_cost' => '10.0000',
            'currency' => 'USD',
            'inventory_type' => $inventoryType,
            'available_quantity' => 0,
            'stock_status' => 'out_of_stock',
            'fulfillment_type' => 'manual',
            'status' => 'active',
        ]);
    }
}
