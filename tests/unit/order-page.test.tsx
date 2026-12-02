import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen } from '@testing-library/react'
import {
  getOrderVerificationCookieName,
  signOrderVerification,
} from '@/lib/utils/order-token'

const mockNotFound = vi.fn(() => {
  throw new Error('NEXT_NOT_FOUND')
})
const mockCookieGet = vi.fn()
const mockGetUser = vi.fn()
const mockClientFrom = vi.fn()
const mockAdminFrom = vi.fn()

const mockFullOrderView = vi.fn((props: Record<string, unknown>) => (
  <div data-testid="full-order-view" data-is-owner={String(props.isOwner)} />
))
const mockPartialOrderView = vi.fn((props: { order: { order_number: string } }) => (
  <div data-testid="partial-order-view" data-order-number={props.order.order_number} />
))
const mockGateView = vi.fn((props: { order: { order_number: string } }) => (
  <div data-testid="gate-view" data-order-number={props.order.order_number} />
))

vi.mock('next/server', () => ({
  connection: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('next/navigation', () => ({
  notFound: () => mockNotFound(),
}))

vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => ({
    get: mockCookieGet,
  })),
}))

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: mockGetUser },
    from: mockClientFrom,
  })),
  createAdminClient: vi.fn(() => ({
    from: mockAdminFrom,
  })),
}))

vi.mock('@/components/storefront/order/full-order-view', () => ({
  FullOrderView: (props: Record<string, unknown>) => mockFullOrderView(props),
}))

vi.mock('@/components/storefront/order/partial-order-view', () => ({
  PartialOrderView: (props: { order: { order_number: string } }) => mockPartialOrderView(props),
  OrderPhoneVerificationGate: (props: { order: { order_number: string } }) => mockGateView(props),
}))

import OrderConfirmationPage from '@/app/(storefront)/order/[orderNumber]/page'

const ORDER_NUMBER = 'ORD-20261202-0042'
const VALID_TOKEN = 'a'.repeat(64)
const TEST_SECRET = 'test-order-cookie-secret-1234567890'

describe('app/(storefront)/order/[orderNumber]/page.tsx', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    process.env.ORDER_COOKIE_SECRET = TEST_SECRET
    mockCookieGet.mockReturnValue(undefined)
    mockGetUser.mockResolvedValue({ data: { user: null } })
    mockClientFrom.mockReturnValue({
      select: () => ({
        eq: () => ({
          maybeSingle: vi.fn().mockResolvedValue({ data: null }),
        }),
      }),
    })
  })

  it('calls notFound() when order does not exist', async () => {
    mockAdminFrom.mockReturnValueOnce({
      select: () => ({
        eq: () => ({
          maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
        }),
      }),
    })

    await expect(
      OrderConfirmationPage({
        params: Promise.resolve({ orderNumber: ORDER_NUMBER }),
        searchParams: Promise.resolve({}),
      })
    ).rejects.toThrow('NEXT_NOT_FOUND')
    expect(mockNotFound).toHaveBeenCalledTimes(1)
  })

  it('renders OrderPhoneVerificationGate with redacted DTO when unauthenticated and no valid token/cookie', async () => {
    mockAdminFrom.mockReturnValueOnce({
      select: () => ({
        eq: () => ({
          maybeSingle: vi.fn().mockResolvedValue({
            data: {
              id: 'order-1',
              order_number: ORDER_NUMBER,
              user_id: 'owner-1',
              access_token: VALID_TOKEN,
            },
            error: null,
          }),
        }),
      }),
    })

    const el = await OrderConfirmationPage({
      params: Promise.resolve({ orderNumber: ORDER_NUMBER }),
      searchParams: Promise.resolve({ token: 'wrong-token' }),
    })
    render(el)

    expect(screen.getByTestId('gate-view')).toBeInTheDocument()
    const gateProps = mockGateView.mock.calls[0][0] as { order: Record<string, unknown> }
    expect(gateProps.order).toEqual({
      order_number: ORDER_NUMBER,
      status: 'pending',
      items: [],
    })
    expect(mockAdminFrom).toHaveBeenCalledTimes(1)
  })

  it('renders PartialOrderView with strictly redacted DTO when verified phone cookie is present', async () => {
    const cookieName = getOrderVerificationCookieName(ORDER_NUMBER)
    const signedCookie = signOrderVerification(ORDER_NUMBER, TEST_SECRET)
    mockCookieGet.mockImplementation((name: string) =>
      name === cookieName ? { value: signedCookie } : undefined
    )

    const partialOrderSelect = vi.fn().mockReturnValue({
      eq: () => ({
        single: vi.fn().mockResolvedValue({
          data: { status: 'confirmed', created_at: '2026-12-02T10:00:00Z' },
          error: null,
        }),
      }),
    })
    const partialItemsSelect = vi.fn().mockReturnValue({
      eq: vi.fn().mockResolvedValue({
        data: [{ id: 'item-1', product_name: 'Bamboo Pen', qty: 2 }],
        error: null,
      }),
    })

    mockAdminFrom
      .mockReturnValueOnce({
        select: () => ({
          eq: () => ({
            maybeSingle: vi.fn().mockResolvedValue({
              data: {
                id: 'order-1',
                order_number: ORDER_NUMBER,
                user_id: null,
                access_token: VALID_TOKEN,
              },
              error: null,
            }),
          }),
        }),
      })
      .mockReturnValueOnce({ select: partialOrderSelect })
      .mockReturnValueOnce({ select: partialItemsSelect })

    const el = await OrderConfirmationPage({
      params: Promise.resolve({ orderNumber: ORDER_NUMBER }),
      searchParams: Promise.resolve({}),
    })
    render(el)

    expect(screen.getByTestId('partial-order-view')).toBeInTheDocument()
    expect(partialOrderSelect).toHaveBeenCalledWith('status, created_at')
    expect(partialItemsSelect).toHaveBeenCalledWith('id, product_name, qty')

    const partialProps = mockPartialOrderView.mock.calls[0][0] as { order: Record<string, unknown> }
    expect(partialProps.order).toEqual({
      order_number: ORDER_NUMBER,
      status: 'confirmed',
      created_at: '2026-12-02T10:00:00Z',
      items: [{ id: 'item-1', product_name: 'Bamboo Pen', qty: 2 }],
    })
    expect(Object.keys(partialProps.order)).not.toContain('customer_name')
    expect(Object.keys(partialProps.order)).not.toContain('phone')
    expect(Object.keys(partialProps.order)).not.toContain('address')
    expect(Object.keys(partialProps.order)).not.toContain('total')
  })

  it('renders FullOrderView with isOwner=true for owner and isOwner=false for staff/token guest', async () => {
    const fullOrderRow = {
      id: 'order-1',
      order_number: ORDER_NUMBER,
      customer_name: 'Nafis Fuad',
      phone: '01712345678',
      guest_email: 'nafis@example.com',
      address: 'Dhanmondi, Dhaka',
      notes: null,
      fulfillment_type: 'delivery',
      delivery_zone: 'inside_dhaka',
      subtotal: 250,
      delivery_fee: 70,
      total: 320,
      status: 'pending',
      created_at: '2026-12-02T10:00:00Z',
    }
    const fullItemsRows = [{ id: 'item-1', product_name: 'Bamboo Pen', qty: 1, price_at_purchase: 250 }]

    // Case 1: valid access token guest -> isOwner = false
    mockAdminFrom
      .mockReturnValueOnce({
        select: () => ({
          eq: () => ({
            maybeSingle: vi.fn().mockResolvedValue({
              data: {
                id: 'order-1',
                order_number: ORDER_NUMBER,
                user_id: 'owner-1',
                access_token: VALID_TOKEN,
              },
              error: null,
            }),
          }),
        }),
      })
      .mockReturnValueOnce({
        select: () => ({
          eq: () => ({
            single: vi.fn().mockResolvedValue({ data: fullOrderRow, error: null }),
          }),
        }),
      })
      .mockReturnValueOnce({
        select: () => ({
          eq: vi.fn().mockResolvedValue({ data: fullItemsRows, error: null }),
        }),
      })

    const guestEl = await OrderConfirmationPage({
      params: Promise.resolve({ orderNumber: ORDER_NUMBER }),
      searchParams: Promise.resolve({ token: VALID_TOKEN }),
    })
    const { unmount } = render(guestEl)
    expect(screen.getByTestId('full-order-view')).toHaveAttribute('data-is-owner', 'false')
    unmount()

    // Case 2: authenticated owner -> isOwner = true
    mockGetUser.mockResolvedValueOnce({ data: { user: { id: 'owner-1' } } })
    mockClientFrom.mockReturnValueOnce({
      select: () => ({
        eq: () => ({
          maybeSingle: vi.fn().mockResolvedValue({ data: { role: 'customer' } }),
        }),
      }),
    })
    mockAdminFrom
      .mockReturnValueOnce({
        select: () => ({
          eq: () => ({
            maybeSingle: vi.fn().mockResolvedValue({
              data: {
                id: 'order-1',
                order_number: ORDER_NUMBER,
                user_id: 'owner-1',
                access_token: VALID_TOKEN,
              },
              error: null,
            }),
          }),
        }),
      })
      .mockReturnValueOnce({
        select: () => ({
          eq: () => ({
            single: vi.fn().mockResolvedValue({ data: fullOrderRow, error: null }),
          }),
        }),
      })
      .mockReturnValueOnce({
        select: () => ({
          eq: vi.fn().mockResolvedValue({ data: fullItemsRows, error: null }),
        }),
      })

    const ownerEl = await OrderConfirmationPage({
      params: Promise.resolve({ orderNumber: ORDER_NUMBER }),
      searchParams: Promise.resolve({}),
    })
    render(ownerEl)
    expect(screen.getByTestId('full-order-view')).toHaveAttribute('data-is-owner', 'true')
  })
})
