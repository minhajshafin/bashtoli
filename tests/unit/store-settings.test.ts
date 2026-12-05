import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockCreatePublicClient = vi.fn()
const mockCreateClient = vi.fn()
const mockAssertStaffOrAdmin = vi.fn()
const mockUpdateTag = vi.fn()
const mockRevalidatePath = vi.fn()

vi.mock('next/cache', () => ({
  unstable_cache: <T extends (...args: never[]) => Promise<unknown>>(fn: T): T => fn,
  updateTag: (...args: unknown[]) => mockUpdateTag(...args),
  revalidatePath: (...args: unknown[]) => mockRevalidatePath(...args),
}))

vi.mock('@/lib/supabase/server', () => ({
  createPublicClient: () => mockCreatePublicClient(),
  createClient: () => mockCreateClient(),
}))

vi.mock('@/lib/actions/admin-guard', () => ({
  assertStaffOrAdmin: (...args: unknown[]) => mockAssertStaffOrAdmin(...args),
}))

import { lowStockThresholdSchema } from '@/lib/validations/store-settings'
import {
  isMissingStoreSettingsError,
  getLowStockThreshold,
} from '@/lib/queries/store-settings'
import { updateLowStockThresholdAction } from '@/lib/actions/store-settings'
import { DEFAULT_LOW_STOCK_THRESHOLD } from '@/lib/constants/low-stock'

function buildPublicClientMock(result: { data: { low_stock_threshold: number } | null; error: { code?: string; message: string } | null }) {
  const maybeSingle = vi.fn().mockResolvedValue(result)
  const eq = vi.fn().mockReturnValue({ maybeSingle })
  const select = vi.fn().mockReturnValue({ eq })
  const from = vi.fn().mockReturnValue({ select })
  return { client: { from }, from, select, eq, maybeSingle }
}

function buildAdminClientMock(upsertResult: { error: { code?: string; message: string } | null }) {
  const upsert = vi.fn().mockResolvedValue(upsertResult)
  const from = vi.fn().mockReturnValue({ upsert })
  return { client: { from }, from, upsert }
}

describe('store-settings threshold', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockAssertStaffOrAdmin.mockResolvedValue({ user: { id: 'admin-1' }, role: 'admin' })
  })

  describe('lowStockThresholdSchema', () => {
    it('accepts integer values between 0 and 100 inclusive', () => {
      expect(lowStockThresholdSchema.parse(0)).toBe(0)
      expect(lowStockThresholdSchema.parse('5')).toBe(5)
      expect(lowStockThresholdSchema.parse(' 12 ')).toBe(12)
      expect(lowStockThresholdSchema.parse(100)).toBe(100)
    })

    it('rejects empty strings, decimals, out-of-range numbers, and non-numeric inputs', () => {
      expect(lowStockThresholdSchema.safeParse('').success).toBe(false)
      expect(lowStockThresholdSchema.safeParse('   ').success).toBe(false)
      expect(lowStockThresholdSchema.safeParse(-1).success).toBe(false)
      expect(lowStockThresholdSchema.safeParse(101).success).toBe(false)
      expect(lowStockThresholdSchema.safeParse(4.5).success).toBe(false)
      expect(lowStockThresholdSchema.safeParse('abc').success).toBe(false)
    })
  })

  describe('isMissingStoreSettingsError', () => {
    it('detects PostgREST schema-cache and missing-relation errors', () => {
      expect(isMissingStoreSettingsError({ code: 'PGRST205', message: 'not found' })).toBe(true)
      expect(isMissingStoreSettingsError({ code: '42P01', message: 'relation missing' })).toBe(true)
      expect(
        isMissingStoreSettingsError({
          message: "Could not find the table 'public.store_settings' in the schema cache",
        }),
      ).toBe(true)
      expect(
        isMissingStoreSettingsError({
          message: 'relation "public.store_settings" does not exist',
        }),
      ).toBe(true)
    })

    it('returns false for nullish or unrelated errors', () => {
      expect(isMissingStoreSettingsError(null)).toBe(false)
      expect(isMissingStoreSettingsError(undefined)).toBe(false)
      expect(isMissingStoreSettingsError({ code: '42501', message: 'permission denied' })).toBe(false)
    })
  })

  describe('getLowStockThreshold', () => {
    it('returns the persisted threshold from store_settings when present', async () => {
      const mock = buildPublicClientMock({ data: { low_stock_threshold: 8 }, error: null })
      mockCreatePublicClient.mockReturnValue(mock.client)

      const threshold = await getLowStockThreshold()

      expect(threshold).toBe(8)
      expect(mock.from).toHaveBeenCalledWith('store_settings')
      expect(mock.select).toHaveBeenCalledWith('low_stock_threshold')
      expect(mock.eq).toHaveBeenCalledWith('id', 1)
    })

    it('falls back to default threshold (5) when row is absent or migration 009 is not yet applied', async () => {
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

      mockCreatePublicClient.mockReturnValue(
        buildPublicClientMock({ data: null, error: null }).client,
      )
      expect(await getLowStockThreshold()).toBe(DEFAULT_LOW_STOCK_THRESHOLD)

      mockCreatePublicClient.mockReturnValue(
        buildPublicClientMock({
          data: null,
          error: { code: 'PGRST205', message: "Could not find 'public.store_settings' in the schema cache" },
        }).client,
      )
      expect(await getLowStockThreshold()).toBe(DEFAULT_LOW_STOCK_THRESHOLD)
      expect(consoleErrorSpy).not.toHaveBeenCalled()

      consoleErrorSpy.mockRestore()
    })

    it('logs and falls back to 5 on unexpected database errors', async () => {
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
      mockCreatePublicClient.mockReturnValue(
        buildPublicClientMock({
          data: null,
          error: { code: '500', message: 'unexpected outage' },
        }).client,
      )

      expect(await getLowStockThreshold()).toBe(DEFAULT_LOW_STOCK_THRESHOLD)
      expect(consoleErrorSpy).toHaveBeenCalledTimes(1)

      consoleErrorSpy.mockRestore()
    })
  })

  describe('updateLowStockThresholdAction', () => {
    it('rejects non-staff users via assertStaffOrAdmin', async () => {
      mockCreateClient.mockResolvedValue({ from: vi.fn() })
      mockAssertStaffOrAdmin.mockRejectedValue(new Error('Unauthorized: Staff or Admin access required.'))

      const res = await updateLowStockThresholdAction(10)

      expect(res).toEqual({
        success: false,
        error: 'Unauthorized: Staff or Admin access required.',
      })
      expect(mockUpdateTag).not.toHaveBeenCalled()
    })

    it('validates input cleanly without writing invalid values', async () => {
      const mock = buildAdminClientMock({ error: null })
      mockCreateClient.mockResolvedValue(mock.client)

      expect(await updateLowStockThresholdAction('')).toEqual({
        success: false,
        error: 'Threshold must be a valid number.',
      })
      expect(await updateLowStockThresholdAction(-2)).toEqual({
        success: false,
        error: 'Threshold must be at least 0.',
      })
      expect(await updateLowStockThresholdAction(150)).toEqual({
        success: false,
        error: 'Threshold cannot exceed 100.',
      })
      expect(mock.from).not.toHaveBeenCalled()
      expect(mockUpdateTag).not.toHaveBeenCalled()
    })

    it('upserts singleton row id=1, expires store-settings tag, and revalidates admin & storefront routes', async () => {
      const mock = buildAdminClientMock({ error: null })
      mockCreateClient.mockResolvedValue(mock.client)

      const res = await updateLowStockThresholdAction('9')

      expect(res).toEqual({ success: true, threshold: 9, error: null })
      expect(mock.from).toHaveBeenCalledWith('store_settings')
      expect(mock.upsert).toHaveBeenCalledWith(
        {
          id: 1,
          low_stock_threshold: 9,
          updated_at: expect.any(String),
        },
        { onConflict: 'id' },
      )
      expect(mockUpdateTag).toHaveBeenCalledWith('store-settings')
      expect(mockRevalidatePath).toHaveBeenCalledWith('/admin')
      expect(mockRevalidatePath).toHaveBeenCalledWith('/')
      expect(mockRevalidatePath).toHaveBeenCalledWith('/products')
      expect(mockRevalidatePath).toHaveBeenCalledWith('/products/[slug]', 'page')
      expect(mockRevalidatePath).toHaveBeenCalledWith('/account/wishlist')
    })

    it('returns an actionable setup message when migration 009 is not applied', async () => {
      const mock = buildAdminClientMock({
        error: { code: 'PGRST205', message: "Could not find table 'public.store_settings' in the schema cache" },
      })
      mockCreateClient.mockResolvedValue(mock.client)

      const res = await updateLowStockThresholdAction(12)

      expect(res).toEqual({
        success: false,
        error:
          'Database setup required: run supabase/migrations/009_store_settings.sql before updating the threshold.',
      })
      expect(mockUpdateTag).not.toHaveBeenCalled()
    })
  })
})
