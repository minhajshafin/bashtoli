// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NextRequest } from 'next/server'

const mockGetUser = vi.fn()
const mockProfileSingle = vi.fn()
const mockCheckAuthRateLimit = vi.fn()
const mockCheckOrderLookupRateLimit = vi.fn()

let cookiesToInjectInGetUser: Array<{
  name: string
  value: string
  options?: Record<string, unknown>
}> = []

vi.mock('@supabase/ssr', () => ({
  createServerClient: vi.fn((_url, _key, opts) => ({
    auth: {
      getUser: async () => {
        if (cookiesToInjectInGetUser.length > 0) {
          opts?.cookies?.setAll?.(cookiesToInjectInGetUser)
        }
        return await mockGetUser()
      },
    },
    from: () => ({
      select: () => ({
        eq: () => ({
          single: mockProfileSingle,
        }),
      }),
    }),
  })),
}))

vi.mock('@/lib/supabase/rate-limit', () => ({
  checkAuthRateLimit: (...args: unknown[]) => mockCheckAuthRateLimit(...args),
  checkOrderLookupRateLimit: (...args: unknown[]) => mockCheckOrderLookupRateLimit(...args),
}))

import { adminGuard } from '@/lib/supabase/middleware'

describe('lib/supabase/middleware.ts - adminGuard', () => {
  const originalEnv = process.env

  beforeEach(() => {
    vi.clearAllMocks()
    process.env = {
      ...originalEnv,
      NODE_ENV: 'production',
      NEXT_PUBLIC_SUPABASE_URL: 'https://test-project.supabase.co',
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test_key',
    }
    cookiesToInjectInGetUser = []
    mockCheckAuthRateLimit.mockResolvedValue({ limited: false })
    mockCheckOrderLookupRateLimit.mockResolvedValue({ limited: false })
    mockGetUser.mockResolvedValue({ data: { user: null }, error: null })
    mockProfileSingle.mockResolvedValue({ data: null, error: null })
  })

  afterEach(() => {
    process.env = originalEnv
  })

  it('applies full security headers and strips unsafe-eval from CSP in production', async () => {
    const req = new NextRequest('https://bashtoli.com/products')
    const res = await adminGuard(req)

    expect(res.status).toBe(200)
    expect(res.headers.get('X-Frame-Options')).toBe('DENY')
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff')
    expect(res.headers.get('Referrer-Policy')).toBe('strict-origin-when-cross-origin')
    expect(res.headers.get('Strict-Transport-Security')).toContain('max-age=63072000')
    expect(res.headers.get('Permissions-Policy')).toBe(
      'camera=(), microphone=(), geolocation=(), payment=()'
    )

    const csp = res.headers.get('Content-Security-Policy') || ''
    expect(csp).toContain("default-src 'self'")
    expect(csp).toContain('https://test-project.supabase.co')
    expect(csp).not.toContain("'unsafe-eval'")
  })

  it('includes unsafe-eval in script-src CSP in development', async () => {
    process.env = { ...process.env, NODE_ENV: 'development' }
    const req = new NextRequest('http://localhost:3000/')
    const res = await adminGuard(req)

    const csp = res.headers.get('Content-Security-Policy') || ''
    expect(csp).toContain("'unsafe-eval'")
  })

  it('does not rate-limit GET requests or Next.js prefetch mutations on auth pages', async () => {
    const getReq = new NextRequest('https://bashtoli.com/login', { method: 'GET' })
    await adminGuard(getReq)
    expect(mockCheckAuthRateLimit).not.toHaveBeenCalled()

    const prefetchReq = new NextRequest('https://bashtoli.com/signup', {
      method: 'POST',
      headers: { 'next-router-prefetch': '1' },
    })
    await adminGuard(prefetchReq)
    expect(mockCheckAuthRateLimit).not.toHaveBeenCalled()

    const purposePrefetchReq = new NextRequest('https://bashtoli.com/forgot-password', {
      method: 'POST',
      headers: { purpose: 'prefetch' },
    })
    await adminGuard(purposePrefetchReq)
    expect(mockCheckAuthRateLimit).not.toHaveBeenCalled()
  })

  it('returns 429 with Retry-After and security headers when POST to auth page is rate-limited', async () => {
    mockCheckAuthRateLimit.mockResolvedValueOnce({ limited: true, retryAfter: 45 })

    const req = new NextRequest('https://bashtoli.com/login', { method: 'POST' })
    const res = await adminGuard(req)

    expect(res.status).toBe(429)
    expect(res.headers.get('Retry-After')).toBe('45')
    expect(res.headers.get('X-Frame-Options')).toBe('DENY')
    expect(mockGetUser).not.toHaveBeenCalled()
  })

  it('returns 429 with Retry-After when /order/* lookup route exceeds rate limit', async () => {
    mockCheckOrderLookupRateLimit.mockResolvedValueOnce({ limited: true, retryAfter: 60 })

    const req = new NextRequest('https://bashtoli.com/order/ORD-20261202-0001')
    const res = await adminGuard(req)

    expect(res.status).toBe(429)
    expect(res.headers.get('Retry-After')).toBe('60')
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff')
    expect(mockGetUser).not.toHaveBeenCalled()
  })

  it('redirects unauthenticated /admin/* requests to /login with redirectTo and refreshed cookies', async () => {
    cookiesToInjectInGetUser = [{ name: 'sb-refresh', value: 'rotated-val' }]
    mockGetUser.mockResolvedValueOnce({ data: { user: null }, error: null })

    const req = new NextRequest('https://bashtoli.com/admin/orders')
    const res = await adminGuard(req)

    expect(res.status).toBe(307)
    expect(res.headers.get('location')).toBe(
      'https://bashtoli.com/login?redirectTo=%2Fadmin%2Forders'
    )
    expect(res.cookies.get('sb-refresh')?.value).toBe('rotated-val')
    expect(res.headers.get('X-Frame-Options')).toBe('DENY')
  })

  it('redirects authenticated customer role away from /admin/* to / while preserving cookies', async () => {
    cookiesToInjectInGetUser = [{ name: 'sb-access', value: 'new-jwt' }]
    mockGetUser.mockResolvedValueOnce({ data: { user: { id: 'cust-1' } }, error: null })
    mockProfileSingle.mockResolvedValueOnce({ data: { role: 'customer' }, error: null })

    const req = new NextRequest('https://bashtoli.com/admin/staff')
    const res = await adminGuard(req)

    expect(res.status).toBe(307)
    expect(res.headers.get('location')).toBe('https://bashtoli.com/')
    expect(res.cookies.get('sb-access')?.value).toBe('new-jwt')
    expect(res.headers.get('X-Frame-Options')).toBe('DENY')
  })

  it('allows staff and admin roles through /admin/* with refreshed cookies and security headers', async () => {
    for (const role of ['staff', 'admin'] as const) {
      cookiesToInjectInGetUser = [{ name: 'sb-access', value: `jwt-${role}` }]
      mockGetUser.mockResolvedValueOnce({ data: { user: { id: `${role}-1` } }, error: null })
      mockProfileSingle.mockResolvedValueOnce({ data: { role }, error: null })

      const req = new NextRequest('https://bashtoli.com/admin/orders')
      const res = await adminGuard(req)

      expect(res.status).toBe(200)
      expect(res.headers.get('location')).toBeNull()
      expect(res.cookies.get('sb-access')?.value).toBe(`jwt-${role}`)
      expect(res.headers.get('X-Frame-Options')).toBe('DENY')
    }
  })
})
