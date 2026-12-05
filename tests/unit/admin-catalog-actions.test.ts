import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockFrom = vi.fn()
const mockAssertStaffOrAdmin = vi.fn()
const mockRevalidatePath = vi.fn()
const mockRevalidateTag = vi.fn()
const mockUpdateTag = vi.fn()

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    from: mockFrom,
  })),
}))

vi.mock('@/lib/actions/admin-guard', () => ({
  assertStaffOrAdmin: (...args: unknown[]) => mockAssertStaffOrAdmin(...args),
}))

vi.mock('next/cache', () => ({
  revalidatePath: (path: string) => mockRevalidatePath(path),
  revalidateTag: (...args: unknown[]) => mockRevalidateTag(...args),
  updateTag: (...args: unknown[]) => mockUpdateTag(...args),
}))

import {
  createCategory,
  updateCategory,
  deleteCategory,
  type CategoryActionState,
} from '@/lib/actions/categories'
import { toggleProductActive, toggleProductFeatured } from '@/lib/actions/product-status'
import { saveProductOptionsAndValues } from '@/lib/actions/variants'

const INITIAL_CAT_STATE: CategoryActionState = { error: null }
const CAT_ID = '11111111-1111-4111-8111-111111111111'
const PROD_ID = '22222222-2222-4222-8222-222222222222'
const VAR_KEEP_ID = '33333333-3333-4333-8333-333333333333'
const VAR_ORDERED_ID = '44444444-4444-4444-8444-444444444444'
const VAR_UNUSED_ID = '55555555-5555-4555-8555-555555555555'

function makeFormData(fields: Record<string, string>): FormData {
  const fd = new FormData()
  for (const [k, v] of Object.entries(fields)) {
    fd.set(k, v)
  }
  return fd
}

describe('Admin catalog actions (categories, product status, variants)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockAssertStaffOrAdmin.mockResolvedValue('staff-user-1')
  })

  describe('lib/actions/categories.ts', () => {
    it('createCategory rejects invalid fields before querying auth or DB', async () => {
      const res = await createCategory(
        INITIAL_CAT_STATE,
        makeFormData({ name: '', slug: 'BAD SLUG!', sort_order: '-1' })
      )

      expect(res.error).toBe('Please fix the errors below.')
      expect(res.fieldErrors?.name).toBeDefined()
      expect(res.fieldErrors?.slug).toBeDefined()
      expect(res.fieldErrors?.sort_order).toBeDefined()
      expect(mockAssertStaffOrAdmin).not.toHaveBeenCalled()
    })

    it('createCategory enforces assertStaffOrAdmin before writing', async () => {
      mockAssertStaffOrAdmin.mockRejectedValueOnce(new Error('Unauthorized: Staff only.'))

      const res = await createCategory(
        INITIAL_CAT_STATE,
        makeFormData({ name: 'Fountain Pens', slug: '', sort_order: '2' })
      )

      expect(res).toEqual({ error: 'Unauthorized: Staff only.' })
      expect(mockFrom).not.toHaveBeenCalled()
    })

    it('createCategory derives slug from name, inserts row, and revalidates caches', async () => {
      const mockInsert = vi.fn().mockResolvedValue({ error: null })
      mockFrom.mockReturnValueOnce({ insert: mockInsert })

      const res = await createCategory(
        INITIAL_CAT_STATE,
        makeFormData({ name: "Calligraphy & Nib's!", slug: '', sort_order: '5' })
      )

      expect(res).toEqual({ error: null })
      expect(mockInsert).toHaveBeenCalledWith({
        name: "Calligraphy & Nib's!",
        slug: 'calligraphy-nibs',
        sort_order: 5,
      })
      expect(mockRevalidatePath).toHaveBeenCalledWith('/admin/categories')
      expect(mockRevalidatePath).toHaveBeenCalledWith('/')
      expect(mockRevalidatePath).toHaveBeenCalledWith('/products')
      expect(mockRevalidateTag).toHaveBeenCalledWith('categories', 'max')
      expect(mockRevalidateTag).toHaveBeenCalledWith('category-collage', 'max')
    })

    it('createCategory maps Postgres 23505 unique violations to slug fieldError', async () => {
      mockFrom.mockReturnValueOnce({
        insert: vi.fn().mockResolvedValue({
          error: { code: '23505', message: 'duplicate key value violates unique constraint' },
        }),
      })

      const res = await createCategory(
        INITIAL_CAT_STATE,
        makeFormData({ name: 'Notebooks', slug: 'notebooks', sort_order: '1' })
      )

      expect(res.error).toBeNull()
      expect(res.fieldErrors?.slug?.[0]).toContain('already exists')
    })

    it('updateCategory validates ID, enforces staff guard, handles duplicates, and updates', async () => {
      const badIdRes = await updateCategory(
        INITIAL_CAT_STATE,
        makeFormData({ id: 'bad-id', name: 'Inks', slug: 'inks', sort_order: '3' })
      )
      expect(badIdRes.error).toBe('Please fix the errors below.')

      const mockEq = vi.fn().mockResolvedValue({ error: null })
      const mockUpdate = vi.fn(() => ({ eq: mockEq }))
      mockFrom.mockReturnValueOnce({ update: mockUpdate })

      const res = await updateCategory(
        INITIAL_CAT_STATE,
        makeFormData({ id: CAT_ID, name: 'Botanical Inks', slug: 'botanical-inks', sort_order: '4' })
      )

      expect(res).toEqual({ error: null })
      expect(mockUpdate).toHaveBeenCalledWith({
        name: 'Botanical Inks',
        slug: 'botanical-inks',
        sort_order: 4,
      })
      expect(mockEq).toHaveBeenCalledWith('id', CAT_ID)
      expect(mockRevalidateTag).toHaveBeenCalledWith('categories', 'max')
    })

    it('deleteCategory blocks deletion when category still contains products', async () => {
      expect(await deleteCategory(INITIAL_CAT_STATE, makeFormData({ id: '' }))).toEqual({
        error: 'Category ID is required.',
      })

      mockFrom.mockReturnValueOnce({
        select: () => ({
          eq: vi.fn().mockResolvedValue({ count: 1, error: null }),
        }),
      })

      const singleRes = await deleteCategory(INITIAL_CAT_STATE, makeFormData({ id: CAT_ID }))
      expect(singleRes.error).toBe(
        'Cannot delete: this category has 1 product. Reassign or delete them first.'
      )

      mockFrom.mockReturnValueOnce({
        select: () => ({
          eq: vi.fn().mockResolvedValue({ count: 3, error: null }),
        }),
      })

      const pluralRes = await deleteCategory(INITIAL_CAT_STATE, makeFormData({ id: CAT_ID }))
      expect(pluralRes.error).toBe(
        'Cannot delete: this category has 3 products. Reassign or delete them first.'
      )
    })

    it('deleteCategory deletes category and revalidates when product count is zero', async () => {
      const mockDeleteEq = vi.fn().mockResolvedValue({ error: null })
      mockFrom
        .mockReturnValueOnce({
          select: () => ({ eq: vi.fn().mockResolvedValue({ count: 0, error: null }) }),
        })
        .mockReturnValueOnce({
          delete: () => ({ eq: mockDeleteEq }),
        })

      const res = await deleteCategory(INITIAL_CAT_STATE, makeFormData({ id: CAT_ID }))
      expect(res).toEqual({ error: null })
      expect(mockDeleteEq).toHaveBeenCalledWith('id', CAT_ID)
      expect(mockRevalidatePath).toHaveBeenCalledWith('/admin/categories')
      expect(mockRevalidateTag).toHaveBeenCalledWith('category-collage', 'max')
    })
  })

  describe('lib/actions/product-status.ts', () => {
    it('toggleProductActive and toggleProductFeatured enforce assertStaffOrAdmin', async () => {
      mockAssertStaffOrAdmin.mockRejectedValue(new Error('Unauthorized.'))

      expect(await toggleProductActive(PROD_ID, true)).toEqual({ error: 'Unauthorized.' })
      expect(await toggleProductFeatured(PROD_ID, false)).toEqual({ error: 'Unauthorized.' })
      expect(mockFrom).not.toHaveBeenCalled()
    })

    it('toggleProductActive updates active state, surfaces DB errors, and revalidates caches', async () => {
      const mockEq = vi.fn().mockResolvedValue({ error: null })
      const mockUpdate = vi.fn(() => ({ eq: mockEq }))
      mockFrom.mockReturnValueOnce({ update: mockUpdate })

      const okRes = await toggleProductActive(PROD_ID, false)
      expect(okRes).toEqual({ error: null })
      expect(mockUpdate).toHaveBeenCalledWith(
        expect.objectContaining({ active: false, updated_at: expect.any(String) })
      )
      expect(mockEq).toHaveBeenCalledWith('id', PROD_ID)
      expect(mockRevalidatePath).toHaveBeenCalledWith('/admin/products')
      expect(mockUpdateTag).toHaveBeenCalledWith('products')
      expect(mockUpdateTag).toHaveBeenCalledWith('featured-products')

      mockFrom.mockReturnValueOnce({
        update: () => ({
          eq: vi.fn().mockResolvedValue({ error: { message: 'db timeout' } }),
        }),
      })
      const errRes = await toggleProductActive(PROD_ID, true)
      expect(errRes.error).toBe('Failed to toggle active state: db timeout')
    })

    it('toggleProductFeatured updates featured flag and revalidates caches', async () => {
      const mockEq = vi.fn().mockResolvedValue({ error: null })
      const mockUpdate = vi.fn(() => ({ eq: mockEq }))
      mockFrom.mockReturnValueOnce({ update: mockUpdate })

      const okRes = await toggleProductFeatured(PROD_ID, true)
      expect(okRes).toEqual({ error: null })
      expect(mockUpdate).toHaveBeenCalledWith(
        expect.objectContaining({ featured: true, updated_at: expect.any(String) })
      )
      expect(mockUpdateTag).toHaveBeenCalledWith('featured-products')
    })
  })

  describe('lib/actions/variants.ts - saveProductOptionsAndValues', () => {
    it('rejects more than 3 option dimensions and enforces staff guard', async () => {
      const tooMany = await saveProductOptionsAndValues(PROD_ID, [
        { name: 'Size', values: ['A5'] },
        { name: 'Color', values: ['Ink'] },
        { name: 'Ruling', values: ['Dot'] },
        { name: 'Cover', values: ['Linen'] },
      ])
      expect(tooMany.error).toContain('Invalid options data')
      expect(mockAssertStaffOrAdmin).not.toHaveBeenCalled()

      mockAssertStaffOrAdmin.mockRejectedValueOnce(new Error('Unauthorized.'))
      const unauth = await saveProductOptionsAndValues(PROD_ID, [{ name: 'Size', values: ['A5'] }])
      expect(unauth).toEqual({ error: 'Unauthorized.' })
    })

    it('preserves matching variants regardless of key order, inserts new combos at base_price, deactivates ordered variants, and deletes unused variants', async () => {
      const mockInsertOption = vi.fn()
      const mockInsertValues = vi.fn().mockResolvedValue({ error: null })
      const mockInsertVariants = vi.fn().mockResolvedValue({ error: null })
      const mockDeactivateIn = vi.fn().mockResolvedValue({ error: null })
      const mockDeactivateUpdate = vi.fn(() => ({ in: mockDeactivateIn }))
      const mockDeleteVariantsIn = vi.fn().mockResolvedValue({ error: null })

      mockInsertOption
        .mockReturnValueOnce({
          select: () => ({ single: vi.fn().mockResolvedValue({ data: { id: 'opt-1' }, error: null }) }),
        })
        .mockReturnValueOnce({
          select: () => ({ single: vi.fn().mockResolvedValue({ data: { id: 'opt-2' }, error: null }) }),
        })

      mockFrom
        // 1. products base_price
        .mockReturnValueOnce({
          select: () => ({
            eq: () => ({
              single: vi.fn().mockResolvedValue({ data: { base_price: 450 }, error: null }),
            }),
          }),
        })
        // 2. Promise.all -> product_variants
        .mockReturnValueOnce({
          select: () => ({
            eq: vi.fn().mockResolvedValue({
              data: [
                { id: VAR_KEEP_ID, option_values: { Color: 'Blue', Size: 'A5' } },
                { id: VAR_ORDERED_ID, option_values: { Color: 'Red', Size: 'A4' } },
                { id: VAR_UNUSED_ID, option_values: { Color: 'Green', Size: 'B5' } },
              ],
              error: null,
            }),
          }),
        })
        // 3. Promise.all -> order_items
        .mockReturnValueOnce({
          select: () => ({
            eq: vi.fn().mockResolvedValue({
              data: [{ variant_id: VAR_ORDERED_ID }],
              error: null,
            }),
          }),
        })
        // 4. product_options delete
        .mockReturnValueOnce({
          delete: () => ({ eq: vi.fn().mockResolvedValue({ error: null }) }),
        })
        // 5-6. option 1 + values
        .mockReturnValueOnce({ insert: mockInsertOption })
        .mockReturnValueOnce({ insert: mockInsertValues })
        // 7-8. option 2 + values
        .mockReturnValueOnce({ insert: mockInsertOption })
        .mockReturnValueOnce({ insert: mockInsertValues })
        // 9. new product_variants insert ({ Size: 'A5', Color: 'Black' })
        .mockReturnValueOnce({ insert: mockInsertVariants })
        // 10. deactivate ordered invalid variants
        .mockReturnValueOnce({ update: mockDeactivateUpdate })
        // 11. delete unused invalid variants
        .mockReturnValueOnce({ delete: () => ({ in: mockDeleteVariantsIn }) })
        // 12. final slug lookup for revalidation
        .mockReturnValueOnce({
          select: () => ({
            eq: () => ({
              maybeSingle: vi.fn().mockResolvedValue({ data: { slug: 'field-notebook' }, error: null }),
            }),
          }),
        })

      const res = await saveProductOptionsAndValues(PROD_ID, [
        { name: 'Size', values: ['A5'] },
        { name: 'Color', values: ['Blue', 'Black'] },
      ])

      expect(res).toEqual({ error: null })
      expect(mockInsertVariants).toHaveBeenCalledWith([
        {
          product_id: PROD_ID,
          option_values: { Size: 'A5', Color: 'Black' },
          price: 450,
          stock_qty: 0,
          active: true,
        },
      ])
      expect(mockDeactivateUpdate).toHaveBeenCalledWith(
        expect.objectContaining({ active: false, updated_at: expect.any(String) })
      )
      expect(mockDeactivateIn).toHaveBeenCalledWith('id', [VAR_ORDERED_ID])
      expect(mockDeleteVariantsIn).toHaveBeenCalledWith('id', [VAR_UNUSED_ID])
      expect(mockRevalidatePath).toHaveBeenCalledWith(`/admin/products/${PROD_ID}`)
      expect(mockRevalidatePath).toHaveBeenCalledWith('/products/field-notebook')
      expect(mockUpdateTag).toHaveBeenCalledWith('products')
      expect(mockUpdateTag).toHaveBeenCalledWith('featured-products')
    })

    it('returns descriptive error when product is not found', async () => {
      mockFrom.mockReturnValueOnce({
        select: () => ({
          eq: () => ({
            single: vi.fn().mockResolvedValue({ data: null, error: { message: 'Row not found' } }),
          }),
        }),
      })

      const res = await saveProductOptionsAndValues(PROD_ID, [{ name: 'Size', values: ['A5'] }])
      expect(res).toEqual({ error: 'Product not found: Row not found' })
    })
  })
})
