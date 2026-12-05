import { revalidatePath, revalidateTag } from 'next/cache'
import { extractProductImageStoragePath } from '@/lib/utils/storage-path'

const ADMIN_PRODUCTS_PATH = '/admin/products'
const ADMIN_CATEGORIES_PATH = '/admin/categories'

/**
 * Extracts Supabase storage object keys from public product-images URLs.
 */
export function extractProductImageStoragePaths(urls: string[]): string[] {
  const paths = new Set<string>()
  for (const url of urls) {
    const storagePath = extractProductImageStoragePath(url)
    if (storagePath) {
      paths.add(storagePath)
    }
  }
  return Array.from(paths)
}

/**
 * Escapes PostgreSQL LIKE/ILIKE special characters in search strings.
 */
export function escapeLikePattern(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_')
}

/**
 * Revalidates admin and storefront paths/tags affected by product mutations.
 */
export function revalidateProductCatalog(options?: {
  productId?: string
  slugs?: string[]
  includeCategories?: boolean
}): void {
  revalidatePath('/admin')
  revalidatePath(ADMIN_PRODUCTS_PATH)
  if (options?.productId) {
    revalidatePath(`${ADMIN_PRODUCTS_PATH}/${options.productId}`)
  }
  if (options?.includeCategories) {
    revalidatePath(ADMIN_CATEGORIES_PATH)
    revalidateTag('categories', 'max')
    revalidateTag('category-collage', 'max')
  }
  revalidatePath('/')
  revalidatePath('/products')
  for (const slug of options?.slugs ?? []) {
    if (slug) {
      revalidatePath(`/products/${slug}`)
    }
  }
  revalidateTag('products', 'max')
  revalidateTag('featured-products', 'max')
}
