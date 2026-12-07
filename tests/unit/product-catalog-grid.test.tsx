import React from 'react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'
import {
  ProductCatalogGrid,
  mergeUniqueProducts,
} from '@/components/storefront/product-catalog-grid'
import { ToastProvider } from '@/components/ui/toast'
import { WishlistProvider } from '@/lib/wishlist/wishlist-context'
import { CartProvider } from '@/lib/cart/cart-context'
import type { ProductWithDetails } from '@/lib/queries/products'

vi.mock('next/image', () => ({
  default: (props: React.ImgHTMLAttributes<HTMLImageElement> & { fill?: boolean }) => {
    const { fill: _fill, ...rest } = props
    void _fill
    // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text
    return <img {...rest} />
  },
}))

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
  usePathname: () => '/products',
}))

function makeProduct(index: number): ProductWithDetails {
  return {
    id: `prod-${index}`,
    name: `Stationery Item ${index}`,
    slug: `stationery-item-${index}`,
    description: `Description ${index}`,
    base_price: 100 + index,
    active: true,
    featured: false,
    category_id: 'cat-1',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    categories: {
      id: 'cat-1',
      name: 'Notebooks',
      slug: 'notebooks',
      sort_order: 1,
      image_url: null,
      is_featured: true,
      featured_order: 1,
      created_at: '2026-01-01T00:00:00Z',
    },
    productCategories: [],
    product_variants: [
      {
        id: `var-${index}`,
        product_id: `prod-${index}`,
        sku: `SKU-${index}`,
        price: 100 + index,
        stock_qty: 10,
        active: true,
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
        option_values: {},
      },
    ],
    product_images: [],
  }
}

function renderGrid(props: Partial<React.ComponentProps<typeof ProductCatalogGrid>> = {}) {
  const initialProducts = props.initialProducts ?? [makeProduct(1), makeProduct(2)]
  return render(
    <ToastProvider>
      <WishlistProvider isLoggedIn={false}>
        <CartProvider isLoggedIn={false}>
          <ProductCatalogGrid
            initialProducts={initialProducts}
            totalCount={props.totalCount ?? 5}
            lowStockThreshold={props.lowStockThreshold ?? 5}
            sort={props.sort ?? 'new'}
            pageSize={props.pageSize ?? 2}
            maxAutoLoads={props.maxAutoLoads ?? 2}
            categorySlug={props.categorySlug}
            searchQuery={props.searchQuery}
          />
        </CartProvider>
      </WishlistProvider>
    </ToastProvider>
  )
}

describe('ProductCatalogGrid (Hybrid auto-scroll + Load More)', () => {
  let observerCallback: ((entries: Array<{ isIntersecting: boolean }>) => void) | null = null
  const mockObserve = vi.fn()
  const mockDisconnect = vi.fn()

  beforeEach(() => {
    vi.clearAllMocks()
    sessionStorage.clear()
    observerCallback = null

    class MockIntersectionObserver {
      constructor(cb: (entries: Array<{ isIntersecting: boolean }>) => void) {
        observerCallback = cb
      }
      observe = mockObserve
      disconnect = mockDisconnect
      unobserve = vi.fn()
    }

    vi.stubGlobal('IntersectionObserver', MockIntersectionObserver)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('deduplicates products by id via mergeUniqueProducts', () => {
    const p1 = makeProduct(1)
    const p2 = makeProduct(2)
    const p3 = makeProduct(3)

    const merged = mergeUniqueProducts([p1, p2], [p2, p3])
    expect(merged.map((p) => p.id)).toEqual(['prod-1', 'prod-2', 'prod-3'])
  })

  it('auto-loads up to maxAutoLoads batches on scroll, then requires explicit Load More click', async () => {
    const fetchMock = vi
      .fn()
      // Auto batch 1 (page 2 -> items 3, 4)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          products: [makeProduct(3), makeProduct(4)],
          totalCount: 7,
          page: 2,
          limit: 2,
          hasMore: true,
        }),
      })
      // Auto batch 2 (page 3 -> items 5, 6)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          products: [makeProduct(5), makeProduct(6)],
          totalCount: 7,
          page: 3,
          limit: 2,
          hasMore: true,
        }),
      })
      // Manual batch 3 (page 4 -> item 7)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          products: [makeProduct(7)],
          totalCount: 7,
          page: 4,
          limit: 2,
          hasMore: false,
        }),
      })
    vi.stubGlobal('fetch', fetchMock)

    renderGrid({
      initialProducts: [makeProduct(1), makeProduct(2)],
      totalCount: 7,
      pageSize: 2,
      maxAutoLoads: 2,
    })

    expect(screen.getByRole('button', { name: /Show 2 more \(5 remaining\)/i })).toBeInTheDocument()
    expect(mockObserve).toHaveBeenCalledTimes(1)

    // Scroll triggers auto-load #1 (page 2)
    await act(async () => {
      observerCallback?.([{ isIntersecting: true }])
    })
    await waitFor(() => {
      expect(screen.getByText('Stationery Item 4')).toBeInTheDocument()
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0][0]).toContain('/api/products?sort=new&page=2&limit=2')

    // Scroll triggers auto-load #2 (page 3)
    await act(async () => {
      observerCallback?.([{ isIntersecting: true }])
    })
    await waitFor(() => {
      expect(screen.getByText('Stationery Item 6')).toBeInTheDocument()
    })
    expect(fetchMock).toHaveBeenCalledTimes(2)

    // After maxAutoLoads (2), observer disconnects and stays manual
    const manualBtn = screen.getByRole('button', { name: /Show 1 more \(1 remaining\)/i })
    expect(manualBtn).toBeInTheDocument()
    expect(mockDisconnect).toHaveBeenCalled()

    // User clicks manual Load More for final item
    fireEvent.click(manualBtn)
    await waitFor(() => {
      expect(screen.getByText('Stationery Item 7')).toBeInTheDocument()
    })
    expect(fetchMock).toHaveBeenCalledTimes(3)
    expect(screen.getByText("You've viewed all 7 pieces")).toBeInTheDocument()
  })

  it('surfaces inline alert on fetch failure and recovers on Try again click', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 500,
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          products: [makeProduct(3)],
          totalCount: 3,
          page: 2,
          limit: 2,
          hasMore: false,
        }),
      })
    vi.stubGlobal('fetch', fetchMock)

    renderGrid({
      initialProducts: [makeProduct(1), makeProduct(2)],
      totalCount: 3,
      pageSize: 2,
      maxAutoLoads: 2,
    })

    await act(async () => {
      observerCallback?.([{ isIntersecting: true }])
    })

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Unable to load more pieces right now. Please try again.'
      )
    })

    const retryBtn = screen.getByRole('button', { name: 'Try again' })
    fireEvent.click(retryBtn)

    await waitFor(() => {
      expect(screen.getByText('Stationery Item 3')).toBeInTheDocument()
    })
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByText("You've viewed all 3 pieces")).toBeInTheDocument()
  })

  it('does not render Load More or end-of-catalog banner when total fits initial batch', () => {
    renderGrid({
      initialProducts: [makeProduct(1), makeProduct(2)],
      totalCount: 2,
      pageSize: 20,
    })

    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument()
    expect(screen.queryByText(/viewed all/i)).not.toBeInTheDocument()
  })
})
