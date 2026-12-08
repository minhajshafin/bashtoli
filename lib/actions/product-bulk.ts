'use server'

import { createClient } from '@/lib/supabase/server'
import { assertStaffOrAdmin } from '@/lib/actions/admin-guard'
import {
  bulkProductCategoriesSchema,
  bulkProductDeleteSchema,
  bulkProductFeaturedSchema,
  bulkProductStatusSchema,
  type BulkProductCategoriesInput,
  type BulkProductDeleteInput,
  type BulkProductFeaturedInput,
  type BulkProductSelection,
  type BulkProductStatusInput,
} from '@/lib/validations/product'
import {
  escapeLikePattern,
  extractProductImageStoragePaths,
  revalidateProductCatalog,
} from '@/lib/actions/product-helpers'
import { isMissingProductCategoriesError } from '@/lib/utils/product-categories'

type TargetProduct = {
  id: string
  name: string
  slug: string
  active: boolean
  category_id?: string | null
}

export type BulkStatusResult = {
  error: string | null
  updatedCount?: number
}

export type BulkFeaturedResult = {
  error: string | null
  updatedCount?: number
}

export type BulkCategoriesResult = {
  error: string | null
  updatedCount?: number
}

export type BulkDeleteResult = {
  error: string | null
  requiresDraftFirst?: boolean
  activeProductIds?: string[]
  activeCount?: number
  deletedCount?: number
  skippedOrderedCount?: number
  skippedOrderedNames?: string[]
}

const CHUNK_SIZE = 200

function chunkArray<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = []
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size))
  }
  return chunks
}

async function resolveTargetProducts(
  supabase: Awaited<ReturnType<typeof createClient>>,
  selection: BulkProductSelection
): Promise<{ targets: TargetProduct[]; error: string | null }> {
  if (selection.scope === 'ids') {
    const uniqueIds = Array.from(new Set(selection.productIds))
    const targets: TargetProduct[] = []

    for (const chunk of chunkArray(uniqueIds, CHUNK_SIZE)) {
      const { data, error } = await supabase
        .from('products')
        .select('id, name, slug, active, category_id')
        .in('id', chunk)

      if (error) {
        return { targets: [], error: `Failed to resolve selected products: ${error.message}` }
      }
      if (data) targets.push(...data)
    }

    return { targets, error: null }
  }

  const excludedSet = new Set(selection.excludedIds)
  const trimmedSearch = selection.search.trim()
  const trimmedCategory = selection.category.trim()
  const isUncategorized = trimmedCategory === 'uncategorized'
  const hasCategorySlug = Boolean(trimmedCategory && trimmedCategory !== 'all' && !isUncategorized)

  let categoryIdFilter: string | null = null
  if (hasCategorySlug) {
    const { data: catRow, error: catErr } = await supabase
      .from('categories')
      .select('id')
      .eq('slug', trimmedCategory)
      .maybeSingle()

    if (catErr) {
      return { targets: [], error: `Failed to resolve category filter: ${catErr.message}` }
    }
    if (!catRow) {
      return { targets: [], error: null }
    }
    categoryIdFilter = catRow.id
  }

  const targets: TargetProduct[] = []
  let offset = 0
  const pageLimit = 1000

  while (true) {
    const runPageQuery = async (useJoinTable: boolean) => {
      const selectCols =
        categoryIdFilter && useJoinTable
          ? 'id, name, slug, active, category_id, product_categories!inner(category_id)'
          : 'id, name, slug, active, category_id'

      let query = supabase
        .from('products')
        .select(selectCols)
        .order('created_at', { ascending: false })
        .range(offset, offset + pageLimit - 1)

      if (selection.status === 'active') {
        query = query.eq('active', true)
      } else if (selection.status === 'draft') {
        query = query.eq('active', false)
      }

      if (isUncategorized) {
        query = query.is('category_id', null)
      } else if (categoryIdFilter) {
        query = useJoinTable
          ? query.eq('product_categories.category_id', categoryIdFilter)
          : query.eq('category_id', categoryIdFilter)
      }

      if (trimmedSearch) {
        query = query.ilike('name', `%${escapeLikePattern(trimmedSearch)}%`)
      }

      return query
    }

    let { data, error } = await runPageQuery(Boolean(categoryIdFilter))
    if (categoryIdFilter && isMissingProductCategoriesError(error)) {
      const fallbackRes = await runPageQuery(false)
      data = fallbackRes.data
      error = fallbackRes.error
    }

    if (error) {
      return { targets: [], error: `Failed to resolve matching products: ${error.message}` }
    }

    const rows = (data ?? []) as unknown as TargetProduct[]
    for (const row of rows) {
      if (!excludedSet.has(row.id)) {
        targets.push(row)
      }
    }

    if (rows.length < pageLimit) break
    offset += pageLimit
  }

  return { targets, error: null }
}

/**
 * Server Action: Bulk-set selected products to Active or Draft (Staff / Admin only).
 */
export async function bulkUpdateProductStatus(
  input: BulkProductStatusInput
): Promise<BulkStatusResult> {
  const parsed = bulkProductStatusSchema.safeParse(input)
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Invalid selection payload.' }
  }

  const supabase = await createClient()

  try {
    await assertStaffOrAdmin(supabase)
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'Unauthorized.' }
  }

  const { targets, error: resolveError } = await resolveTargetProducts(
    supabase,
    parsed.data.selection
  )

  if (resolveError) {
    return { error: resolveError }
  }

  if (targets.length === 0) {
    return { error: 'No matching products found for the current selection.' }
  }

  const nowIso = new Date().toISOString()
  const ids = targets.map((p) => p.id)

  for (const chunk of chunkArray(ids, CHUNK_SIZE)) {
    const { error: updateError } = await supabase
      .from('products')
      .update({ active: parsed.data.active, updated_at: nowIso })
      .in('id', chunk)

    if (updateError) {
      return { error: `Failed to update product status: ${updateError.message}` }
    }
  }

  revalidateProductCatalog({
    slugs: targets.map((p) => p.slug),
    includeCategories: true,
  })

  return { error: null, updatedCount: targets.length }
}

/**
 * Server Action: Bulk-delete selected Draft products (Staff / Admin only).
 * Aborts completely if any selected product is active (`active === true`),
 * requiring the admin to switch active products to Draft first.
 * Draft products referenced in order_items are preserved to protect order history.
 */
export async function bulkDeleteProducts(
  input: BulkProductDeleteInput
): Promise<BulkDeleteResult> {
  const parsed = bulkProductDeleteSchema.safeParse(input)
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Invalid selection payload.' }
  }

  const supabase = await createClient()

  try {
    await assertStaffOrAdmin(supabase)
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'Unauthorized.' }
  }

  const { targets, error: resolveError } = await resolveTargetProducts(
    supabase,
    parsed.data.selection
  )

  if (resolveError) {
    return { error: resolveError }
  }

  if (targets.length === 0) {
    return { error: 'No matching products found for the current selection.' }
  }

  // 1. Draft-first guard: never delete active products
  const activeProducts = targets.filter((p) => p.active)
  if (activeProducts.length > 0) {
    return {
      error: `${activeProducts.length} selected product${activeProducts.length === 1 ? ' is' : 's are'} active. Change active products to Draft before deleting.`,
      requiresDraftFirst: true,
      activeProductIds: activeProducts.map((p) => p.id),
      activeCount: activeProducts.length,
    }
  }

  // 2. Identify which draft products have order history (preserve financial records)
  const targetIds = targets.map((p) => p.id)
  const orderedIdSet = new Set<string>()

  for (const chunk of chunkArray(targetIds, CHUNK_SIZE)) {
    const { data: orderedRows, error: orderCheckErr } = await supabase
      .from('order_items')
      .select('product_id')
      .in('product_id', chunk)

    if (orderCheckErr) {
      return { error: `Could not verify order history: ${orderCheckErr.message}` }
    }

    for (const row of orderedRows ?? []) {
      orderedIdSet.add(row.product_id)
    }
  }

  const orderedDrafts = targets.filter((p) => orderedIdSet.has(p.id))
  const deletableDrafts = targets.filter((p) => !orderedIdSet.has(p.id))

  if (deletableDrafts.length > 0) {
    const deletableIds = deletableDrafts.map((p) => p.id)

    for (const chunk of chunkArray(deletableIds, 100)) {
      const { data: images } = await supabase
        .from('product_images')
        .select('url')
        .in('product_id', chunk)

      if (images && images.length > 0) {
        const storagePaths = extractProductImageStoragePaths(images.map((i) => i.url))
        if (storagePaths.length > 0) {
          await supabase.storage.from('product-images').remove(storagePaths)
        }
      }

      const { error: variantsError } = await supabase
        .from('product_variants')
        .delete()
        .in('product_id', chunk)

      if (variantsError) {
        return { error: `Failed to delete product variants: ${variantsError.message}` }
      }

      const { error: deleteError } = await supabase
        .from('products')
        .delete()
        .in('id', chunk)

      if (deleteError) {
        return { error: `Failed to delete products: ${deleteError.message}` }
      }
    }

    revalidateProductCatalog({
      slugs: deletableDrafts.map((p) => p.slug),
      includeCategories: true,
    })
  }

  return {
    error: null,
    deletedCount: deletableDrafts.length,
    skippedOrderedCount: orderedDrafts.length,
    skippedOrderedNames: orderedDrafts.map((p) => p.name),
  }
}

/**
 * Server Action: Bulk-edit categories for selected products (Staff / Admin only).
 * Supports adding categories, replacing all categories, or removing selected categories
 * while keeping both `product_categories` and legacy `products.category_id` synchronized.
 */
export async function bulkUpdateProductCategories(
  input: BulkProductCategoriesInput
): Promise<BulkCategoriesResult> {
  const parsed = bulkProductCategoriesSchema.safeParse(input)
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Invalid category update payload.' }
  }

  const { mode, categoryIds, selection } = parsed.data
  const supabase = await createClient()

  try {
    await assertStaffOrAdmin(supabase)
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'Unauthorized.' }
  }

  if (categoryIds.length > 0) {
    const { data: existingCategories, error: categoriesError } = await supabase
      .from('categories')
      .select('id')
      .in('id', categoryIds)

    if (categoriesError) {
      return { error: `Failed to verify categories: ${categoriesError.message}` }
    }

    if ((existingCategories ?? []).length !== categoryIds.length) {
      return { error: 'One or more selected categories no longer exist.' }
    }
  }

  const { targets, error: resolveError } = await resolveTargetProducts(supabase, selection)
  if (resolveError) {
    return { error: resolveError }
  }

  if (targets.length === 0) {
    return { error: 'No matching products found for the current selection.' }
  }

  const nowIso = new Date().toISOString()
  const categoryIdSet = new Set(categoryIds)

  for (const chunk of chunkArray(targets, CHUNK_SIZE)) {
    const chunkIds = chunk.map((p) => p.id)

    if (mode === 'replace') {
      if (categoryIds.length === 0) {
        const { error: deleteErr } = await supabase
          .from('product_categories')
          .delete()
          .in('product_id', chunkIds)

        if (deleteErr) {
          return { error: `Failed to clear product categories: ${deleteErr.message}` }
        }

        const { error: updateErr } = await supabase
          .from('products')
          .update({ category_id: null, updated_at: nowIso })
          .in('id', chunkIds)

        if (updateErr) {
          return { error: `Failed to clear primary category: ${updateErr.message}` }
        }
      } else {
        const pairs = chunkIds.flatMap((product_id) =>
          categoryIds.map((category_id) => ({ product_id, category_id }))
        )

        const { error: upsertErr } = await supabase
          .from('product_categories')
          .upsert(pairs, { onConflict: 'product_id,category_id', ignoreDuplicates: true })

        if (upsertErr) {
          return { error: `Failed to assign product categories: ${upsertErr.message}` }
        }

        const { data: existingLinks, error: linksErr } = await supabase
          .from('product_categories')
          .select('category_id')
          .in('product_id', chunkIds)

        if (linksErr) {
          return { error: `Failed to inspect existing categories: ${linksErr.message}` }
        }

        const staleCategoryIds = Array.from(
          new Set(
            (existingLinks ?? [])
              .map((row) => row.category_id)
              .filter((id) => !categoryIdSet.has(id))
          )
        )

        if (staleCategoryIds.length > 0) {
          const { error: cleanupErr } = await supabase
            .from('product_categories')
            .delete()
            .in('product_id', chunkIds)
            .in('category_id', staleCategoryIds)

          if (cleanupErr) {
            return { error: `Failed to remove old categories: ${cleanupErr.message}` }
          }
        }

        const { error: updateErr } = await supabase
          .from('products')
          .update({ category_id: categoryIds[0], updated_at: nowIso })
          .in('id', chunkIds)

        if (updateErr) {
          return { error: `Failed to update primary category: ${updateErr.message}` }
        }
      }
    } else if (mode === 'add') {
      const pairs = chunkIds.flatMap((product_id) =>
        categoryIds.map((category_id) => ({ product_id, category_id }))
      )

      const { error: upsertErr } = await supabase
        .from('product_categories')
        .upsert(pairs, { onConflict: 'product_id,category_id', ignoreDuplicates: true })

      if (upsertErr) {
        return { error: `Failed to add product categories: ${upsertErr.message}` }
      }

      const missingPrimaryIds = chunk
        .filter((p) => !p.category_id)
        .map((p) => p.id)

      if (missingPrimaryIds.length > 0) {
        const { error: updateErr } = await supabase
          .from('products')
          .update({ category_id: categoryIds[0], updated_at: nowIso })
          .in('id', missingPrimaryIds)

        if (updateErr) {
          return { error: `Failed to set primary category: ${updateErr.message}` }
        }
      }
    } else {
      const { error: deleteErr } = await supabase
        .from('product_categories')
        .delete()
        .in('product_id', chunkIds)
        .in('category_id', categoryIds)

      if (deleteErr) {
        return { error: `Failed to remove product categories: ${deleteErr.message}` }
      }

      const needsNewPrimaryIds = chunk
        .filter((p) => p.category_id && categoryIdSet.has(p.category_id))
        .map((p) => p.id)

      if (needsNewPrimaryIds.length > 0) {
        const { data: remainingLinks, error: remainingErr } = await supabase
          .from('product_categories')
          .select('product_id, category_id, categories(id, sort_order, name)')
          .in('product_id', needsNewPrimaryIds)

        if (remainingErr) {
          return { error: `Failed to resolve remaining categories: ${remainingErr.message}` }
        }

        type RemainingCategory = { id: string; sort_order: number | null; name: string }
        const remainingByProduct = new Map<string, RemainingCategory[]>()

        for (const row of remainingLinks ?? []) {
          const rawCat = row.categories as unknown as RemainingCategory | RemainingCategory[] | null
          const cat = Array.isArray(rawCat) ? rawCat[0] : rawCat
          const item: RemainingCategory = cat
            ? cat
            : { id: row.category_id, sort_order: 0, name: '' }
          const list = remainingByProduct.get(row.product_id) ?? []
          list.push(item)
          remainingByProduct.set(row.product_id, list)
        }

        const idsByNextPrimary = new Map<string | null, string[]>()
        for (const productId of needsNewPrimaryIds) {
          const remaining = remainingByProduct.get(productId) ?? []
          remaining.sort((a, b) => {
            const sortDiff = (a.sort_order ?? 0) - (b.sort_order ?? 0)
            if (sortDiff !== 0) return sortDiff
            return a.name.localeCompare(b.name)
          })
          const nextPrimary = remaining[0]?.id ?? null
          const group = idsByNextPrimary.get(nextPrimary) ?? []
          group.push(productId)
          idsByNextPrimary.set(nextPrimary, group)
        }

        for (const [nextPrimaryId, groupIds] of idsByNextPrimary) {
          const { error: updateErr } = await supabase
            .from('products')
            .update({ category_id: nextPrimaryId, updated_at: nowIso })
            .in('id', groupIds)

          if (updateErr) {
            return { error: `Failed to sync primary category: ${updateErr.message}` }
          }
        }
      }
    }
  }

  revalidateProductCatalog({
    slugs: targets.map((p) => p.slug),
    includeCategories: true,
  })

  return { error: null, updatedCount: targets.length }
}

/**
 * Server Action: Bulk-set or clear Featured flag on selected products (Staff / Admin only).
 */
export async function bulkUpdateProductFeatured(
  input: BulkProductFeaturedInput
): Promise<BulkFeaturedResult> {
  const parsed = bulkProductFeaturedSchema.safeParse(input)
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Invalid selection payload.' }
  }

  const supabase = await createClient()

  try {
    await assertStaffOrAdmin(supabase)
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'Unauthorized.' }
  }

  const { targets, error: resolveError } = await resolveTargetProducts(
    supabase,
    parsed.data.selection
  )

  if (resolveError) {
    return { error: resolveError }
  }

  if (targets.length === 0) {
    return { error: 'No matching products found for the current selection.' }
  }

  const nowIso = new Date().toISOString()
  const ids = targets.map((p) => p.id)

  for (const chunk of chunkArray(ids, CHUNK_SIZE)) {
    const { error: updateError } = await supabase
      .from('products')
      .update({ featured: parsed.data.featured, updated_at: nowIso })
      .in('id', chunk)

    if (updateError) {
      return { error: `Failed to update featured status: ${updateError.message}` }
    }
  }

  revalidateProductCatalog({
    slugs: targets.map((p) => p.slug),
    includeCategories: false,
  })

  return { error: null, updatedCount: targets.length }
}
