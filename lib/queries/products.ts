import { createPublicClient } from '@/lib/supabase/server'
import type { Database } from '@/lib/supabase/database.types'
import { unstable_cache } from 'next/cache'
import {
  STOREFRONT_MAX_PAGE,
  STOREFRONT_MAX_PAGE_SIZE,
  STOREFRONT_PRODUCTS_PAGE_SIZE,
  STOREFRONT_SEARCH_MAX_LENGTH,
  type StorefrontSortValue,
} from '@/lib/constants/catalog'
import { escapeLikePattern } from '@/lib/utils/escape-like'

import {
  getPrimaryCategory,
  isMissingProductCategoriesError,
  normalizeProductCategories,
  type CategoryRow,
  type JoinedProductCategoryRow,
} from '@/lib/utils/product-categories'

export type ProductWithDetails = Database['public']['Tables']['products']['Row'] & {
  product_variants: Database['public']['Tables']['product_variants']['Row'][]
  product_images: Database['public']['Tables']['product_images']['Row'][]
  categories: Database['public']['Tables']['categories']['Row'] | null
  productCategories?: Database['public']['Tables']['categories']['Row'][]
}

type RawStorefrontProductRow = Database['public']['Tables']['products']['Row'] & {
  product_variants: Database['public']['Tables']['product_variants']['Row'][]
  product_images: Database['public']['Tables']['product_images']['Row'][]
  categories: CategoryRow | CategoryRow[] | null
  product_categories?: JoinedProductCategoryRow[] | null
}

function hydrateStorefrontProducts(
  rows: RawStorefrontProductRow[],
  linksByProductId?: Map<string, JoinedProductCategoryRow[]>
): ProductWithDetails[] {
  return rows.map((item) => {
    const productCategories = normalizeProductCategories({
      categories: item.categories,
      product_categories: linksByProductId
        ? linksByProductId.get(item.id) ?? []
        : item.product_categories,
    })
    return {
      ...item,
      categories: getPrimaryCategory(item.categories, productCategories),
      productCategories,
    }
  })
}

interface GetStorefrontProductsParams {
  categorySlug?: string
  search?: string
  sort?: StorefrontSortValue
  page?: number
  limit?: number
}

const fetchStorefrontProductsFromDb = async (
  categorySlug: string,
  search: string,
  sort: StorefrontSortValue,
  page: number,
  limit: number,
): Promise<{
  products: ProductWithDetails[]
  totalCount: number
}> => {
  const supabase = createPublicClient()
  const offset = (page - 1) * limit

  // 1. Resolve optional category slug filter before building the query
  let categoryIdFilter: string | null = null
  if (categorySlug) {
    const { data: category } = await supabase
      .from('categories')
      .select('id')
      .eq('slug', categorySlug)
      .maybeSingle()

    if (!category) {
      return { products: [], totalCount: 0 }
    }
    categoryIdFilter = category.id
  }

  const buildStorefrontProductsQuery = (withJoinTable: boolean) => {
    const selectColumns = withJoinTable
      ? categoryIdFilter
        ? `
            *,
            product_variants!inner(*),
            product_images(*),
            categories:category_id(*),
            product_categories!inner(category_id)
          `
        : `
            *,
            product_variants!inner(*),
            product_images(*),
            categories:category_id(*),
            product_categories(categories(*))
          `
      : `
          *,
          product_variants!inner(*),
          product_images(*),
          categories:category_id(*)
        `

    let q = supabase
      .from('products')
      .select(selectColumns, { count: 'exact' })
      .eq('active', true)
      .eq('product_variants.active', true)

    if (categoryIdFilter) {
      q = withJoinTable
        ? q.eq('product_categories.category_id', categoryIdFilter)
        : q.eq('category_id', categoryIdFilter)
    }

    if (search && search.trim()) {
      q = q.ilike('name', `%${escapeLikePattern(search.trim())}%`)
    }

    if (sort === 'price-asc') {
      q = q.order('base_price', { ascending: true }).order('id', { ascending: true })
    } else if (sort === 'price-desc') {
      q = q.order('base_price', { ascending: false }).order('id', { ascending: true })
    } else if (sort === 'featured') {
      q = q
        .order('featured', { ascending: false })
        .order('created_at', { ascending: false })
        .order('id', { ascending: true })
    } else {
      q = q.order('created_at', { ascending: false }).order('id', { ascending: true })
    }

    return q
      .order('sort_order', { referencedTable: 'product_images', ascending: true })
      .range(offset, offset + limit - 1)
  }

  let { data, count, error } = await buildStorefrontProductsQuery(true)

  if (isMissingProductCategoriesError(error)) {
    const fallbackRes = await buildStorefrontProductsQuery(false)
    data = fallbackRes.data
    count = fallbackRes.count
    error = fallbackRes.error
  }

  if (error) {
    console.error('Error fetching storefront products:', error)
    return { products: [], totalCount: 0 }
  }

  const rawProducts = (data || []) as unknown as RawStorefrontProductRow[]
  let linksByProductId: Map<string, JoinedProductCategoryRow[]> | undefined

  if (categoryIdFilter && rawProducts.length > 0) {
    const productIds = rawProducts.map((item) => item.id)
    const { data: linkRows } = await supabase
      .from('product_categories')
      .select('product_id, category_id, categories(*)')
      .in('product_id', productIds)

    linksByProductId = new Map<string, JoinedProductCategoryRow[]>()
    for (const row of linkRows ?? []) {
      const existing = linksByProductId.get(row.product_id) ?? []
      existing.push({
        category_id: row.category_id,
        categories: row.categories as unknown as CategoryRow | CategoryRow[] | null,
      })
      linksByProductId.set(row.product_id, existing)
    }
  }

  return {
    products: hydrateStorefrontProducts(rawProducts, linksByProductId),
    totalCount: count || 0,
  }
}

const getCachedStorefrontProducts = unstable_cache(
  fetchStorefrontProductsFromDb,
  ['storefront-products-catalog'],
  {
    tags: ['products'],
    revalidate: 600,
  },
)

/**
 * Fetch active products that have at least one active variant.
 * Supports filtering by category slug, name text search (ILIKE), sorting, and pagination.
 * Cached using Next.js unstable_cache with cookie-free anonymous client.
 */
export async function getStorefrontProducts({
  categorySlug = '',
  search = '',
  sort = 'new',
  page = 1,
  limit = STOREFRONT_PRODUCTS_PAGE_SIZE,
}: GetStorefrontProductsParams): Promise<{
  products: ProductWithDetails[]
  totalCount: number
}> {
  const safeCategorySlug = categorySlug.trim().toLowerCase()
  const safeSearch = search.trim().slice(0, STOREFRONT_SEARCH_MAX_LENGTH).trim()
  const safePage = Number.isFinite(page)
    ? Math.min(STOREFRONT_MAX_PAGE, Math.max(1, Math.trunc(page)))
    : 1
  const safeLimit = Number.isFinite(limit)
    ? Math.min(STOREFRONT_MAX_PAGE_SIZE, Math.max(1, Math.trunc(limit)))
    : STOREFRONT_PRODUCTS_PAGE_SIZE

  return getCachedStorefrontProducts(safeCategorySlug, safeSearch, sort, safePage, safeLimit)
}

export interface StorefrontCategoryItem {
  id: string
  name: string
  slug: string
  sort_order: number
  activeProductsCount: number
}

/**
 * Fetch all categories with their product count.
 * Uses database-level embedded aggregation rather than transferring all products into memory.
 * Cached using Next.js unstable_cache with cookie-free anonymous client.
 */
export const getStorefrontCategories = unstable_cache(
  async (): Promise<StorefrontCategoryItem[]> => {
    const supabase = createPublicClient()

    const [{ data: categories, error }, { data: linkRows, error: linkErr }] = await Promise.all([
      supabase
        .from('categories')
        .select('id, name, slug, sort_order')
        .order('sort_order', { ascending: true }),
      supabase
        .from('product_categories')
        .select('category_id, product_id, products!inner(active)')
        .eq('products.active', true),
    ])

    if (isMissingProductCategoriesError(linkErr)) {
      const { data: legacyCats, error: legacyErr } = await supabase
        .from('categories')
        .select('id, name, slug, sort_order, products(count)')
        .eq('products.active', true)
        .order('sort_order', { ascending: true })

      if (legacyErr || !legacyCats) {
        console.error('Error fetching storefront categories:', legacyErr)
        return []
      }

      return (legacyCats as unknown as Array<{
        id: string
        name: string
        slug: string
        sort_order: number
        products?: Array<{ count: number }> | null
      }>).map((category) => ({
        id: category.id,
        name: category.name,
        slug: category.slug,
        sort_order: category.sort_order,
        activeProductsCount: category.products?.[0]?.count ?? 0,
      }))
    }

    if (error || !categories) {
      console.error('Error fetching storefront categories:', error)
      return []
    }

    const activeProductsByCategory = new Map<string, Set<string>>()
    for (const row of linkRows ?? []) {
      if (!row.category_id || !row.product_id) continue
      let set = activeProductsByCategory.get(row.category_id)
      if (!set) {
        set = new Set<string>()
        activeProductsByCategory.set(row.category_id, set)
      }
      set.add(row.product_id)
    }

    return categories.map((category) => ({
      id: category.id,
      name: category.name,
      slug: category.slug,
      sort_order: category.sort_order,
      activeProductsCount: activeProductsByCategory.get(category.id)?.size ?? 0,
    }))
  },
  ['storefront-categories'],
  {
    tags: ['categories'],
    revalidate: 3600,
  },
)

/**
 * Fetch active featured products.
 * Falls back to the 4 newest active products if no products are flagged as featured.
 * Cached using Next.js unstable_cache with cookie-free anonymous client.
 */
export const getFeaturedProducts = unstable_cache(
  async (): Promise<ProductWithDetails[]> => {
    const supabase = createPublicClient()

    // 1. Fetch featured, active products with variants and images
    const featuredRes = await supabase
      .from('products')
      .select(`
        *,
        product_variants!inner(*),
        product_images(*),
        categories:category_id(*),
        product_categories(categories(*))
      `)
      .eq('active', true)
      .eq('product_variants.active', true)
      .eq('featured', true)
      .order('created_at', { ascending: false })

    let featured = featuredRes.data as unknown[] | null
    let error = featuredRes.error

    if (isMissingProductCategoriesError(error)) {
      const fallbackFeatured = await supabase
        .from('products')
        .select(`
          *,
          product_variants!inner(*),
          product_images(*),
          categories:category_id(*)
        `)
        .eq('active', true)
        .eq('product_variants.active', true)
        .eq('featured', true)
        .order('created_at', { ascending: false })
      featured = fallbackFeatured.data as unknown[] | null
      error = fallbackFeatured.error
    }

    if (!error && featured && featured.length > 0) {
      return hydrateStorefrontProducts(featured as unknown as RawStorefrontProductRow[])
    }

    if (error) {
      console.error('Error fetching featured products:', error)
    }

    // 2. Fallback: 4 newest active products
    const newestRes = await supabase
      .from('products')
      .select(`
        *,
        product_variants!inner(*),
        product_images(*),
        categories:category_id(*),
        product_categories(categories(*))
      `)
      .eq('active', true)
      .eq('product_variants.active', true)
      .order('created_at', { ascending: false })
      .limit(4)

    let newest = newestRes.data as unknown[] | null
    let newestError = newestRes.error

    if (isMissingProductCategoriesError(newestError)) {
      const fallbackNewest = await supabase
        .from('products')
        .select(`
          *,
          product_variants!inner(*),
          product_images(*),
          categories:category_id(*)
        `)
        .eq('active', true)
        .eq('product_variants.active', true)
        .order('created_at', { ascending: false })
        .limit(4)
      newest = fallbackNewest.data as unknown[] | null
      newestError = fallbackNewest.error
    }

    if (newestError) {
      console.error('Error fetching featured fallback products:', newestError)
      return []
    }

    return hydrateStorefrontProducts((newest || []) as unknown as RawStorefrontProductRow[])
  },
  ['storefront-featured-products'],
  {
    tags: ['featured-products', 'products'],
    revalidate: 900,
  },
)
