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
