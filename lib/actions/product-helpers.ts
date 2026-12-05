import { revalidatePath, revalidateTag } from 'next/cache'

const ADMIN_PRODUCTS_PATH = '/admin/products'
const ADMIN_CATEGORIES_PATH = '/admin/categories'
const STORAGE_MARKER = '/storage/v1/object/public/product-images/'

/**
 * Extracts Supabase storage object keys from public product-images URLs.
 */
export function extractProductImageStoragePaths(urls: string[]): string[] {
  return urls
    .map((url) => {
      const idx = url.indexOf(STORAGE_MARKER)
      if (idx !== -1) return url.substring(idx + STORAGE_MARKER.length)
      try {
        const parsed = new URL(url)
        const segments = parsed.pathname.split('/')
        const bucketIdx = segments.indexOf('product-images')
        if (bucketIdx !== -1 && bucketIdx < segments.length - 1) {
          return segments.slice(bucketIdx + 1).join('/')
        }
      } catch {
        // Fall through to raw value
      }
      return url
    })
    .filter(Boolean)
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
