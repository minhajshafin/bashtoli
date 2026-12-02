import { z } from 'zod'

export const promoteUserSchema = z.object({
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email('Please enter a valid email address.'),
})

export const demoteUserSchema = z.object({
  userId: z.string().uuid('Invalid user ID format.'),
})
