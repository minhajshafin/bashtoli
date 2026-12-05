import { createClient } from '@/lib/supabase/server'
import type { Database } from '@/lib/supabase/database.types'
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  DEFAULT_LOW_STOCK_THRESHOLD,
  parseLowStockThreshold,
} from '@/lib/constants/low-stock'

export type DashboardMetrics = {
  todayOrderCount: number
  todayRevenue: number
  pendingOrderCount: number
  lowStockCount: number
  error?: string | null
}

export type LowStockItem = {
  id: string
  product_id: string
  product_name: string
  sku: string | null
  stock_qty: number
  option_values: Record<string, unknown> | null
}

export type LowStockAlertsResult = {
  items: LowStockItem[]
  error: string | null
}

function getQueryErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) {
    return err.message
  }
  if (
    typeof err === 'object' &&
    err !== null &&
    'message' in err &&
    typeof (err as { message: unknown }).message === 'string'
  ) {
    return (err as { message: string }).message || fallback
  }
  return fallback
}

/**
 * Asserts that the authenticated user is staff or admin.
 */
async function verifyAdminAccess(supabase: SupabaseClient<Database>): Promise<boolean> {
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) return false

  const { data: profile } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', user.id)
    .maybeSingle()

  return profile?.role === 'staff' || profile?.role === 'admin'
}

/**
 * Fetches dashboard counts metrics for order totals and low stock items.
 */
export async function fetchDashboardMetrics(
  threshold = DEFAULT_LOW_STOCK_THRESHOLD,
): Promise<DashboardMetrics> {
  const supabase = await createClient()
  const isAdmin = await verifyAdminAccess(supabase)

  if (!isAdmin) {
    throw new Error('Unauthorized: Admin access required.')
  }

  const safeThreshold = parseLowStockThreshold(threshold)

  try {
    // 1. Fetch Today's Order Count (created on or after 00:00 today in local/server time)
    const today = new Date()
    today.setHours(0, 0, 0, 0)

    const { count: todayOrderCount, error: todayError } = await supabase
      .from('orders')
      .select('*', { count: 'exact', head: true })
      .gte('created_at', today.toISOString())

    if (todayError) throw todayError

    // 1b. Today's revenue — sum totals of non-cancelled orders placed today
    const { data: todayOrderTotals, error: revenueError } = await supabase
      .from('orders')
      .select('total')
      .gte('created_at', today.toISOString())
      .neq('status', 'cancelled')

    if (revenueError) throw revenueError

    const todayRevenue = (todayOrderTotals || []).reduce(
      (sum, o) => sum + Number(o.total),
      0,
    )

    // 2. Fetch Pending Order Count
    const { count: pendingOrderCount, error: pendingError } = await supabase
      .from('orders')
      .select('*', { count: 'exact', head: true })
      .eq('status', 'pending')

    if (pendingError) throw pendingError

    // 3. Fetch Low-Stock Count (active variants of active products at or below threshold)
    const { count: lowStockCount, error: lowStockError } = await supabase
      .from('product_variants')
      .select('id, products!inner(id)', { count: 'exact', head: true })
      .eq('active', true)
      .eq('products.active', true)
      .lte('stock_qty', safeThreshold)

    if (lowStockError) throw lowStockError

    return {
      todayOrderCount: todayOrderCount || 0,
      todayRevenue,
      pendingOrderCount: pendingOrderCount || 0,
      lowStockCount: lowStockCount || 0,
    }
  } catch (err) {
    console.error('Error fetching dashboard metrics query:', err)
    return {
      todayOrderCount: 0,
      todayRevenue: 0,
      pendingOrderCount: 0,
      lowStockCount: 0,
      error: getQueryErrorMessage(err, 'Failed to load dashboard metrics.'),
    }
  }
}

/**
 * Fetches active low-stock variants belonging to published products, sorted lowest stock first,
 * along with any query error so the dashboard never masks failures as healthy stock.
 */
export async function fetchLowStockAlerts(
  threshold = DEFAULT_LOW_STOCK_THRESHOLD,
): Promise<LowStockAlertsResult> {
  const supabase = await createClient()
  const isAdmin = await verifyAdminAccess(supabase)

  if (!isAdmin) {
    throw new Error('Unauthorized: Admin access required.')
  }

  const safeThreshold = parseLowStockThreshold(threshold)

  try {
    const { data: variants, error } = await supabase
      .from('product_variants')
      .select(`
        id,
        product_id,
        sku,
        stock_qty,
        option_values,
        products!inner (
          name
        )
      `)
      .eq('active', true)
      .eq('products.active', true)
      .lte('stock_qty', safeThreshold)
      .order('stock_qty', { ascending: true })
      .order('id', { ascending: true })

    if (error) throw error

    type VariantQueryRow = {
      id: string
      product_id: string
      sku: string | null
      stock_qty: number
      option_values: Record<string, unknown> | null
      products: {
        name: string
      } | null
    }

    const items = ((variants as unknown as VariantQueryRow[]) || []).map((v) => ({
      id: v.id,
      product_id: v.product_id,
      product_name: v.products?.name || 'Unknown Product',
      sku: v.sku,
      stock_qty: v.stock_qty,
      option_values: v.option_values,
    }))

    return { items, error: null }
  } catch (err) {
    console.error('Error fetching low stock list query:', err)
    return {
      items: [],
      error: getQueryErrorMessage(err, 'Failed to load low stock alerts.'),
    }
  }
}

/**
 * Fetches a list of active low-stock variants, sorted by lowest stock first.
 */
export async function fetchLowStockList(
  threshold = DEFAULT_LOW_STOCK_THRESHOLD,
): Promise<LowStockItem[]> {
  const { items } = await fetchLowStockAlerts(threshold)
  return items
}
