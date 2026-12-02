import { describe, it, expect, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { assertStaffOrAdmin, assertAdmin } from '@/lib/actions/admin-guard'

function createMockSupabase(userId: string | null, role: string | null) {
  return {
    auth: {
      getUser: vi.fn().mockResolvedValue({
        data: { user: userId ? { id: userId } : null },
        error: null,
      }),
    },
    from: vi.fn().mockReturnValue({
      select: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          maybeSingle: vi.fn().mockResolvedValue({
            data: role ? { role } : null,
            error: null,
          }),
        }),
      }),
    }),
  } as unknown as SupabaseClient<Database>
}

describe('lib/actions/admin-guard.ts', () => {
  describe('assertStaffOrAdmin', () => {
    it('throws unauthenticated error when user is missing', async () => {
      const client = createMockSupabase(null, null)
      await expect(assertStaffOrAdmin(client)).rejects.toThrow(
        'Unauthenticated: You must be logged in.'
      )
    })

    it('throws unauthorized error when profile is missing or role is customer', async () => {
      await expect(assertStaffOrAdmin(createMockSupabase('u-1', null))).rejects.toThrow(
        'Unauthorized: Staff or admin access required.'
      )
      await expect(assertStaffOrAdmin(createMockSupabase('u-1', 'customer'))).rejects.toThrow(
        'Unauthorized: Staff or admin access required.'
      )
    })

    it('returns user ID for staff and admin roles', async () => {
      await expect(assertStaffOrAdmin(createMockSupabase('staff-1', 'staff'))).resolves.toBe(
        'staff-1'
      )
      await expect(assertStaffOrAdmin(createMockSupabase('admin-1', 'admin'))).resolves.toBe(
        'admin-1'
      )
    })
  })

  describe('assertAdmin', () => {
    it('throws unauthenticated error when user is missing', async () => {
      const client = createMockSupabase(null, null)
      await expect(assertAdmin(client)).rejects.toThrow(
        'Unauthenticated: You must be logged in.'
      )
    })

    it('throws default or custom error for customer and staff roles', async () => {
      await expect(assertAdmin(createMockSupabase('u-1', 'customer'))).rejects.toThrow(
        'Unauthorized: Admin access required.'
      )
      await expect(
        assertAdmin(createMockSupabase('staff-1', 'staff'), 'Only admins allowed.')
      ).rejects.toThrow('Only admins allowed.')
    })

    it('returns user ID for admin role', async () => {
      await expect(assertAdmin(createMockSupabase('admin-99', 'admin'))).resolves.toBe(
        'admin-99'
      )
    })
  })
})
