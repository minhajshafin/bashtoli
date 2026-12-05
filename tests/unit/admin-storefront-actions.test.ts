import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockServerFrom = vi.fn()
const mockServerStorageRemove = vi.fn()
const mockServerStorageFrom = vi.fn(() => ({
  remove: mockServerStorageRemove,
}))
const mockAssertStaffOrAdmin = vi.fn()
const mockRevalidatePath = vi.fn()
const mockRevalidateTag = vi.fn()
const mockStorageUpload = vi.fn()
const mockStorageGetPublicUrl = vi.fn()
const mockStorageRemove = vi.fn()
const mockStorageFrom = vi.fn(() => ({
  upload: mockStorageUpload,
  getPublicUrl: mockStorageGetPublicUrl,
  remove: mockStorageRemove,
}))

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => ({
    from: mockServerFrom,
    storage: {
      from: mockServerStorageFrom,
    },
  })),
}))

vi.mock('@/lib/supabase/client', () => ({
  createClient: vi.fn(() => ({
    storage: {
      from: mockStorageFrom,
    },
  })),
}))

vi.mock('@/lib/actions/admin-guard', () => ({
  assertStaffOrAdmin: (...args: unknown[]) => mockAssertStaffOrAdmin(...args),
}))

vi.mock('next/cache', () => ({
  revalidatePath: (path: string) => mockRevalidatePath(path),
  revalidateTag: (...args: unknown[]) => mockRevalidateTag(...args),
}))

import {
  toggleCategoryFeaturedAction,
  updateCategoryCoverImageAction,
  reorderFeaturedCategoriesAction,
} from '@/lib/actions/category-collage'
import {
  createHeroSlideAction,
  updateHeroSlideAction,
  deleteHeroSlideAction,
  reorderHeroSlidesAction,
} from '@/lib/actions/hero-slides'
import {
  ADMIN_IMAGE_MAX_SIZE_BYTES,
  validateAdminImageFile,
  uploadAdminImageFile,
  removeAdminImageFile,
} from '@/lib/utils/admin-upload'
import { extractProductImageStoragePath } from '@/lib/utils/storage-path'

const CAT_1 = '11111111-1111-4111-8111-111111111111'
const CAT_2 = '22222222-2222-4222-8222-222222222222'
const SLIDE_1 = '33333333-3333-4333-8333-333333333333'
const SLIDE_2 = '44444444-4444-4444-8444-444444444444'

describe('Admin storefront actions & upload utility', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockAssertStaffOrAdmin.mockResolvedValue('staff-user-1')
    mockServerStorageRemove.mockResolvedValue({ error: null })
    mockStorageRemove.mockResolvedValue({ error: null })
  })

  describe('lib/actions/category-collage.ts', () => {
    it('toggleCategoryFeaturedAction enforces assertStaffOrAdmin and max 7 featured categories limit', async () => {
      mockAssertStaffOrAdmin.mockRejectedValueOnce(new Error('Unauthorized.'))
      expect(await toggleCategoryFeaturedAction(CAT_1, true)).toEqual({
        success: false,
        error: 'Unauthorized.',
      })

      mockServerFrom.mockReturnValueOnce({
        select: () => ({
          eq: vi.fn().mockResolvedValue({ count: 7, error: null }),
        }),
      })

      const fullRes = await toggleCategoryFeaturedAction(CAT_1, true)
      expect(fullRes.success).toBe(false)
      expect(fullRes.error).toContain('Maximum of 7 categories')
    })

    it('toggleCategoryFeaturedAction assigns next featured_order when featuring and resets order when unfeaturing', async () => {
      const featureEq = vi.fn().mockResolvedValue({ error: null })
      const featureUpdate = vi.fn(() => ({ eq: featureEq }))

      mockServerFrom
        .mockReturnValueOnce({
          select: () => ({ eq: vi.fn().mockResolvedValue({ count: 3, error: null }) }),
        })
        .mockReturnValueOnce({
          select: () => ({
            eq: () => ({
              order: () => ({
                limit: () => ({
                  maybeSingle: vi.fn().mockResolvedValue({ data: { featured_order: 4 }, error: null }),
                }),
              }),
            }),
          }),
        })
        .mockReturnValueOnce({ update: featureUpdate })

      const resOn = await toggleCategoryFeaturedAction(CAT_1, true)
      expect(resOn).toEqual({ success: true })
      expect(featureUpdate).toHaveBeenCalledWith({ is_featured: true, featured_order: 5 })
      expect(featureEq).toHaveBeenCalledWith('id', CAT_1)
      expect(mockRevalidateTag).toHaveBeenCalledWith('category-collage', 'max')

      const unfeatureEq = vi.fn().mockResolvedValue({ error: null })
      const unfeatureUpdate = vi.fn(() => ({ eq: unfeatureEq }))
      mockServerFrom.mockReturnValueOnce({ update: unfeatureUpdate })

      const resOff = await toggleCategoryFeaturedAction(CAT_1, false)
      expect(resOff).toEqual({ success: true })
      expect(unfeatureUpdate).toHaveBeenCalledWith({ is_featured: false, featured_order: 0 })
      expect(unfeatureEq).toHaveBeenCalledWith('id', CAT_1)
    })

    it('updateCategoryCoverImageAction validates image URL and updates cover photo', async () => {
      const badRes = await updateCategoryCoverImageAction(CAT_1, 'not-a-valid-path.png')
      expect(badRes.success).toBe(false)
      expect(mockServerFrom).not.toHaveBeenCalled()

      const mockEq = vi.fn().mockResolvedValue({ error: null })
      const mockUpdate = vi.fn(() => ({ eq: mockEq }))
      mockServerFrom.mockReturnValueOnce({ update: mockUpdate })

      const okRes = await updateCategoryCoverImageAction(CAT_1, '/images/notebooks.webp')
      expect(okRes).toEqual({ success: true })
      expect(mockUpdate).toHaveBeenCalledWith({ image_url: '/images/notebooks.webp' })
      expect(mockEq).toHaveBeenCalledWith('id', CAT_1)
      expect(mockRevalidatePath).toHaveBeenCalledWith('/admin/storefront')
    })

    it('reorderFeaturedCategoriesAction updates 1-based featured_order and aborts on DB error', async () => {
      const eq1 = vi.fn().mockResolvedValue({ error: null })
      const upd1 = vi.fn(() => ({ eq: eq1 }))
      const eq2 = vi.fn().mockResolvedValue({ error: null })
      const upd2 = vi.fn(() => ({ eq: eq2 }))

      mockServerFrom
        .mockReturnValueOnce({ update: upd1 })
        .mockReturnValueOnce({ update: upd2 })

      const res = await reorderFeaturedCategoriesAction([CAT_2, CAT_1])
      expect(res).toEqual({ success: true })
      expect(upd1).toHaveBeenCalledWith({ featured_order: 1 })
      expect(eq1).toHaveBeenCalledWith('id', CAT_2)
      expect(upd2).toHaveBeenCalledWith({ featured_order: 2 })
      expect(eq2).toHaveBeenCalledWith('id', CAT_1)
      expect(mockRevalidateTag).toHaveBeenCalledWith('category-collage', 'max')
    })
  })

  describe('lib/actions/hero-slides.ts', () => {
    it('createHeroSlideAction enforces max 6 slides cap and returns created slide with incremented sort_order', async () => {
      mockServerFrom.mockReturnValueOnce({
        select: vi.fn().mockResolvedValue({ count: 6, error: null }),
      })

      const cappedRes = await createHeroSlideAction({
        image_url: '/hero.webp',
        badge_text: 'New',
      })
      expect(cappedRes.success).toBe(false)
      expect(cappedRes.error).toContain('Cannot add more than 6 slides')

      const mockInsert = vi.fn(() => ({
        select: () => ({
          single: vi.fn().mockResolvedValue({
            data: { id: SLIDE_1, image_url: '/hero.webp', sort_order: 2 },
            error: null,
          }),
        }),
      }))

      mockServerFrom
        .mockReturnValueOnce({
          select: vi.fn().mockResolvedValue({ count: 2, error: null }),
        })
        .mockReturnValueOnce({
          select: () => ({
            order: () => ({
              limit: () => ({
                maybeSingle: vi.fn().mockResolvedValue({ data: { sort_order: 1 }, error: null }),
              }),
            }),
          }),
        })
        .mockReturnValueOnce({ insert: mockInsert })

      const created = await createHeroSlideAction({
        image_url: '/hero.webp',
        alt_text: 'Stationery Hero',
        badge_text: 'Spring Edit',
        badge_color_preset: 'forest',
        link_url: '/products',
        subtext: 'Handmade notebooks',
        active: true,
      })

      expect(created.success).toBe(true)
      expect(created.slide?.id).toBe(SLIDE_1)
      expect(mockInsert).toHaveBeenCalledWith(
        expect.objectContaining({
          image_url: '/hero.webp',
          badge_text: 'Spring Edit',
          badge_color_preset: 'forest',
          sort_order: 2,
        })
      )
      expect(mockRevalidateTag).toHaveBeenCalledWith('hero-slides', 'max')
    })

    it('updateHeroSlideAction returns fieldErrors on invalid input and updates DB on valid input', async () => {
      const bad = await updateHeroSlideAction(SLIDE_1, {
        image_url: 'bad-url',
        badge_text: '',
      })
      expect(bad.success).toBe(false)
      expect(bad.fieldErrors?.image_url).toBeDefined()

      const mockEq = vi.fn().mockResolvedValue({ error: null })
      const mockUpdate = vi.fn(() => ({ eq: mockEq }))
      mockServerFrom.mockReturnValueOnce({ update: mockUpdate })

      const ok = await updateHeroSlideAction(SLIDE_1, {
        image_url: '/updated.webp',
        badge_text: 'Updated',
        badge_color_preset: 'gold',
        link_url: '',
      })
      expect(ok).toEqual({ success: true })
      expect(mockUpdate).toHaveBeenCalledWith(
        expect.objectContaining({ image_url: '/updated.webp', link_url: '/products' })
      )
      expect(mockEq).toHaveBeenCalledWith('id', SLIDE_1)
    })

    it('deleteHeroSlideAction refuses to delete the last remaining slide and removes Supabase bucket image when unreferenced', async () => {
      mockServerFrom.mockReturnValueOnce({
        select: vi.fn().mockResolvedValue({ count: 1, error: null }),
      })

      const blocked = await deleteHeroSlideAction(SLIDE_1)
      expect(blocked.success).toBe(false)
      expect(blocked.error).toContain('Cannot delete the only slide')

      const slideUrl =
        'https://proj.supabase.co/storage/v1/object/public/product-images/hero-slides/17123_banner%2001.webp?t=99'
      const mockMaybeSingle = vi.fn().mockResolvedValue({
        data: { id: SLIDE_1, image_url: slideUrl },
        error: null,
      })
      const mockSelectAfterDelete = vi.fn(() => ({ maybeSingle: mockMaybeSingle }))
      const mockDeleteEq = vi.fn(() => ({ select: mockSelectAfterDelete }))
      const mockRefEq = vi.fn().mockResolvedValue({ count: 0, error: null })

      mockServerFrom
        .mockReturnValueOnce({
          select: vi.fn().mockResolvedValue({ count: 2, error: null }),
        })
        .mockReturnValueOnce({
          delete: () => ({ eq: mockDeleteEq }),
        })
        .mockReturnValueOnce({
          select: vi.fn(() => ({ eq: mockRefEq })),
        })

      const ok = await deleteHeroSlideAction(SLIDE_1)
      expect(ok).toEqual({ success: true })
      expect(mockDeleteEq).toHaveBeenCalledWith('id', SLIDE_1)
      expect(mockRefEq).toHaveBeenCalledWith('image_url', slideUrl)
      expect(mockServerStorageFrom).toHaveBeenCalledWith('product-images')
      expect(mockServerStorageRemove).toHaveBeenCalledWith(['hero-slides/17123_banner 01.webp'])
      expect(mockRevalidateTag).toHaveBeenCalledWith('hero-slides', 'max')
    })

    it('deleteHeroSlideAction skips storage removal for shared, static, or external image URLs and reports missing slides', async () => {
      const missingMaybeSingle = vi.fn().mockResolvedValue({ data: null, error: null })
      mockServerFrom
        .mockReturnValueOnce({
          select: vi.fn().mockResolvedValue({ count: 2, error: null }),
        })
        .mockReturnValueOnce({
          delete: () => ({ eq: () => ({ select: () => ({ maybeSingle: missingMaybeSingle }) }) }),
        })

      const missingRes = await deleteHeroSlideAction(SLIDE_1)
      expect(missingRes).toEqual({ success: false, error: 'Hero slide not found.' })
      expect(mockServerStorageRemove).not.toHaveBeenCalled()

      // Shared URL still referenced by another hero slide
      const sharedUrl =
        'https://proj.supabase.co/storage/v1/object/public/product-images/hero-slides/shared.webp'
      mockServerFrom
        .mockReturnValueOnce({
          select: vi.fn().mockResolvedValue({ count: 3, error: null }),
        })
        .mockReturnValueOnce({
          delete: () => ({
            eq: () => ({
              select: () => ({
                maybeSingle: vi.fn().mockResolvedValue({
                  data: { id: SLIDE_1, image_url: sharedUrl },
                  error: null,
                }),
              }),
            }),
          }),
        })
        .mockReturnValueOnce({
          select: vi.fn(() => ({
            eq: vi.fn().mockResolvedValue({ count: 1, error: null }),
          })),
        })

      const sharedRes = await deleteHeroSlideAction(SLIDE_1)
      expect(sharedRes).toEqual({ success: true })
      expect(mockServerStorageRemove).not.toHaveBeenCalled()

      // External non-bucket URL (e.g. Unsplash or static /hero.webp)
      mockServerFrom
        .mockReturnValueOnce({
          select: vi.fn().mockResolvedValue({ count: 2, error: null }),
        })
        .mockReturnValueOnce({
          delete: () => ({
            eq: () => ({
              select: () => ({
                maybeSingle: vi.fn().mockResolvedValue({
                  data: { id: SLIDE_2, image_url: '/hero.webp' },
                  error: null,
                }),
              }),
            }),
          }),
        })

      const staticRes = await deleteHeroSlideAction(SLIDE_2)
      expect(staticRes).toEqual({ success: true })
      expect(mockServerStorageRemove).not.toHaveBeenCalled()
    })

    it('deleteHeroSlideAction logs non-fatal storage errors and still succeeds after DB row deletion', async () => {
      const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
      const slideUrl =
        'https://proj.supabase.co/storage/v1/object/public/product-images/hero-slides/fail.webp'

      mockServerStorageRemove.mockResolvedValueOnce({
        error: { message: 'storage temporary failure' },
      })
      mockServerFrom
        .mockReturnValueOnce({
          select: vi.fn().mockResolvedValue({ count: 2, error: null }),
        })
        .mockReturnValueOnce({
          delete: () => ({
            eq: () => ({
              select: () => ({
                maybeSingle: vi.fn().mockResolvedValue({
                  data: { id: SLIDE_1, image_url: slideUrl },
                  error: null,
                }),
              }),
            }),
          }),
        })
        .mockReturnValueOnce({
          select: vi.fn(() => ({
            eq: vi.fn().mockResolvedValue({ count: 0, error: null }),
          })),
        })

      const res = await deleteHeroSlideAction(SLIDE_1)
      expect(res).toEqual({ success: true })
      expect(mockServerStorageRemove).toHaveBeenCalledWith(['hero-slides/fail.webp'])
      expect(consoleErrorSpy).toHaveBeenCalledWith(
        'Failed to clean up hero slide image from storage:',
        'storage temporary failure'
      )
      consoleErrorSpy.mockRestore()
    })

    it('reorderHeroSlidesAction updates sort_order 0..n-1 and revalidates', async () => {
      const eq1 = vi.fn().mockResolvedValue({ error: null })
      const upd1 = vi.fn(() => ({ eq: eq1 }))
      const eq2 = vi.fn().mockResolvedValue({ error: null })
      const upd2 = vi.fn(() => ({ eq: eq2 }))

      mockServerFrom
        .mockReturnValueOnce({ update: upd1 })
        .mockReturnValueOnce({ update: upd2 })

      const res = await reorderHeroSlidesAction([SLIDE_2, SLIDE_1])
      expect(res).toEqual({ success: true })
      expect(upd1).toHaveBeenCalledWith({ sort_order: 0 })
      expect(eq1).toHaveBeenCalledWith('id', SLIDE_2)
      expect(upd2).toHaveBeenCalledWith({ sort_order: 1 })
      expect(eq2).toHaveBeenCalledWith('id', SLIDE_1)
    })
  })

  describe('lib/utils/admin-upload.ts', () => {
    it('validateAdminImageFile accepts JPEG/PNG/WebP under 5MB and rejects unsupported types or oversized files', () => {
      const validWebp = new File(['ok'], 'notebook.webp', { type: 'image/webp' })
      expect(validateAdminImageFile(validWebp)).toBeNull()

      const badMime = new File(['<svg/>'], 'xss.svg', { type: 'image/svg+xml' })
      expect(validateAdminImageFile(badMime)).toContain('Only JPEG, PNG, and WebP')

      const tooBig = new File(['x'], 'banner.png', { type: 'image/png' })
      Object.defineProperty(tooBig, 'size', { value: ADMIN_IMAGE_MAX_SIZE_BYTES + 1 })
      expect(validateAdminImageFile(tooBig)).toContain('Maximum allowed size is 5 MB')
    })

    it('uploadAdminImageFile uploads to product-images bucket and handles storage errors', async () => {
      const badFile = new File(['pdf'], 'doc.pdf', { type: 'application/pdf' })
      await expect(uploadAdminImageFile({ folder: 'hero', file: badFile })).rejects.toThrow(
        'Only JPEG, PNG, and WebP'
      )
      expect(mockStorageFrom).not.toHaveBeenCalled()

      const goodFile = new File(['imgdata'], 'my photo!.jpg', { type: 'image/jpeg' })
      mockStorageUpload.mockResolvedValueOnce({ error: null })
      mockStorageGetPublicUrl.mockReturnValueOnce({
        data: { publicUrl: 'https://cdn.example/product-images/hero/slide_my_photo_.jpg' },
      })

      const url = await uploadAdminImageFile({
        folder: 'hero',
        file: goodFile,
        filePrefix: 'slide_',
      })

      expect(url).toBe('https://cdn.example/product-images/hero/slide_my_photo_.jpg')
      expect(mockStorageFrom).toHaveBeenCalledWith('product-images')
      expect(mockStorageUpload).toHaveBeenCalledWith(
        expect.stringMatching(/^hero\/slide_\d+_my_photo__jpg\.jpg$/),
        goodFile,
        { cacheControl: '3600', upsert: false }
      )

      mockStorageUpload.mockResolvedValueOnce({ error: { message: 'bucket quota exceeded' } })
      await expect(
        uploadAdminImageFile({ folder: 'categories', file: goodFile })
      ).rejects.toThrow('bucket quota exceeded')
    })

    it('extractProductImageStoragePath and removeAdminImageFile handle bucket URLs and ignore static/external URLs', async () => {
      expect(
        extractProductImageStoragePath(
          'https://ocktf.supabase.co/storage/v1/object/public/product-images/hero-slides/banner.webp?v=2'
        )
      ).toBe('hero-slides/banner.webp')
      expect(
        extractProductImageStoragePath(
          'https://cdn.example/product-images/hero/slide_my_photo_.jpg'
        )
      ).toBe('hero/slide_my_photo_.jpg')
      expect(extractProductImageStoragePath('/hero.webp')).toBeNull()
      expect(
        extractProductImageStoragePath('https://images.unsplash.com/photo-1544816155')
      ).toBeNull()

      await removeAdminImageFile('/hero.webp')
      expect(mockStorageRemove).not.toHaveBeenCalled()

      await removeAdminImageFile(
        'https://ocktf.supabase.co/storage/v1/object/public/product-images/hero-slides/orphan.png'
      )
      expect(mockStorageFrom).toHaveBeenCalledWith('product-images')
      expect(mockStorageRemove).toHaveBeenCalledWith(['hero-slides/orphan.png'])
    })
  })
})
