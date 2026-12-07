import { describe, it, expect, vi, beforeEach } from 'vitest'
import { GET } from '@/app/api/products/route'

const mockGetStorefrontProducts = vi.fn()
const mockGetLowStockThreshold = vi.fn()
const mockCheckCatalogRateLimit = vi.fn()

vi.mock('@/lib/queries/products', () => ({
  getStorefrontProducts: (...args: unknown[]) => mockGetStorefrontProducts(...args),
}))

vi.mock('@/lib/queries/store-settings', () => ({
  getLowStockThreshold: (...args: unknown[]) => mockGetLowStockThreshold(...args),
}))

vi.mock('@/lib/supabase/rate-limit', () => ({
  checkCatalogRateLimit: (...args: unknown[]) => mockCheckCatalogRateLimit(...args),
}))

describe('GET /api/products', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockCheckCatalogRateLimit.mockResolvedValue({ limited: false })
    mockGetLowStockThreshold.mockResolvedValue(5)
    mockGetStorefrontProducts.mockResolvedValue({ products: [], totalCount: 0 })
  })

  it('returns 429 with Retry-After when catalog rate limit is exceeded', async () => {
    mockCheckCatalogRateLimit.mockResolvedValueOnce({ limited: true, retryAfter: 25 })

    const res = await GET(new Request('http://localhost:3000/api/products?page=2'))
    const json = await res.json()

    expect(res.status).toBe(429)
    expect(res.headers.get('Retry-After')).toBe('25')
    expect(json).toEqual({ error: 'Too many catalog requests. Please try again in a moment.' })
    expect(mockGetStorefrontProducts).not.toHaveBeenCalled()
  })

  it('returns 400 for invalid page, limit, sort, or category params', async () => {
    const badUrls = [
      'http://localhost:3000/api/products?page=0',
      'http://localhost:3000/api/products?page=abc',
      'http://localhost:3000/api/products?limit=100',
      'http://localhost:3000/api/products?sort=invalid',
      'http://localhost:3000/api/products?category=bad_slug!',
    ]

    for (const url of badUrls) {
      const res = await GET(new Request(url))
      expect(res.status).toBe(400)
    }
    expect(mockGetStorefrontProducts).not.toHaveBeenCalled()
  })

  it('forwards validated query params, returns hasMore, and includes lowStockThreshold', async () => {
    const mockProducts = [{ id: 'p-1', name: 'Notebook' }]
    mockGetStorefrontProducts.mockResolvedValueOnce({
      products: mockProducts,
      totalCount: 45,
    })
    mockGetLowStockThreshold.mockResolvedValueOnce(7)

    const res = await GET(
      new Request(
        'http://localhost:3000/api/products?category=notebooks-and-journals&q=linen&sort=price-asc&page=2&limit=20'
      )
    )
    const json = await res.json()

    expect(res.status).toBe(200)
    expect(mockGetStorefrontProducts).toHaveBeenCalledWith({
      categorySlug: 'notebooks-and-journals',
      search: 'linen',
      sort: 'price-asc',
      page: 2,
      limit: 20,
    })
    expect(json).toEqual({
      products: mockProducts,
      totalCount: 45,
      page: 2,
      limit: 20,
      hasMore: true,
      lowStockThreshold: 7,
    })
  })

  it('sets hasMore=false on the final batch and uses defaults when params are omitted', async () => {
    mockGetStorefrontProducts.mockResolvedValueOnce({
      products: [{ id: 'p-last' }],
      totalCount: 25,
    })

    const res = await GET(new Request('http://localhost:3000/api/products?page=2'))
    const json = await res.json()

    expect(res.status).toBe(200)
    expect(mockGetStorefrontProducts).toHaveBeenCalledWith({
      categorySlug: '',
      search: '',
      sort: 'new',
      page: 2,
      limit: 20,
    })
    expect(json.hasMore).toBe(false)
    expect(json.limit).toBe(20)
  })

  it('caps search query length at 64 characters', async () => {
    const longQuery = 'x'.repeat(90)
    const res = await GET(new Request(`http://localhost:3000/api/products?q=${longQuery}`))

    expect(res.status).toBe(200)
    expect(mockGetStorefrontProducts).toHaveBeenCalledWith({
      categorySlug: '',
      search: 'x'.repeat(64),
      sort: 'new',
      page: 1,
      limit: 20,
    })
  })

  it('returns 500 when catalog fetch throws unexpectedly', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    mockGetStorefrontProducts.mockRejectedValueOnce(new Error('DB failure'))

    const res = await GET(new Request('http://localhost:3000/api/products'))
    const json = await res.json()

    expect(res.status).toBe(500)
    expect(json).toEqual({ error: 'Failed to load products.' })
    consoleSpy.mockRestore()
  })
})
