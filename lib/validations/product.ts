import { z } from 'zod'

const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

export const createProductSchema = z.object({
  name: z
    .string()
    .min(1, 'Name is required')
    .max(150, 'Name must be 150 characters or fewer'),
  slug: z
    .string()
    .min(1, 'Slug is required')
    .max(150, 'Slug must be 150 characters or fewer')
    .regex(
      slugPattern,
      'Slug may only contain lowercase letters, numbers, and hyphens (e.g. fine-bamboo-table)',
    ),
  description: z
    .string()
    .max(1000, 'Description must be 1000 characters or fewer')
    .nullable()
    .optional()
    .or(z.literal('').transform(() => null)),
  category_id: z
    .string()
    .uuid('Invalid category selected')
    .nullable()
    .optional()
    .or(z.literal('').transform(() => null)),
  category_ids: z
    .array(z.string().uuid('Invalid category selected'))
    .optional()
    .default([])
    .transform((ids) => Array.from(new Set(ids))),
  base_price: z.coerce
    .number('Base price must be a number')
    .min(0, 'Base price must be 0 or greater')
    .max(1000000, 'Base price must be 1,000,000 or less'),
  active: z.preprocess(
    (val) => val === 'true' || val === 'on' || val === true,
    z.boolean()
  ),
  featured: z.preprocess(
    (val) => val === 'true' || val === 'on' || val === true,
    z.boolean()
  ),
  initial_stock_qty: z.coerce
    .number()
    .int('Stock must be a whole number')
    .min(0, 'Stock must be 0 or greater')
    .max(100000, 'Stock must be 100,000 or less')
    .default(0)
    .optional(),
})

export const updateProductSchema = createProductSchema.extend({
  id: z.string().uuid('Invalid product ID'),
})

export const bulkProductSelectionSchema = z.discriminatedUnion('scope', [
  z.object({
    scope: z.literal('ids'),
    productIds: z
      .array(z.string().uuid('Invalid product ID'))
      .min(1, 'Select at least one product.')
      .max(500, 'Cannot process more than 500 products at once.'),
  }),
  z.object({
    scope: z.literal('filter'),
    status: z.enum(['all', 'active', 'draft']).default('all'),
    search: z.string().max(150).optional().default(''),
    category: z.string().max(150).optional().default(''),
    excludedIds: z
      .array(z.string().uuid('Invalid product ID'))
      .max(500)
      .optional()
      .default([]),
  }),
])

export const bulkProductStatusSchema = z.object({
  selection: bulkProductSelectionSchema,
  active: z.boolean(),
})

export const bulkProductFeaturedSchema = z.object({
  selection: bulkProductSelectionSchema,
  featured: z.boolean(),
})

export const bulkProductPriceModeSchema = z.enum([
  'set',
  'adjust_amount',
  'adjust_percent',
])

export const bulkProductPriceSchema = z
  .object({
    selection: bulkProductSelectionSchema,
    mode: bulkProductPriceModeSchema,
    value: z.coerce
      .number('Price value must be a number')
      .finite('Price value must be finite'),
    roundToInteger: z.boolean().optional().default(true),
    updateAllVariants: z.boolean().optional().default(false),
  })
  .refine(
    (data) => data.mode !== 'set' || (data.value >= 0 && data.value <= 1000000),
    {
      message: 'Exact price must be between 0 and 1,000,000.',
      path: ['value'],
    }
  )
  .refine(
    (data) => data.mode !== 'adjust_percent' || (data.value > -100 && data.value <= 1000),
    {
      message: 'Percentage adjustment must be greater than -100% and at most 1000%.',
      path: ['value'],
    }
  )
  .refine(
    (data) =>
      data.mode !== 'adjust_amount' ||
      (data.value >= -1000000 && data.value <= 1000000),
    {
      message: 'Amount adjustment must be between -1,000,000 and 1,000,000.',
      path: ['value'],
    }
  )

export const bulkProductDeleteSchema = z.object({
  selection: bulkProductSelectionSchema,
})

export const bulkProductCategoryModeSchema = z.enum(['add', 'replace', 'remove'])

export const bulkProductCategoriesSchema = z
  .object({
    selection: bulkProductSelectionSchema,
    mode: bulkProductCategoryModeSchema,
    categoryIds: z
      .array(z.string().uuid('Invalid category selected'))
      .max(50, 'Cannot assign more than 50 categories at once.')
      .transform((ids) => Array.from(new Set(ids))),
  })
  .refine(
    (data) => data.mode === 'replace' || data.categoryIds.length > 0,
    {
      message: 'Select at least one category.',
      path: ['categoryIds'],
    }
  )

export type CreateProductInput = z.infer<typeof createProductSchema>
export type UpdateProductInput = z.infer<typeof updateProductSchema>
export type BulkProductSelection = z.infer<typeof bulkProductSelectionSchema>
export type BulkProductSelectionInput = z.input<typeof bulkProductSelectionSchema>
export type BulkProductStatusInput = z.input<typeof bulkProductStatusSchema>
export type BulkProductFeaturedInput = z.input<typeof bulkProductFeaturedSchema>
export type BulkProductPriceMode = z.infer<typeof bulkProductPriceModeSchema>
export type BulkProductPriceInput = z.input<typeof bulkProductPriceSchema>
export type BulkProductDeleteInput = z.input<typeof bulkProductDeleteSchema>
export type BulkProductCategoryMode = z.infer<typeof bulkProductCategoryModeSchema>
export type BulkProductCategoriesInput = z.input<typeof bulkProductCategoriesSchema>
