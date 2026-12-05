import { z } from 'zod'
import {
  MIN_LOW_STOCK_THRESHOLD,
  MAX_LOW_STOCK_THRESHOLD,
} from '@/lib/constants/low-stock'

export const lowStockThresholdSchema = z.preprocess(
  (value) => {
    if (typeof value === 'string' && value.trim() === '') {
      return undefined
    }
    return value
  },
  z.coerce
    .number({ message: 'Threshold must be a valid number.' })
    .int('Threshold must be a whole number.')
    .min(MIN_LOW_STOCK_THRESHOLD, `Threshold must be at least ${MIN_LOW_STOCK_THRESHOLD}.`)
    .max(MAX_LOW_STOCK_THRESHOLD, `Threshold cannot exceed ${MAX_LOW_STOCK_THRESHOLD}.`)
)
