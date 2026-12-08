'use server'

import { createClient, createAdminClient } from '@/lib/supabase/server'
import {
  bulkOrderStatusSchema,
  orderStatusSchema,
  type BulkOrderStatusInput,
} from '@/lib/validations/order-status'
import { resend } from '@/lib/email/resend'
import { OrderStatusUpdateEmail } from '@/lib/email/templates/order-status-update'
import { assertStaffOrAdmin } from '@/lib/actions/admin-guard'
import { revalidatePath, updateTag } from 'next/cache'
import React from 'react'
import type { Database } from '@/lib/supabase/database.types'

type StatusType = 'pending' | 'confirmed' | 'shipped' | 'out_for_delivery' | 'delivered' | 'cancelled'
type OrderRow = Database['public']['Tables']['orders']['Row']

export type BulkOrderStatusResult = {
  error: string | null
  updatedCount?: number
  unchangedCount?: number
  skippedCount?: number
  skippedOrderNumbers?: string[]
}

/**
 * Helper to check if a status transition is valid based on PRD workflow rules:
 * pending → confirmed → shipped → out_for_delivery (optional) → delivered
 * Any of pending/confirmed/shipped/out_for_delivery → cancelled
 */
function isValidTransition(current: StatusType, next: StatusType): boolean {
  if (current === next) return true

  // Final states cannot transition to anything else
  if (current === 'delivered' || current === 'cancelled') return false

  // Cancellation is allowed from any active state
  if (next === 'cancelled') return true

  switch (current) {
    case 'pending':
      return next === 'confirmed'
    case 'confirmed':
      return next === 'shipped'
    case 'shipped':
      return next === 'out_for_delivery' || next === 'delivered'
    case 'out_for_delivery':
      return next === 'delivered'
    default:
      return false
  }
}

function revalidateRestockedCatalogPaths(productIds: Iterable<string>): void {
  updateTag('products')
  updateTag('featured-products')
  updateTag('categories')
  revalidatePath('/products')
  revalidatePath('/')
  revalidatePath('/admin')
  revalidatePath('/admin/products')

  for (const productId of productIds) {
    if (productId) {
      revalidatePath(`/admin/products/${productId}`)
    }
  }
}

async function applyOrderStatusTransition(params: {
  adminDb: ReturnType<typeof createAdminClient>
  order: OrderRow
  nextStatus: StatusType
  userId: string
}): Promise<{
  outcome: 'updated' | 'unchanged' | 'invalid_transition'
  errorMessage?: string
  restockedProductIds: string[]
}> {
  const { adminDb, order, nextStatus, userId } = params
  const currentStatus = order.status as StatusType

  if (!isValidTransition(currentStatus, nextStatus)) {
    return {
      outcome: 'invalid_transition',
      errorMessage: `Invalid transition from ${currentStatus.replace(/_/g, ' ')} to ${nextStatus.replace(/_/g, ' ')}.`,
      restockedProductIds: [],
    }
  }

  if (currentStatus === nextStatus) {
    return { outcome: 'unchanged', restockedProductIds: [] }
  }

  const { error: updateError } = await adminDb
    .from('orders')
    .update({ status: nextStatus })
    .eq('id', order.id)

  if (updateError) throw updateError

  const { error: historyError } = await adminDb
    .from('order_status_history')
    .insert({
      order_id: order.id,
      status: nextStatus,
      changed_by: userId,
    })

  if (historyError) {
    console.error('Failed to log order status history:', historyError)
  }

  const restockedProductIds: string[] = []
  if (nextStatus === 'cancelled') {
    const { data: items, error: itemsError } = await adminDb
      .from('order_items')
      .select('variant_id, qty, product_id')
      .eq('order_id', order.id)

    if (itemsError) throw itemsError

    for (const item of items || []) {
      // Atomic increment — no read-modify-write race condition
      const { error: stockError } = await adminDb.rpc('increment_stock', {
        p_variant_id: item.variant_id,
        p_qty: item.qty,
      })

      if (stockError) {
        console.error(
          `Failed to restock variant ${item.variant_id} during status update:`,
          stockError
        )
      }
      if (item.product_id) {
        restockedProductIds.push(item.product_id)
      }
    }
  }

  if (['confirmed', 'shipped', 'delivered'].includes(nextStatus)) {
    const customerEmail = order.guest_email || null
    if (customerEmail && customerEmail.trim() !== '') {
      if (resend) {
        resend.emails
          .send({
            from: 'Bashtoli <orders@bashtoli.com>',
            to: customerEmail,
            subject: `Update on your Bashtoli Order ${order.order_number}`,
            react: React.createElement(OrderStatusUpdateEmail, {
              orderNumber: order.order_number,
              accessToken: order.access_token,
              customerName: order.customer_name,
              status: nextStatus as 'confirmed' | 'shipped' | 'delivered',
              address: order.address,
              total: Number(order.total),
            }),
          })
          .then((res) => {
            if (res.error) {
              console.error(
                `[Resend Error] Status email notify failed for ${order.order_number}:`,
                res.error
              )
            } else {
              console.log(
                `[Resend Success] Status email sent to ${customerEmail}: ID ${res.data?.id}`
              )
            }
          })
          .catch((err) => {
            console.error(
              `[Resend Exception] Status email notify exception for ${order.order_number}:`,
              err
            )
          })
      } else {
        console.warn(
          `[Email Warning] Resend not configured. Skipped sending status email update for ${order.order_number}.`
        )
      }
    }
  }

  revalidatePath(`/admin/orders/${order.id}`)
  revalidatePath(`/order/${order.order_number}`)
  revalidatePath('/account/orders')

  return { outcome: 'updated', restockedProductIds }
}

/**
 * Server Action: Update Order Status (Admin/Staff only)
 * Performs Zod validation, enforces transition boundaries, records history logs,
 * restocks inventory if cancelled, and fires update notification emails.
 */
export async function updateOrderStatusAction(
  orderId: string,
  newStatus: string
): Promise<{ error: string | null; success?: boolean }> {
  const client = await createClient()

  // 1. Authenticate user & validate staff or admin role
  let userId: string
  try {
    userId = await assertStaffOrAdmin(client)
  } catch (err) {
    return {
      error: err instanceof Error ? err.message : 'Unauthorized: Admin or staff role required.',
    }
  }

  // 2. Validate request schema
  const parsed = orderStatusSchema.safeParse({ orderId, status: newStatus })
  if (!parsed.success) {
    return { error: parsed.error.flatten().fieldErrors.status?.[0] || 'Invalid inputs.' }
  }

  const nextStatus = parsed.data.status as StatusType

  // Use admin database client to bypass RLS on order status & history mutations after explicit staff/admin auth check
  const adminDb = createAdminClient()

  try {
    const { data: order, error: orderError } = await adminDb
      .from('orders')
      .select('*')
      .eq('id', orderId)
      .maybeSingle()

    if (orderError || !order) {
      return { error: 'Order not found.' }
    }

    const result = await applyOrderStatusTransition({
      adminDb,
      order,
      nextStatus,
      userId,
    })

    if (result.outcome === 'invalid_transition') {
      return { error: result.errorMessage ?? 'Invalid status transition.' }
    }

    if (result.outcome === 'updated' && nextStatus === 'cancelled') {
      revalidateRestockedCatalogPaths(result.restockedProductIds)
    }

    return { error: null, success: true }
  } catch (err) {
    console.error('Error updating order status action:', err)
    return { error: 'Failed to update order status. Please try again.' }
  }
}

/**
 * Server Action: Bulk-update status for selected orders (Admin/Staff only).
 * Enforces the order state machine per order, logs order_status_history,
 * restocks inventory on cancellation, and safely skips invalid transitions.
 */
export async function bulkUpdateOrderStatusAction(
  input: BulkOrderStatusInput
): Promise<BulkOrderStatusResult> {
  const client = await createClient()

  let userId: string
  try {
    userId = await assertStaffOrAdmin(client)
  } catch (err) {
    return {
      error: err instanceof Error ? err.message : 'Unauthorized: Admin or staff role required.',
    }
  }

  const parsed = bulkOrderStatusSchema.safeParse(input)
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? 'Invalid bulk order status payload.' }
  }

  const { orderIds, status: nextStatus } = parsed.data
  // Use admin database client to update orders/history/stock after explicit staff/admin authorization check
  const adminDb = createAdminClient()

  try {
    const { data: orders, error: fetchError } = await adminDb
      .from('orders')
      .select('*')
      .in('id', orderIds)

    if (fetchError) {
      throw fetchError
    }

    if (!orders || orders.length === 0) {
      return { error: 'No matching orders found.' }
    }

    let updatedCount = 0
    let unchangedCount = 0
    const skippedOrderNumbers: string[] = []
    const restockedProductIds = new Set<string>()

    for (const order of orders) {
      const res = await applyOrderStatusTransition({
        adminDb,
        order,
        nextStatus,
        userId,
      })

      if (res.outcome === 'updated') {
        updatedCount += 1
        for (const pid of res.restockedProductIds) {
          restockedProductIds.add(pid)
        }
      } else if (res.outcome === 'unchanged') {
        unchangedCount += 1
      } else {
        skippedOrderNumbers.push(order.order_number)
      }
    }

    if (updatedCount > 0) {
      revalidatePath('/admin/orders')
      if (nextStatus === 'cancelled') {
        revalidateRestockedCatalogPaths(restockedProductIds)
      }
    }

    return {
      error: null,
      updatedCount,
      unchangedCount,
      skippedCount: skippedOrderNumbers.length,
      skippedOrderNumbers,
    }
  } catch (err) {
    console.error('Error bulk updating order statuses:', err)
    return { error: 'Failed to update selected orders. Please try again.' }
  }
}
