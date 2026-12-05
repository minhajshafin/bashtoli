'use server'

import { createClient } from '@/lib/supabase/server'
import { assertStaffOrAdmin } from '@/lib/actions/admin-guard'
import {
  extractProductImageStoragePaths,
  revalidateProductCatalog,
} from '@/lib/actions/product-helpers'

/**
 * Server Action: Permanently delete a draft product that has no order history.
 * Enforces draft-first protection: active products must be switched to Draft
 * before deletion, and products with order history are always preserved as Draft.
 */
export async function deleteProduct(
  productId: string
): Promise<{ error: string | null }> {
  const supabase = await createClient()

  try {
    await assertStaffOrAdmin(supabase)
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'Unauthorized.' }
  }

  // 1. Check product state — active products cannot be deleted directly
  const { data: product, error: fetchError } = await supabase
    .from('products')
    .select('id, active, slug')
    .eq('id', productId)
    .maybeSingle()

  if (fetchError) {
    return { error: `Could not verify product status: ${fetchError.message}` }
  }

  if (!product) {
    return { error: 'Product not found.' }
  }

  if (product.active) {
    return {
      error: 'Active products cannot be deleted. Change the product to Draft first.',
    }
  }

  // 2. Guard: check if product is referenced in order_items (preserve financial history)
  const { count, error: countError } = await supabase
    .from('order_items')
    .select('id', { count: 'exact', head: true })
    .eq('product_id', productId)

  if (countError) {
    return { error: `Could not verify order history: ${countError.message}` }
  }

  if (count && count > 0) {
    return {
      error: 'Cannot permanently delete: product appears in existing orders (kept as Draft).',
    }
  }

  // 3. Clean up any uploaded image files from Supabase Storage
  const { data: images } = await supabase
    .from('product_images')
    .select('url')
    .eq('product_id', productId)

  if (images && images.length > 0) {
    const storagePaths = extractProductImageStoragePaths(images.map((img) => img.url))
    if (storagePaths.length > 0) {
      await supabase.storage.from('product-images').remove(storagePaths)
    }
  }

  // 4. Delete product variants first (product_variants has ON DELETE RESTRICT on products)
  const { error: variantsError } = await supabase
    .from('product_variants')
    .delete()
    .eq('product_id', productId)

  if (variantsError) {
    return { error: `Failed to delete product variants: ${variantsError.message}` }
  }

  // 5. Delete product record (product_categories, product_images, product_options, and wishlist cascade)
  const { error } = await supabase
    .from('products')
    .delete()
    .eq('id', productId)

  if (error) {
    return { error: `Failed to delete product: ${error.message}` }
  }

  revalidateProductCatalog({
    slugs: product.slug ? [product.slug] : [],
    includeCategories: true,
  })
  return { error: null }
}
