import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { ProductCard } from '@/components/storefront/product-card'
import { ProductCarousel } from '@/components/storefront/product-carousel'
import { ProductDetailClient } from '@/app/(storefront)/products/[slug]/product-client'
import { getStorefrontStockSummary } from '@/lib/constants/low-stock'
import { ToastProvider } from '@/components/ui/toast'
import { WishlistProvider } from '@/lib/wishlist/wishlist-context'
import { CartProvider } from '@/lib/cart/cart-context'
import type { ProductWithDetails } from '@/lib/queries/products'
import type { ProductDetailData } from '@/lib/queries/product-detail'

// Mock next/image
vi.mock('next/image', () => ({
  default: (props: React.ImgHTMLAttributes<HTMLImageElement> & { fill?: boolean }) => {
    const { fill: _fill, ...rest } = props
    void _fill
    // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text
    return <img {...rest} />
  },
}))

const mockPush = vi.fn()
const mockRefresh = vi.fn()

// Mock next/navigation
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: mockPush, refresh: mockRefresh }),
  usePathname: () => '/',
}))

const mockProduct: ProductWithDetails = {
  id: 'prod-123',
  name: 'Artisan Bamboo Basket',
  slug: 'artisan-bamboo-basket',
  description: 'Handcrafted bamboo basket.',
  base_price: 1500,
  active: true,
  featured: false,
  category_id: 'cat-1',
  created_at: '2026-01-01',
  updated_at: '2026-01-01',
  categories: {
    id: 'cat-1',
    name: 'Baskets',
    slug: 'baskets',
    sort_order: 1,
    image_url: null,
    is_featured: true,
    featured_order: 1,
    created_at: '2026-01-01',
  },
  product_variants: [
    {
      id: 'var-123',
      product_id: 'prod-123',
      sku: 'BASKET-MED',
      price: 1500,
      stock_qty: 10,
      active: true,
      created_at: '2026-01-01',
      updated_at: '2026-01-01',
      option_values: { Size: 'Medium' },
    },
  ],
  product_images: [
    {
      id: 'img-1',
      product_id: 'prod-123',
      url: '/images/basket.jpg',
      alt_text: 'Basket photo',
      sort_order: 1,
    },
  ],
}

describe('ProductCard Quick Actions', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.clearAllMocks()
  })

  it('adds product to wishlist without leaving page and shows toast', async () => {
    render(
      <ToastProvider>
        <WishlistProvider isLoggedIn={false}>
          <CartProvider isLoggedIn={false}>
            <ProductCard product={mockProduct} />
          </CartProvider>
        </WishlistProvider>
      </ToastProvider>
    )

    // Click the wishlist button
    const wishlistBtn = screen.getByRole('button', { name: /add to wishlist/i })
    fireEvent.click(wishlistBtn)

    // Verify toast appears
    await waitFor(() => {
      expect(
        screen.getByText('Added "Artisan Bamboo Basket" to your wishlist!')
      ).toBeInTheDocument()
    })

    // Verify guest wishlist updated in localStorage
    const saved = JSON.parse(localStorage.getItem('bashtoli_guest_wishlist') || '[]')
    expect(saved).toContain('prod-123')
  })

  it('adds product to bag on quick add button click without leaving page and shows toast', async () => {
    render(
      <ToastProvider>
        <WishlistProvider isLoggedIn={false}>
          <CartProvider isLoggedIn={false}>
            <ProductCard product={mockProduct} />
          </CartProvider>
        </WishlistProvider>
      </ToastProvider>
    )

    // Click Quick Add to Bag button
    const addToBagBtn = screen.getByRole('button', {
      name: 'Add Artisan Bamboo Basket to bag',
    })
    fireEvent.click(addToBagBtn)

    // Verify toast appears
    await waitFor(() => {
      expect(
        screen.getByText('Added "Artisan Bamboo Basket" to your bag!')
      ).toBeInTheDocument()
    })

    // Verify guest cart updated in localStorage
    const savedCart = JSON.parse(localStorage.getItem('bashtoli_guest_cart') || '[]')
    expect(savedCart).toHaveLength(1)
    expect(savedCart[0].product_id).toBe('prod-123')
    expect(savedCart[0].variant_id).toBe('var-123')
    expect(savedCart[0].qty).toBe(1)

    // Verify router push was NOT called (stayed on page)
    expect(mockPush).not.toHaveBeenCalled()
  })

  it('adds product to bag and navigates directly to checkout on Buy Now button click', async () => {
    render(
      <ToastProvider>
        <WishlistProvider isLoggedIn={false}>
          <CartProvider isLoggedIn={false}>
            <ProductCard product={mockProduct} />
          </CartProvider>
        </WishlistProvider>
      </ToastProvider>
    )

    // Click Buy Now button
    const buyNowBtn = screen.getByRole('button', {
      name: 'Buy Artisan Bamboo Basket now',
    })
    fireEvent.click(buyNowBtn)

    // Verify guest cart updated in localStorage
    const savedCart = JSON.parse(localStorage.getItem('bashtoli_guest_cart') || '[]')
    expect(savedCart).toHaveLength(1)
    expect(savedCart[0].product_id).toBe('prod-123')
    expect(savedCart[0].variant_id).toBe('var-123')
    expect(savedCart[0].qty).toBe(1)

    // Verify instant direct navigation to checkout
    expect(mockPush).toHaveBeenCalledWith('/checkout')
  })

  it('summarizes active variant stock consistently via getStorefrontStockSummary', () => {
    expect(getStorefrontStockSummary([])).toEqual({
      totalStock: 0,
      isSoldOut: false,
      isLowStock: false,
      activeVariantCount: 0,
    })

    expect(
      getStorefrontStockSummary([
        { active: true, stock_qty: 3 },
        { active: false, stock_qty: 20 },
      ])
    ).toEqual({
      totalStock: 3,
      isSoldOut: false,
      isLowStock: true,
      activeVariantCount: 1,
    })

    expect(
      getStorefrontStockSummary([
        { active: true, stock_qty: 0 },
        { active: true, stock_qty: 0 },
      ])
    ).toEqual({
      totalStock: 0,
      isSoldOut: true,
      isLowStock: false,
      activeVariantCount: 2,
    })

    expect(
      getStorefrontStockSummary([
        { active: true, stock_qty: 2 },
        { active: true, stock_qty: 10 },
      ])
    ).toEqual({
      totalStock: 12,
      isSoldOut: false,
      isLowStock: false,
      activeVariantCount: 2,
    })
  })

  it('renders low-stock badge on ProductCard when total active stock is 1..5 and hides when > 5 or sold out', () => {
    const lowStockProduct: ProductWithDetails = {
      ...mockProduct,
      product_variants: [
        { ...mockProduct.product_variants[0], id: 'v-low', stock_qty: 3, active: true },
        { ...mockProduct.product_variants[0], id: 'v-inact', stock_qty: 40, active: false },
      ],
    }

    const { rerender } = render(
      <ToastProvider>
        <WishlistProvider isLoggedIn={false}>
          <CartProvider isLoggedIn={false}>
            <ProductCard product={lowStockProduct} />
          </CartProvider>
        </WishlistProvider>
      </ToastProvider>
    )

    expect(screen.getByLabelText('Low stock: only 3 left')).toBeInTheDocument()
    expect(screen.getByText('Only 3 left')).toBeInTheDocument()

    // Healthy stock -> no low-stock badge
    rerender(
      <ToastProvider>
        <WishlistProvider isLoggedIn={false}>
          <CartProvider isLoggedIn={false}>
            <ProductCard product={mockProduct} />
          </CartProvider>
        </WishlistProvider>
      </ToastProvider>
    )
    expect(screen.queryByText(/Only \d+ left/i)).not.toBeInTheDocument()

    // Sold out -> shows Sold Out, not Low Stock
    const soldOutProduct: ProductWithDetails = {
      ...mockProduct,
      product_variants: [{ ...mockProduct.product_variants[0], stock_qty: 0, active: true }],
    }
    rerender(
      <ToastProvider>
        <WishlistProvider isLoggedIn={false}>
          <CartProvider isLoggedIn={false}>
            <ProductCard product={soldOutProduct} />
          </CartProvider>
        </WishlistProvider>
      </ToastProvider>
    )
    expect(screen.queryByText(/Only \d+ left/i)).not.toBeInTheDocument()
    expect(screen.getAllByText('Sold Out').length).toBeGreaterThanOrEqual(1)

    // Respects custom persisted threshold prop
    rerender(
      <ToastProvider>
        <WishlistProvider isLoggedIn={false}>
          <CartProvider isLoggedIn={false}>
            <ProductCard product={lowStockProduct} lowStockThreshold={2} />
          </CartProvider>
        </WishlistProvider>
      </ToastProvider>
    )
    expect(screen.queryByText(/Only \d+ left/i)).not.toBeInTheDocument()

    rerender(
      <ToastProvider>
        <WishlistProvider isLoggedIn={false}>
          <CartProvider isLoggedIn={false}>
            <ProductCard product={mockProduct} lowStockThreshold={10} />
          </CartProvider>
        </WishlistProvider>
      </ToastProvider>
    )
    expect(screen.getByText('Only 10 left')).toBeInTheDocument()

    rerender(
      <ToastProvider>
        <WishlistProvider isLoggedIn={false}>
          <CartProvider isLoggedIn={false}>
            <ProductCard product={lowStockProduct} lowStockThreshold={0} />
          </CartProvider>
        </WishlistProvider>
      </ToastProvider>
    )
    expect(screen.queryByText(/Only \d+ left/i)).not.toBeInTheDocument()
  })

  it('shows a single non-redundant stock badge on ProductDetailClient using the configured threshold', () => {
    const baseDetail: ProductDetailData = {
      product: {
        ...mockProduct,
        productCategories: [mockProduct.categories!],
      },
      images: mockProduct.product_images,
      options: [
        {
          id: 'opt-1',
          product_id: mockProduct.id,
          name: 'Ink',
          sort_order: 0,
          values: [
            { id: 'val-1', option_id: 'opt-1', value: 'Black', sort_order: 0 },
            { id: 'val-2', option_id: 'opt-1', value: 'Blue', sort_order: 1 },
          ],
        },
      ],
      variants: [
        {
          ...mockProduct.product_variants[0],
          id: 'v-black',
          stock_qty: 4,
          option_values: { Ink: 'Black' },
        },
        {
          ...mockProduct.product_variants[0],
          id: 'v-blue',
          stock_qty: 1,
          option_values: { Ink: 'Blue' },
        },
      ],
    }

    // Aggregate active stock = 4 + 1 = 5 -> pre-selection badge shows Only 5 left
    const { rerender } = render(
      <ToastProvider>
        <WishlistProvider isLoggedIn={false}>
          <CartProvider isLoggedIn={false}>
            <ProductDetailClient detailData={baseDetail} />
          </CartProvider>
        </WishlistProvider>
      </ToastProvider>
    )

    expect(screen.getByText('Only 5 left')).toBeInTheDocument()

    // Select Black (stock = 4, > 3 and <= 5) -> renders single price-row pill (no duplicate AddToCartButton pill)
    fireEvent.click(screen.getByRole('button', { name: 'Black' }))
    expect(screen.getByText('Only 4 left')).toBeInTheDocument()
    expect(screen.queryByText(/left in stock/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/available\)/i)).not.toBeInTheDocument()

    // Healthy total (> 5) with one low variant -> no pre-selection badge until low variant is picked
    const mixedDetail: ProductDetailData = {
      ...baseDetail,
      variants: [
        { ...baseDetail.variants[0], stock_qty: 20 },
        { ...baseDetail.variants[1], stock_qty: 5 },
      ],
    }

    rerender(
      <ToastProvider>
        <WishlistProvider isLoggedIn={false}>
          <CartProvider isLoggedIn={false}>
            <ProductDetailClient detailData={mixedDetail} />
          </CartProvider>
        </WishlistProvider>
      </ToastProvider>
    )

    expect(screen.queryByText(/Only \d+ left/i)).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Blue' }))
    expect(screen.getByText('Only 5 left')).toBeInTheDocument()

    // Respects custom persisted lowStockThreshold on PDP (after resetting selected option via fresh mount or toggling)
    rerender(
      <ToastProvider>
        <WishlistProvider isLoggedIn={false}>
          <CartProvider isLoggedIn={false}>
            <ProductDetailClient detailData={baseDetail} lowStockThreshold={2} />
          </CartProvider>
        </WishlistProvider>
      </ToastProvider>
    )
    fireEvent.click(screen.getByRole('button', { name: 'Black' }))
    expect(screen.getByText('In Stock')).toBeInTheDocument()
    expect(screen.queryByText(/Only \d+ left/i)).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Blue' }))
    expect(screen.getByText('Only 1 left')).toBeInTheDocument()
  })

  it('refreshes homepage ProductCarousel on persisted pageshow and background tab return', () => {
    vi.useFakeTimers()
    try {
      render(
        <ToastProvider>
          <WishlistProvider isLoggedIn={false}>
            <CartProvider isLoggedIn={false}>
              <ProductCarousel products={[mockProduct]} lowStockThreshold={5} />
            </CartProvider>
          </WishlistProvider>
        </ToastProvider>
      )

      expect(mockRefresh).not.toHaveBeenCalled()

      // bfcache restore triggers router.refresh()
      const pageShow = new Event('pageshow') as PageTransitionEvent
      Object.defineProperty(pageShow, 'persisted', { value: true })
      window.dispatchEvent(pageShow)
      expect(mockRefresh).toHaveBeenCalledTimes(1)

      // Tab hidden >= 1000ms then visible again triggers router.refresh()
      Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
      document.dispatchEvent(new Event('visibilitychange'))
      vi.advanceTimersByTime(1200)
      Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
      document.dispatchEvent(new Event('visibilitychange'))
      expect(mockRefresh).toHaveBeenCalledTimes(2)
    } finally {
      Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
      vi.useRealTimers()
    }
  })
})
