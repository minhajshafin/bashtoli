import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockHeaders = vi.fn()
const mockCookies = vi.fn()
const mockCheckOrderLookupRateLimit = vi.fn()
const mockAdminFrom = vi.fn()
const mockSetOrderVerificationCookie = vi.fn()

vi.mock('next/headers', () => ({
  headers: () => mockHeaders(),
  cookies: () => mockCookies(),
}))

vi.mock('@/lib/supabase/rate-limit', () => ({
  checkOrderLookupRateLimit: (...args: unknown[]) => mockCheckOrderLookupRateLimit(...args),
}))

vi.mock('@/lib/supabase/server', () => ({
  createAdminClient: vi.fn(() => ({
    from: mockAdminFrom,
  })),
}))

vi.mock('@/lib/utils/order-token', () => ({
  setOrderVerificationCookie: (...args: unknown[]) => mockSetOrderVerificationCookie(...args),
}))

import { lookupOrder } from '@/lib/actions/order-lookup'
import { orderLookupSchema } from '@/lib/validations/order-lookup'

describe('Order Lookup validation & lookupOrder action', () => {
  const mockCookieStore = { set: vi.fn() }

  beforeEach(() => {
    vi.clearAllMocks()
    mockHeaders.mockResolvedValue(new Headers({ 'x-real-ip': '198.51.100.10' }))
    mockCookies.mockResolvedValue(mockCookieStore)
    mockCheckOrderLookupRateLimit.mockResolvedValue({ limited: false })
  })

  it('validates order_number and Bangladeshi phone format in orderLookupSchema', () => {
    expect(
      orderLookupSchema.safeParse({
        order_number: 'ORD-20261202-0042',
        phone: '01712345678',
      }).success
    ).toBe(true)
    expect(
      orderLookupSchema.safeParse({
        order_number: 'ORD-20261202-0042',
        phone: '+8801712345678',
      }).success
    ).toBe(true)

    expect(
      orderLookupSchema.safeParse({
        order_number: 'BAD-123',
        phone: '01712345678',
      }).success
    ).toBe(false)
    expect(
      orderLookupSchema.safeParse({
        order_number: 'ORD-20261202-0042',
        phone: '01012345678',
      }).success
    ).toBe(false)
  })

  it('rejects rate-limited requests before validating or querying orders', async () => {
    mockCheckOrderLookupRateLimit.mockResolvedValueOnce({ limited: true, retryAfter: 40 })

    const res = await lookupOrder({
      order_number: 'ORD-20261202-0042',
      phone: '01712345678',
    })

    expect(res.error).toBe(
      'Too many lookup attempts. Please wait 40 seconds before trying again.'
    )
    expect(mockAdminFrom).not.toHaveBeenCalled()
    expect(mockSetOrderVerificationCookie).not.toHaveBeenCalled()
  })

  it('returns fieldErrors when Zod validation fails', async () => {
    const res = await lookupOrder({
      order_number: 'invalid',
      phone: '123',
    })

    expect(res.error).toBe('Please fix the errors below.')
    expect(res.fieldErrors?.order_number).toBeDefined()
    expect(res.fieldErrors?.phone).toBeDefined()
    expect(mockAdminFrom).not.toHaveBeenCalled()
  })

  it('returns generic not-found message when order does not match or DB errors', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    // Not found
    mockAdminFrom.mockReturnValueOnce({
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
          }),
        }),
      }),
    })
    const missingRes = await lookupOrder({
      order_number: 'ORD-20261202-0042',
      phone: '01712345678',
    })
    expect(missingRes).toEqual({
      error: 'Order not found. Please double-check the order number and phone number.',
    })
    expect(mockSetOrderVerificationCookie).not.toHaveBeenCalled()

    // DB failure sanitized
    mockAdminFrom.mockReturnValueOnce({
      select: () => ({
        eq: () => ({
          eq: () => ({
            maybeSingle: vi.fn().mockResolvedValue({
              data: null,
              error: { code: '42P01', message: 'relation orders missing' },
            }),
          }),
        }),
      }),
    })
    const dbErrRes = await lookupOrder({
      order_number: 'ORD-20261202-0042',
      phone: '01712345678',
    })
    expect(dbErrRes).toEqual({
      error: 'Order not found. Please double-check the order number and phone number.',
    })
    expect(consoleSpy).toHaveBeenCalled()
    consoleSpy.mockRestore()
  })

  it('sets signed httpOnly verification cookie when order number and phone match', async () => {
    const eqPhone = vi.fn().mockReturnValue({
      maybeSingle: vi.fn().mockResolvedValue({ data: { id: 'order-uuid-1' }, error: null }),
    })
    const eqNumber = vi.fn().mockReturnValue({ eq: eqPhone })

    mockAdminFrom.mockReturnValueOnce({
      select: vi.fn().mockReturnValue({ eq: eqNumber }),
    })

    const res = await lookupOrder({
      order_number: 'ORD-20261202-0042',
      phone: '01712345678',
    })

    expect(res).toEqual({ error: null, success: true })
    expect(eqNumber).toHaveBeenCalledWith('order_number', 'ORD-20261202-0042')
    expect(eqPhone).toHaveBeenCalledWith('phone', '01712345678')
    expect(mockSetOrderVerificationCookie).toHaveBeenCalledWith(
      mockCookieStore,
      'ORD-20261202-0042'
    )
  })
})
