export const DEFAULT_LOW_STOCK_THRESHOLD = 5
export const MIN_LOW_STOCK_THRESHOLD = 0
export const MAX_LOW_STOCK_THRESHOLD = 100

/**
 * Parses and clamps a low-stock threshold input to an integer in [0, 100].
 * Falls back to DEFAULT_LOW_STOCK_THRESHOLD when missing, negative, or non-numeric.
 */
export function parseLowStockThreshold(
  value: string | number | null | undefined,
): number {
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < MIN_LOW_STOCK_THRESHOLD) {
      return DEFAULT_LOW_STOCK_THRESHOLD
    }
    return Math.min(MAX_LOW_STOCK_THRESHOLD, Math.trunc(value))
  }

  const trimmed = (value ?? '').trim()
  if (!/^-?\d+$/.test(trimmed)) {
    return DEFAULT_LOW_STOCK_THRESHOLD
  }

  const parsed = Number.parseInt(trimmed, 10)
  if (!Number.isFinite(parsed) || parsed < MIN_LOW_STOCK_THRESHOLD) {
    return DEFAULT_LOW_STOCK_THRESHOLD
  }

  return Math.min(MAX_LOW_STOCK_THRESHOLD, parsed)
}

export type StorefrontStockSummary = {
  totalStock: number
  isSoldOut: boolean
  isLowStock: boolean
  activeVariantCount: number
}

/**
 * Summarizes sellable inventory across active variants for storefront badges.
 */
export function getStorefrontStockSummary(
  variants: ReadonlyArray<{ active?: boolean | null; stock_qty: number | null }>,
  threshold = DEFAULT_LOW_STOCK_THRESHOLD,
): StorefrontStockSummary {
  const activeVariants = variants.filter((v) => v.active !== false)
  const totalStock = activeVariants.reduce(
    (sum, v) => sum + Math.max(0, Number(v.stock_qty) || 0),
    0,
  )
  const activeVariantCount = activeVariants.length
  const isSoldOut = activeVariantCount > 0 && totalStock === 0
  const isLowStock =
    activeVariantCount > 0 && totalStock > 0 && totalStock <= threshold

  return {
    totalStock,
    isSoldOut,
    isLowStock,
    activeVariantCount,
  }
}
