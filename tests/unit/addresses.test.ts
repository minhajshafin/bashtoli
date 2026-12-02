import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockGetUser = vi.fn()
const mockFrom = vi.fn()
const mockRevalidatePath = vi.fn()

vi.mock('next/cache', () => ({
  revalidatePath: (path: string) => mockRevalidatePath(path),
}))

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: mockGetUser },
    from: mockFrom,
  })),
}))

import { addressSchema } from '@/lib/validations/address'
import {
  addAddressAction,
  editAddressAction,
  deleteAddressAction,
  setDefaultAddressAction,
  type AddressActionState,
} from '@/lib/actions/addresses'

const USER_ID = '11111111-1111-4111-8111-111111111111'
const ADDR_ID = '22222222-2222-4222-8222-222222222222'
const INITIAL_STATE: AddressActionState = { error: null }

function buildAddressFormData(fields: Record<string, string>): FormData {
  const fd = new FormData()
  for (const [key, value] of Object.entries(fields)) {
    fd.set(key, value)
  }
  return fd
}

describe('addressSchema & address server actions', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockGetUser.mockResolvedValue({ data: { user: { id: USER_ID } } })
  })

  describe('addressSchema', () => {
    it('normalizes +8801, 8801, and spaced/hyphenated BD phone formats to 01XXXXXXXXX while rejecting non-digit letters', () => {
      const plusRes = addressSchema.safeParse({
        label: 'Home',
        full_address: 'House 12, Road 4, Dhanmondi, Dhaka',
        phone: '+8801712345678',
        is_default: true,
      })
      expect(plusRes.success).toBe(true)
      if (plusRes.success) {
        expect(plusRes.data.phone).toBe('01712345678')
        expect(plusRes.data.is_default).toBe(true)
      }

      const codeRes = addressSchema.safeParse({
        label: 'Office',
        full_address: 'Level 5, Karwan Bazar, Dhaka 1215',
        phone: '8801812345678',
      })
      expect(codeRes.success).toBe(true)
      if (codeRes.success) {
        expect(codeRes.data.phone).toBe('01812345678')
        expect(codeRes.data.is_default).toBe(false)
      }

      const spacedRes = addressSchema.safeParse({
        label: 'Home',
        full_address: 'House 12, Road 4, Dhanmondi, Dhaka',
        phone: '(+880) 1712-345678',
      })
      expect(spacedRes.success).toBe(true)
      if (spacedRes.success) {
        expect(spacedRes.data.phone).toBe('01712345678')
      }

      const alphaRes = addressSchema.safeParse({
        label: 'Home',
        full_address: 'House 12, Road 4, Dhanmondi, Dhaka',
        phone: '017abc12345678',
      })
      expect(alphaRes.success).toBe(false)
    })

    it('rejects short labels, short addresses, and invalid BD phone prefixes', () => {
      const bad = addressSchema.safeParse({
        label: 'A',
        full_address: 'Short',
        phone: '01212345678',
      })
      expect(bad.success).toBe(false)
      if (!bad.success) {
        const fields = bad.error.flatten().fieldErrors
        expect(fields.label).toBeDefined()
        expect(fields.full_address).toBeDefined()
        expect(fields.phone).toBeDefined()
      }
    })
  })

  describe('addAddressAction', () => {
    it('returns field validation error before hitting auth or DB', async () => {
      const res = await addAddressAction(
        INITIAL_STATE,
        buildAddressFormData({
          label: 'H',
          full_address: '123',
          phone: 'invalid',
        })
      )

      expect(res.error).toBe('Please fix the errors below.')
      expect(res.fieldErrors).toBeDefined()
      expect(mockGetUser).not.toHaveBeenCalled()
      expect(mockFrom).not.toHaveBeenCalled()
    })

    it('rejects unauthenticated users', async () => {
      mockGetUser.mockResolvedValueOnce({ data: { user: null } })

      const res = await addAddressAction(
        INITIAL_STATE,
        buildAddressFormData({
          label: 'Home',
          full_address: 'House 12, Road 4, Dhanmondi, Dhaka',
          phone: '01712345678',
        })
      )

      expect(res).toEqual({
        error: 'You must be logged in to manage saved addresses.',
      })
      expect(mockFrom).not.toHaveBeenCalled()
    })

    it('enforces the 10-address per-user cap before inserting', async () => {
      const mockEq = vi.fn().mockResolvedValue({ count: 10, error: null })
      const mockSelect = vi.fn(() => ({ eq: mockEq }))
      mockFrom.mockReturnValueOnce({ select: mockSelect })

      const res = await addAddressAction(
        INITIAL_STATE,
        buildAddressFormData({
          label: 'Home',
          full_address: 'House 12, Road 4, Dhanmondi, Dhaka',
          phone: '01712345678',
        })
      )

      expect(res).toEqual({
        error: 'You can save up to 10 addresses. Please delete one before adding a new one.',
      })
      expect(mockSelect).toHaveBeenCalledWith('id', { count: 'exact', head: true })
      expect(mockFrom).toHaveBeenCalledTimes(1)
    })

    it('clears prior default addresses when is_default is true, inserts, and revalidates', async () => {
      const clearEqDefault = vi.fn().mockResolvedValue({ error: null })
      const clearEqUser = vi.fn(() => ({ eq: clearEqDefault }))
      const clearUpdate = vi.fn(() => ({ eq: clearEqUser }))

      const mockInsert = vi.fn().mockResolvedValue({ error: null })

      mockFrom
        .mockReturnValueOnce({
          select: () => ({ eq: vi.fn().mockResolvedValue({ count: 2, error: null }) }),
        })
        .mockReturnValueOnce({ update: clearUpdate })
        .mockReturnValueOnce({ insert: mockInsert })

      const res = await addAddressAction(
        INITIAL_STATE,
        buildAddressFormData({
          label: 'Home',
          full_address: 'House 12, Road 4, Dhanmondi, Dhaka',
          phone: '+8801712345678',
          is_default: 'true',
        })
      )

      expect(res).toEqual({ error: null, success: true })
      expect(clearUpdate).toHaveBeenCalledWith({ is_default: false })
      expect(clearEqUser).toHaveBeenCalledWith('user_id', USER_ID)
      expect(clearEqDefault).toHaveBeenCalledWith('is_default', true)
      expect(mockInsert).toHaveBeenCalledWith({
        user_id: USER_ID,
        label: 'Home',
        full_address: 'House 12, Road 4, Dhanmondi, Dhaka',
        phone: '01712345678',
        is_default: true,
      })
      expect(mockRevalidatePath).toHaveBeenCalledWith('/account/addresses')
      expect(mockRevalidatePath).toHaveBeenCalledWith('/checkout')
    })

    it('skips clearing defaults when is_default is false and sanitizes insert errors', async () => {
      mockFrom
        .mockReturnValueOnce({
          select: () => ({ eq: vi.fn().mockResolvedValue({ count: 1, error: null }) }),
        })
        .mockReturnValueOnce({
          insert: vi.fn().mockResolvedValue({
            error: { code: '23514', message: 'new row violates check constraint' },
          }),
        })

      const res = await addAddressAction(
        INITIAL_STATE,
        buildAddressFormData({
          label: 'Office',
          full_address: 'Level 5, Karwan Bazar, Dhaka',
          phone: '01812345678',
          is_default: 'false',
        })
      )

      expect(res.error).toBe('Failed to save address. Please try again.')
      expect(res.error).not.toContain('check constraint')
    })
  })

  describe('editAddressAction', () => {
    it('scopes update to addressId and user_id, clearing prior defaults when promoted', async () => {
      const clearEqDefault = vi.fn().mockResolvedValue({ error: null })
      const updateEqUser = vi.fn().mockResolvedValue({ error: null })
      const updateEqId = vi.fn(() => ({ eq: updateEqUser }))
      const mockUpdate = vi.fn(() => ({ eq: updateEqId }))

      mockFrom
        .mockReturnValueOnce({
          update: () => ({ eq: () => ({ eq: clearEqDefault }) }),
        })
        .mockReturnValueOnce({ update: mockUpdate })

      const res = await editAddressAction(
        ADDR_ID,
        INITIAL_STATE,
        buildAddressFormData({
          label: 'Studio',
          full_address: 'House 8, Banani Road 11, Dhaka',
          phone: '8801912345678',
          is_default: 'true',
        })
      )

      expect(res).toEqual({ error: null, success: true })
      expect(mockUpdate).toHaveBeenCalledWith({
        label: 'Studio',
        full_address: 'House 8, Banani Road 11, Dhaka',
        phone: '01912345678',
        is_default: true,
      })
      expect(updateEqId).toHaveBeenCalledWith('id', ADDR_ID)
      expect(updateEqUser).toHaveBeenCalledWith('user_id', USER_ID)
      expect(mockRevalidatePath).toHaveBeenCalledWith('/account/addresses')
      expect(mockRevalidatePath).toHaveBeenCalledWith('/checkout')
    })

    it('rejects unauthenticated edits', async () => {
      mockGetUser.mockResolvedValueOnce({ data: { user: null } })

      const res = await editAddressAction(
        ADDR_ID,
        INITIAL_STATE,
        buildAddressFormData({
          label: 'Studio',
          full_address: 'House 8, Banani Road 11, Dhaka',
          phone: '01912345678',
        })
      )

      expect(res).toEqual({
        error: 'You must be logged in to manage saved addresses.',
      })
      expect(mockFrom).not.toHaveBeenCalled()
    })
  })

  describe('deleteAddressAction', () => {
    it('requires authentication and deletes scoped to id and user_id', async () => {
      mockGetUser.mockResolvedValueOnce({ data: { user: null } })
      expect(await deleteAddressAction(ADDR_ID)).toEqual({
        error: 'You must be logged in to manage saved addresses.',
      })

      const mockEqUser = vi.fn().mockResolvedValue({ error: null })
      const mockEqId = vi.fn(() => ({ eq: mockEqUser }))
      mockFrom.mockReturnValueOnce({ delete: () => ({ eq: mockEqId }) })

      const res = await deleteAddressAction(ADDR_ID)

      expect(res).toEqual({ error: null })
      expect(mockEqId).toHaveBeenCalledWith('id', ADDR_ID)
      expect(mockEqUser).toHaveBeenCalledWith('user_id', USER_ID)
      expect(mockRevalidatePath).toHaveBeenCalledWith('/account/addresses')
      expect(mockRevalidatePath).toHaveBeenCalledWith('/checkout')
    })
  })

  describe('setDefaultAddressAction', () => {
    it('clears existing defaults then sets is_default true scoped to id and user_id', async () => {
      const clearEqDefault = vi.fn().mockResolvedValue({ error: null })
      const clearEqUser = vi.fn(() => ({ eq: clearEqDefault }))
      const clearUpdate = vi.fn(() => ({ eq: clearEqUser }))

      const setEqUser = vi.fn().mockResolvedValue({ error: null })
      const setEqId = vi.fn(() => ({ eq: setEqUser }))
      const setUpdate = vi.fn(() => ({ eq: setEqId }))

      mockFrom
        .mockReturnValueOnce({ update: clearUpdate })
        .mockReturnValueOnce({ update: setUpdate })

      const res = await setDefaultAddressAction(ADDR_ID)

      expect(res).toEqual({ error: null })
      expect(clearUpdate).toHaveBeenCalledWith({ is_default: false })
      expect(clearEqUser).toHaveBeenCalledWith('user_id', USER_ID)
      expect(clearEqDefault).toHaveBeenCalledWith('is_default', true)
      expect(setUpdate).toHaveBeenCalledWith({ is_default: true })
      expect(setEqId).toHaveBeenCalledWith('id', ADDR_ID)
      expect(setEqUser).toHaveBeenCalledWith('user_id', USER_ID)
      expect(mockRevalidatePath).toHaveBeenCalledWith('/account/addresses')
      expect(mockRevalidatePath).toHaveBeenCalledWith('/checkout')
    })
  })
})
