import { NextResponse } from 'next/server'
import { getStorefrontProducts } from '@/lib/queries/products'
import { getLowStockThreshold } from '@/lib/queries/store-settings'
import { checkCatalogRateLimit } from '@/lib/supabase/rate-limit'
import { storefrontCatalogQuerySchema } from '@/lib/validations/catalog'

export async function GET(request: Request) {
  const limitResult = await checkCatalogRateLimit(request)
  if (limitResult.limited) {
    return NextResponse.json(
      { error: 'Too many catalog requests. Please try again in a moment.' },
      {
        status: 429,
        headers: { 'Retry-After': String(limitResult.retryAfter) },
      }
    )
  }

  const { searchParams } = new URL(request.url)
  const parsed = storefrontCatalogQuerySchema.safeParse({
    category: searchParams.get('category') ?? undefined,
    q: searchParams.get('q') ?? undefined,
    sort: searchParams.get('sort')?.trim() || undefined,
    page: searchParams.get('page')?.trim() || undefined,
    limit: searchParams.get('limit')?.trim() || undefined,
  })

  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Invalid catalog query parameters.' },
      { status: 400 }
    )
  }

  const { category, q, sort, page, limit } = parsed.data

  try {
    const [{ products, totalCount }, lowStockThreshold] = await Promise.all([
      getStorefrontProducts({
        categorySlug: category,
        search: q,
        sort,
        page,
        limit,
      }),
      getLowStockThreshold(),
    ])

    const hasMore = page * limit < totalCount

    return NextResponse.json({
      products,
      totalCount,
      page,
      limit,
      hasMore,
      lowStockThreshold,
    })
  } catch (err) {
    console.error('Products API unexpected error:', err)
    return NextResponse.json(
      { error: 'Failed to load products.' },
      { status: 500 }
    )
  }
}
