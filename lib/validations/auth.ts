import { z } from 'zod'

const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email('Please enter a valid email address')

const passwordPolicySchema = z
  .string()
  .min(8, 'Password must be at least 8 characters long')
  .max(72, 'Password is too long')

/**
 * Validation schema for 6- to 8-digit numeric email OTP codes.
 * Strips whitespace and hyphens before validating length and digits.
 */
export const otpTokenSchema = z
  .string()
  .transform((val) => val.replace(/[\s-]+/g, '').trim())
  .refine((val) => /^\d{6,8}$/.test(val), {
    message: 'Please enter the 6- to 8-digit verification code',
  })

/**
 * Validation schema for customer and admin logins.
 */
export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Password is required'),
})

/**
 * Validation schema for customer signups.
 * Enforces name requirements, valid emails, and at least 8 password characters.
 */
export const signupSchema = z
  .object({
    fullName: z
      .string()
      .trim()
      .min(2, 'Full name must be at least 2 characters long')
      .max(64, 'Full name is too long'),
    email: emailSchema,
    password: passwordPolicySchema,
    confirmPassword: z.string().min(1, 'Please confirm your password'),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  })

/**
 * Validation schema for verifying an email OTP (signup confirmation or recovery).
 */
export const verifyEmailOtpSchema = z.object({
  email: emailSchema,
  token: otpTokenSchema,
})

/**
 * Validation schema for resending an email OTP.
 */
export const resendEmailOtpSchema = z.object({
  email: emailSchema,
})

/**
 * Validation schema for forgot password email submission.
 */
export const forgotPasswordSchema = z.object({
  email: emailSchema,
})

/**
 * Validation schema for setting a new password.
 */
export const resetPasswordSchema = z
  .object({
    password: passwordPolicySchema,
    confirmPassword: z.string().min(1, 'Please confirm your password'),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  })
