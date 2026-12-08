import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockGetUser = vi.fn()
const mockServerFrom = vi.fn()
const mockPublicFrom = vi.fn()

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: mockGetUser },
    from: mockServerFrom,
  })),
  createPublicClient: vi.fn(() => ({
    from: mockPublicFrom,
  })),
}))

vi.mock('next/cache', () => ({
  unstable_cache: <T extends (...args: never[]) => Promise<unknown>>(fn: T): T => fn,
}))

vi.mock('next/navigation', () => ({
  unstable_rethrow: vi.fn(),
}))

import {
  fetchAdminProducts,
  fetchAdminProductThumbnails,
  fetchAdminCategories,
  fetchAdminProductDetail,
  ADMIN_PRODUCTS_PAGE_SIZE,
} from '@/lib/queries/admin-products'
import {
  fetchDashboardMetrics,
  fetchLowStockAlerts,
  fetchLowStockList,
} from '@/lib/queries/dashboard'
import { parseLowStockThreshold } from '@/lib/constants/low-stock'
import { getAdminHeroSlides, getStorefrontHeroSlides } from '@/lib/queries/hero-slides'
import {
  getAdminCategoryCollageData,
  getFeaturedCollageCategories,
} from '@/lib/queries/category-collage'

function setDashboardCaller(role: 'customer' | 'staff' | 'admin' | null) {
  mockGetUser.mockResolvedValueOnce({
    data: { user: role ? { id: 'admin-user-1' } : null },
  })
  if (role) {
    mockServerFrom.mockReturnValueOnce({
      select: () => ({
        eq: () => ({
          maybeSingle: vi.fn().mockResolvedValue({ data: { role }, error: null }),
        }),
      }),
    })
  }
}

describe('Admin server queries (products, dashboard, hero slides, collage)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('lib/queries/admin-products.ts', () => {
    it('fetchAdminProducts applies status/search filters, clamps page < 1, and normalizes object or array categories', async () => {
      const mockIlike = vi.fn().mockResolvedValue({
        data: [
          { id: 'p1', name: 'Notebook A5', active: true, categories: { id: 'c1', name: 'Papers' } },
          { id: 'p2', name: 'Fountain Pen', active: true, categories: [{ id: 'c2', name: 'Pens' }] },
        ],
        count: 2,
        error: null,
      })
      const mockEq = vi.fn(() => ({ ilike: mockIlike }))
      const mockRange = vi.fn(() => ({ eq: mockEq }))
      const mockOrder = vi.fn(() => ({ range: mockRange }))
      const mockSelect = vi.fn(() => ({ order: mockOrder }))
      mockServerFrom.mockReturnValueOnce({
        select: mockSelect,
      })

      const res = await fetchAdminProducts({
        status: 'active',
        search: '  Pen ',
        page: 0,
      })

      expect(mockSelect).toHaveBeenCalledWith(
        '*, categories:category_id(*), product_categories(categories(*))',
        { count: 'exact' }
      )

      expect(mockRange).toHaveBeenCalledWith(0, ADMIN_PRODUCTS_PAGE_SIZE - 1)
      expect(mockEq).toHaveBeenCalledWith('active', true)
      expect(mockIlike).toHaveBeenCalledWith('name', '%Pen%')
      expect(res.totalCount).toBe(2)
      expect(res.products[0].categories).toEqual({ id: 'c1', name: 'Papers' })
      expect(res.products[1].categories).toEqual({ id: 'c2', name: 'Pens' })
    })

    it('fetchAdminProducts filters by uncategorized and by category slug via product_categories join', async () => {
      const mockIs = vi.fn().mockResolvedValue({
        data: [{ id: 'p-uncat', name: 'Loose Sheet', active: true, categories: null }],
        count: 1,
        error: null,
      })
      mockServerFrom.mockReturnValueOnce({
        select: () => ({
          order: () => ({
            range: () => ({
              is: mockIs,
            }),
          }),
        }),
      })

      const uncatRes = await fetchAdminProducts({ category: 'uncategorized', page: 1 })
      expect(mockIs).toHaveBeenCalledWith('category_id', null)
      expect(uncatRes.totalCount).toBe(1)

      mockServerFrom
        // 1. resolve category slug -> id
        .mockReturnValueOnce({
          select: () => ({
            eq: () => ({
              maybeSingle: vi.fn().mockResolvedValue({ data: { id: 'c1' }, error: null }),
            }),
          }),
        })
        // 2. filtered products query via inner join
        .mockReturnValueOnce({
          select: () => ({
            order: () => ({
              range: () => ({
                eq: vi.fn().mockResolvedValue({
                  data: [{ id: 'p1', name: 'Notebook A5', active: true, categories: { id: 'c1', name: 'Notebooks' } }],
                  count: 1,
                  error: null,
                }),
              }),
            }),
          }),
        })
        // 3. hydrate full product_categories for page IDs
        .mockReturnValueOnce({
          select: () => ({
            in: vi.fn().mockResolvedValue({
              data: [
                {
                  product_id: 'p1',
                  category_id: 'c1',
                  categories: { id: 'c1', name: 'Notebooks', slug: 'notebooks', sort_order: 1 },
                },
                {
                  product_id: 'p1',
                  category_id: 'c2',
                  categories: { id: 'c2', name: 'Gift', slug: 'gift', sort_order: 2 },
                },
              ],
              error: null,
            }),
          }),
        })

      const catRes = await fetchAdminProducts({ category: 'notebooks', page: 1 })
      expect(catRes.totalCount).toBe(1)
      expect(catRes.products[0].productCategories).toHaveLength(2)
    })

    it('fetchAdminProductThumbnails returns lowest sort_order image per product and handles empty/error cleanly', async () => {
      expect(await fetchAdminProductThumbnails([])).toEqual({})
      expect(mockServerFrom).not.toHaveBeenCalled()

      mockServerFrom.mockReturnValueOnce({
        select: () => ({
          in: () => ({
            order: vi.fn().mockResolvedValue({
              data: [
                { product_id: 'p1', url: 'https://img/p1-first.jpg', alt_text: 'Primary', sort_order: 0 },
                { product_id: 'p1', url: 'https://img/p1-second.jpg', alt_text: 'Secondary', sort_order: 1 },
                { product_id: 'p2', url: 'https://img/p2.jpg', alt_text: null, sort_order: 0 },
              ],
              error: null,
            }),
          }),
        }),
      })

      const thumbs = await fetchAdminProductThumbnails(['p1', 'p2', 'p1'])
      expect(thumbs).toEqual({
        p1: { url: 'https://img/p1-first.jpg', alt_text: 'Primary' },
        p2: { url: 'https://img/p2.jpg', alt_text: null },
      })

      mockServerFrom.mockReturnValueOnce({
        select: () => ({
          in: () => ({
            order: vi.fn().mockResolvedValue({ data: null, error: { message: 'db error' } }),
          }),
        }),
      })
      expect(await fetchAdminProductThumbnails(['p1'])).toEqual({})
    })

    it('fetchAdminCategories returns sorted categories and throws on DB error', async () => {
      mockServerFrom.mockReturnValueOnce({
        select: () => ({
          order: () => ({
            order: vi.fn().mockResolvedValue({
              data: [{ id: 'c1', name: 'Pens', slug: 'pens' }],
              error: null,
            }),
          }),
        }),
      })

      expect(await fetchAdminCategories()).toEqual([{ id: 'c1', name: 'Pens', slug: 'pens' }])

      mockServerFrom.mockReturnValueOnce({
        select: () => ({
          order: () => ({
            order: vi.fn().mockResolvedValue({
              data: null,
              error: { message: 'categories timeout' },
            }),
          }),
        }),
      })

      await expect(fetchAdminCategories()).rejects.toEqual({ message: 'categories timeout' })
    })

    it('fetchAdminProductDetail returns null when missing, maps options+values in parallel, and surfaces sub-query failures', async () => {
      const buildDetailQueries = (overrides?: {
        productMissing?: boolean
        variantsError?: string
        withOptions?: boolean
        linkedCategoryIds?: string[]
        legacyCategoryId?: string | null
      }) => {
        mockServerFrom
          // 1. product
          .mockReturnValueOnce({
            select: () => ({
              eq: () => ({
                single: vi.fn().mockResolvedValue(
                  overrides?.productMissing
                    ? { data: null, error: { message: 'Not found' } }
                    : {
                        data: {
                          id: 'p1',
                          name: 'Journal',
                          category_id: overrides?.legacyCategoryId ?? null,
                        },
                        error: null,
                      }
                ),
              }),
            }),
          })
          // 2. categories
          .mockReturnValueOnce({
            select: () => ({
              order: () => ({
                order: vi.fn().mockResolvedValue({ data: [{ id: 'c1', name: 'Journals' }], error: null }),
              }),
            }),
          })
          // 3. product_options
          .mockReturnValueOnce({
            select: () => ({
              eq: () => ({
                order: vi.fn().mockResolvedValue({
                  data: overrides?.withOptions ? [{ id: 'o1', name: 'Size' }] : [],
                  error: null,
                }),
              }),
            }),
          })
          // 4. product_variants
          .mockReturnValueOnce({
            select: () => ({
              eq: () => ({
                order: vi.fn().mockResolvedValue(
                  overrides?.variantsError
                    ? { data: null, error: { message: overrides.variantsError } }
                    : { data: [{ id: 'v1', price: 300 }], error: null }
                ),
              }),
            }),
          })
          // 5. product_images
          .mockReturnValueOnce({
            select: () => ({
              eq: () => ({
                order: vi.fn().mockResolvedValue({ data: [{ id: 'img1', url: '/j.jpg' }], error: null }),
              }),
            }),
          })
          // 6. product_categories
          .mockReturnValueOnce({
            select: () => ({
              eq: vi.fn().mockResolvedValue({
                data: (overrides?.linkedCategoryIds ?? []).map((category_id) => ({ category_id })),
                error: null,
              }),
            }),
          })
      }

      buildDetailQueries({ productMissing: true })
      expect(await fetchAdminProductDetail('missing-id')).toBeNull()

      buildDetailQueries({ variantsError: 'variants broken' })
      await expect(fetchAdminProductDetail('p1')).rejects.toThrow('Failed to load variants: variants broken')

      buildDetailQueries({ withOptions: true, linkedCategoryIds: ['c1', 'c2'] })
      mockServerFrom.mockReturnValueOnce({
        select: () => ({
          in: () => ({
            order: vi.fn().mockResolvedValue({
              data: [
                { option_id: 'o1', value: 'A5' },
                { option_id: 'o1', value: 'B5' },
              ],
              error: null,
            }),
          }),
        }),
      })

      const detail = await fetchAdminProductDetail('p1')
      expect(detail).toMatchObject({
        product: { id: 'p1', name: 'Journal' },
        selectedCategoryIds: ['c1', 'c2'],
        options: [{ name: 'Size', values: ['A5', 'B5'] }],
        variants: [{ id: 'v1', price: 300 }],
        images: [{ id: 'img1', url: '/j.jpg' }],
      })
    })
  })

  describe('lib/queries/dashboard.ts', () => {
    it('enforces staff/admin access on fetchDashboardMetrics and fetchLowStockList', async () => {
      setDashboardCaller(null)
      await expect(fetchDashboardMetrics()).rejects.toThrow('Unauthorized: Admin access required.')

      setDashboardCaller('customer')
      await expect(fetchLowStockList()).rejects.toThrow('Unauthorized: Admin access required.')
    })

    it('computes today non-cancelled revenue, active low-stock counts, and surfaces error state on DB failure', async () => {
      setDashboardCaller('staff')
      const mockLowLte = vi.fn().mockResolvedValue({ count: 3, error: null })
      const mockLowProdEq = vi.fn(() => ({ lte: mockLowLte }))
      const mockLowVarEq = vi.fn(() => ({ eq: mockLowProdEq }))

      mockServerFrom
        // today order count
        .mockReturnValueOnce({
          select: () => ({ gte: vi.fn().mockResolvedValue({ count: 4, error: null }) }),
        })
        // today revenue (non-cancelled)
        .mockReturnValueOnce({
          select: () => ({
            gte: () => ({
              neq: vi.fn().mockResolvedValue({
                data: [{ total: '250.50' }, { total: 450 }],
                error: null,
              }),
            }),
          }),
        })
        // pending count
        .mockReturnValueOnce({
          select: () => ({ eq: vi.fn().mockResolvedValue({ count: 2, error: null }) }),
        })
        // low stock count (active variant + active product)
        .mockReturnValueOnce({
          select: () => ({ eq: mockLowVarEq }),
        })

      const metrics = await fetchDashboardMetrics(5)
      expect(metrics).toEqual({
        todayOrderCount: 4,
        todayRevenue: 700.5,
        pendingOrderCount: 2,
        lowStockCount: 3,
      })
      expect(mockLowVarEq).toHaveBeenCalledWith('active', true)
      expect(mockLowProdEq).toHaveBeenCalledWith('products.active', true)
      expect(mockLowLte).toHaveBeenCalledWith('stock_qty', 5)

      vi.spyOn(console, 'error').mockImplementation(() => {})
      setDashboardCaller('admin')
      mockServerFrom.mockReturnValueOnce({
        select: () => ({ gte: vi.fn().mockResolvedValue({ count: null, error: new Error('db fail') }) }),
      })
      expect(await fetchDashboardMetrics()).toEqual({
        todayOrderCount: 0,
        todayRevenue: 0,
        pendingOrderCount: 0,
        lowStockCount: 0,
        error: 'db fail',
      })
    })

    it('fetchLowStockAlerts filters active variants and published products, maps fallbacks, and reports errors cleanly', async () => {
      setDashboardCaller('admin')
      const mockOrderId = vi.fn().mockResolvedValue({
        data: [
          {
            id: 'v1',
            product_id: 'p1',
            sku: 'PEN-01',
            stock_qty: 1,
            option_values: { Nib: 'F' },
            products: { name: 'Ink Pen' },
          },
          {
            id: 'v2',
            product_id: 'p2',
            sku: null,
            stock_qty: 3,
            option_values: null,
            products: null,
          },
        ],
        error: null,
      })
      const mockOrderStock = vi.fn(() => ({ order: mockOrderId }))
      const mockLte = vi.fn(() => ({ order: mockOrderStock }))
      const mockProdActiveEq = vi.fn(() => ({ lte: mockLte }))
      const mockVarActiveEq = vi.fn(() => ({ eq: mockProdActiveEq }))

      mockServerFrom.mockReturnValueOnce({
        select: () => ({
          eq: mockVarActiveEq,
        }),
      })

      const items = await fetchLowStockList(4)
      expect(mockVarActiveEq).toHaveBeenCalledWith('active', true)
      expect(mockProdActiveEq).toHaveBeenCalledWith('products.active', true)
      expect(mockLte).toHaveBeenCalledWith('stock_qty', 4)
      expect(items).toEqual([
        {
          id: 'v1',
          product_id: 'p1',
          product_name: 'Ink Pen',
          sku: 'PEN-01',
          stock_qty: 1,
          option_values: { Nib: 'F' },
        },
        {
          id: 'v2',
          product_id: 'p2',
          product_name: 'Unknown Product',
          sku: null,
          stock_qty: 3,
          option_values: null,
        },
      ])

      vi.spyOn(console, 'error').mockImplementation(() => {})
      setDashboardCaller('staff')
      mockServerFrom.mockReturnValueOnce({
        select: () => ({
          eq: () => ({
            eq: () => ({
              lte: () => ({
                order: () => ({
                  order: vi.fn().mockResolvedValue({
                    data: null,
                    error: { message: 'low stock query failed' },
                  }),
                }),
              }),
            }),
          }),
        }),
      })

      expect(await fetchLowStockAlerts(5)).toEqual({
        items: [],
        error: 'low stock query failed',
      })
    })

    it('parseLowStockThreshold parses and clamps valid integers while falling back to default 5', () => {
      expect(parseLowStockThreshold(undefined)).toBe(5)
      expect(parseLowStockThreshold('')).toBe(5)
      expect(parseLowStockThreshold('abc')).toBe(5)
      expect(parseLowStockThreshold('5abc')).toBe(5)
      expect(parseLowStockThreshold('-1')).toBe(5)
      expect(parseLowStockThreshold('0')).toBe(0)
      expect(parseLowStockThreshold('18')).toBe(18)
      expect(parseLowStockThreshold('250')).toBe(100)
      expect(parseLowStockThreshold(Number.NaN)).toBe(5)
    })
  })

  describe('lib/queries/hero-slides.ts & lib/queries/category-collage.ts', () => {
    it('getStorefrontHeroSlides falls back to default slide on empty data and returns DB slides when present', async () => {
      mockPublicFrom.mockReturnValueOnce({
        select: () => ({
          eq: () => ({
            order: () => ({
              order: vi.fn().mockResolvedValue({ data: [], error: null }),
            }),
          }),
        }),
      })

      const fallback = await getStorefrontHeroSlides()
      expect(fallback).toHaveLength(1)
      expect(fallback[0].id).toBe('default-fallback-slide')

      mockPublicFrom.mockReturnValueOnce({
        select: () => ({
          eq: () => ({
            order: () => ({
              order: vi.fn().mockResolvedValue({
                data: [{ id: 's1', badge_text: 'Spring', active: true }],
                error: null,
              }),
            }),
          }),
        }),
      })
      const live = await getStorefrontHeroSlides()
      expect(live).toEqual([{ id: 's1', badge_text: 'Spring', active: true }])

      mockServerFrom.mockReturnValueOnce({
        select: () => ({
          order: () => ({
            order: vi.fn().mockResolvedValue({ data: null, error: { message: 'admin query err' } }),
          }),
        }),
      })
      expect(await getAdminHeroSlides()).toEqual({ slides: [], error: 'admin query err' })
    })

    it('getAdminCategoryCollageData splits/sorts featured and available, and getFeaturedCollageCategories falls back when none featured', async () => {
      mockServerFrom
        .mockReturnValueOnce({
          select: () => ({
            order: vi.fn().mockResolvedValue({
              data: [
                { id: 'c2', name: 'Inks', slug: 'inks', image_url: null, is_featured: true, featured_order: 2 },
                { id: 'c1', name: 'Pens', slug: 'pens', image_url: '/p.jpg', is_featured: true, featured_order: 1 },
                { id: 'c3', name: 'Paper', slug: 'paper', image_url: null, is_featured: false, featured_order: 0 },
              ],
              error: null,
            }),
          }),
        })
        .mockReturnValueOnce({
          select: vi.fn().mockResolvedValue({
            data: [
              { category_id: 'c1', product_id: 'p1' },
              { category_id: 'c1', product_id: 'p2' },
              { category_id: 'c1', product_id: 'p2' },
              { category_id: 'c2', product_id: 'p3' },
            ],
            error: null,
          }),
        })

      const collage = await getAdminCategoryCollageData()
      expect(collage.error).toBeNull()
      expect(collage.featured.map((c) => c.id)).toEqual(['c1', 'c2'])
      expect(collage.featured[0].product_count).toBe(2)
      expect(collage.featured[1].product_count).toBe(1)
      expect(collage.available.map((c) => c.id)).toEqual(['c3'])

      mockPublicFrom
        .mockReturnValueOnce({
          select: () => ({
            eq: () => ({
              order: () => ({
                limit: vi.fn().mockResolvedValue({ data: [], error: null }),
              }),
            }),
          }),
        })
        .mockReturnValueOnce({
          select: () => ({
            order: () => ({
              limit: vi.fn().mockResolvedValue({
                data: [{ id: 'c-fb', name: 'Fallback', slug: 'fallback', image_url: null }],
                error: null,
              }),
            }),
          }),
        })
        .mockReturnValueOnce({
          select: () => ({
            in: () => ({
              eq: vi.fn().mockResolvedValue({
                data: [
                  { category_id: 'c-fb', product_id: 'p1' },
                  { category_id: 'c-fb', product_id: 'p2' },
                  { category_id: 'c-fb', product_id: 'p3' },
                ],
                error: null,
              }),
            }),
          }),
        })

      const featured = await getFeaturedCollageCategories()
      expect(featured).toEqual([
        {
          id: 'c-fb',
          name: 'Fallback',
          slug: 'fallback',
          image_url: null,
          featured_order: 1,
          is_featured: true,
          product_count: 3,
        },
      ])
    })
  })
})
