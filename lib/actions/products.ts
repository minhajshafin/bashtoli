'use server'

import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import {
  createProductSchema,
  updateProductSchema,
} from '@/lib/validations/product'
import { slugify } from '@/lib/validations/category'
import { assertStaffOrAdmin } from '@/lib/actions/admin-guard'
import { revalidateProductCatalog } from '@/lib/actions/product-helpers'

export type ProductActionState = {
  error: string | null
  fieldErrors?: Partial<
    Record<
      | 'name'
      | 'slug'
      | 'description'
      | 'category_id'
      | 'category_ids'
      | 'base_price'
      | 'active'
      | 'featured'
      | 'initial_stock_qty',
      string[]
    >
  >
}

const PRODUCTS_PATH = '/admin/products'

function parseCategoryFields(formData: FormData): {
  hasCategoryInput: boolean
  categoryIds: string[]
  rawCategoryId: FormDataEntryValue | null
} {
  const hasPresentFlag = formData.has('category_ids_present')
  const hasCategoryIds = formData.has('category_ids')
  const hasCategoryId = formData.has('category_id')
  const rawCategoryIds = formData
    .getAll('category_ids')
    .filter((val): val is string => typeof val === 'string' && val.trim() !== '')
  const rawCategoryId = formData.get('category_id')
  const fallbackId =
    typeof rawCategoryId === 'string' && rawCategoryId.trim() !== ''
      ? rawCategoryId.trim()
      : null

  const categoryIds =
    rawCategoryIds.length > 0 ? rawCategoryIds : fallbackId ? [fallbackId] : []

  return {
    hasCategoryInput: hasPresentFlag || hasCategoryIds || hasCategoryId,
    categoryIds,
    rawCategoryId,
  }
}

/**
 * Server Action: Create a new product.
 */
export async function createProduct(
  _prevState: ProductActionState,
  formData: FormData
): Promise<ProductActionState> {
  const rawName = (formData.get('name') as string) ?? ''
  const rawSlug = (formData.get('slug') as string) ?? ''
  const { categoryIds, rawCategoryId } = parseCategoryFields(formData)

  const parsed = createProductSchema.safeParse({
    name: rawName,
    slug: rawSlug.trim() || slugify(rawName),
    description: formData.get('description'),
    category_id: rawCategoryId,
    category_ids: categoryIds,
    base_price: formData.get('base_price'),
    active: formData.get('active'),
    featured: formData.get('featured'),
    initial_stock_qty: formData.get('initial_stock_qty') ?? '0',
  })

  if (!parsed.success) {
    return {
      error: 'Please fix the errors below.',
      fieldErrors: parsed.error.flatten()
        .fieldErrors as ProductActionState['fieldErrors'],
    }
  }

  const resolvedCategoryIds =
    parsed.data.category_ids.length > 0
      ? parsed.data.category_ids
      : parsed.data.category_id
      ? [parsed.data.category_id]
      : []

  const supabase = await createClient()

  try {
    await assertStaffOrAdmin(supabase)
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'Unauthorized.' }
  }

  const { data: newProduct, error } = await supabase
    .from('products')
    .insert({
      name: parsed.data.name,
      slug: parsed.data.slug,
      description: parsed.data.description,
      category_id: resolvedCategoryIds[0] ?? null,
      base_price: parsed.data.base_price,
      active: parsed.data.active,
      featured: parsed.data.featured,
    })
    .select('id, slug')
    .single()

  if (error) {
    if (error.code === '23505') {
      return {
        error: null,
        fieldErrors: {
          slug: ['A product with that slug already exists. Choose a different slug.'],
        },
      }
    }
    return { error: `Failed to create product: ${error.message}` }
  }

  if (newProduct && resolvedCategoryIds.length > 0) {
    const { error: catLinkErr } = await supabase.from('product_categories').insert(
      resolvedCategoryIds.map((categoryId) => ({
        product_id: newProduct.id,
        category_id: categoryId,
      }))
    )
    if (catLinkErr) {
      await supabase.from('products').delete().eq('id', newProduct.id)
      return { error: `Failed to assign product categories: ${catLinkErr.message}` }
    }
  }

  // Create default variant so product can appear and be purchased on the storefront
  if (newProduct) {
    await supabase.from('product_variants').insert({
      product_id: newProduct.id,
      sku: null,
      price: parsed.data.base_price,
      stock_qty: parsed.data.initial_stock_qty ?? 0,
      active: true,
      option_values: {},
    })
  }

  revalidateProductCatalog({
    productId: newProduct?.id,
    slugs: newProduct?.slug ? [newProduct.slug] : [],
    includeCategories: true,
  })
  redirect(`${PRODUCTS_PATH}/${newProduct.id}`)
}

/**
 * Server Action: Update an existing product.
 */
export async function updateProduct(
  _prevState: ProductActionState,
  formData: FormData
): Promise<ProductActionState> {
  const rawName = (formData.get('name') as string) ?? ''
  const rawSlug = (formData.get('slug') as string) ?? ''
  const { hasCategoryInput, categoryIds, rawCategoryId } = parseCategoryFields(formData)

  const parsed = updateProductSchema.safeParse({
    id: formData.get('id'),
    name: rawName,
    slug: rawSlug.trim() || slugify(rawName),
    description: formData.get('description'),
    category_id: rawCategoryId,
    category_ids: categoryIds,
    base_price: formData.get('base_price'),
    active: formData.get('active'),
    featured: formData.get('featured'),
  })

  if (!parsed.success) {
    return {
      error: 'Please fix the errors below.',
      fieldErrors: parsed.error.flatten()
        .fieldErrors as ProductActionState['fieldErrors'],
    }
  }

  const resolvedCategoryIds =
    parsed.data.category_ids.length > 0
      ? parsed.data.category_ids
      : parsed.data.category_id
      ? [parsed.data.category_id]
      : []

  const supabase = await createClient()

  try {
    await assertStaffOrAdmin(supabase)
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'Unauthorized.' }
  }

  // 1. Fetch current product before updating (to know previous base_price, previous slug)
  const { data: currentProduct } = await supabase
    .from('products')
    .select('slug, base_price')
    .eq('id', parsed.data.id)
    .maybeSingle()

  // 2. Update the product
  const updatePayload: {
    name: string
    slug: string
    description: string | null | undefined
    category_id?: string | null
    base_price: number
    active: boolean
    featured: boolean
    updated_at: string
  } = {
    name: parsed.data.name,
    slug: parsed.data.slug,
    description: parsed.data.description,
    base_price: parsed.data.base_price,
    active: parsed.data.active,
    featured: parsed.data.featured,
    updated_at: new Date().toISOString(),
  }

  if (hasCategoryInput) {
    updatePayload.category_id = resolvedCategoryIds[0] ?? null
  }

  const { error } = await supabase
    .from('products')
    .update(updatePayload)
    .eq('id', parsed.data.id)

  if (error) {
    if (error.code === '23505') {
      return {
        error: null,
        fieldErrors: {
          slug: ['A product with that slug already exists. Choose a different slug.'],
        },
      }
    }
    return { error: `Failed to update product: ${error.message}` }
  }

  if (hasCategoryInput) {
    const { error: deleteLinksErr } = await supabase
      .from('product_categories')
      .delete()
      .eq('product_id', parsed.data.id)

    if (deleteLinksErr) {
      return { error: `Failed to update product categories: ${deleteLinksErr.message}` }
    }

    if (resolvedCategoryIds.length > 0) {
      const { error: insertLinksErr } = await supabase.from('product_categories').insert(
        resolvedCategoryIds.map((categoryId) => ({
          product_id: parsed.data.id,
          category_id: categoryId,
        }))
      )

      if (insertLinksErr) {
        return { error: `Failed to save product categories: ${insertLinksErr.message}` }
      }
    }
  }

  // 3. Synchronize product variants with new base price
  const { data: existingVariants } = await supabase
    .from('product_variants')
    .select('id, price, option_values')
    .eq('product_id', parsed.data.id)

  if (!existingVariants || existingVariants.length === 0) {
    // If product had no variants, insert default variant so storefront can display and sell it
    await supabase.from('product_variants').insert({
      product_id: parsed.data.id,
      sku: null,
      price: parsed.data.base_price,
      stock_qty: 0,
      active: true,
      option_values: {},
    })
  } else if (existingVariants.length === 1) {
    // Single-variant product: variant price directly matches base_price
    await supabase
      .from('product_variants')
      .update({
        price: parsed.data.base_price,
        updated_at: new Date().toISOString(),
      })
      .eq('id', existingVariants[0].id)
  } else {
    // Multi-variant product: update variants that matched the previous base_price
    const oldPrice = currentProduct?.base_price
    const variantsMatchingOldPrice = existingVariants.filter(
      (v) => oldPrice !== undefined && Number(v.price) === Number(oldPrice)
    )

    if (variantsMatchingOldPrice.length > 0) {
      await supabase
        .from('product_variants')
        .update({
          price: parsed.data.base_price,
          updated_at: new Date().toISOString(),
        })
        .in(
          'id',
          variantsMatchingOldPrice.map((v) => v.id)
        )
    } else {
      // If all variants had the exact same price, keep them in sync with base_price
      const allSamePrice = existingVariants.every(
        (v) => Number(v.price) === Number(existingVariants[0].price)
      )
      if (allSamePrice) {
        await supabase
          .from('product_variants')
          .update({
            price: parsed.data.base_price,
            updated_at: new Date().toISOString(),
          })
          .eq('product_id', parsed.data.id)
      }
    }
  }

  const slugs = [parsed.data.slug]
  if (currentProduct?.slug && currentProduct.slug !== parsed.data.slug) {
    slugs.push(currentProduct.slug)
  }

  revalidateProductCatalog({
    productId: parsed.data.id,
    slugs,
    includeCategories: hasCategoryInput,
  })
  return { error: null }
}
