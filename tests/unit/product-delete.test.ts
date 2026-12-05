import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockGetUser = vi.fn()
const mockFrom = vi.fn()
const mockStorageFrom = vi.fn()

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(() =>
    Promise.resolve({
      auth: {
        getUser: mockGetUser,
      },
      from: mockFrom,
      storage: {
        from: mockStorageFrom,
      },
    })
  ),
}))

vi.mock('next/cache', () => ({
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
  updateTag: vi.fn(),
}))

import { deleteProduct } from '@/lib/actions/product-delete'

describe('deleteProduct server action', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('rejects deletion if unauthenticated', async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: null } })

    const res = await deleteProduct('prod-123')
    expect(res.error).toBe('Unauthenticated: You must be logged in.')
  })

  it('rejects deletion if user is customer role', async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: { id: 'user-1' } } })
    mockFrom.mockReturnValueOnce({
      select: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          maybeSingle: vi.fn().mockResolvedValue({ data: { role: 'customer' } }),
        }),
      }),
    })

    const res = await deleteProduct('prod-123')
    expect(res.error).toBe('Unauthorized: Staff or admin access required.')
  })

  it('blocks deletion when product is still active (requires Draft first)', async () => {
    mockGetUser.mockResolvedValueOnce({ data: { user: { id: 'admin-1' } } })
    mockFrom.mockReturnValueOnce({
      select: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          maybeSingle: vi.fn().mockResolvedValue({ data: { role: 'admin' } }),
        }),
      }),
    })
    mockFrom.mockReturnValueOnce({
      select: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          maybeSingle: vi.fn().mockResolvedValue({
            data: { id: 'prod-active', active: true, slug: 'brass-pen' },
            error: null,
          }),
        }),
      }),
    })

    const res = await deleteProduct('prod-active')
    expect(res.error).toBe('Active products cannot be deleted. Change the product to Draft first.')
  })

  it('keeps draft product as Draft without deleting when order history exists', async () => {
    // 1. Auth check
    mockGetUser.mockResolvedValueOnce({ data: { user: { id: 'admin-1' } } })
    // Profile role
    mockFrom.mockReturnValueOnce({
      select: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          maybeSingle: vi.fn().mockResolvedValue({ data: { role: 'admin' } }),
        }),
      }),
    })
    // Product row (Draft)
    mockFrom.mockReturnValueOnce({
      select: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          maybeSingle: vi.fn().mockResolvedValue({
            data: { id: 'prod-ordered', active: false, slug: 'ordered-pen' },
            error: null,
          }),
        }),
      }),
    })

    // 2. order_items check -> returns count: 2 (has history)
    mockFrom.mockReturnValueOnce({
      select: vi.fn().mockReturnValue({
        eq: vi.fn().mockResolvedValue({ count: 2, error: null }),
      }),
    })

    const res = await deleteProduct('prod-ordered')
    expect(res.error).toBe(
      'Cannot permanently delete: product appears in existing orders (kept as Draft).'
    )
  })

  it('hard-deletes variants first and then draft product when no order history exists', async () => {
    // 1. Auth check
    mockGetUser.mockResolvedValueOnce({ data: { user: { id: 'admin-1' } } })
    mockFrom.mockReturnValueOnce({
      select: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          maybeSingle: vi.fn().mockResolvedValue({ data: { role: 'admin' } }),
        }),
      }),
    })
    // Product row (Draft)
    mockFrom.mockReturnValueOnce({
      select: vi.fn().mockReturnValue({
        eq: vi.fn().mockReturnValue({
          maybeSingle: vi.fn().mockResolvedValue({
            data: { id: 'prod-new', active: false, slug: 'new-pen' },
            error: null,
          }),
        }),
      }),
    })

    // 2. order_items check -> count: 0
    mockFrom.mockReturnValueOnce({
      select: vi.fn().mockReturnValue({
        eq: vi.fn().mockResolvedValue({ count: 0, error: null }),
      }),
    })

    // 3. product_images select
    mockFrom.mockReturnValueOnce({
      select: vi.fn().mockReturnValue({
        eq: vi.fn().mockResolvedValue({
          data: [{ url: 'https://example.com/storage/v1/object/public/product-images/p1/img.jpg' }],
          error: null,
        }),
      }),
    })

    // Storage remove
    const mockRemove = vi.fn().mockResolvedValue({ error: null })
    mockStorageFrom.mockReturnValue({ remove: mockRemove })

    // 4. product_variants delete
    const mockVariantsEq = vi.fn().mockResolvedValue({ error: null })
    const mockVariantsDelete = vi.fn().mockReturnValue({ eq: mockVariantsEq })
    mockFrom.mockReturnValueOnce({
      delete: mockVariantsDelete,
    })

    // 5. products delete
    const mockProductEq = vi.fn().mockResolvedValue({ error: null })
    const mockProductDelete = vi.fn().mockReturnValue({ eq: mockProductEq })
    mockFrom.mockReturnValueOnce({
      delete: mockProductDelete,
    })

    const res = await deleteProduct('prod-new')
    expect(res.error).toBeNull()
    expect(mockVariantsDelete).toHaveBeenCalled()
    expect(mockVariantsEq).toHaveBeenCalledWith('product_id', 'prod-new')
    expect(mockProductDelete).toHaveBeenCalled()
    expect(mockProductEq).toHaveBeenCalledWith('id', 'prod-new')
  })
})
