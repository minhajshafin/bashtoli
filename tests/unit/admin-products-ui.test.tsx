import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const mockRouterRefresh = vi.fn()
const mockRouterPush = vi.fn()
const mockToggleProductActive = vi.fn()
const mockToggleProductFeatured = vi.fn()
const mockDeleteProduct = vi.fn()
const mockBulkUpdateProductStatus = vi.fn()
const mockBulkUpdateProductFeatured = vi.fn()
const mockBulkUpdateProductPrices = vi.fn()
const mockBulkUpdateProductCategories = vi.fn()
const mockBulkDeleteProducts = vi.fn()
const mockUpdateVariantsBulk = vi.fn()
const mockSaveProductOptionsAndValues = vi.fn()
const mockUpdateProductImageAlt = vi.fn()
const mockSaveProductImageOrder = vi.fn()
const mockDeleteProductImage = vi.fn()

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: mockRouterPush,
    refresh: mockRouterRefresh,
  }),
}))

vi.mock('next/image', () => ({
  default: (
    props: React.ImgHTMLAttributes<HTMLImageElement> & {
      fill?: boolean
      unoptimized?: boolean
    }
  ) => {
    const imgProps = { ...props }
    delete imgProps.fill
    delete imgProps.unoptimized
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img alt={imgProps.alt ?? ''} src={typeof imgProps.src === 'string' ? imgProps.src : ''} {...imgProps} />
    )
  },
}))

vi.mock('next/link', () => ({
  default: ({
    children,
    href,
    ...rest
  }: {
    children: React.ReactNode
    href: string
  } & React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}))

vi.mock('@/lib/actions/product-status', () => ({
  toggleProductActive: (...args: unknown[]) => mockToggleProductActive(...args),
  toggleProductFeatured: (...args: unknown[]) => mockToggleProductFeatured(...args),
}))

vi.mock('@/lib/actions/product-delete', () => ({
  deleteProduct: (...args: unknown[]) => mockDeleteProduct(...args),
}))

vi.mock('@/lib/actions/product-bulk', () => ({
  bulkUpdateProductStatus: (...args: unknown[]) => mockBulkUpdateProductStatus(...args),
  bulkUpdateProductFeatured: (...args: unknown[]) =>
    mockBulkUpdateProductFeatured(...args),
  bulkUpdateProductPrices: (...args: unknown[]) =>
    mockBulkUpdateProductPrices(...args),
  bulkUpdateProductCategories: (...args: unknown[]) =>
    mockBulkUpdateProductCategories(...args),
  bulkDeleteProducts: (...args: unknown[]) => mockBulkDeleteProducts(...args),
}))

vi.mock('@/lib/actions/variants-bulk', () => ({
  updateVariantsBulk: (...args: unknown[]) => mockUpdateVariantsBulk(...args),
}))

vi.mock('@/lib/actions/variants', () => ({
  saveProductOptionsAndValues: (...args: unknown[]) =>
    mockSaveProductOptionsAndValues(...args),
}))

vi.mock('@/lib/actions/product-images', () => ({
  addProductImage: vi.fn(),
  updateProductImageAlt: (...args: unknown[]) => mockUpdateProductImageAlt(...args),
  saveProductImageOrder: (...args: unknown[]) => mockSaveProductImageOrder(...args),
  deleteProductImage: (...args: unknown[]) => mockDeleteProductImage(...args),
}))

import { ToastProvider } from '@/components/ui/toast'
import { AdminConfirmDialogProvider } from '@/components/admin/admin-confirm-dialog'
import { DeleteProductButton } from '@/components/admin/product-row-controls'
import { ProductList, type ProductWithCategory } from '@/components/admin/product-list'
import { AdminProductCategoryFilter } from '@/components/admin/admin-product-category-filter'
import { CategoryList } from '@/components/admin/category-list'
import { ProductSidebarCards } from '@/components/admin/product-sidebar-cards'
import { ProductStudioHeader } from '@/components/admin/product-studio-header'
import { VariantTable } from '@/components/admin/variant-table'
import { ImageGalleryAdmin } from '@/components/admin/image-gallery-admin'

function renderWithProviders(ui: React.ReactNode) {
  return render(
    <ToastProvider variant="admin">
      <AdminConfirmDialogProvider>{ui}</AdminConfirmDialogProvider>
    </ToastProvider>
  )
}

const CAT_NOTEBOOKS = {
  id: 'cat-1',
  name: 'Notebooks',
  slug: 'notebooks',
  sort_order: 1,
  image_url: null,
  is_featured: false,
  featured_order: 0,
  created_at: '2026-01-01T00:00:00Z',
}

const CAT_GIFT = {
  id: 'cat-2',
  name: 'Gift & Craft',
  slug: 'gift-craft',
  sort_order: 2,
  image_url: null,
  is_featured: false,
  featured_order: 0,
  created_at: '2026-01-01T00:00:00Z',
}

const SAMPLE_PRODUCTS: ProductWithCategory[] = [
  {
    id: '11111111-1111-4111-8111-111111111111',
    name: 'Active Multi Journal',
    slug: 'active-multi-journal',
    description: null,
    category_id: CAT_NOTEBOOKS.id,
    base_price: 450,
    active: true,
    featured: false,
    created_at: '2026-01-02T00:00:00Z',
    updated_at: '2026-01-02T00:00:00Z',
    categories: CAT_NOTEBOOKS,
    productCategories: [CAT_NOTEBOOKS, CAT_GIFT],
  },
  {
    id: '22222222-2222-4222-8222-222222222222',
    name: 'Draft Sketchpad',
    slug: 'draft-sketchpad',
    description: null,
    category_id: CAT_GIFT.id,
    base_price: 220,
    active: false,
    featured: false,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    categories: CAT_GIFT,
    productCategories: [CAT_GIFT],
  },
]

describe('Admin Products Multi-Category & Bulk Selection UI', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('DeleteProductButton prompts Change to Draft on active product without calling deleteProduct', async () => {
    mockToggleProductActive.mockResolvedValueOnce({ error: null })

    renderWithProviders(
      <DeleteProductButton id="p-active" name="Active Pen" active={true} />
    )

    fireEvent.click(screen.getByRole('button', { name: 'Delete Active Pen' }))
    expect(
      screen.getByText('Change "Active Pen" to Draft first?')
    ).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Change to Draft' }))

    await waitFor(() => {
      expect(mockToggleProductActive).toHaveBeenCalledWith('p-active', false)
    })
    expect(mockDeleteProduct).not.toHaveBeenCalled()
    expect(mockRouterRefresh).toHaveBeenCalled()
  })

  it('ProductSidebarCards renders fieldset checkbox group and supports multi-select & Clear all', () => {
    const onFieldChange = vi.fn()
    renderWithProviders(
      <ProductSidebarCards
        mode="edit"
        categories={[CAT_NOTEBOOKS, CAT_GIFT]}
        formData={{
          name: 'Test',
          slug: 'test',
          description: '',
          category_ids: [CAT_NOTEBOOKS.id],
          base_price: '100',
          active: true,
          featured: false,
          initial_stock_qty: '0',
        }}
        isDeleting={false}
        onFieldChange={onFieldChange}
        onDeleteProduct={vi.fn()}
      />
    )

    expect(screen.getByRole('group', { name: 'Categories' })).toBeInTheDocument()
    expect(screen.getByText('1 selected')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('checkbox', { name: 'Gift & Craft' }))
    expect(onFieldChange).toHaveBeenCalledWith('category_ids', [
      CAT_NOTEBOOKS.id,
      CAT_GIFT.id,
    ])

    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }))
    expect(onFieldChange).toHaveBeenCalledWith('category_ids', [])
  })

  it('ProductList handles indeterminate Select All, cross-page matching option, and Draft-first flow preserving selection', async () => {
    mockBulkUpdateProductStatus.mockResolvedValueOnce({ error: null, updatedCount: 1 })
    mockBulkDeleteProducts.mockResolvedValueOnce({
      error: null,
      deletedCount: 2,
      skippedOrderedCount: 0,
    })

    renderWithProviders(
      <ProductList
        products={SAMPLE_PRODUCTS}
        totalCount={10}
        currentFilters={{ status: 'all', search: '' }}
      />
    )

    // Multiple category pills rendered for Active Multi Journal
    expect(screen.getAllByText('Notebooks').length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByText('Gift & Craft').length).toBeGreaterThanOrEqual(2)

    const selectAllCheckbox = screen.getByRole('checkbox', {
      name: 'Select all products on this page',
    }) as HTMLInputElement

    // Select one row -> indeterminate becomes true
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Active Multi Journal' }))
    expect(selectAllCheckbox.indeterminate).toBe(true)
    expect(screen.getByText('1 selected')).toBeInTheDocument()

    // Click Select All -> selects page and reveals matching banner
    fireEvent.click(selectAllCheckbox)
    expect(selectAllCheckbox.checked).toBe(true)
    expect(selectAllCheckbox.indeterminate).toBe(false)
    expect(screen.getByText('2 selected')).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Select all 10 matching products' })
    ).toBeInTheDocument()

    // Try bulk Delete with 1 active product selected -> prompts Change to Draft
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    expect(
      screen.getByText('"Active Multi Journal" is currently Active')
    ).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Change to Draft' }))

    await waitFor(() => {
      expect(mockBulkUpdateProductStatus).toHaveBeenCalledWith({
        active: false,
        selection: {
          scope: 'ids',
          productIds: [SAMPLE_PRODUCTS[0].id],
        },
      })
    })
    expect(mockBulkDeleteProducts).not.toHaveBeenCalled()

    // Selection remains intact (both rows still selected) -> click Delete again -> permanent delete modal
    expect(screen.getByText('2 selected')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    expect(screen.getByText('Delete 2 draft products?')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Delete Products' }))

    await waitFor(() => {
      expect(mockBulkDeleteProducts).toHaveBeenCalledWith({
        selection: {
          scope: 'ids',
          productIds: [SAMPLE_PRODUCTS[0].id, SAMPLE_PRODUCTS[1].id],
        },
      })
    })
  })

  it('ProductList opens BulkCategoryDialog, displays preview counts, and submits bulkUpdateProductCategories', async () => {
    mockBulkUpdateProductCategories.mockResolvedValueOnce({
      error: null,
      updatedCount: 2,
    })

    renderWithProviders(
      <ProductList
        products={SAMPLE_PRODUCTS}
        categories={[CAT_NOTEBOOKS, CAT_GIFT]}
        totalCount={2}
        currentFilters={{ status: 'all', search: '', category: 'all' }}
      />
    )

    fireEvent.click(
      screen.getByRole('checkbox', { name: 'Select all products on this page' })
    )

    fireEvent.click(screen.getByRole('button', { name: 'Edit Categories' }))

    expect(
      screen.getByRole('heading', { name: 'Edit Categories' })
    ).toBeInTheDocument()
    expect(screen.getByText('1/2')).toBeInTheDocument()
    expect(screen.getByText('2/2')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('radio', { name: 'Replace' }))
    expect(
      screen.getByText(/mark the selected products as/i)
    ).toBeInTheDocument()

    fireEvent.click(screen.getByRole('checkbox', { name: /Notebooks/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Apply to 2 products' }))

    await waitFor(() => {
      expect(mockBulkUpdateProductCategories).toHaveBeenCalledWith({
        mode: 'replace',
        categoryIds: [CAT_NOTEBOOKS.id],
        selection: {
          scope: 'ids',
          productIds: [SAMPLE_PRODUCTS[0].id, SAMPLE_PRODUCTS[1].id],
        },
      })
    })
    expect(mockRouterRefresh).toHaveBeenCalled()
  })

  it('AdminProductCategoryFilter navigates with selected category while preserving status and search', () => {
    renderWithProviders(
      <AdminProductCategoryFilter
        categories={[CAT_NOTEBOOKS, CAT_GIFT]}
        currentCategory="all"
        currentStatus="active"
        currentSearch="journal"
      />
    )

    fireEvent.change(
      screen.getByRole('combobox', { name: 'Filter products by category' }),
      { target: { value: 'notebooks' } }
    )

    expect(mockRouterPush).toHaveBeenCalledWith(
      '/admin/products?status=active&search=journal&category=notebooks&page=1'
    )
  })

  it('ProductList renders thumbnails, supports Shift-click range selection, and runs bulk Feature/Unfeature', async () => {
    mockBulkUpdateProductFeatured.mockResolvedValueOnce({ error: null, updatedCount: 3 })

    const thirdProduct: ProductWithCategory = {
      ...SAMPLE_PRODUCTS[1],
      id: '33333333-3333-4333-8333-333333333333',
      name: 'Third Brass Ruler',
      slug: 'third-brass-ruler',
    }

    renderWithProviders(
      <ProductList
        products={[SAMPLE_PRODUCTS[0], SAMPLE_PRODUCTS[1], thirdProduct]}
        categories={[CAT_NOTEBOOKS, CAT_GIFT]}
        thumbnails={{
          [SAMPLE_PRODUCTS[0].id]: {
            url: 'https://example.com/journal.jpg',
            alt_text: 'Journal cover',
          },
        }}
        totalCount={3}
        currentFilters={{ status: 'all', search: '', category: 'all' }}
      />
    )

    expect(screen.getByAltText('Journal cover')).toHaveAttribute(
      'src',
      'https://example.com/journal.jpg'
    )

    // Click row 0, then Shift+click row 2 -> selects rows 0, 1, and 2
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Active Multi Journal' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Third Brass Ruler' }), {
      shiftKey: true,
    })
    expect(screen.getByText('3 selected')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /^Feature$/ }))

    await waitFor(() => {
      expect(mockBulkUpdateProductFeatured).toHaveBeenCalledWith({
        featured: true,
        selection: {
          scope: 'ids',
          productIds: [
            SAMPLE_PRODUCTS[0].id,
            SAMPLE_PRODUCTS[1].id,
            thirdProduct.id,
          ],
        },
      })
    })
    expect(
      screen.getByRole('switch', { name: 'Toggle Active Multi Journal featured' })
    ).toHaveAttribute('aria-checked', 'true')
  })

  it('CategoryList links each category item count to filtered admin products', () => {
    renderWithProviders(
      <CategoryList
        categories={[
          { ...CAT_NOTEBOOKS, products: [{ count: 5 }] },
          { ...CAT_GIFT, products: [{ count: 0 }] },
        ]}
      />
    )

    expect(
      screen.getByRole('link', { name: 'View 5 products in Notebooks' })
    ).toHaveAttribute('href', '/admin/products?category=notebooks')
    expect(
      screen.getByRole('link', { name: 'View 0 products in Gift & Craft' })
    ).toHaveAttribute('href', '/admin/products?category=gift-craft')
  })

  it('ProductList opens BulkPriceDialog, renders Before -> After preview, and submits bulkUpdateProductPrices', async () => {
    mockBulkUpdateProductPrices.mockResolvedValueOnce({
      error: null,
      updatedCount: 2,
    })

    renderWithProviders(
      <ProductList
        products={SAMPLE_PRODUCTS}
        categories={[CAT_NOTEBOOKS, CAT_GIFT]}
        totalCount={2}
        currentFilters={{ status: 'all', search: '', category: 'all' }}
      />
    )

    fireEvent.click(
      screen.getByRole('checkbox', { name: 'Select all products on this page' })
    )
    fireEvent.click(screen.getByRole('button', { name: 'Edit Price' }))

    expect(
      screen.getByRole('heading', { name: 'Edit Prices' })
    ).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('Percentage Adjustment (%)'), {
      target: { value: '10' },
    })
    expect(screen.getByText('Tk 495')).toBeInTheDocument()
    expect(screen.getByText('Tk 242')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Apply to 2 products' }))

    await waitFor(() => {
      expect(mockBulkUpdateProductPrices).toHaveBeenCalledWith({
        mode: 'adjust_percent',
        value: 10,
        roundToInteger: true,
        updateAllVariants: false,
        selection: {
          scope: 'ids',
          productIds: [SAMPLE_PRODUCTS[0].id, SAMPLE_PRODUCTS[1].id],
        },
      })
    })
    expect(mockRouterRefresh).toHaveBeenCalled()
  })

  it('ProductStudioHeader shows live title, Preview link instead of View Store, and unified Save button', () => {
    renderWithProviders(
      <ProductStudioHeader
        mode="edit"
        product={SAMPLE_PRODUCTS[0]}
        formData={{
          name: 'Updated Ruled Pad',
          slug: 'active-multi-journal',
          description: '',
          category_ids: [],
          base_price: '450',
          active: true,
          featured: true,
          initial_stock_qty: '0',
        }}
        isDirty={true}
        isPending={false}
        isSaving={false}
        submitLabel="Save Changes"
        onCancelCreate={vi.fn()}
        onDiscard={vi.fn()}
        onUnifiedSave={vi.fn()}
      />
    )

    expect(
      screen.getByRole('heading', { name: 'Updated Ruled Pad', level: 1 })
    ).toBeInTheDocument()
    expect(
      screen.getByRole('link', { name: 'Preview product on storefront' })
    ).toHaveAttribute('href', '/products/active-multi-journal')
    expect(screen.queryByText('View Store')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save Changes' })).toBeInTheDocument()
  })

  it('VariantTable hides redundant price & bulk toggles for single-SKU products and toggles inline Options drawer', () => {
    const singleVariant = {
      id: 'var-single',
      product_id: SAMPLE_PRODUCTS[0].id,
      sku: 'PAD-001',
      price: 70,
      stock_qty: 12,
      active: true,
      option_values: {},
      created_at: '2026-01-01T00:00:00Z',
      updated_at: '2026-01-01T00:00:00Z',
    }

    const { rerender } = renderWithProviders(
      <VariantTable
        productId={SAMPLE_PRODUCTS[0].id}
        variants={[singleVariant]}
        initialOptions={[]}
      />
    )

    expect(
      screen.getByRole('heading', { name: 'Variants & Options' })
    ).toBeInTheDocument()
    expect(screen.queryByText('Price (BDT)')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Publish All' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Save Variant Changes' })).not.toBeInTheDocument()

    const addOptsBtn = screen.getByRole('button', { name: 'Add Options' })
    expect(addOptsBtn).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(addOptsBtn)
    expect(addOptsBtn).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('button', { name: 'Save & Generate Variants' })).toBeInTheDocument()

    const multiVariants = [
      { ...singleVariant, id: 'v1', sku: 'PAD-S', option_values: { Size: 'S' } },
      { ...singleVariant, id: 'v2', sku: 'PAD-M', price: 90, option_values: { Size: 'M' } },
    ]
    rerender(
      <ToastProvider variant="admin">
        <AdminConfirmDialogProvider>
          <VariantTable
            productId={SAMPLE_PRODUCTS[0].id}
            variants={multiVariants}
            initialOptions={[{ name: 'Size', values: ['S', 'M'] }]}
          />
        </AdminConfirmDialogProvider>
      </ToastProvider>
    )

    expect(screen.getByText('Price (BDT)')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Publish All' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Draft All' })).toBeInTheDocument()
  })

  it('ImageGalleryAdmin selects thumbnails and updates selected image alt text via single inspector bar', async () => {
    mockUpdateProductImageAlt.mockResolvedValueOnce({ error: null })
    const images = [
      {
        id: 'img-1',
        product_id: SAMPLE_PRODUCTS[0].id,
        url: 'https://example.com/1.jpg',
        alt_text: 'Front view',
        sort_order: 0,
        created_at: '2026-01-01T00:00:00Z',
      },
      {
        id: 'img-2',
        product_id: SAMPLE_PRODUCTS[0].id,
        url: 'https://example.com/2.jpg',
        alt_text: 'Side view',
        sort_order: 1,
        created_at: '2026-01-01T00:00:00Z',
      },
    ]

    renderWithProviders(
      <ImageGalleryAdmin productId={SAMPLE_PRODUCTS[0].id} images={images} />
    )

    expect(screen.getByLabelText('Alt text for image 1')).toHaveValue('Front view')
    fireEvent.click(screen.getByRole('button', { name: 'Select image 2' }))
    const alt2 = screen.getByLabelText('Alt text for image 2')
    expect(alt2).toHaveValue('Side view')

    fireEvent.change(alt2, { target: { value: 'Back margin detail' } })
    fireEvent.blur(alt2)
    await waitFor(() => {
      expect(mockUpdateProductImageAlt).toHaveBeenCalledWith(
        'img-2',
        'Back margin detail'
      )
    })
  })
})
