export const STOREFRONT_PRODUCTS_PAGE_SIZE = 20
export const STOREFRONT_MAX_PAGE_SIZE = 40
export const STOREFRONT_MAX_PAGE = 500
export const STOREFRONT_AUTO_LOAD_BATCHES = 2
export const STOREFRONT_SEARCH_MAX_LENGTH = 64

export const STOREFRONT_SORT_VALUES = [
  'featured',
  'price-asc',
  'price-desc',
  'new',
] as const

export type StorefrontSortValue = (typeof STOREFRONT_SORT_VALUES)[number]

/**
 * Resolves a raw sort query parameter into a supported storefront sort key.
 */
export function parseStorefrontSort(value?: string | null): StorefrontSortValue {
  if (value && (STOREFRONT_SORT_VALUES as readonly string[]).includes(value)) {
    return value as StorefrontSortValue
  }
  return 'new'
}
