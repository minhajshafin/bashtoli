import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockGetUser = vi.fn()
const mockFrom = vi.fn()
const mockStorageFrom = vi.fn()
const mockRevalidatePath = vi.fn()
const mockRevalidateTag = vi.fn()
const mockUpdateTag = vi.fn()
const mockRedirect = vi.fn((url: string) => {
  throw new Error(`NEXT_REDIRECT:${url}`)
})

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(() =>
    Promise.resolve({
      auth: { getUser: mockGetUser },
      from: mockFrom,
      storage: { from: mockStorageFrom },
    })
  ),
}))

vi.mock('next/cache', () => ({
  revalidatePath: (...args: unknown[]) => mockRevalidatePath(...args),
  revalidateTag: (...args: unknown[]) => mockRevalidateTag(...args),
  updateTag: (...args: unknown[]) => mockUpdateTag(...args),
}))

vi.mock('next/navigation', () => ({
  redirect: (url: string) => mockRedirect(url),
}))

import { createProduct, updateProduct } from '@/lib/actions/products'
import {
  bulkDeleteProducts,
  bulkUpdateProductCategories,
  bulkUpdateProductFeatured,
  bulkUpdateProductPrices,
  bulkUpdateProductStatus,
} from '@/lib/actions/product-bulk'
import { deleteCategory } from '@/lib/actions/categories'

const PROD_1 = '11111111-1111-4111-8111-111111111111'
const PROD_2 = '22222222-2222-4222-8222-222222222222'
const CAT_1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const CAT_2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

function mockStaffAuth() {
  mockGetUser.mockResolvedValueOnce({ data: { user: { id: 'staff-1' } } })
  mockFrom.mockReturnValueOnce({
    select: () => ({
      eq: () => ({
        maybeSingle: vi.fn().mockResolvedValue({ data: { role: 'admin' } }),
      }),
    }),
  })
}

describe('Multi-category & Bulk Catalog Actions', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  describe('createProduct & updateProduct multi-category persistence', () => {
    it('assigns primary category_id and all product_categories rows on createProduct', async () => {
      mockStaffAuth()

      const mockProductInsert = vi.fn(() => ({
        select: () => ({
          single: vi.fn().mockResolvedValue({
            data: { id: PROD_1, slug: 'multi-cat-notebook' },
            error: null,
          }),
        }),
      }))
      const mockCatInsert = vi.fn().mockResolvedValue({ error: null })
      const mockVariantInsert = vi.fn().mockResolvedValue({ error: null })

      mockFrom
        .mockReturnValueOnce({ insert: mockProductInsert })
        .mockReturnValueOnce({ insert: mockCatInsert })
        .mockReturnValueOnce({ insert: mockVariantInsert })

      const fd = new FormData()
      fd.set('name', 'Multi Cat Notebook')
      fd.set('slug', 'multi-cat-notebook')
      fd.set('description', 'Hand-stitched multi-category journal')
      fd.set('category_ids_present', '1')
      fd.append('category_ids', CAT_1)
      fd.append('category_ids', CAT_2)
      fd.set('base_price', '350')
      fd.set('initial_stock_qty', '15')

      await expect(createProduct({ error: null }, fd)).rejects.toThrow(
        `NEXT_REDIRECT:/admin/products/${PROD_1}`
      )

      expect(mockProductInsert).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'Multi Cat Notebook',
          category_id: CAT_1,
        })
      )
      expect(mockCatInsert).toHaveBeenCalledWith([
        { product_id: PROD_1, category_id: CAT_1 },
        { product_id: PROD_1, category_id: CAT_2 },
      ])
    })

    it('clears all categories when category_ids_present is 1 and no categories are checked on updateProduct', async () => {
      mockStaffAuth()

      const mockUpdateEq = vi.fn().mockResolvedValue({ error: null })
      const mockUpdate = vi.fn(() => ({ eq: mockUpdateEq }))
      const mockDeleteEq = vi.fn().mockResolvedValue({ error: null })
      const mockDelete = vi.fn(() => ({ eq: mockDeleteEq }))

      mockFrom
        // 1. fetch current product
        .mockReturnValueOnce({
          select: () => ({
            eq: () => ({
              maybeSingle: vi.fn().mockResolvedValue({
                data: { slug: 'old-slug', base_price: 200 },
                error: null,
              }),
            }),
          }),
        })
        // 2. update product (category_id -> null)
        .mockReturnValueOnce({ update: mockUpdate })
        // 3. delete product_categories
        .mockReturnValueOnce({ delete: mockDelete })
        // 4. product_variants price sync lookup + update
        .mockReturnValueOnce({
          select: () => ({
            eq: vi.fn().mockResolvedValue({ data: [{ id: 'v-1', price: 200 }], error: null }),
          }),
        })
        .mockReturnValueOnce({
          update: () => ({
            eq: vi.fn().mockResolvedValue({ error: null }),
          }),
        })

      const fd = new FormData()
      fd.set('id', PROD_1)
      fd.set('name', 'Uncategorized Item')
      fd.set('slug', 'old-slug')
      fd.set('description', 'Updated desc')
      fd.set('category_ids_present', '1')
      fd.set('base_price', '200')

      const res = await updateProduct({ error: null }, fd)
      expect(res).toEqual({ error: null })
      expect(mockUpdate).toHaveBeenCalledWith(
        expect.objectContaining({ category_id: null })
      )
      expect(mockDelete).toHaveBeenCalled()
      expect(mockDeleteEq).toHaveBeenCalledWith('product_id', PROD_1)
    })
  })

  describe('bulkUpdateProductStatus', () => {
    it('rejects customer users cleanly', async () => {
      mockGetUser.mockResolvedValueOnce({ data: { user: { id: 'cust-1' } } })
      mockFrom.mockReturnValueOnce({
        select: () => ({
          eq: () => ({
            maybeSingle: vi.fn().mockResolvedValue({ data: { role: 'customer' } }),
          }),
        }),
      })

      const res = await bulkUpdateProductStatus({
        active: false,
        selection: { scope: 'ids', productIds: [PROD_1] },
      })
      expect(res.error).toBe('Unauthorized: Staff or admin access required.')
    })

    it('updates status across matching filtered products while excluding excludedIds', async () => {
      mockStaffAuth()

      const mockOrder = vi.fn().mockReturnValue({
        range: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            ilike: vi.fn().mockResolvedValue({
              data: [
                { id: PROD_1, name: 'Notebook 1', slug: 'nb-1', active: true },
                { id: PROD_2, name: 'Notebook 2', slug: 'nb-2', active: true },
              ],
              error: null,
            }),
          }),
        }),
      })

      const mockUpdateIn = vi.fn().mockResolvedValue({ error: null })
      const mockUpdate = vi.fn(() => ({ in: mockUpdateIn }))

      mockFrom
        .mockReturnValueOnce({
          select: () => ({ order: mockOrder }),
        })
        .mockReturnValueOnce({
          update: mockUpdate,
        })

      const res = await bulkUpdateProductStatus({
        active: false,
        selection: {
          scope: 'filter',
          status: 'active',
          search: 'Notebook',
          excludedIds: [PROD_2],
        },
      })

      expect(res).toEqual({ error: null, updatedCount: 1 })
      expect(mockUpdate).toHaveBeenCalledWith(
        expect.objectContaining({ active: false })
      )
      expect(mockUpdateIn).toHaveBeenCalledWith('id', [PROD_1])
    })
  })

  describe('bulkDeleteProducts', () => {
    it('aborts the entire batch with requiresDraftFirst if any selected product is active', async () => {
      mockStaffAuth()

      mockFrom.mockReturnValueOnce({
        select: () => ({
          in: vi.fn().mockResolvedValue({
            data: [
              { id: PROD_1, name: 'Active Pen', slug: 'active-pen', active: true },
              { id: PROD_2, name: 'Draft Eraser', slug: 'draft-eraser', active: false },
            ],
            error: null,
          }),
        }),
      })

      const res = await bulkDeleteProducts({
        selection: { scope: 'ids', productIds: [PROD_1, PROD_2] },
      })

      expect(res.requiresDraftFirst).toBe(true)
      expect(res.activeProductIds).toEqual([PROD_1])
      expect(res.activeCount).toBe(1)
      expect(mockFrom).toHaveBeenCalledTimes(2) // profiles + products resolve only, no delete
    })

    it('preserves ordered drafts and permanently deletes unordered drafts', async () => {
      mockStaffAuth()

      const mockVariantsIn = vi.fn().mockResolvedValue({ error: null })
      const mockProductsIn = vi.fn().mockResolvedValue({ error: null })
      const mockRemove = vi.fn().mockResolvedValue({ error: null })
      mockStorageFrom.mockReturnValue({ remove: mockRemove })

      mockFrom
        // 1. resolve targets (both Draft)
        .mockReturnValueOnce({
          select: () => ({
            in: vi.fn().mockResolvedValue({
              data: [
                { id: PROD_1, name: 'Ordered Draft', slug: 'ord-draft', active: false },
                { id: PROD_2, name: 'Unused Draft', slug: 'unused-draft', active: false },
              ],
              error: null,
            }),
          }),
        })
        // 2. order_items check -> PROD_1 has orders
        .mockReturnValueOnce({
          select: () => ({
            in: vi.fn().mockResolvedValue({
              data: [{ product_id: PROD_1 }],
              error: null,
            }),
          }),
        })
        // 3. product_images for deletable PROD_2
        .mockReturnValueOnce({
          select: () => ({
            in: vi.fn().mockResolvedValue({
              data: [
                {
                  url: 'https://proj.supabase.co/storage/v1/object/public/product-images/p2/main.jpg',
                },
              ],
              error: null,
            }),
          }),
        })
        // 4. product_variants delete for PROD_2
        .mockReturnValueOnce({
          delete: () => ({ in: mockVariantsIn }),
        })
        // 5. products delete for PROD_2
        .mockReturnValueOnce({
          delete: () => ({ in: mockProductsIn }),
        })

      const res = await bulkDeleteProducts({
        selection: { scope: 'ids', productIds: [PROD_1, PROD_2] },
      })

      expect(res).toEqual({
        error: null,
        deletedCount: 1,
        skippedOrderedCount: 1,
        skippedOrderedNames: ['Ordered Draft'],
      })
      expect(mockRemove).toHaveBeenCalledWith(['p2/main.jpg'])
      expect(mockVariantsIn).toHaveBeenCalledWith('product_id', [PROD_2])
      expect(mockProductsIn).toHaveBeenCalledWith('id', [PROD_2])
    })
  })

  describe('bulkUpdateProductCategories', () => {
    it('rejects customer users cleanly', async () => {
      mockGetUser.mockResolvedValueOnce({ data: { user: { id: 'cust-1' } } })
      mockFrom.mockReturnValueOnce({
        select: () => ({
          eq: () => ({
            maybeSingle: vi.fn().mockResolvedValue({ data: { role: 'customer' } }),
          }),
        }),
      })

      const res = await bulkUpdateProductCategories({
        mode: 'add',
        categoryIds: [CAT_1],
        selection: { scope: 'ids', productIds: [PROD_1] },
      })
      expect(res.error).toBe('Unauthorized: Staff or admin access required.')
    })

    it('rejects empty categoryIds in add and remove modes', async () => {
      const addRes = await bulkUpdateProductCategories({
        mode: 'add',
        categoryIds: [],
        selection: { scope: 'ids', productIds: [PROD_1] },
      })
      expect(addRes.error).toBe('Select at least one category.')

      const removeRes = await bulkUpdateProductCategories({
        mode: 'remove',
        categoryIds: [],
        selection: { scope: 'ids', productIds: [PROD_1] },
      })
      expect(removeRes.error).toBe('Select at least one category.')
    })

    it('adds categories and backfills primary category_id only when missing', async () => {
      mockStaffAuth()

      const mockUpsert = vi.fn().mockResolvedValue({ error: null })
      const mockPrimaryUpdateIn = vi.fn().mockResolvedValue({ error: null })
      const mockPrimaryUpdate = vi.fn(() => ({ in: mockPrimaryUpdateIn }))

      mockFrom
        // 1. verify categories exist
        .mockReturnValueOnce({
          select: () => ({
            in: vi.fn().mockResolvedValue({
              data: [{ id: CAT_2 }],
              error: null,
            }),
          }),
        })
        // 2. resolve targets (PROD_1 already has CAT_1, PROD_2 has null)
        .mockReturnValueOnce({
          select: () => ({
            in: vi.fn().mockResolvedValue({
              data: [
                { id: PROD_1, name: 'P1', slug: 'p1', active: true, category_id: CAT_1 },
                { id: PROD_2, name: 'P2', slug: 'p2', active: true, category_id: null },
              ],
              error: null,
            }),
          }),
        })
        // 3. upsert product_categories
        .mockReturnValueOnce({ upsert: mockUpsert })
        // 4. backfill primary category_id on PROD_2 only
        .mockReturnValueOnce({ update: mockPrimaryUpdate })

      const res = await bulkUpdateProductCategories({
        mode: 'add',
        categoryIds: [CAT_2],
        selection: { scope: 'ids', productIds: [PROD_1, PROD_2] },
      })

      expect(res).toEqual({ error: null, updatedCount: 2 })
      expect(mockUpsert).toHaveBeenCalledWith(
        [
          { product_id: PROD_1, category_id: CAT_2 },
          { product_id: PROD_2, category_id: CAT_2 },
        ],
        { onConflict: 'product_id,category_id', ignoreDuplicates: true }
      )
      expect(mockPrimaryUpdate).toHaveBeenCalledWith(
        expect.objectContaining({ category_id: CAT_2 })
      )
      expect(mockPrimaryUpdateIn).toHaveBeenCalledWith('id', [PROD_2])
    })

    it('replaces categories by upserting desired links, pruning stale ones, and setting primary category_id', async () => {
      mockStaffAuth()

      const mockUpsert = vi.fn().mockResolvedValue({ error: null })
      const mockCleanupSecondIn = vi.fn().mockResolvedValue({ error: null })
      const mockCleanupFirstIn = vi.fn(() => ({ in: mockCleanupSecondIn }))
      const mockPrimaryUpdateIn = vi.fn().mockResolvedValue({ error: null })
      const mockPrimaryUpdate = vi.fn(() => ({ in: mockPrimaryUpdateIn }))

      mockFrom
        .mockReturnValueOnce({
          select: () => ({
            in: vi.fn().mockResolvedValue({ data: [{ id: CAT_2 }], error: null }),
          }),
        })
        .mockReturnValueOnce({
          select: () => ({
            in: vi.fn().mockResolvedValue({
              data: [{ id: PROD_1, name: 'P1', slug: 'p1', active: true, category_id: CAT_1 }],
              error: null,
            }),
          }),
        })
        .mockReturnValueOnce({ upsert: mockUpsert })
        .mockReturnValueOnce({
          select: () => ({
            in: vi.fn().mockResolvedValue({
              data: [{ category_id: CAT_1 }, { category_id: CAT_2 }],
              error: null,
            }),
          }),
        })
        .mockReturnValueOnce({
          delete: () => ({ in: mockCleanupFirstIn }),
        })
        .mockReturnValueOnce({ update: mockPrimaryUpdate })

      const res = await bulkUpdateProductCategories({
        mode: 'replace',
        categoryIds: [CAT_2],
        selection: { scope: 'ids', productIds: [PROD_1] },
      })

      expect(res).toEqual({ error: null, updatedCount: 1 })
      expect(mockCleanupFirstIn).toHaveBeenCalledWith('product_id', [PROD_1])
      expect(mockCleanupSecondIn).toHaveBeenCalledWith('category_id', [CAT_1])
      expect(mockPrimaryUpdate).toHaveBeenCalledWith(
        expect.objectContaining({ category_id: CAT_2 })
      )
      expect(mockPrimaryUpdateIn).toHaveBeenCalledWith('id', [PROD_1])
    })

    it('removes categories and promotes next remaining category as primary category_id', async () => {
      mockStaffAuth()

      const mockDeleteSecondIn = vi.fn().mockResolvedValue({ error: null })
      const mockDeleteFirstIn = vi.fn(() => ({ in: mockDeleteSecondIn }))
      const mockPrimaryUpdateIn = vi.fn().mockResolvedValue({ error: null })
      const mockPrimaryUpdate = vi.fn(() => ({ in: mockPrimaryUpdateIn }))

      mockFrom
        .mockReturnValueOnce({
          select: () => ({
            in: vi.fn().mockResolvedValue({ data: [{ id: CAT_1 }], error: null }),
          }),
        })
        .mockReturnValueOnce({
          select: () => ({
            in: vi.fn().mockResolvedValue({
              data: [{ id: PROD_1, name: 'P1', slug: 'p1', active: true, category_id: CAT_1 }],
              error: null,
            }),
          }),
        })
        .mockReturnValueOnce({
          delete: () => ({ in: mockDeleteFirstIn }),
        })
        .mockReturnValueOnce({
          select: () => ({
            in: vi.fn().mockResolvedValue({
              data: [
                {
                  product_id: PROD_1,
                  category_id: CAT_2,
                  categories: { id: CAT_2, sort_order: 2, name: 'Gift & Craft' },
                },
              ],
              error: null,
            }),
          }),
        })
        .mockReturnValueOnce({ update: mockPrimaryUpdate })

      const res = await bulkUpdateProductCategories({
        mode: 'remove',
        categoryIds: [CAT_1],
        selection: { scope: 'ids', productIds: [PROD_1] },
      })

      expect(res).toEqual({ error: null, updatedCount: 1 })
      expect(mockDeleteFirstIn).toHaveBeenCalledWith('product_id', [PROD_1])
      expect(mockDeleteSecondIn).toHaveBeenCalledWith('category_id', [CAT_1])
      expect(mockPrimaryUpdate).toHaveBeenCalledWith(
        expect.objectContaining({ category_id: CAT_2 })
      )
    })
  })

  describe('bulkUpdateProductFeatured', () => {
    it('rejects customer users cleanly', async () => {
      mockGetUser.mockResolvedValueOnce({ data: { user: { id: 'cust-1' } } })
      mockFrom.mockReturnValueOnce({
        select: () => ({
          eq: () => ({
            maybeSingle: vi.fn().mockResolvedValue({ data: { role: 'customer' } }),
          }),
        }),
      })

      const res = await bulkUpdateProductFeatured({
        featured: true,
        selection: { scope: 'ids', productIds: [PROD_1] },
      })
      expect(res.error).toBe('Unauthorized: Staff or admin access required.')
    })

    it('updates featured flag across selected products and revalidates catalog', async () => {
      mockStaffAuth()

      const mockUpdateIn = vi.fn().mockResolvedValue({ error: null })
      const mockUpdate = vi.fn(() => ({ in: mockUpdateIn }))

      mockFrom
        .mockReturnValueOnce({
          select: () => ({
            in: vi.fn().mockResolvedValue({
              data: [
                { id: PROD_1, name: 'P1', slug: 'p1', active: true, category_id: CAT_1 },
                { id: PROD_2, name: 'P2', slug: 'p2', active: false, category_id: CAT_2 },
              ],
              error: null,
            }),
          }),
        })
        .mockReturnValueOnce({ update: mockUpdate })

      const res = await bulkUpdateProductFeatured({
        featured: true,
        selection: { scope: 'ids', productIds: [PROD_1, PROD_2] },
      })

      expect(res).toEqual({ error: null, updatedCount: 2 })
      expect(mockUpdate).toHaveBeenCalledWith(
        expect.objectContaining({ featured: true })
      )
      expect(mockUpdateIn).toHaveBeenCalledWith('id', [PROD_1, PROD_2])
      expect(mockUpdateTag).toHaveBeenCalledWith('featured-products')
    })
  })

  describe('bulkUpdateProductPrices', () => {
    it('rejects customer users and out-of-range resulting prices before writing', async () => {
      mockGetUser.mockResolvedValueOnce({ data: { user: { id: 'cust-1' } } })
      mockFrom.mockReturnValueOnce({
        select: () => ({
          eq: () => ({
            maybeSingle: vi.fn().mockResolvedValue({ data: { role: 'customer' } }),
          }),
        }),
      })

      const custRes = await bulkUpdateProductPrices({
        mode: 'set',
        value: 200,
        selection: { scope: 'ids', productIds: [PROD_1] },
      })
      expect(custRes.error).toBe('Unauthorized: Staff or admin access required.')

      mockStaffAuth()
      mockFrom
        .mockReturnValueOnce({
          select: () => ({
            in: vi.fn().mockResolvedValue({
              data: [{ id: PROD_1, name: 'Cheap Eraser', slug: 'eraser', active: true, base_price: 20 }],
              error: null,
            }),
          }),
        })
        .mockReturnValueOnce({
          select: () => ({
            in: vi.fn().mockResolvedValue({ data: [], error: null }),
          }),
        })

      const negRes = await bulkUpdateProductPrices({
        mode: 'adjust_amount',
        value: -50,
        selection: { scope: 'ids', productIds: [PROD_1] },
      })
      expect(negRes.error).toContain('Cannot update "Cheap Eraser"')
    })

    it('adjusts base_price by percent and syncs single/matching variants while preserving custom variants', async () => {
      mockStaffAuth()

      const mockProdUpdateIn = vi.fn().mockResolvedValue({ error: null })
      const mockProdUpdate = vi.fn(() => ({ in: mockProdUpdateIn }))
      const mockVarUpdateIn = vi.fn().mockResolvedValue({ error: null })
      const mockVarUpdate = vi.fn(() => ({ in: mockVarUpdateIn }))

      mockFrom
        // 1. resolve targets
        .mockReturnValueOnce({
          select: () => ({
            in: vi.fn().mockResolvedValue({
              data: [
                { id: PROD_1, name: 'Notebook', slug: 'nb', active: true, base_price: 100 },
                { id: PROD_2, name: 'Pen Set', slug: 'ps', active: true, base_price: 200 },
              ],
              error: null,
            }),
          }),
        })
        // 2. fetch variants
        .mockReturnValueOnce({
          select: () => ({
            in: vi.fn().mockResolvedValue({
              data: [
                { id: 'v1', product_id: PROD_1, price: 100 },
                { id: 'v2a', product_id: PROD_2, price: 200 },
                { id: 'v2b', product_id: PROD_2, price: 350 },
              ],
              error: null,
            }),
          }),
        })
        // 3. update PROD_1 base_price (110)
        .mockReturnValueOnce({ update: mockProdUpdate })
        // 4. update PROD_2 base_price (220)
        .mockReturnValueOnce({ update: mockProdUpdate })
        // 5. sync v1 -> 110
        .mockReturnValueOnce({ update: mockVarUpdate })
        // 6. sync v2a -> 220 (v2b stays at 350)
        .mockReturnValueOnce({ update: mockVarUpdate })

      const res = await bulkUpdateProductPrices({
        mode: 'adjust_percent',
        value: 10,
        roundToInteger: true,
        updateAllVariants: false,
        selection: { scope: 'ids', productIds: [PROD_1, PROD_2] },
      })

      expect(res).toEqual({ error: null, updatedCount: 2 })
      expect(mockProdUpdate).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({ base_price: 110 })
      )
      expect(mockProdUpdate).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({ base_price: 220 })
      )
      expect(mockVarUpdateIn).toHaveBeenNthCalledWith(1, 'id', ['v1'])
      expect(mockVarUpdateIn).toHaveBeenNthCalledWith(2, 'id', ['v2a'])
    })
  })

  describe('deleteCategory join-table guard', () => {
    it('blocks deleting a category when products are assigned in product_categories', async () => {
      mockStaffAuth()
      mockFrom.mockReturnValueOnce({
        select: () => ({
          eq: vi.fn().mockResolvedValue({ count: 2, error: null }),
        }),
      })

      const fd = new FormData()
      fd.set('id', CAT_1)
      const res = await deleteCategory({ error: null }, fd)
      expect(res.error).toContain('2 products')
    })
  })
})
