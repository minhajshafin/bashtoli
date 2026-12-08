import type { BulkProductPriceMode } from '@/lib/validations/product'

export const MIN_PRODUCT_PRICE = 0
export const MAX_PRODUCT_PRICE = 1000000

/**
 * Computes the next price for a bulk price adjustment.
 * Integer rounding applies only to relative adjustments (`adjust_amount` / `adjust_percent`)
 * so exact prices entered in `set` mode preserve their decimals.
 */
export function computeAdjustedPrice(
  currentPrice: number,
  mode: BulkProductPriceMode,
  value: number,
  roundToInteger = true
): number {
  let raw: number
  if (mode === 'set') {
    raw = value
  } else if (mode === 'adjust_amount') {
    raw = currentPrice + value
  } else {
    raw = currentPrice * (1 + value / 100)
  }

  if (roundToInteger && mode !== 'set') {
    return Math.round(raw)
  }

  return Math.round(raw * 100) / 100
}
