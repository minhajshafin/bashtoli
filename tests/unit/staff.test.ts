import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockCallerGetUser = vi.fn()
const mockCallerFrom = vi.fn()
const mockAdminFrom = vi.fn()
const mockGetUserById = vi.fn()
const mockListUsers = vi.fn()
const mockRevalidatePath = vi.fn()

vi.mock('next/cache', () => ({
  revalidatePath: (path: string) => mockRevalidatePath(path),
}))

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    auth: { getUser: mockCallerGetUser },
    from: mockCallerFrom,
  })),
  createAdminClient: vi.fn(() => ({
    from: mockAdminFrom,
    auth: {
      admin: {
        getUserById: mockGetUserById,
        listUsers: mockListUsers,
      },
    },
  })),
}))

import {
  fetchStaffList,
  promoteUserAction,
  demoteUserAction,
} from '@/lib/actions/staff'
import { promoteUserSchema, demoteUserSchema } from '@/lib/validations/staff'

const ADMIN_ID = '11111111-1111-4111-8111-111111111111'
const TARGET_ID = '22222222-2222-4222-8222-222222222222'
const OTHER_ADMIN_ID = '33333333-3333-4333-8333-333333333333'

function setCallerRole(role: 'customer' | 'staff' | 'admin' | null, userId: string | null = ADMIN_ID) {
  mockCallerGetUser.mockResolvedValue({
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

describe('Staff validations & server actions', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setCallerRole('admin', ADMIN_ID)
  })

  describe('staff validation schemas', () => {
    it('trims and normalizes email case before validating in promoteUserSchema and validates UUID in demoteUserSchema', () => {
      const p = promoteUserSchema.safeParse({ email: 'Staff@Example.COM' })
      expect(p.success).toBe(true)
      if (p.success) expect(p.data.email).toBe('staff@example.com')

      const trimmed = promoteUserSchema.safeParse({ email: '  Staff@Example.COM ' })
      expect(trimmed.success).toBe(true)
      if (trimmed.success) expect(trimmed.data.email).toBe('staff@example.com')

      expect(promoteUserSchema.safeParse({ email: 'not-email' }).success).toBe(false)
      expect(demoteUserSchema.safeParse({ userId: TARGET_ID }).success).toBe(true)
      expect(demoteUserSchema.safeParse({ userId: 'bad-id' }).success).toBe(false)
    })
  })

  describe('fetchStaffList', () => {
    it('returns empty list when caller is not an admin', async () => {
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
      setCallerRole('staff', 'staff-user-1')

      const res = await fetchStaffList()
      expect(res).toEqual([])
      expect(mockAdminFrom).not.toHaveBeenCalled()
      consoleSpy.mockRestore()
    })

    it('returns staff/admin members joined with auth email and skips orphaned profiles', async () => {
      mockAdminFrom.mockReturnValueOnce({
        select: () => ({
          in: vi.fn().mockResolvedValue({
            data: [
              { id: ADMIN_ID, role: 'admin', full_name: 'Owner', phone: '01711111111' },
              { id: TARGET_ID, role: 'staff', full_name: null, phone: null },
              { id: OTHER_ADMIN_ID, role: 'staff', full_name: 'Missing Auth', phone: null },
            ],
            error: null,
          }),
        }),
      })

      mockGetUserById
        .mockResolvedValueOnce({ data: { user: { id: ADMIN_ID, email: 'owner@example.com' } }, error: null })
        .mockResolvedValueOnce({ data: { user: { id: TARGET_ID, email: 'staff@example.com' } }, error: null })
        .mockResolvedValueOnce({ data: { user: null }, error: { message: 'Not found' } })

      const res = await fetchStaffList()
      expect(res).toEqual([
        {
          id: ADMIN_ID,
          email: 'owner@example.com',
          full_name: 'Owner',
          phone: '01711111111',
          role: 'admin',
        },
        {
          id: TARGET_ID,
          email: 'staff@example.com',
          full_name: 'Anonymous User',
          phone: null,
          role: 'staff',
        },
      ])
    })
  })

  describe('promoteUserAction', () => {
    it('rejects non-admin callers before inspecting inputs', async () => {
      const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
      setCallerRole('staff', 'staff-user-1')

      const fd = new FormData()
      fd.set('email', 'customer@example.com')

      const res = await promoteUserAction({ error: null }, fd)
      expect(res.error).toBe('Unauthorized: Only administrators can manage staff accounts.')
      expect(mockListUsers).not.toHaveBeenCalled()
      consoleSpy.mockRestore()
    })

    it('returns field error for invalid email', async () => {
      const fd = new FormData()
      fd.set('email', 'not-an-email')

      const res = await promoteUserAction({ error: null }, fd)
      expect(res.error).toBe('Please fix the errors below.')
      expect(res.fieldErrors?.email).toBeDefined()
    })

    it('returns anti-enumeration success shape when target email does not exist', async () => {
      mockListUsers.mockResolvedValueOnce({
        data: { users: [{ id: 'other', email: 'other@example.com' }] },
        error: null,
      })

      const fd = new FormData()
      fd.set('email', 'unknown@example.com')

      const res = await promoteUserAction({ error: null }, fd)
      expect(res).toEqual({ error: null, success: true })
      expect(mockAdminFrom).not.toHaveBeenCalled()
      expect(mockRevalidatePath).toHaveBeenCalledWith('/admin/staff')
    })

    it('rejects promotion when user already holds staff or admin role', async () => {
      mockListUsers.mockResolvedValueOnce({
        data: { users: [{ id: TARGET_ID, email: 'staff@example.com' }] },
        error: null,
      })
      mockAdminFrom.mockReturnValueOnce({
        select: () => ({
          eq: () => ({
            maybeSingle: vi.fn().mockResolvedValue({ data: { role: 'staff' } }),
          }),
        }),
      })

      const fd = new FormData()
      fd.set('email', 'staff@example.com')

      const res = await promoteUserAction({ error: null }, fd)
      expect(res.error).toBe('This user already has a staff or admin role.')
    })

    it('promotes customer to staff, logs audit entry, and revalidates /admin/staff', async () => {
      mockListUsers.mockResolvedValueOnce({
        data: { users: [{ id: TARGET_ID, email: 'customer@example.com' }] },
        error: null,
      })

      const mockUpdateEq = vi.fn().mockResolvedValue({ error: null })
      const mockAuditInsert = vi.fn().mockResolvedValue({ error: null })

      mockAdminFrom
        .mockReturnValueOnce({
          select: () => ({
            eq: () => ({
              maybeSingle: vi.fn().mockResolvedValue({ data: { role: 'customer' } }),
            }),
          }),
        })
        .mockReturnValueOnce({
          update: vi.fn().mockReturnValue({ eq: mockUpdateEq }),
        })
        .mockReturnValueOnce({
          insert: mockAuditInsert,
        })

      const fd = new FormData()
      fd.set('email', 'Customer@Example.com')

      const res = await promoteUserAction({ error: null }, fd)
      expect(res).toEqual({ error: null, success: true })
      expect(mockUpdateEq).toHaveBeenCalledWith('id', TARGET_ID)
      expect(mockAuditInsert).toHaveBeenCalledWith({
        performed_by: ADMIN_ID,
        action: 'promote',
        target_user_id: TARGET_ID,
        target_email: 'customer@example.com',
        old_role: 'customer',
        new_role: 'staff',
      })
      expect(mockRevalidatePath).toHaveBeenCalledWith('/admin/staff')
    })
  })

  describe('demoteUserAction', () => {
    it('rejects self-demotion and other-admin demotion', async () => {
      const selfRes = await demoteUserAction(ADMIN_ID)
      expect(selfRes.error).toBe('Access Denied: You cannot demote your own administrator account.')

      mockAdminFrom.mockReturnValueOnce({
        select: () => ({
          eq: () => ({
            maybeSingle: vi.fn().mockResolvedValue({ data: { role: 'admin' }, error: null }),
          }),
        }),
      })
      const otherAdminRes = await demoteUserAction(OTHER_ADMIN_ID)
      expect(otherAdminRes.error).toBe(
        'Access Denied: Other administrator accounts cannot be demoted.'
      )
    })

    it('rejects invalid UUID and missing target profile', async () => {
      const badIdRes = await demoteUserAction('not-a-uuid')
      expect(badIdRes.error).toBe('Invalid user ID format.')

      mockAdminFrom.mockReturnValueOnce({
        select: () => ({
          eq: () => ({
            maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
          }),
        }),
      })
      const missingRes = await demoteUserAction(TARGET_ID)
      expect(missingRes.error).toBe('User profile not found.')
    })

    it('demotes staff to customer, records audit log, and revalidates /admin/staff', async () => {
      const mockUpdateEq = vi.fn().mockResolvedValue({ error: null })
      const mockAuditInsert = vi.fn().mockResolvedValue({ error: null })

      mockAdminFrom
        .mockReturnValueOnce({
          select: () => ({
            eq: () => ({
              maybeSingle: vi.fn().mockResolvedValue({ data: { role: 'staff' }, error: null }),
            }),
          }),
        })
        .mockReturnValueOnce({
          update: vi.fn().mockReturnValue({ eq: mockUpdateEq }),
        })
        .mockReturnValueOnce({
          insert: mockAuditInsert,
        })

      mockGetUserById.mockResolvedValueOnce({
        data: { user: { id: TARGET_ID, email: 'staff@example.com' } },
      })

      const res = await demoteUserAction(TARGET_ID)
      expect(res).toEqual({ error: null, success: true })
      expect(mockUpdateEq).toHaveBeenCalledWith('id', TARGET_ID)
      expect(mockAuditInsert).toHaveBeenCalledWith({
        performed_by: ADMIN_ID,
        action: 'demote',
        target_user_id: TARGET_ID,
        target_email: 'staff@example.com',
        old_role: 'staff',
        new_role: 'customer',
      })
      expect(mockRevalidatePath).toHaveBeenCalledWith('/admin/staff')
    })
  })
})
