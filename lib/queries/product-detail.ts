import { createPublicClient } from '@/lib/supabase/server'
import type { Database } from '@/lib/supabase/database.types'
import { cache } from 'react'
import { unstable_cache } from 'next/cache'

import {
  getPrimaryCategory,
  isMissingProductCategoriesError,
  normalizeProductCategories,
  type CategoryRow,
  type JoinedProductCategoryRow,
} from '@/lib/utils/product-categories'

export type ProductVariantRow = Database['public']['Tables']['product_variants']['Row']
export type ProductImageRow = Database['public']['Tables']['product_images']['Row']
export type ProductOptionRow = Database['public']['Tables']['product_options']['Row']
export type ProductOptionValueRow = Database['public']['Tables']['product_option_values']['Row']

export interface ProductDetailData {
  product: Database['public']['Tables']['products']['Row'] & {
    categories: Database['public']['Tables']['categories']['Row'] | null
    productCategories: Database['public']['Tables']['categories']['Row'][]
  }
  images: ProductImageRow[]
  variants: ProductVariantRow[]
  options: (ProductOptionRow & {
    values: ProductOptionValueRow[]
  })[]
}

const fetchProductDetailFromDb = async (slug: string): Promise<ProductDetailData | null> => {
  const supabase = createPublicClient()

  // 1. Fetch active product and its categories
  const initialProductRes = await supabase
    .from('products')
    .select('*, categories:category_id(*), product_categories(categories(*))')
    .eq('slug', slug)
    .eq('active', true)
    .maybeSingle()

  let product: Record<string, unknown> | null =
    initialProductRes.data as Record<string, unknown> | null
  let productError = initialProductRes.error

  if (isMissingProductCategoriesError(productError)) {
    const fallbackRes = await supabase
      .from('products')
      .select('*, categories:category_id(*)')
      .eq('slug', slug)
      .eq('active', true)
      .maybeSingle()
    product = fallbackRes.data as Record<string, unknown> | null
    productError = fallbackRes.error
  }

  if (productError || !product) {
    if (productError) console.error('Error fetching product:', productError)
    return null
  }

  const typedRaw = product as Database['public']['Tables']['products']['Row'] & {
    categories: CategoryRow | CategoryRow[] | null
    product_categories?: JoinedProductCategoryRow[] | null
  }

  const rawCategories = typedRaw.categories
  const rawLinks = typedRaw.product_categories
  const productCategories = normalizeProductCategories({
    categories: rawCategories,
    product_categories: rawLinks,
  })

  const typedProduct = {
    ...typedRaw,
    categories: getPrimaryCategory(rawCategories, productCategories),
    productCategories,
  }

  // 2. Fetch images, active variants, and options concurrently in parallel
  const [
    { data: images, error: imagesError },
    { data: variants, error: variantsError },
    { data: options, error: optionsError },
  ] = await Promise.all([
    supabase
      .from('product_images')
      .select('*')
      .eq('product_id', typedProduct.id)
      .order('sort_order', { ascending: true }),
    supabase
      .from('product_variants')
      .select('*')
      .eq('product_id', typedProduct.id)
      .eq('active', true),
    supabase
      .from('product_options')
      .select('*')
      .eq('product_id', typedProduct.id)
      .order('sort_order', { ascending: true }),
  ])

  if (imagesError) {
    console.error('Error fetching product images:', imagesError)
  }
  if (variantsError) {
    console.error('Error fetching product variants:', variantsError)
  }
  if (optionsError) {
    console.error('Error fetching product options:', optionsError)
  }

  // 5. Fetch option values if there are options
  const optionIds = (options || []).map((o) => o.id)
  let optionValues: ProductOptionValueRow[] = []

  if (optionIds.length > 0) {
    const { data: values, error: valuesError } = await supabase
      .from('product_option_values')
      .select('*')
      .in('option_id', optionIds)
      .order('sort_order', { ascending: true })

    if (valuesError) {
      console.error('Error fetching product option values:', valuesError)
    } else {
      optionValues = values || []
    }
  }

  // Combine options and their values
  const structuredOptions = (options || []).map((opt) => {
    const valuesForOpt = optionValues.filter((val) => val.option_id === opt.id)
    return {
      ...opt,
      values: valuesForOpt,
    }
  })

  return {
    product: typedProduct,
    images: images || [],
    variants: variants || [],
    options: structuredOptions,
  }
}

const getCachedProductDetail = unstable_cache(
  fetchProductDetailFromDb,
  ['product-detail-data'],
  {
    tags: ['products'],
    revalidate: 3600,
  },
)

/**
 * Fetch all details for a product by slug, filtering for active state.
 * Wrapped in React.cache() to deduplicate requests between generateMetadata and Page render,
 * and backed by Next.js unstable_cache with cookie-free anonymous client.
 */
export const getProductDetail = cache(async (slug: string): Promise<ProductDetailData | null> => {
  if (!slug) return null
  return getCachedProductDetail(slug)
})
