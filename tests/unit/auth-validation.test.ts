import { describe, it, expect } from 'vitest'
import {
  loginSchema,
  signupSchema,
  otpTokenSchema,
  verifyEmailOtpSchema,
  resendEmailOtpSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
} from '@/lib/validations/auth'

describe('Auth Validation Schemas', () => {
  describe('loginSchema', () => {
    it('accepts valid credentials', () => {
      const res = loginSchema.safeParse({
        email: 'customer@example.com',
        password: 'ValidPassword123!',
      })
      expect(res.success).toBe(true)
    })

    it('rejects invalid email formats', () => {
      const res = loginSchema.safeParse({
        email: 'invalid-email',
        password: 'ValidPassword123!',
      })
      expect(res.success).toBe(false)
      if (!res.success) {
        expect(res.error.flatten().fieldErrors.email).toContain(
          'Please enter a valid email address'
        )
      }
    })

    it('rejects empty password', () => {
      const res = loginSchema.safeParse({
        email: 'customer@example.com',
        password: '',
      })
      expect(res.success).toBe(false)
      if (!res.success) {
        expect(res.error.flatten().fieldErrors.password).toContain(
          'Password is required'
        )
      }
    })
  })

  describe('signupSchema', () => {
    it('accepts valid customer registration details and transforms email/name', () => {
      const res = signupSchema.safeParse({
        fullName: '  Nafis Fuad  ',
        email: '  NAFIS@Example.COM ',
        password: 'SecurePassword123!',
        confirmPassword: 'SecurePassword123!',
      })
      expect(res.success).toBe(true)
      if (res.success) {
        expect(res.data.fullName).toBe('Nafis Fuad')
        expect(res.data.email).toBe('nafis@example.com')
      }
    })

    it('rejects names shorter than 2 characters', () => {
      const res = signupSchema.safeParse({
        fullName: 'A',
        email: 'nafis@example.com',
        password: 'SecurePassword123!',
        confirmPassword: 'SecurePassword123!',
      })
      expect(res.success).toBe(false)
      if (!res.success) {
        expect(res.error.flatten().fieldErrors.fullName).toContain(
          'Full name must be at least 2 characters long'
        )
      }
    })

    it('rejects passwords shorter than 8 characters', () => {
      const res = signupSchema.safeParse({
        fullName: 'Nafis Fuad',
        email: 'nafis@example.com',
        password: 'short',
        confirmPassword: 'short',
      })
      expect(res.success).toBe(false)
      if (!res.success) {
        expect(res.error.flatten().fieldErrors.password).toContain(
          'Password must be at least 8 characters long'
        )
      }
    })

    it('rejects mismatched password and confirmation', () => {
      const res = signupSchema.safeParse({
        fullName: 'Nafis Fuad',
        email: 'nafis@example.com',
        password: 'SecurePassword123!',
        confirmPassword: 'DifferentPassword456!',
      })
      expect(res.success).toBe(false)
      if (!res.success) {
        expect(res.error.flatten().fieldErrors.confirmPassword).toContain(
          'Passwords do not match'
        )
      }
    })
  })

  describe('forgotPasswordSchema', () => {
    it('accepts and normalizes valid emails', () => {
      const res = forgotPasswordSchema.safeParse({
        email: '  TEST.USER@GMAIL.COM  ',
      })
      expect(res.success).toBe(true)
      if (res.success) {
        expect(res.data.email).toBe('test.user@gmail.com')
      }
    })

    it('rejects empty and malformed emails', () => {
      const resEmpty = forgotPasswordSchema.safeParse({ email: '' })
      expect(resEmpty.success).toBe(false)

      const resMalformed = forgotPasswordSchema.safeParse({ email: 'notanemail' })
      expect(resMalformed.success).toBe(false)
    })
  })

  describe('resetPasswordSchema', () => {
    it('accepts valid matching passwords', () => {
      const res = resetPasswordSchema.safeParse({
        password: 'BrandNewPassword123',
        confirmPassword: 'BrandNewPassword123',
      })
      expect(res.success).toBe(true)
    })

    it('rejects mismatched confirmation password', () => {
      const res = resetPasswordSchema.safeParse({
        password: 'BrandNewPassword123',
        confirmPassword: 'TypoInPassword123',
      })
      expect(res.success).toBe(false)
      if (!res.success) {
        expect(res.error.flatten().fieldErrors.confirmPassword).toContain(
          'Passwords do not match'
        )
      }
    })

    it('rejects password below minimum length', () => {
      const res = resetPasswordSchema.safeParse({
        password: '1234',
        confirmPassword: '1234',
      })
      expect(res.success).toBe(false)
      if (!res.success) {
        expect(res.error.flatten().fieldErrors.password).toContain(
          'Password must be at least 8 characters long'
        )
      }
    })
  })

  describe('otpTokenSchema & verifyEmailOtpSchema', () => {
    it('accepts 6- to 8-digit codes and strips whitespace/hyphens', () => {
      const res6 = otpTokenSchema.safeParse('123456')
      expect(res6.success).toBe(true)
      if (res6.success) expect(res6.data).toBe('123456')

      const resFormatted = otpTokenSchema.safeParse('123 456-78')
      expect(resFormatted.success).toBe(true)
      if (resFormatted.success) expect(resFormatted.data).toBe('12345678')
    })

    it('rejects non-numeric, short, or overly long OTP codes', () => {
      expect(otpTokenSchema.safeParse('12345').success).toBe(false)
      expect(otpTokenSchema.safeParse('123456789').success).toBe(false)
      expect(otpTokenSchema.safeParse('12ab56').success).toBe(false)
    })

    it('validates and normalizes email + OTP pairs', () => {
      const res = verifyEmailOtpSchema.safeParse({
        email: '  Customer@Example.COM ',
        token: '042 918',
      })
      expect(res.success).toBe(true)
      if (res.success) {
        expect(res.data.email).toBe('customer@example.com')
        expect(res.data.token).toBe('042918')
      }
    })

    it('validates resendEmailOtpSchema', () => {
      const valid = resendEmailOtpSchema.safeParse({ email: ' User@Example.com ' })
      expect(valid.success).toBe(true)
      if (valid.success) expect(valid.data.email).toBe('user@example.com')

      expect(resendEmailOtpSchema.safeParse({ email: 'bad' }).success).toBe(false)
    })
  })
})
