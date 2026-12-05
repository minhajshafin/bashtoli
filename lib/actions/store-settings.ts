'use server'

import { revalidatePath, updateTag } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { assertStaffOrAdmin } from '@/lib/actions/admin-guard'
import { lowStockThresholdSchema } from '@/lib/validations/store-settings'
import { isMissingStoreSettingsError } from '@/lib/queries/store-settings'

export type UpdateLowStockThresholdResult = {
  success: boolean
  threshold?: number
  error?: string | null
}

/**
 * Server Action: Persist the store-wide low-stock alert threshold (Staff / Admin only).
 * Immediately expires the `store-settings` cache tag and revalidates admin & storefront views.
 */
export async function updateLowStockThresholdAction(
  thresholdInput: unknown,
): Promise<UpdateLowStockThresholdResult> {
  try {
    const supabase = await createClient()
    await assertStaffOrAdmin(supabase)

    const parsed = lowStockThresholdSchema.safeParse(thresholdInput)
    if (!parsed.success) {
      return {
        success: false,
        error: parsed.error.issues[0]?.message ?? 'Invalid threshold value.',
      }
    }

    const nextThreshold = parsed.data
    const { error } = await supabase
      .from('store_settings')
      .upsert(
        {
          id: 1,
          low_stock_threshold: nextThreshold,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'id' },
      )

    if (error) {
      if (isMissingStoreSettingsError(error)) {
        return {
          success: false,
          error:
            'Database setup required: run supabase/migrations/009_store_settings.sql before updating the threshold.',
        }
      }
      return { success: false, error: error.message }
    }

    updateTag('store-settings')
    revalidatePath('/admin')
    revalidatePath('/')
    revalidatePath('/products')
    revalidatePath('/products/[slug]', 'page')
    revalidatePath('/account/wishlist')

    return { success: true, threshold: nextThreshold, error: null }
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : 'Failed to save low-stock threshold.',
    }
  }
}
