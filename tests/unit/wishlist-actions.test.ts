import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockGetUser = vi.fn()
const mockUserFrom = vi.fn()
const mockAdminFrom = vi.fn()
const mockCreateAdminClient = vi.fn()
const mockRevalidatePath = vi.fn()

vi.mock('next/cache', () => ({
  revalidatePath: (path: string) => mockRevalidatePath(path),
}))

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: mockGetUser },
    from: mockUserFrom,
  })),
  createAdminClient: () => mockCreateAdminClient(),
}))

import {
  addToWishlistAction,
  removeFromWishlistAction,
  fetchUserWishlistAction,
  mergeGuestWishlistAction,
} from '@/lib/actions/wishlist'

const USER_ID = '11111111-1111-4111-8111-111111111111'
const PROD_1 = '22222222-2222-4222-8222-222222222222'
const PROD_2 = '33333333-3333-4333-8333-333333333333'

describe('Wishlist server actions', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockGetUser.mockResolvedValue({ data: { user: { id: USER_ID } } })
    mockCreateAdminClient.mockReturnValue({ from: mockAdminFrom })
  })

  describe('addToWishlistAction', () => {
    it('rejects unauthenticated users without creating an admin client or writing', async () => {
      mockGetUser.mockResolvedValueOnce({ data: { user: null } })

      const res = await addToWishlistAction(PROD_1)

      expect(res).toEqual({
        error: 'You must be logged in to add items to your wishlist.',
      })
      expect(mockCreateAdminClient).not.toHaveBeenCalled()
      expect(mockUserFrom).not.toHaveBeenCalled()
    })

    it('upserts with onConflict user_id,product_id via admin client and revalidates pages', async () => {
      const mockUpsert = vi.fn().mockResolvedValue({ error: null })
      mockAdminFrom.mockReturnValueOnce({ upsert: mockUpsert })

      const res = await addToWishlistAction(PROD_1)

      expect(res).toEqual({ error: null, success: true })
      expect(mockAdminFrom).toHaveBeenCalledWith('wishlist')
      expect(mockUpsert).toHaveBeenCalledWith(
        { user_id: USER_ID, product_id: PROD_1 },
        { onConflict: 'user_id,product_id' }
      )
      expect(mockRevalidatePath).toHaveBeenCalledWith('/account/wishlist')
      expect(mockRevalidatePath).toHaveBeenCalledWith('/products')
    })

    it('falls back to caller Supabase client when createAdminClient throws', async () => {
      mockCreateAdminClient.mockImplementationOnce(() => {
        throw new Error('secret key missing in preview')
      })
      const mockUpsert = vi.fn().mockResolvedValue({ error: null })
      mockUserFrom.mockReturnValueOnce({ upsert: mockUpsert })

      const res = await addToWishlistAction(PROD_1)

      expect(res).toEqual({ error: null, success: true })
      expect(mockUserFrom).toHaveBeenCalledWith('wishlist')
      expect(mockUpsert).toHaveBeenCalledWith(
        { user_id: USER_ID, product_id: PROD_1 },
        { onConflict: 'user_id,product_id' }
      )
    })

    it('sanitizes database errors instead of exposing raw Postgres details', async () => {
      const mockUpsert = vi.fn().mockResolvedValue({
        error: { code: '23503', message: 'insert or update on table "wishlist" violates fk' },
      })
      mockAdminFrom.mockReturnValueOnce({ upsert: mockUpsert })

      const res = await addToWishlistAction(PROD_1)

      expect(res.error).toBe('Failed to add item to wishlist. Please try again.')
      expect(res.error).not.toContain('violates fk')
    })
  })

  describe('removeFromWishlistAction', () => {
    it('requires authentication before deleting', async () => {
      mockGetUser.mockResolvedValueOnce({ data: { user: null } })

      const res = await removeFromWishlistAction(PROD_1)

      expect(res).toEqual({
        error: 'You must be logged in to manage your wishlist.',
      })
      expect(mockCreateAdminClient).not.toHaveBeenCalled()
    })

    it('scopes deletion by both user_id and product_id and revalidates', async () => {
      const mockEqProduct = vi.fn().mockResolvedValue({ error: null })
      const mockEqUser = vi.fn(() => ({ eq: mockEqProduct }))
      const mockDelete = vi.fn(() => ({ eq: mockEqUser }))
      mockAdminFrom.mockReturnValueOnce({ delete: mockDelete })

      const res = await removeFromWishlistAction(PROD_1)

      expect(res).toEqual({ error: null, success: true })
      expect(mockAdminFrom).toHaveBeenCalledWith('wishlist')
      expect(mockEqUser).toHaveBeenCalledWith('user_id', USER_ID)
      expect(mockEqProduct).toHaveBeenCalledWith('product_id', PROD_1)
      expect(mockRevalidatePath).toHaveBeenCalledWith('/account/wishlist')
      expect(mockRevalidatePath).toHaveBeenCalledWith('/products')
    })

    it('returns sanitized error when delete fails', async () => {
      const mockEqProduct = vi.fn().mockResolvedValue({
        error: { code: '42501', message: 'permission denied for table wishlist' },
      })
      mockUserFrom.mockReturnValueOnce({
        delete: () => ({ eq: () => ({ eq: mockEqProduct }) }),
      })
      mockCreateAdminClient.mockImplementationOnce(() => {
        throw new Error('admin unavailable')
      })

      const res = await removeFromWishlistAction(PROD_1)

      expect(res.error).toBe('Failed to remove item. Please try again.')
    })
  })

  describe('fetchUserWishlistAction', () => {
    it('returns empty array when unauthenticated', async () => {
      mockGetUser.mockResolvedValueOnce({ data: { user: null } })

      const res = await fetchUserWishlistAction()

      expect(res).toEqual([])
      expect(mockAdminFrom).not.toHaveBeenCalled()
    })

    it('returns product IDs for authenticated user', async () => {
      const mockEq = vi.fn().mockResolvedValue({
        data: [{ product_id: PROD_1 }, { product_id: PROD_2 }],
        error: null,
      })
      mockAdminFrom.mockReturnValueOnce({
        select: () => ({ eq: mockEq }),
      })

      const res = await fetchUserWishlistAction()

      expect(res).toEqual([PROD_1, PROD_2])
      expect(mockEq).toHaveBeenCalledWith('user_id', USER_ID)
    })

    it('falls back gracefully to empty array on query failure', async () => {
      mockAdminFrom.mockReturnValueOnce({
        select: () => ({
          eq: vi.fn().mockResolvedValue({
            data: null,
            error: { message: 'connection reset' },
          }),
        }),
      })

      const res = await fetchUserWishlistAction()

      expect(res).toEqual([])
    })
  })

  describe('mergeGuestWishlistAction', () => {
    it('short-circuits with no DB calls when guestIds array is empty', async () => {
      const res = await mergeGuestWishlistAction([])

      expect(res).toEqual({ error: null })
      expect(mockGetUser).not.toHaveBeenCalled()
      expect(mockAdminFrom).not.toHaveBeenCalled()
    })

    it('rejects unauthenticated callers when guestIds is non-empty', async () => {
      mockGetUser.mockResolvedValueOnce({ data: { user: null } })

      const res = await mergeGuestWishlistAction([PROD_1])

      expect(res).toEqual({ error: 'Not authenticated' })
      expect(mockAdminFrom).not.toHaveBeenCalled()
    })

    it('upserts all guest product IDs with onConflict and returns error: null', async () => {
      const mockUpsert = vi.fn().mockResolvedValue({ error: null })
      mockAdminFrom.mockReturnValueOnce({ upsert: mockUpsert })

      const res = await mergeGuestWishlistAction([PROD_1, PROD_2])

      expect(res).toEqual({ error: null })
      expect(mockUpsert).toHaveBeenCalledWith(
        [
          { user_id: USER_ID, product_id: PROD_1 },
          { user_id: USER_ID, product_id: PROD_2 },
        ],
        { onConflict: 'user_id,product_id' }
      )
    })

    it('returns sanitized error on failure so caller can preserve guest localStorage', async () => {
      mockAdminFrom.mockReturnValueOnce({
        upsert: vi.fn().mockResolvedValue({
          error: { code: '23505', message: 'duplicate key' },
        }),
      })

      const res = await mergeGuestWishlistAction([PROD_1])

      expect(res.error).toBe('Failed to merge guest wishlist.')
    })
  })
})
