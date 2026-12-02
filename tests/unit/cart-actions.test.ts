import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockGetUser = vi.fn()
const mockFrom = vi.fn()
const mockRpc = vi.fn()
const mockRevalidatePath = vi.fn()

vi.mock('next/cache', () => ({
  revalidatePath: (path: string) => mockRevalidatePath(path),
}))

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: mockGetUser },
    from: mockFrom,
    rpc: mockRpc,
  })),
}))

import {
  addToDbCartAction,
  updateDbCartQtyAction,
  removeFromDbCartAction,
  clearDbCartAction,
} from '@/lib/actions/cart'
import { mergeGuestCartAction } from '@/lib/actions/cart-merge'
import {
  validateCartItems,
  checkCartItemsAvailability,
  fetchDbCart,
} from '@/lib/queries/cart'
import type { CartItem } from '@/lib/cart/guest-cart'

const USER_ID = '11111111-1111-4111-8111-111111111111'
const CART_ID = '22222222-2222-4222-8222-222222222222'
const PROD_1 = '33333333-3333-4333-8333-333333333333'
const PROD_2 = '44444444-4444-4444-8444-444444444444'
const VAR_1 = '55555555-5555-4555-8555-555555555555'
const VAR_2 = '66666666-6666-4666-8666-666666666666'

function mockExistingCart(cartId: string | null = CART_ID) {
  return {
    select: () => ({
      eq: () => ({
        maybeSingle: vi.fn().mockResolvedValue({
          data: cartId ? { id: cartId } : null,
          error: null,
        }),
      }),
    }),
  }
}

describe('DB cart actions, merge, and cart queries', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockGetUser.mockResolvedValue({ data: { user: { id: USER_ID } } })
    mockRpc.mockResolvedValue({ error: null })
  })

  describe('lib/actions/cart.ts', () => {
    it('returns Not authenticated when user session is absent across all cart mutations', async () => {
      mockGetUser.mockResolvedValue({ data: { user: null } })

      expect(await addToDbCartAction(VAR_1, 2)).toEqual({ error: 'Not authenticated' })
      expect(await updateDbCartQtyAction(VAR_1, 2)).toEqual({ error: 'Not authenticated' })
      expect(await removeFromDbCartAction(VAR_1)).toEqual({ error: 'Not authenticated' })
      expect(await clearDbCartAction()).toEqual({ error: 'Not authenticated' })
      expect(mockFrom).not.toHaveBeenCalled()
    })

    it('creates cart when missing, clamps qty to MAX_CART_QTY (99), and calls cart_add_or_increment', async () => {
      const mockInsertSelectMaybeSingle = vi.fn().mockResolvedValue({
        data: { id: CART_ID },
        error: null,
      })

      mockFrom
        .mockReturnValueOnce(mockExistingCart(null))
        .mockReturnValueOnce({
          insert: () => ({
            select: () => ({ maybeSingle: mockInsertSelectMaybeSingle }),
          }),
        })

      const res = await addToDbCartAction(VAR_1, 150)

      expect(res).toEqual({ error: null })
      expect(mockRpc).toHaveBeenCalledWith('cart_add_or_increment', {
        p_cart_id: CART_ID,
        p_variant_id: VAR_1,
        p_qty: 99,
        p_max_qty: 99,
      })
      expect(mockRevalidatePath).toHaveBeenCalledWith('/bag')
      expect(mockRevalidatePath).toHaveBeenCalledWith('/cart')
    })

    it('returns Failed to access cart when cart lookup and creation both return null', async () => {
      mockFrom
        .mockReturnValueOnce(mockExistingCart(null))
        .mockReturnValueOnce({
          insert: () => ({
            select: () => ({
              maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
            }),
          }),
        })

      const res = await addToDbCartAction(VAR_1, 1)

      expect(res).toEqual({ error: 'Failed to access cart' })
      expect(mockRpc).not.toHaveBeenCalled()
    })

    it('sanitizes RPC failures on addToDbCartAction', async () => {
      mockFrom.mockReturnValueOnce(mockExistingCart(CART_ID))
      mockRpc.mockResolvedValueOnce({
        error: { code: 'P0001', message: 'internal postgres exception detail' },
      })

      const res = await addToDbCartAction(VAR_1, 3)

      expect(res.error).toBe('Failed to update cart.')
      expect(res.error).not.toContain('internal postgres')
    })

    it('updateDbCartQtyAction clamps qty between 1 and 99 and handles missing cart', async () => {
      mockFrom.mockReturnValueOnce(mockExistingCart(null))
      expect(await updateDbCartQtyAction(VAR_1, 5)).toEqual({ error: 'Cart not found' })

      const mockEqVariantLow = vi.fn().mockResolvedValue({ error: null })
      const mockEqCartLow = vi.fn(() => ({ eq: mockEqVariantLow }))
      const mockUpdateLow = vi.fn(() => ({ eq: mockEqCartLow }))
      mockFrom
        .mockReturnValueOnce(mockExistingCart(CART_ID))
        .mockReturnValueOnce({ update: mockUpdateLow })

      expect(await updateDbCartQtyAction(VAR_1, 0)).toEqual({ error: null })
      expect(mockUpdateLow).toHaveBeenCalledWith({ qty: 1 })
      expect(mockEqCartLow).toHaveBeenCalledWith('cart_id', CART_ID)
      expect(mockEqVariantLow).toHaveBeenCalledWith('variant_id', VAR_1)

      const mockEqVariantHigh = vi.fn().mockResolvedValue({ error: null })
      const mockUpdateHigh = vi.fn(() => ({ eq: () => ({ eq: mockEqVariantHigh }) }))
      mockFrom
        .mockReturnValueOnce(mockExistingCart(CART_ID))
        .mockReturnValueOnce({ update: mockUpdateHigh })

      expect(await updateDbCartQtyAction(VAR_1, 250)).toEqual({ error: null })
      expect(mockUpdateHigh).toHaveBeenCalledWith({ qty: 99 })
    })

    it('removeFromDbCartAction and clearDbCartAction scope deletes to cart_id', async () => {
      const mockEqVariant = vi.fn().mockResolvedValue({ error: null })
      const mockEqCartRemove = vi.fn(() => ({ eq: mockEqVariant }))
      mockFrom
        .mockReturnValueOnce(mockExistingCart(CART_ID))
        .mockReturnValueOnce({ delete: () => ({ eq: mockEqCartRemove }) })

      expect(await removeFromDbCartAction(VAR_1)).toEqual({ error: null })
      expect(mockEqCartRemove).toHaveBeenCalledWith('cart_id', CART_ID)
      expect(mockEqVariant).toHaveBeenCalledWith('variant_id', VAR_1)

      const mockEqCartClear = vi.fn().mockResolvedValue({ error: null })
      mockFrom
        .mockReturnValueOnce(mockExistingCart(CART_ID))
        .mockReturnValueOnce({ delete: () => ({ eq: mockEqCartClear }) })

      expect(await clearDbCartAction()).toEqual({ error: null })
      expect(mockEqCartClear).toHaveBeenCalledWith('cart_id', CART_ID)
      expect(mockRevalidatePath).toHaveBeenCalledWith('/bag')
      expect(mockRevalidatePath).toHaveBeenCalledWith('/cart')
    })
  })

  describe('mergeGuestCartAction', () => {
    const guestActiveExisting: CartItem = {
      variant_id: VAR_1,
      product_id: PROD_1,
      name: 'Fountain Pen',
      variant_name: 'Fine',
      price: 450,
      image_url: null,
      qty: 120,
    }
    const guestInactive: CartItem = {
      variant_id: VAR_2,
      product_id: PROD_2,
      name: 'Discontinued Ink',
      variant_name: 'Default',
      price: 200,
      image_url: null,
      qty: 2,
    }

    it('rejects unauthenticated merge calls', async () => {
      mockGetUser.mockResolvedValueOnce({ data: { user: null } })

      const res = await mergeGuestCartAction([guestActiveExisting])
      expect(res).toEqual({ error: 'Not authenticated' })
    })

    it('succeeds immediately with no upsert when guestItems is empty', async () => {
      mockFrom
        .mockReturnValueOnce(mockExistingCart(CART_ID))
        .mockReturnValueOnce({
          select: () => ({
            eq: vi.fn().mockResolvedValue({ data: [], error: null }),
          }),
        })

      const res = await mergeGuestCartAction([])
      expect(res).toEqual({ error: null, success: true })
    })

    it('drops inactive variants with notifications, clamps qty to 99, preserves existing DB id, and takes max qty', async () => {
      const mockUpsert = vi.fn().mockResolvedValue({ error: null })

      mockFrom
        .mockReturnValueOnce(mockExistingCart(CART_ID))
        .mockReturnValueOnce({
          select: () => ({
            eq: vi.fn().mockResolvedValue({
              data: [{ id: 'ci-existing-1', cart_id: CART_ID, variant_id: VAR_1, qty: 4 }],
              error: null,
            }),
          }),
        })
        .mockReturnValueOnce({
          select: () => ({
            in: vi.fn().mockResolvedValue({
              data: [
                { id: VAR_1, active: true, product_id: PROD_1 },
                { id: VAR_2, active: false, product_id: PROD_2 },
              ],
              error: null,
            }),
          }),
        })
        .mockReturnValueOnce({
          select: () => ({
            in: vi.fn().mockResolvedValue({
              data: [{ id: PROD_1, active: true }],
              error: null,
            }),
          }),
        })
        .mockReturnValueOnce({ upsert: mockUpsert })

      const res = await mergeGuestCartAction([guestActiveExisting, guestInactive])

      expect(res).toEqual({
        error: null,
        success: true,
        notifications: ['Removed "Discontinued Ink" because it is no longer active.'],
      })
      expect(mockUpsert).toHaveBeenCalledWith(
        [
          {
            id: 'ci-existing-1',
            cart_id: CART_ID,
            variant_id: VAR_1,
            qty: 99,
          },
        ],
        { onConflict: 'cart_id,variant_id' }
      )
      expect(mockRevalidatePath).toHaveBeenCalledWith('/bag')
      expect(mockRevalidatePath).toHaveBeenCalledWith('/cart')
    })

    it('sanitizes errors thrown during merge without leaking raw DB messages', async () => {
      mockFrom
        .mockReturnValueOnce(mockExistingCart(CART_ID))
        .mockReturnValueOnce({
          select: () => ({
            eq: vi.fn().mockResolvedValue({
              data: null,
              error: { code: '500', message: 'db connection terminated' },
            }),
          }),
        })

      const res = await mergeGuestCartAction([guestActiveExisting])
      expect(res).toEqual({ error: 'Failed to merge guest cart.' })
    })
  })

  describe('lib/queries/cart.ts', () => {
    it('validateCartItems returns [] immediately on empty array and maps active = variant && product', async () => {
      expect(await validateCartItems([])).toEqual([])
      expect(mockFrom).not.toHaveBeenCalled()

      mockFrom.mockReturnValueOnce({
        select: () => ({
          in: vi.fn().mockResolvedValue({
            data: [
              {
                id: VAR_1,
                product_id: PROD_1,
                price: 350,
                stock_qty: 8,
                active: true,
                option_values: { Color: 'Blue', Nib: 'M' },
                products: { id: PROD_1, name: 'Notebook', active: false },
              },
              {
                id: VAR_2,
                product_id: PROD_2,
                price: 120,
                stock_qty: 5,
                active: true,
                option_values: null,
                products: [{ id: PROD_2, name: 'Eraser', active: true }],
              },
            ],
            error: null,
          }),
        }),
      })

      const validated = await validateCartItems([VAR_1, VAR_2])
      expect(validated).toHaveLength(2)
      expect(validated[0]).toMatchObject({
        variant_id: VAR_1,
        price: 350,
        stock_qty: 8,
        active: false,
      })
      expect(validated[1]).toMatchObject({
        variant_id: VAR_2,
        price: 120,
        stock_qty: 5,
        active: true,
      })
    })

    it('checkCartItemsAvailability returns [] gracefully when query throws', async () => {
      mockFrom.mockImplementationOnce(() => {
        throw new Error('network error')
      })

      const res = await checkCartItemsAvailability([VAR_1])
      expect(res).toEqual([])
    })

    it('fetchDbCart filters inactive items, sorts product_images by sort_order, and builds variant_name', async () => {
      mockGetUser.mockResolvedValueOnce({ data: { user: null } })
      expect(await fetchDbCart()).toEqual([])

      mockGetUser.mockResolvedValueOnce({ data: { user: { id: USER_ID } } })
      mockFrom
        .mockReturnValueOnce(mockExistingCart(CART_ID))
        .mockReturnValueOnce({
          select: () => ({
            eq: vi.fn().mockResolvedValue({
              data: [
                { id: 'ci-1', cart_id: CART_ID, variant_id: VAR_1, qty: 2 },
                { id: 'ci-2', cart_id: CART_ID, variant_id: VAR_2, qty: 1 },
              ],
              error: null,
            }),
          }),
        })
        .mockReturnValueOnce({
          select: () => ({
            in: () => ({
              eq: vi.fn().mockResolvedValue({
                data: [
                  {
                    id: VAR_1,
                    product_id: PROD_1,
                    price: 250,
                    option_values: { Size: 'A5', Ruling: 'Dotted' },
                    active: true,
                  },
                ],
                error: null,
              }),
            }),
          }),
        })
        .mockReturnValueOnce({
          select: () => ({
            in: () => ({
              eq: vi.fn().mockResolvedValue({
                data: [{ id: PROD_1, name: 'Bashtoli Journal', active: true }],
                error: null,
              }),
            }),
          }),
        })
        .mockReturnValueOnce({
          select: () => ({
            in: vi.fn().mockResolvedValue({
              data: [
                { product_id: PROD_1, url: 'https://cdn.example/second.jpg', sort_order: 2 },
                { product_id: PROD_1, url: 'https://cdn.example/primary.jpg', sort_order: 0 },
              ],
              error: null,
            }),
          }),
        })

      const cart = await fetchDbCart()
      expect(cart).toEqual([
        {
          variant_id: VAR_1,
          product_id: PROD_1,
          name: 'Bashtoli Journal',
          variant_name: 'A5 / Dotted',
          price: 250,
          image_url: 'https://cdn.example/primary.jpg',
          qty: 2,
        },
      ])
    })
  })
})
