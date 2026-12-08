import { z } from 'zod'

export const orderStatusSchema = z.object({
  orderId: z.string().uuid('Invalid order ID format.'),
  status: z.enum([
    'pending',
    'confirmed',
    'shipped',
    'out_for_delivery',
    'delivered',
    'cancelled',
  ], {
    message: 'Invalid order status option.',
  }),
})

export const bulkOrderStatusSchema = z.object({
  orderIds: z
    .array(z.string().uuid('Invalid order ID format.'))
    .min(1, 'Select at least one order.')
    .max(100, 'Cannot update more than 100 orders at once.')
    .transform((ids) => Array.from(new Set(ids))),
  status: z.enum(
    ['confirmed', 'shipped', 'out_for_delivery', 'delivered', 'cancelled'],
    { message: 'Invalid order status option.' }
  ),
})

export type BulkOrderStatusInput = z.input<typeof bulkOrderStatusSchema>
