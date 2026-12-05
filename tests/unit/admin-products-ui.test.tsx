import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'

const mockRouterRefresh = vi.fn()
const mockToggleProductActive = vi.fn()
const mockToggleProductFeatured = vi.fn()
const mockDeleteProduct = vi.fn()
const mockBulkUpdateProductStatus = vi.fn()
const mockBulkDeleteProducts = vi.fn()

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
    refresh: mockRouterRefresh,
  }),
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
  bulkDeleteProducts: (...args: unknown[]) => mockBulkDeleteProducts(...args),
}))

import { ToastProvider } from '@/components/ui/toast'
import { AdminConfirmDialogProvider } from '@/components/admin/admin-confirm-dialog'
import { DeleteProductButton } from '@/components/admin/product-row-controls'
import { ProductList, type ProductWithCategory } from '@/components/admin/product-list'
import { ProductSidebarCards } from '@/components/admin/product-sidebar-cards'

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
})
