import { describe, it, expect, vi, beforeEach } from 'vitest'
import { GET } from '@/app/api/search/route'

// Mock createPublicClient
const mockSelect = vi.fn()
const mockEq = vi.fn()
const mockIlike = vi.fn()
const mockOrder = vi.fn()
const mockLimit = vi.fn()

const mockSupabase = {
  from: vi.fn(() => ({
    select: mockSelect,
  })),
}

const mockCheckSearchRateLimit = vi.fn().mockResolvedValue({ limited: false })
const mockGetLowStockThreshold = vi.fn().mockResolvedValue(5)

vi.mock('@/lib/supabase/server', () => ({
  createPublicClient: () => mockSupabase,
}))

vi.mock('@/lib/supabase/rate-limit', () => ({
  checkSearchRateLimit: (...args: unknown[]) => mockCheckSearchRateLimit(...args),
}))

vi.mock('@/lib/queries/store-settings', () => ({
  getLowStockThreshold: (...args: unknown[]) => mockGetLowStockThreshold(...args),
}))

describe('GET /api/search', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockCheckSearchRateLimit.mockResolvedValue({ limited: false })
    mockGetLowStockThreshold.mockResolvedValue(5)

    // Setup default mock chain
    mockSelect.mockReturnValue({ eq: mockEq })
    mockEq.mockReturnValue({ ilike: mockIlike })
    mockIlike.mockReturnValue({ order: mockOrder })
    mockOrder.mockReturnValue({ limit: mockLimit })
  })

  it('returns empty products array when query parameter is omitted', async () => {
    const request = new Request('http://localhost:3000/api/search')
    const response = await GET(request)
    const json = await response.json()

    expect(response.status).toBe(200)
    expect(json).toEqual({ products: [] })
    expect(mockSupabase.from).not.toHaveBeenCalled()
  })

  it('returns empty products array when query parameter is only whitespace', async () => {
    const request = new Request('http://localhost:3000/api/search?q=   ')
    const response = await GET(request)
    const json = await response.json()

    expect(response.status).toBe(200)
    expect(json).toEqual({ products: [] })
    expect(mockSupabase.from).not.toHaveBeenCalled()
  })

  it('fetches and formats matching active products', async () => {
    mockLimit.mockResolvedValue({
      data: [
        {
          id: 'prod-1',
          name: 'Classic Fountain Pen',
          slug: 'classic-fountain-pen',
          base_price: 1250,
          categories: { name: 'Writing Tools', slug: 'writing-tools' },
          product_images: [
            { url: 'https://example.com/image-2.jpg', sort_order: 2 },
            { url: 'https://example.com/image-1.jpg', sort_order: 1 },
          ],
          product_variants: [
            { stock_qty: 3, active: true },
            { stock_qty: 0, active: false },
          ],
        },
      ],
      error: null,
    })

    const request = new Request('http://localhost:3000/api/search?q=fountain')
    const response = await GET(request)
    const json = await response.json()

    expect(response.status).toBe(200)
    expect(mockSupabase.from).toHaveBeenCalledWith('products')
    expect(mockEq).toHaveBeenCalledWith('active', true)
    expect(mockIlike).toHaveBeenCalledWith('name', '%fountain%')
    expect(mockLimit).toHaveBeenCalledWith(6)

    expect(json.products).toEqual([
      {
        id: 'prod-1',
        name: 'Classic Fountain Pen',
        slug: 'classic-fountain-pen',
        price: 1250,
        categoryName: 'Writing Tools',
        imageUrl: 'https://example.com/image-1.jpg', // Lowest sort_order picked first
        stockQty: 3,
        isLowStock: true,
        isSoldOut: false,
      },
    ])
  })

  it('caps query string at 64 characters before querying', async () => {
    mockLimit.mockResolvedValue({ data: [], error: null })

    const longQuery = 'a'.repeat(80)
    const expectedCapped = 'a'.repeat(64)
    const request = new Request(`http://localhost:3000/api/search?q=${longQuery}`)
    const response = await GET(request)

    expect(response.status).toBe(200)
    expect(mockIlike).toHaveBeenCalledWith('name', `%${expectedCapped}%`)
  })

  it('escapes %, _, and \\ characters in search query to prevent ILIKE pattern injection', async () => {
    mockLimit.mockResolvedValue({ data: [], error: null })

    const specialQuery = '100%_pen\\test'
    // % -> \%, _ -> \_, \ -> \\
    const expectedEscaped = '100\\%\\_pen\\\\test'
    const request = new Request(`http://localhost:3000/api/search?q=${encodeURIComponent(specialQuery)}`)
    const response = await GET(request)

    expect(response.status).toBe(200)
    expect(mockIlike).toHaveBeenCalledWith('name', `%${expectedEscaped}%`)
  })

  it('returns 429 Too Many Requests when search rate limit is exceeded', async () => {
    mockCheckSearchRateLimit.mockResolvedValue({ limited: true, retryAfter: 45 })

    const request = new Request('http://localhost:3000/api/search?q=pen')
    const response = await GET(request)
    const json = await response.json()

    expect(response.status).toBe(429)
    expect(response.headers.get('Retry-After')).toBe('45')
    expect(json).toEqual({ error: 'Too many search requests. Please try again later.' })
    expect(mockSupabase.from).not.toHaveBeenCalled()
  })

  it('evaluates isLowStock against the persisted store low-stock threshold', async () => {
    mockLimit.mockResolvedValue({
      data: [
        {
          id: 'prod-2',
          name: 'Brass Inkwell',
          slug: 'brass-inkwell',
          base_price: 850,
          categories: { name: 'Desk', slug: 'desk' },
          product_images: [{ url: 'https://example.com/inkwell.jpg', sort_order: 1 }],
          product_variants: [{ stock_qty: 6, active: true }],
        },
      ],
      error: null,
    })

    // Default threshold (5): stock 6 is healthy
    let response = await GET(new Request('http://localhost:3000/api/search?q=inkwell'))
    let json = await response.json()
    expect(json.products[0].isLowStock).toBe(false)

    // Raised threshold (8): stock 6 triggers low-stock alert
    mockGetLowStockThreshold.mockResolvedValueOnce(8)
    response = await GET(new Request('http://localhost:3000/api/search?q=inkwell'))
    json = await response.json()
    expect(json.products[0].isLowStock).toBe(true)
  })

  it('handles database error by returning empty products with 500 status', async () => {
    mockLimit.mockResolvedValue({
      data: null,
      error: { message: 'Database connection failure' },
    })

    const request = new Request('http://localhost:3000/api/search?q=pen')
    const response = await GET(request)
    const json = await response.json()

    expect(response.status).toBe(500)
    expect(json).toEqual({ products: [] })
  })
})
