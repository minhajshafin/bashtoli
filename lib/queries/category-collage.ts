import { createClient, createPublicClient } from '@/lib/supabase/server'
import type { FeaturedCategoryItem } from '@/lib/validations/category-collage'
import { MAX_FEATURED_CATEGORIES } from '@/lib/validations/category-collage'
import { isMissingProductCategoriesError } from '@/lib/utils/product-categories'
import { unstable_rethrow } from 'next/navigation'
import { unstable_cache } from 'next/cache'

interface CategoryRow {
  id: string
  name: string
  slug: string
  image_url: string | null
  featured_order?: number | null
  is_featured?: boolean | null
}

function countCategoryProducts(
  rows: Array<{ category_id: string | null; product_id: string | null }> | null | undefined
): Map<string, number> {
  const byCategory = new Map<string, Set<string>>()
  for (const row of rows ?? []) {
    if (!row.category_id || !row.product_id) continue
    let set = byCategory.get(row.category_id)
    if (!set) {
      set = new Set<string>()
      byCategory.set(row.category_id, set)
    }
    set.add(row.product_id)
  }
  const counts = new Map<string, number>()
  for (const [categoryId, productIds] of byCategory) {
    counts.set(categoryId, productIds.size)
  }
  return counts
}

/**
 * Fetch featured categories for the storefront homepage 7-slot collage.
 * Includes active product counts for each category.
 * Cached using Next.js unstable_cache with cookie-free anonymous client.
 */
export const getFeaturedCollageCategories = unstable_cache(
  async (): Promise<FeaturedCategoryItem[]> => {
    try {
      const supabase = createPublicClient()

      // 1. Fetch featured categories
      const { data: categories, error: catError } = await supabase
        .from('categories')
        .select('*')
        .eq('is_featured', true)
        .order('featured_order', { ascending: true })
        .limit(MAX_FEATURED_CATEGORIES)

      let selectedCategories: CategoryRow[] = []
      let isFallback = false

      if (!catError && categories && categories.length > 0) {
        selectedCategories = categories as unknown as CategoryRow[]
      } else {
        // Fallback: If no featured categories or column missing, fetch first 7 categories
        const { data: fallbackCats } = await supabase
          .from('categories')
          .select('*')
          .order('sort_order', { ascending: true })
          .limit(MAX_FEATURED_CATEGORIES)

        if (!fallbackCats || fallbackCats.length === 0) return []
        selectedCategories = fallbackCats as unknown as CategoryRow[]
        isFallback = true
      }

      const categoryIds = selectedCategories.map((c) => c.id)
      const { data: linkRows, error: linksError } = await supabase
        .from('product_categories')
        .select('category_id, product_id, products!inner(active)')
        .in('category_id', categoryIds)
        .eq('products.active', true)

      let countMap = countCategoryProducts(linkRows)

      if (isMissingProductCategoriesError(linksError) && categoryIds.length > 0) {
        const { data: legacyProducts } = await supabase
          .from('products')
          .select('id, category_id')
          .in('category_id', categoryIds)
          .eq('active', true)

        countMap = countCategoryProducts(
          (legacyProducts ?? []).map((p) => ({
            category_id: p.category_id,
            product_id: p.id,
          }))
        )
      }

      return selectedCategories.map((cat, idx) => ({
        id: cat.id,
        name: cat.name,
        slug: cat.slug,
        image_url: cat.image_url ?? null,
        featured_order: isFallback ? idx + 1 : cat.featured_order || idx + 1,
        is_featured: isFallback ? true : (cat.is_featured ?? true),
        product_count: countMap.get(cat.id) ?? 0,
      }))
    } catch (err) {
      unstable_rethrow(err)
      console.warn('[CategoryCollage] Query error:', err)
      return []
    }
  },
  ['storefront-featured-collage-categories'],
  {
    tags: ['category-collage'],
    revalidate: 3600,
  },
)

/**
 * Fetch all categories for admin collage management.
 */
export async function getAdminCategoryCollageData(): Promise<{
  featured: FeaturedCategoryItem[]
  available: FeaturedCategoryItem[]
  error: string | null
}> {
  try {
    const supabase = await createClient()

    const [{ data: categories, error }, { data: linkRows, error: linksError }] =
      await Promise.all([
        supabase
          .from('categories')
          .select('*')
          .order('sort_order', { ascending: true }),
        supabase.from('product_categories').select('category_id, product_id'),
      ])

    if (error) {
      return { featured: [], available: [], error: error.message }
    }

    if (!categories) {
      return { featured: [], available: [], error: null }
    }

    let countMap = countCategoryProducts(linkRows)

    if (isMissingProductCategoriesError(linksError)) {
      const { data: legacyProducts } = await supabase
        .from('products')
        .select('id, category_id')
        .not('category_id', 'is', null)

      countMap = countCategoryProducts(
        (legacyProducts ?? []).map((p) => ({
          category_id: p.category_id,
          product_id: p.id,
        }))
      )
    }

    const allMapped: FeaturedCategoryItem[] = (categories as unknown as CategoryRow[]).map((cat) => ({
      id: cat.id,
      name: cat.name,
      slug: cat.slug,
      image_url: cat.image_url ?? null,
      featured_order: cat.featured_order ?? 0,
      is_featured: Boolean(cat.is_featured),
      product_count: countMap.get(cat.id) ?? 0,
    }))

    const featured = allMapped
      .filter((c) => c.is_featured)
      .sort((a, b) => a.featured_order - b.featured_order)

    const available = allMapped.filter((c) => !c.is_featured)

    return { featured, available, error: null }
  } catch (err) {
    unstable_rethrow(err)
    return {
      featured: [],
      available: [],
      error: err instanceof Error ? err.message : 'Failed to load category collage data.',
    }
  }
}
