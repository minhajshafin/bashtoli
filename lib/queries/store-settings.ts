import { unstable_cache } from 'next/cache'
import { createPublicClient } from '@/lib/supabase/server'
import {
  DEFAULT_LOW_STOCK_THRESHOLD,
  parseLowStockThreshold,
} from '@/lib/constants/low-stock'

/**
 * Returns true when PostgREST/Postgres reports that `public.store_settings`
 * has not yet been created or reloaded (zero-downtime pre-migration fallback).
 */
export function isMissingStoreSettingsError(
  error: { code?: string | null; message?: string | null } | null | undefined,
): boolean {
  if (!error) return false
  if (error.code === 'PGRST205' || error.code === '42P01') {
    return true
  }
  const msg = (error.message ?? '').toLowerCase()
  return msg.includes('store_settings') && (msg.includes('schema cache') || msg.includes('does not exist'))
}

const getCachedLowStockThreshold = unstable_cache(
  async (): Promise<number> => {
    try {
      const supabase = createPublicClient()
      const { data, error } = await supabase
        .from('store_settings')
        .select('low_stock_threshold')
        .eq('id', 1)
        .maybeSingle()

      if (error) {
        if (!isMissingStoreSettingsError(error)) {
          console.error('Error fetching store_settings threshold:', error)
        }
        return DEFAULT_LOW_STOCK_THRESHOLD
      }

      if (!data) {
        return DEFAULT_LOW_STOCK_THRESHOLD
      }

      return parseLowStockThreshold(data.low_stock_threshold)
    } catch (err) {
      console.error('Unexpected error fetching low_stock_threshold:', err)
      return DEFAULT_LOW_STOCK_THRESHOLD
    }
  },
  ['store-low-stock-threshold'],
  {
    tags: ['store-settings'],
    revalidate: 3600,
  },
)

/**
 * Returns the persisted low-stock alert threshold, falling back to DEFAULT_LOW_STOCK_THRESHOLD (5)
 * if migration 009 has not yet been applied.
 */
export async function getLowStockThreshold(): Promise<number> {
  return getCachedLowStockThreshold()
}
