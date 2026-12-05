import type { Database } from '@/lib/supabase/database.types'

export type CategoryRow = Database['public']['Tables']['categories']['Row']
export type CategorySummary = Pick<CategoryRow, 'id' | 'name' | 'slug'> &
  Partial<Pick<CategoryRow, 'sort_order'>>

export interface JoinedProductCategoryRow {
  category_id?: string | null
  categories?: CategorySummary | CategorySummary[] | null
}

/**
 * Extracts, deduplicates, and sorts assigned categories from a Supabase
 * `product_categories(categories(*))` join with fallback to legacy `categories`.
 */
export function normalizeProductCategories<T extends CategorySummary = CategoryRow>(input: {
  categories?: T | T[] | null
  product_categories?: JoinedProductCategoryRow[] | null
}): T[] {
  const byId = new Map<string, T>()

  for (const link of input.product_categories ?? []) {
    const raw = link?.categories
    const cat = Array.isArray(raw) ? raw[0] : raw
    if (cat && cat.id && !byId.has(cat.id)) {
      byId.set(cat.id, cat as T)
    }
  }

  if (byId.size === 0 && input.categories) {
    const legacy = Array.isArray(input.categories) ? input.categories[0] : input.categories
    if (legacy && legacy.id) {
      byId.set(legacy.id, legacy)
    }
  }

  return Array.from(byId.values()).sort((a, b) => {
    const sortDiff = (a.sort_order ?? 0) - (b.sort_order ?? 0)
    if (sortDiff !== 0) return sortDiff
    return a.name.localeCompare(b.name)
  })
}

export function getPrimaryCategory<T extends CategorySummary = CategoryRow>(
  legacyCategories: T | T[] | null | undefined,
  productCategories: T[]
): T | null {
  if (legacyCategories) {
    const single = Array.isArray(legacyCategories) ? legacyCategories[0] : legacyCategories
    if (single) return single
  }
  return productCategories[0] ?? null
}

export function formatCategoryNames(
  categories: Array<{ name: string }>,
  fallback = ''
): string {
  if (categories.length === 0) return fallback
  return categories.map((cat) => cat.name).join(' · ')
}

/**
 * Returns true when PostgREST/Postgres reports that `public.product_categories`
 * has not yet been applied or cached (enables zero-downtime pre-migration builds).
 */
export function isMissingProductCategoriesError(
  error: { code?: string | null; message?: string | null } | null | undefined
): boolean {
  if (!error) return false
  if (error.code === 'PGRST200' || error.code === 'PGRST205' || error.code === '42P01') {
    return true
  }
  const msg = error.message ?? ''
  return msg.includes('product_categories') && msg.includes('schema cache')
}
