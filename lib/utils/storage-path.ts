export const PRODUCT_IMAGES_BUCKET = 'product-images'
const STORAGE_PUBLIC_MARKER = `/storage/v1/object/public/${PRODUCT_IMAGES_BUCKET}/`

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

function extractKeyFromPathname(pathname: string): string | null {
  const markerIdx = pathname.indexOf(STORAGE_PUBLIC_MARKER)
  if (markerIdx !== -1) {
    const rawKey = pathname.substring(markerIdx + STORAGE_PUBLIC_MARKER.length)
    const key = safeDecode(rawKey).replace(/^\/+/, '')
    return key || null
  }

  const segments = pathname.split('/').filter(Boolean)
  const bucketIdx = segments.indexOf(PRODUCT_IMAGES_BUCKET)
  if (bucketIdx !== -1 && bucketIdx < segments.length - 1) {
    const key = safeDecode(segments.slice(bucketIdx + 1).join('/')).replace(/^\/+/, '')
    return key || null
  }

  return null
}

/**
 * Extracts an object key inside the `product-images` bucket from a storage URL.
 * Returns null for static local paths (e.g. `/hero.webp`) or external non-bucket URLs.
 */
export function extractProductImageStoragePath(url: string): string | null {
  const trimmed = url.trim()
  if (!trimmed) return null

  try {
    const parsed = new URL(trimmed)
    return extractKeyFromPathname(parsed.pathname)
  } catch {
    const pathWithoutQuery = trimmed.split(/[?#]/)[0] ?? ''
    if (pathWithoutQuery.includes(STORAGE_PUBLIC_MARKER)) {
      return extractKeyFromPathname(pathWithoutQuery)
    }
    return null
  }
}
