import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockCreatePublicClient = vi.fn()

vi.mock('next/cache', () => ({
  unstable_cache: <T extends (...args: never[]) => Promise<unknown>>(fn: T): T => fn,
}))

vi.mock('@/lib/supabase/server', () => ({
  createPublicClient: () => mockCreatePublicClient(),
}))

import { getStorefrontProducts } from '@/lib/queries/products'

function createProductsSupabaseMock(result: { data: unknown[]; count: number; error: null }) {
  const range = vi.fn().mockResolvedValue(result)
  const orderCalls: Array<[string, Record<string, unknown>]> = []
  const ilikeCalls: Array<[string, string]> = []

  const chain: Record<string, unknown> = {}
  chain.select = vi.fn(() => chain)
  chain.eq = vi.fn(() => chain)
  chain.ilike = vi.fn((col: string, pattern: string) => {
    ilikeCalls.push([col, pattern])
    return chain
  })
  chain.order = vi.fn((col: string, opts: Record<string, unknown>) => {
    orderCalls.push([col, opts])
    return chain
  })
  chain.range = range

  const from = vi.fn(() => chain)
  return { client: { from }, range, orderCalls, ilikeCalls }
}

describe('getStorefrontProducts', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('escapes ILIKE wildcards, clamps bounds, and adds deterministic id tie-breaker ordering', async () => {
    const mock = createProductsSupabaseMock({ data: [], count: 0, error: null })
    mockCreatePublicClient.mockReturnValue(mock.client)

    await getStorefrontProducts({
      search: '  100%_ink\\pen  ',
      sort: 'price-asc',
      page: 2,
      limit: 20,
    })

    expect(mock.ilikeCalls).toEqual([['name', '%100\\%\\_ink\\\\pen%']])
    expect(mock.orderCalls).toEqual([
      ['base_price', { ascending: true }],
      ['id', { ascending: true }],
      ['sort_order', { referencedTable: 'product_images', ascending: true }],
    ])
    expect(mock.range).toHaveBeenCalledWith(20, 39)
  })

  it('clamps non-finite or out-of-range page and limit arguments safely', async () => {
    const mock = createProductsSupabaseMock({ data: [], count: 0, error: null })
    mockCreatePublicClient.mockReturnValue(mock.client)

    await getStorefrontProducts({
      sort: 'new',
      page: Number.NaN,
      limit: 999,
    })

    expect(mock.range).toHaveBeenCalledWith(0, 39)
  })
})
