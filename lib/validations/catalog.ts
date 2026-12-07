import { z } from 'zod'
import {
  STOREFRONT_MAX_PAGE,
  STOREFRONT_MAX_PAGE_SIZE,
  STOREFRONT_PRODUCTS_PAGE_SIZE,
  STOREFRONT_SEARCH_MAX_LENGTH,
  STOREFRONT_SORT_VALUES,
} from '@/lib/constants/catalog'

const optionalSlugRegex = /^(?:[a-z0-9]+(?:-[a-z0-9]+)*)?$/

export const storefrontCatalogQuerySchema = z.object({
  category: z
    .string()
    .trim()
    .toLowerCase()
    .max(150, 'Category slug is too long')
    .regex(optionalSlugRegex, 'Invalid category slug')
    .optional()
    .default(''),
  q: z
    .string()
    .trim()
    .transform((val) => val.slice(0, STOREFRONT_SEARCH_MAX_LENGTH).trim())
    .optional()
    .default(''),
  sort: z.enum(STOREFRONT_SORT_VALUES).optional().default('new'),
  page: z.coerce
    .number()
    .int('Page must be a whole number')
    .min(1, 'Page must be at least 1')
    .max(STOREFRONT_MAX_PAGE, `Page must be ${STOREFRONT_MAX_PAGE} or less`)
    .optional()
    .default(1),
  limit: z.coerce
    .number()
    .int('Limit must be a whole number')
    .min(1, 'Limit must be at least 1')
    .max(STOREFRONT_MAX_PAGE_SIZE, `Limit must be ${STOREFRONT_MAX_PAGE_SIZE} or less`)
    .optional()
    .default(STOREFRONT_PRODUCTS_PAGE_SIZE),
})

export type StorefrontCatalogQuery = z.infer<typeof storefrontCatalogQuerySchema>
