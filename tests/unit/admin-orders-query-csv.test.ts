import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockGetUser = vi.fn()
const mockFrom = vi.fn()

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: mockGetUser },
    from: mockFrom,
  })),
}))

import { fetchAdminOrders, fetchAdminOrderDetail } from '@/lib/queries/orders'
import { downloadOrdersCSV } from '@/lib/utils/order-csv'

function setupAuthRole(role: 'customer' | 'staff' | 'admin' | null, userId: string | null = 'staff-1') {
  mockGetUser.mockResolvedValue({
    data: { user: userId ? { id: userId } : null },
  })
  if (userId) {
    mockFrom.mockReturnValueOnce({
      select: () => ({
        eq: () => ({
          maybeSingle: vi.fn().mockResolvedValue({
            data: role ? { role } : null,
          }),
        }),
      }),
    })
  }
}

describe('lib/queries/orders.ts & lib/utils/order-csv.ts', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('fetchAdminOrders', () => {
    it('throws Unauthorized for unauthenticated or customer users', async () => {
      setupAuthRole(null, null)
      await expect(fetchAdminOrders({})).rejects.toThrow('Unauthorized: Admin access required.')
      expect(mockFrom).not.toHaveBeenCalled()

      setupAuthRole('customer', 'cust-1')
      await expect(fetchAdminOrders({})).rejects.toThrow('Unauthorized: Admin access required.')
    })

    it('paginates, filters by status & search, and aggregates item_count', async () => {
      setupAuthRole('admin', 'admin-1')

      // Count query chain
      const countOr = vi.fn().mockResolvedValue({ count: 2, error: null })
      const countEq = vi.fn().mockReturnValue({ or: countOr })
      const countSelect = vi.fn().mockReturnValue({ eq: countEq })

      // Data query chain
      const dataRange = vi.fn().mockResolvedValue({
        data: [
          {
            id: 'ord-1',
            order_number: 'ORD-20261202-0001',
            customer_name: 'Nafis',
            phone: '01712345678',
            guest_email: null,
            fulfillment_type: 'delivery',
            total: '570.00',
            status: 'pending',
            created_at: '2026-12-02T10:00:00Z',
          },
        ],
        error: null,
      })
      const dataOrder = vi.fn().mockReturnValue({ range: dataRange })
      const dataOr = vi.fn().mockReturnValue({ order: dataOrder })
      const dataEq = vi.fn().mockReturnValue({ or: dataOr })
      const dataSelect = vi.fn().mockReturnValue({ eq: dataEq })

      // Order items chain
      const itemsIn = vi.fn().mockResolvedValue({
        data: [
          { order_id: 'ord-1', qty: 2 },
          { order_id: 'ord-1', qty: 3 },
        ],
        error: null,
      })

      mockFrom
        .mockReturnValueOnce({ select: countSelect })
        .mockReturnValueOnce({ select: dataSelect })
        .mockReturnValueOnce({ select: () => ({ in: itemsIn }) })

      const res = await fetchAdminOrders({
        status: 'pending',
        search: 'Nafis',
        page: 2,
        pageSize: 10,
      })

      expect(dataRange).toHaveBeenCalledWith(10, 19)
      expect(res.totalCount).toBe(2)
      expect(res.orders).toEqual([
        {
          id: 'ord-1',
          order_number: 'ORD-20261202-0001',
          customer_name: 'Nafis',
          phone: '01712345678',
          guest_email: null,
          fulfillment_type: 'delivery',
          total: 570,
          status: 'pending',
          created_at: '2026-12-02T10:00:00Z',
          item_count: 5,
        },
      ])
    })
  })

  describe('fetchAdminOrderDetail', () => {
    it('throws Unauthorized for non-staff callers', async () => {
      setupAuthRole('customer', 'cust-1')
      await expect(fetchAdminOrderDetail('ord-1')).rejects.toThrow(
        'Unauthorized: Admin access required.'
      )
    })

    it('returns null when order does not exist', async () => {
      setupAuthRole('staff', 'staff-1')
      mockFrom.mockReturnValueOnce({
        select: () => ({
          eq: () => ({
            maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
          }),
        }),
      })

      await expect(fetchAdminOrderDetail('missing-id')).resolves.toBeNull()
    })

    it('hydrates order items, owner profile, and history staff names with fallbacks', async () => {
      setupAuthRole('staff', 'staff-1')
      mockFrom
        .mockReturnValueOnce({
          select: () => ({
            eq: () => ({
              maybeSingle: vi.fn().mockResolvedValue({
                data: {
                  id: 'ord-1',
                  order_number: 'ORD-20261202-0001',
                  user_id: 'cust-1',
                  guest_email: 'cust@example.com',
                },
                error: null,
              }),
            }),
          }),
        })
        .mockReturnValueOnce({
          select: () => ({
            eq: vi.fn().mockResolvedValue({
              data: [{ id: 'item-1', product_name: 'Pen', qty: 1, price_at_purchase: 100 }],
              error: null,
            }),
          }),
        })
        .mockReturnValueOnce({
          select: () => ({
            eq: () => ({
              maybeSingle: vi.fn().mockResolvedValue({
                data: { id: 'cust-1', full_name: 'Buyer Name' },
              }),
            }),
          }),
        })
        .mockReturnValueOnce({
          select: () => ({
            eq: () => ({
              order: vi.fn().mockResolvedValue({
                data: [
                  {
                    id: 'h-1',
                    status: 'confirmed',
                    changed_at: '2026-12-02T11:00:00Z',
                    changed_by: 'staff-1',
                  },
                  {
                    id: 'h-2',
                    status: 'pending',
                    changed_at: '2026-12-02T10:00:00Z',
                    changed_by: null,
                  },
                ],
                error: null,
              }),
            }),
          }),
        })
        .mockReturnValueOnce({
          select: () => ({
            in: vi.fn().mockResolvedValue({
              data: [{ id: 'staff-1', full_name: 'Staff Alice' }],
            }),
          }),
        })

      const detail = await fetchAdminOrderDetail('ord-1')
      expect(detail).not.toBeNull()
      expect(detail!.profile).toEqual({
        id: 'cust-1',
        full_name: 'Buyer Name',
        email: 'cust@example.com',
      })
      expect(detail!.history).toEqual([
        {
          id: 'h-1',
          status: 'confirmed',
          changed_at: '2026-12-02T11:00:00Z',
          changed_by: 'staff-1',
          changed_by_name: 'Staff Alice',
        },
        {
          id: 'h-2',
          status: 'pending',
          changed_at: '2026-12-02T10:00:00Z',
          changed_by: null,
          changed_by_name: 'System',
        },
      ])
    })
  })

  describe('downloadOrdersCSV', () => {
    it('builds UTF-8 BOM CSV with escaped quotes and triggers download cleanup', async () => {
      const capturedBlobs: Blob[] = []
      const createObjectURLSpy = vi.fn((blob: Blob) => {
        capturedBlobs.push(blob)
        return 'blob:orders-csv'
      })
      const revokeObjectURLSpy = vi.fn()
      const origCreate = URL.createObjectURL
      const origRevoke = URL.revokeObjectURL
      URL.createObjectURL = createObjectURLSpy
      URL.revokeObjectURL = revokeObjectURLSpy

      const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})

      try {
        downloadOrdersCSV([
          {
            id: 'ord-1',
            order_number: 'ORD-20261202-0001',
            customer_name: 'Al "Quote" Amin',
            phone: '01712345678',
            guest_email: null,
            fulfillment_type: 'delivery',
            total: 320,
            status: 'pending',
            created_at: '2026-12-02T10:00:00Z',
            item_count: 2,
          },
        ])

        expect(createObjectURLSpy).toHaveBeenCalledTimes(1)
        expect(clickSpy).toHaveBeenCalledTimes(1)
        expect(revokeObjectURLSpy).toHaveBeenCalledWith('blob:orders-csv')

        const bytes = new Uint8Array(await capturedBlobs[0].arrayBuffer())
        expect(Array.from(bytes.slice(0, 3))).toEqual([0xef, 0xbb, 0xbf])

        const text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes)
        expect(text.startsWith('\uFEFF')).toBe(true)
        expect(text).toContain('"Order #","Date","Customer Name","Phone","Fulfillment","Items","Total (BDT)","Status"')
        expect(text).toContain('"Al ""Quote"" Amin"')
        expect(text).toContain('"ORD-20261202-0001"')
      } finally {
        URL.createObjectURL = origCreate
        URL.revokeObjectURL = origRevoke
        clickSpy.mockRestore()
      }
    })
  })
})
