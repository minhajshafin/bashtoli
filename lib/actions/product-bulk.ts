'use server'

import { createClient } from '@/lib/supabase/server'
import { assertStaffOrAdmin } from '@/lib/actions/admin-guard'
import {
  bulkProductDeleteSchema,
  bulkProductStatusSchema,
  type BulkProductDeleteInput,
  type BulkProductSelection,
  type BulkProductStatusInput,
} from '@/lib/validations/product'
import {
  escapeLikePattern,
  extractProductImageStoragePaths,
  revalidateProductCatalog,
} from '@/lib/actions/product-helpers'

type TargetProduct = {
  id: string
  name: string
  slug: string
  active: boolean
}

export type BulkStatusResult = {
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
        .select('id, name, slug, active')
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
  const targets: TargetProduct[] = []
  let offset = 0
  const pageLimit = 1000

  while (true) {
    let query = supabase
      .from('products')
      .select('id, name, slug, active')
      .order('created_at', { ascending: false })
      .range(offset, offset + pageLimit - 1)

    if (selection.status === 'active') {
      query = query.eq('active', true)
    } else if (selection.status === 'draft') {
      query = query.eq('active', false)
    }

    if (trimmedSearch) {
      query = query.ilike('name', `%${escapeLikePattern(trimmedSearch)}%`)
    }

    const { data, error } = await query
    if (error) {
      return { targets: [], error: `Failed to resolve matching products: ${error.message}` }
    }

    const rows = data ?? []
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
