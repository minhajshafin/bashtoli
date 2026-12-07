import { NextResponse } from 'next/server'
import { createPublicClient } from '@/lib/supabase/server'
import { checkSearchRateLimit } from '@/lib/supabase/rate-limit'
import {
  formatCategoryNames,
  isMissingProductCategoriesError,
  normalizeProductCategories,
  type CategorySummary,
  type JoinedProductCategoryRow,
} from '@/lib/utils/product-categories'
import { getStorefrontStockSummary } from '@/lib/constants/low-stock'
import { STOREFRONT_SEARCH_MAX_LENGTH } from '@/lib/constants/catalog'
import { getLowStockThreshold } from '@/lib/queries/store-settings'
import { escapeLikePattern } from '@/lib/utils/escape-like'

export async function GET(request: Request) {
  // Apply per-IP rate limiter (prefix rl:search, 30 req / 60 s)
  const limitResult = await checkSearchRateLimit(request)
  if (limitResult.limited) {
    return NextResponse.json(
      { error: 'Too many search requests. Please try again later.' },
      {
        status: 429,
        headers: { 'Retry-After': String(limitResult.retryAfter) },
      }
    )
  }

  const { searchParams } = new URL(request.url)
  // Cap search query at 64 characters
  const rawQ = searchParams.get('q')?.trim() || ''
  const q = rawQ.slice(0, STOREFRONT_SEARCH_MAX_LENGTH).trim()

  if (!q) {
    return NextResponse.json({ products: [] })
  }

  // Escape PostgreSQL LIKE special characters: backslash, percent, underscore
  const escapedQ = escapeLikePattern(q)

  try {
    const supabase = createPublicClient()
    const runSearch = (withJoinTable: boolean) =>
      supabase
        .from('products')
        .select(
          withJoinTable
            ? `
                id,
                name,
                slug,
                base_price,
                categories:category_id (id, name, slug, sort_order),
                product_categories (categories (id, name, slug, sort_order)),
                product_images (url, sort_order),
                product_variants (stock_qty, active)
              `
            : `
                id,
                name,
                slug,
                base_price,
                categories:category_id (id, name, slug, sort_order),
                product_images (url, sort_order),
                product_variants (stock_qty, active)
              `
        )
        .eq('active', true)
        .ilike('name', `%${escapedQ}%`)
        .order('created_at', { ascending: false })
        .limit(6)

    const [initialSearchRes, lowStockThreshold] = await Promise.all([
      runSearch(true),
      getLowStockThreshold(),
    ])
    let { data, error } = initialSearchRes

    if (isMissingProductCategoriesError(error)) {
      const fallbackRes = await runSearch(false)
      data = fallbackRes.data as typeof data
      error = fallbackRes.error
    }

    if (error) {
      console.error('Search API query error:', error)
      return NextResponse.json({ products: [] }, { status: 500 })
    }

    type RawSearchResult = {
      id: string
      name: string
      slug: string
      base_price: number
      categories: CategorySummary | null
      product_categories?: JoinedProductCategoryRow[] | null
      product_images: Array<{ url: string; sort_order: number }> | null
      product_variants?: Array<{ stock_qty: number | null; active?: boolean | null }> | null
    }

    const items = (data || []) as unknown as RawSearchResult[]
    const formatted = items.map((item) => {
      const images = item.product_images ? [...item.product_images] : []
      images.sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
      const assignedCategories = normalizeProductCategories<CategorySummary>({
        categories: item.categories,
        product_categories: item.product_categories,
      })
      const stockSummary = getStorefrontStockSummary(item.product_variants ?? [], lowStockThreshold)

      return {
        id: item.id,
        name: item.name,
        slug: item.slug,
        price: item.base_price,
        categoryName:
          formatCategoryNames(assignedCategories, item.categories?.name || '') || null,
        imageUrl: images[0]?.url || null,
        stockQty: stockSummary.totalStock,
        isLowStock: stockSummary.isLowStock,
        isSoldOut: stockSummary.isSoldOut,
      }
    })

    return NextResponse.json({ products: formatted })
  } catch (err) {
    console.error('Search API unexpected error:', err)
    return NextResponse.json({ products: [] }, { status: 500 })
  }
}
