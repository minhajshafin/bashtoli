import { z } from 'zod'

/**
 * Validation schema for customer saved addresses.
 */
export const addressSchema = z.object({
  label: z
    .string()
    .min(2, 'Label must be at least 2 characters long (e.g. Home, Work)')
    .max(30, 'Label is too long')
    .transform((val) => val.trim()),
  full_address: z
    .string()
    .min(10, 'Please enter a complete address (minimum 10 characters)')
    .max(250, 'Address is too long')
    .transform((val) => val.trim()),
  phone: z
    .string()
    .transform((val) =>
      val.replace(/[\s()-]+/g, '').replace(/^(?:\+?880)(1[3-9]\d{8})$/, '0$1')
    )
    .refine((val) => /^01[3-9]\d{8}$/.test(val), {
      message: 'Please enter a valid Bangladeshi phone number (e.g. 01712345678)',
    }),
  is_default: z.boolean().default(false),
})
