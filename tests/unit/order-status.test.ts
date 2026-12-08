import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockGetUser = vi.fn()
const mockCallerFrom = vi.fn()
const mockAdminFrom = vi.fn()
const mockAdminRpc = vi.fn()
const mockEmailSend = vi.fn()
const mockRevalidatePath = vi.fn()
const mockRevalidateTag = vi.fn()
const mockUpdateTag = vi.fn()

vi.mock('next/cache', () => ({
  revalidatePath: (path: string) => mockRevalidatePath(path),
  revalidateTag: (...args: unknown[]) => mockRevalidateTag(...args),
  updateTag: (...args: unknown[]) => mockUpdateTag(...args),
}))

vi.mock('@/lib/email/resend', () => ({
  resend: {
    emails: {
      send: (...args: unknown[]) => mockEmailSend(...args),
    },
  },
}))

vi.mock('@/lib/email/templates/order-status-update', () => ({
  OrderStatusUpdateEmail: vi.fn(() => null),
}))

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: mockGetUser },
    from: mockCallerFrom,
  })),
  createAdminClient: vi.fn(() => ({
    from: mockAdminFrom,
    rpc: mockAdminRpc,
  })),
}))

import {
  bulkUpdateOrderStatusAction,
  updateOrderStatusAction,
} from '@/lib/actions/order-status'
import {
  bulkOrderStatusSchema,
  orderStatusSchema,
} from '@/lib/validations/order-status'

const ORDER_ID = '11111111-1111-4111-8111-111111111111'
const STAFF_ID = '22222222-2222-4222-8222-222222222222'
const PROD_1 = '33333333-3333-4333-8333-333333333333'
const VAR_1 = '44444444-4444-4444-8444-444444444444'
const VAR_2 = '55555555-5555-4555-8555-555555555555'

function setCaller(role: 'customer' | 'staff' | 'admin' | null, userId: string | null = STAFF_ID) {
  mockGetUser.mockResolvedValue({
    data: { user: userId ? { id: userId } : null },
  })
  mockCallerFrom.mockReturnValue({
    select: () => ({
      eq: () => ({
        maybeSingle: vi.fn().mockResolvedValue({
          data: role ? { role } : null,
        }),
      }),
    }),
  })
}

const BASE_ORDER = {
  id: ORDER_ID,
  order_number: 'ORD-20261202-0001',
  access_token: 'tok-secret-123',
  customer_name: 'Nafis Fuad',
  guest_email: 'nafis@example.com',
  address: 'Dhanmondi, Dhaka',
  total: '570.00',
  status: 'pending',
}

describe('Order Status validation & updateOrderStatusAction', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setCaller('staff', STAFF_ID)
    mockEmailSend.mockResolvedValue({ data: { id: 'resend-id-1' }, error: null })
    mockAdminRpc.mockResolvedValue({ error: null })
  })

  it('orderStatusSchema validates UUID and allowed status enums', () => {
    expect(orderStatusSchema.safeParse({ orderId: ORDER_ID, status: 'confirmed' }).success).toBe(true)
    expect(orderStatusSchema.safeParse({ orderId: ORDER_ID, status: 'out_for_delivery' }).success).toBe(true)
    expect(orderStatusSchema.safeParse({ orderId: 'bad-id', status: 'confirmed' }).success).toBe(false)
    expect(orderStatusSchema.safeParse({ orderId: ORDER_ID, status: 'refunded' }).success).toBe(false)
  })

  it('rejects unauthenticated callers and customer accounts', async () => {
    setCaller(null, null)
    const unauthRes = await updateOrderStatusAction(ORDER_ID, 'confirmed')
    expect(unauthRes.error).toBe('Unauthenticated: You must be logged in.')
    expect(mockAdminFrom).not.toHaveBeenCalled()

    setCaller('customer', 'cust-1')
    const custRes = await updateOrderStatusAction(ORDER_ID, 'confirmed')
    expect(custRes.error).toBe('Unauthorized: Staff or admin access required.')
    expect(mockAdminFrom).not.toHaveBeenCalled()
  })

  it('rejects invalid input schema and missing orders', async () => {
    const invalidRes = await updateOrderStatusAction(ORDER_ID, 'invalid_status')
    expect(invalidRes.error).toBe('Invalid order status option.')

    mockAdminFrom.mockReturnValueOnce({
      select: () => ({
        eq: () => ({
          maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
        }),
      }),
    })
    const notFoundRes = await updateOrderStatusAction(ORDER_ID, 'confirmed')
    expect(notFoundRes.error).toBe('Order not found.')
  })

  it('enforces state machine transition rules and rejects invalid transitions', async () => {
    const invalidPairs: Array<[string, string]> = [
      ['pending', 'shipped'],
      ['pending', 'delivered'],
      ['confirmed', 'delivered'],
      ['delivered', 'cancelled'],
      ['delivered', 'pending'],
      ['cancelled', 'confirmed'],
    ]

    for (const [current, next] of invalidPairs) {
      mockAdminFrom.mockReturnValueOnce({
        select: () => ({
          eq: () => ({
            maybeSingle: vi.fn().mockResolvedValue({
              data: { ...BASE_ORDER, status: current },
              error: null,
            }),
          }),
        }),
      })

      const res = await updateOrderStatusAction(ORDER_ID, next)
      expect(res.error).toContain('Invalid transition')
    }
  })

  it('returns early success without updates or emails when status is unchanged', async () => {
    const updateMock = vi.fn()
    mockAdminFrom.mockReturnValueOnce({
      select: () => ({
        eq: () => ({
          maybeSingle: vi.fn().mockResolvedValue({
            data: { ...BASE_ORDER, status: 'confirmed' },
            error: null,
          }),
        }),
      }),
      update: updateMock,
    })

    const res = await updateOrderStatusAction(ORDER_ID, 'confirmed')
    expect(res).toEqual({ error: null, success: true })
    expect(updateMock).not.toHaveBeenCalled()
    expect(mockEmailSend).not.toHaveBeenCalled()
  })

  it('updates status, records history, sends email on confirmed/shipped/delivered, and revalidates paths', async () => {
    const mockUpdateEq = vi.fn().mockResolvedValue({ error: null })
    const mockHistoryInsert = vi.fn().mockResolvedValue({ error: null })

    mockAdminFrom
      .mockReturnValueOnce({
        select: () => ({
          eq: () => ({
            maybeSingle: vi.fn().mockResolvedValue({
              data: { ...BASE_ORDER, status: 'pending' },
              error: null,
            }),
          }),
        }),
      })
      .mockReturnValueOnce({
        update: vi.fn().mockReturnValue({ eq: mockUpdateEq }),
      })
      .mockReturnValueOnce({
        insert: mockHistoryInsert,
      })

    const res = await updateOrderStatusAction(ORDER_ID, 'confirmed')

    expect(res).toEqual({ error: null, success: true })
    expect(mockUpdateEq).toHaveBeenCalledWith('id', ORDER_ID)
    expect(mockHistoryInsert).toHaveBeenCalledWith({
      order_id: ORDER_ID,
      status: 'confirmed',
      changed_by: STAFF_ID,
    })
    expect(mockEmailSend).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'nafis@example.com',
        subject: 'Update on your Bashtoli Order ORD-20261202-0001',
      })
    )
    expect(mockRevalidatePath).toHaveBeenCalledWith(`/admin/orders/${ORDER_ID}`)
    expect(mockRevalidatePath).toHaveBeenCalledWith('/order/ORD-20261202-0001')
    expect(mockRevalidatePath).toHaveBeenCalledWith('/account/orders')
    expect(mockAdminRpc).not.toHaveBeenCalled()
  })

  it('skips email for out_for_delivery or missing guest_email, and restocks inventory atomically on cancellation', async () => {
    // out_for_delivery should not send customer email
    mockAdminFrom
      .mockReturnValueOnce({
        select: () => ({
          eq: () => ({
            maybeSingle: vi.fn().mockResolvedValue({
              data: { ...BASE_ORDER, status: 'shipped' },
              error: null,
            }),
          }),
        }),
      })
      .mockReturnValueOnce({
        update: vi.fn().mockReturnValue({ eq: vi.fn().mockResolvedValue({ error: null }) }),
      })
      .mockReturnValueOnce({
        insert: vi.fn().mockResolvedValue({ error: null }),
      })

    const outRes = await updateOrderStatusAction(ORDER_ID, 'out_for_delivery')
    expect(outRes).toEqual({ error: null, success: true })
    expect(mockEmailSend).not.toHaveBeenCalled()

    // cancelled restocks via increment_stock RPC and revalidates catalog tags/paths
    mockAdminFrom
      .mockReturnValueOnce({
        select: () => ({
          eq: () => ({
            maybeSingle: vi.fn().mockResolvedValue({
              data: { ...BASE_ORDER, status: 'confirmed' },
              error: null,
            }),
          }),
        }),
      })
      .mockReturnValueOnce({
        update: vi.fn().mockReturnValue({ eq: vi.fn().mockResolvedValue({ error: null }) }),
      })
      .mockReturnValueOnce({
        insert: vi.fn().mockResolvedValue({ error: null }),
      })
      .mockReturnValueOnce({
        select: () => ({
          eq: vi.fn().mockResolvedValue({
            data: [
              { variant_id: VAR_1, qty: 2, product_id: PROD_1 },
              { variant_id: VAR_2, qty: 3, product_id: null },
            ],
            error: null,
          }),
        }),
      })

    const cancelRes = await updateOrderStatusAction(ORDER_ID, 'cancelled')
    expect(cancelRes).toEqual({ error: null, success: true })
    expect(mockAdminRpc).toHaveBeenCalledTimes(2)
    expect(mockAdminRpc).toHaveBeenNthCalledWith(1, 'increment_stock', {
      p_variant_id: VAR_1,
      p_qty: 2,
    })
    expect(mockAdminRpc).toHaveBeenNthCalledWith(2, 'increment_stock', {
      p_variant_id: VAR_2,
      p_qty: 3,
    })
    expect(mockUpdateTag).toHaveBeenCalledWith('products')
    expect(mockUpdateTag).toHaveBeenCalledWith('featured-products')
    expect(mockUpdateTag).toHaveBeenCalledWith('categories')
    expect(mockRevalidatePath).toHaveBeenCalledWith(`/admin/products/${PROD_1}`)
    expect(mockEmailSend).not.toHaveBeenCalled()
  })

  describe('bulkUpdateOrderStatusAction', () => {
    const ORDER_2 = '66666666-6666-4666-8666-666666666666'

    it('rejects customer accounts and invalid payloads', async () => {
      expect(
        bulkOrderStatusSchema.safeParse({ orderIds: [], status: 'confirmed' }).success
      ).toBe(false)

      setCaller('customer', 'cust-1')
      const res = await bulkUpdateOrderStatusAction({
        orderIds: [ORDER_ID],
        status: 'confirmed',
      })
      expect(res.error).toBe('Unauthorized: Staff or admin access required.')
    })

    it('updates valid orders, logs history, skips incompatible transitions, and restocks on cancel', async () => {
      const mockUpdateEq = vi.fn().mockResolvedValue({ error: null })
      const mockHistoryInsert = vi.fn().mockResolvedValue({ error: null })

      mockAdminFrom
        // 1. fetch selected orders
        .mockReturnValueOnce({
          select: () => ({
            in: vi.fn().mockResolvedValue({
              data: [
                { ...BASE_ORDER, id: ORDER_ID, order_number: 'ORD-1', status: 'pending' },
                { ...BASE_ORDER, id: ORDER_2, order_number: 'ORD-2', status: 'delivered' },
              ],
              error: null,
            }),
          }),
        })
        // 2. update ORDER_ID -> confirmed
        .mockReturnValueOnce({
          update: vi.fn().mockReturnValue({ eq: mockUpdateEq }),
        })
        // 3. insert history for ORDER_ID
        .mockReturnValueOnce({
          insert: mockHistoryInsert,
        })

      const res = await bulkUpdateOrderStatusAction({
        orderIds: [ORDER_ID, ORDER_2],
        status: 'confirmed',
      })

      expect(res).toEqual({
        error: null,
        updatedCount: 1,
        unchangedCount: 0,
        skippedCount: 1,
        skippedOrderNumbers: ['ORD-2'],
      })
      expect(mockRevalidatePath).toHaveBeenCalledWith('/admin/orders')

      // Bulk cancel restocks items via increment_stock
      mockAdminFrom
        .mockReturnValueOnce({
          select: () => ({
            in: vi.fn().mockResolvedValue({
              data: [{ ...BASE_ORDER, id: ORDER_ID, order_number: 'ORD-1', status: 'confirmed' }],
              error: null,
            }),
          }),
        })
        .mockReturnValueOnce({
          update: vi.fn().mockReturnValue({ eq: mockUpdateEq }),
        })
        .mockReturnValueOnce({
          insert: mockHistoryInsert,
        })
        .mockReturnValueOnce({
          select: () => ({
            eq: vi.fn().mockResolvedValue({
              data: [{ variant_id: VAR_1, qty: 4, product_id: PROD_1 }],
              error: null,
            }),
          }),
        })

      const cancelRes = await bulkUpdateOrderStatusAction({
        orderIds: [ORDER_ID],
        status: 'cancelled',
      })
      expect(cancelRes.updatedCount).toBe(1)
      expect(mockAdminRpc).toHaveBeenCalledWith('increment_stock', {
        p_variant_id: VAR_1,
        p_qty: 4,
      })
    })
  })
})
