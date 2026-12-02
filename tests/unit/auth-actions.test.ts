import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  loginAction,
  signupAction,
  verifySignupOtpAction,
  resendSignupOtpAction,
  forgotPasswordAction,
  resendRecoveryOtpAction,
  verifyRecoveryOtpAction,
  resetPasswordAction,
} from '@/lib/actions/auth'

const mockSignInWithPassword = vi.fn()
const mockSignUp = vi.fn()
const mockVerifyOtp = vi.fn()
const mockResend = vi.fn()
const mockResetPasswordForEmail = vi.fn()
const mockUpdateUser = vi.fn()
const mockSignOut = vi.fn()
const mockProfileMaybeSingle = vi.fn()
const mockRedirect = vi.fn((url: string) => {
  throw new Error(`NEXT_REDIRECT:${url}`)
})

const mockCreateClient = vi.fn()
const mockCreateImplicitAuthClient = vi.fn()
const mockCheckAuthRateLimit = vi.fn()
const mockCheckOtpSendRateLimit = vi.fn()
const mockCheckOtpVerifyRateLimit = vi.fn()

vi.mock('next/headers', () => ({
  headers: vi.fn(async () => new Headers({ host: 'localhost:3000' })),
}))

vi.mock('next/navigation', () => ({
  redirect: (url: string) => mockRedirect(url),
}))

vi.mock('@/lib/supabase/rate-limit', () => ({
  checkAuthRateLimit: (...args: unknown[]) => mockCheckAuthRateLimit(...args),
  checkOtpSendRateLimit: (...args: unknown[]) => mockCheckOtpSendRateLimit(...args),
  checkOtpVerifyRateLimit: (...args: unknown[]) => mockCheckOtpVerifyRateLimit(...args),
}))

vi.mock('@/lib/supabase/server', () => ({
  createClient: (...args: unknown[]) => mockCreateClient(...args),
  createImplicitAuthClient: (...args: unknown[]) => mockCreateImplicitAuthClient(...args),
}))

describe('Auth OTP & password server actions (lib/actions/auth.ts)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv('NODE_ENV', 'development')
    mockCheckAuthRateLimit.mockResolvedValue({ limited: false })
    mockCheckOtpSendRateLimit.mockResolvedValue({ limited: false })
    mockCheckOtpVerifyRateLimit.mockResolvedValue({ limited: false })

    mockSignInWithPassword.mockResolvedValue({ data: { user: null }, error: null })
    mockSignUp.mockResolvedValue({ data: { user: { id: 'user-1' }, session: null }, error: null })
    mockVerifyOtp.mockResolvedValue({ data: { user: { id: 'user-1' }, session: {} }, error: null })
    mockResend.mockResolvedValue({ data: {}, error: null })
    mockResetPasswordForEmail.mockResolvedValue({ data: {}, error: null })
    mockUpdateUser.mockResolvedValue({ data: { user: {} }, error: null })
    mockSignOut.mockResolvedValue({ error: null })
    mockProfileMaybeSingle.mockResolvedValue({ data: { role: 'customer' }, error: null })

    mockCreateClient.mockResolvedValue({
      auth: {
        signInWithPassword: mockSignInWithPassword,
        signUp: mockSignUp,
        verifyOtp: mockVerifyOtp,
        updateUser: mockUpdateUser,
        signOut: mockSignOut,
      },
      from: () => ({
        select: () => ({
          eq: () => ({
            maybeSingle: mockProfileMaybeSingle,
          }),
        }),
      }),
    })
    mockCreateImplicitAuthClient.mockReturnValue({
      auth: {
        resend: mockResend,
        resetPasswordForEmail: mockResetPasswordForEmail,
      },
    })
  })

  describe('loginAction', () => {
    it('flags unconfirmed accounts with needsVerification and normalized email', async () => {
      mockSignInWithPassword.mockResolvedValueOnce({
        data: { user: null },
        error: { message: 'Email not confirmed', code: 'email_not_confirmed', status: 400 },
      })

      const formData = new FormData()
      formData.set('email', 'Customer@Example.com')
      formData.set('password', 'Password123!')

      const res = await loginAction({ error: null }, formData)

      expect(res.needsVerification).toBe(true)
      expect(res.unconfirmedEmail).toBe('customer@example.com')
      expect(res.error).toContain('verify your email address')
    })
  })

  describe('signupAction & verifySignupOtpAction', () => {
    it('triggers signUp without PKCE emailRedirectTo and returns email for OTP step', async () => {
      const formData = new FormData()
      formData.set('fullName', 'Minhaj Shafin')
      formData.set('email', 'Customer@Example.com')
      formData.set('password', 'SecurePass123!')
      formData.set('confirmPassword', 'SecurePass123!')

      const res = await signupAction({ error: null }, formData)

      expect(res).toEqual({ error: null, success: true, email: 'customer@example.com' })
      expect(mockSignUp).toHaveBeenCalledWith({
        email: 'customer@example.com',
        password: 'SecurePass123!',
        options: {
          data: {
            full_name: 'Minhaj Shafin',
          },
        },
      })
    })

    it('verifies signup OTP via type=email and redirects customer to /account', async () => {
      const formData = new FormData()
      formData.set('email', 'Customer@Example.com')
      formData.set('token', '123 456')

      await expect(verifySignupOtpAction({ error: null }, formData)).rejects.toThrow(
        'NEXT_REDIRECT:/account'
      )

      expect(mockCheckOtpVerifyRateLimit).toHaveBeenCalledWith('customer@example.com')
      expect(mockVerifyOtp).toHaveBeenCalledWith({
        email: 'customer@example.com',
        token: '123456',
        type: 'email',
      })
    })

    it('returns rate-limit error when OTP verification attempts exceed per-email limit', async () => {
      mockCheckOtpVerifyRateLimit.mockResolvedValueOnce({ limited: true, retryAfter: 300 })

      const formData = new FormData()
      formData.set('email', 'customer@example.com')
      formData.set('token', '123456')

      const res = await verifySignupOtpAction({ error: null }, formData)

      expect(res.error).toContain('Too many incorrect code attempts')
      expect(mockVerifyOtp).not.toHaveBeenCalled()
    })

    it('resends signup OTP using stateless client with anti-enumeration response', async () => {
      const formData = new FormData()
      formData.set('email', 'Customer@Example.com')

      const res = await resendSignupOtpAction({ error: null }, formData)

      expect(mockResend).toHaveBeenCalledWith({
        type: 'signup',
        email: 'customer@example.com',
      })
      expect(res.success).toBe(true)
      expect(res.error).toBeNull()
    })
  })

  describe('forgotPasswordAction, verifyRecoveryOtpAction & resendRecoveryOtpAction', () => {
    it('uses createImplicitAuthClient to send recovery OTP without relying on redirect links', async () => {
      const formData = new FormData()
      formData.set('email', 'Customer@Example.com')

      const res = await forgotPasswordAction({ error: null }, formData)

      expect(res).toEqual({ error: null, success: true, email: 'customer@example.com' })
      expect(mockCreateImplicitAuthClient).toHaveBeenCalledTimes(1)
      expect(mockCreateClient).not.toHaveBeenCalled()
      expect(mockResetPasswordForEmail).toHaveBeenCalledWith('customer@example.com')
    })

    it('surfaces rate limit errors from Supabase email sending', async () => {
      mockResetPasswordForEmail.mockResolvedValue({
        data: null,
        error: { message: 'Email rate limit exceeded', code: 'over_email_send_rate_limit', status: 429 },
      })

      const formData = new FormData()
      formData.set('email', 'customer@example.com')

      const res = await forgotPasswordAction({ error: null }, formData)

      expect(res.error).toBe(
        'Email rate limit exceeded. Please wait a few minutes before trying again.'
      )
    })

    it('verifies recovery OTP with type=recovery and marks verified=true', async () => {
      const formData = new FormData()
      formData.set('email', 'Customer@Example.com')
      formData.set('token', '654321')

      const res = await verifyRecoveryOtpAction({ error: null }, formData)

      expect(res).toEqual({
        error: null,
        verified: true,
        email: 'customer@example.com',
      })
      expect(mockVerifyOtp).toHaveBeenCalledWith({
        email: 'customer@example.com',
        token: '654321',
        type: 'recovery',
      })
    })

    it('maps invalid or expired recovery OTP errors to user-friendly message', async () => {
      mockVerifyOtp.mockResolvedValueOnce({
        data: { user: null, session: null },
        error: { message: 'Token has expired', code: 'otp_expired', status: 403 },
      })

      const formData = new FormData()
      formData.set('email', 'customer@example.com')
      formData.set('token', '000000')

      const res = await verifyRecoveryOtpAction({ error: null }, formData)

      expect(res.error).toBe('This verification code has expired. Please request a new code.')
    })

    it('resends recovery OTP using stateless client', async () => {
      const formData = new FormData()
      formData.set('email', 'Customer@Example.com')

      const res = await resendRecoveryOtpAction({ error: null }, formData)

      expect(mockResetPasswordForEmail).toHaveBeenCalledWith('customer@example.com')
      expect(res.success).toBe(true)
      expect(res.error).toBeNull()
    })
  })

  describe('resetPasswordAction', () => {
    it('updates password and signs out temporary recovery session', async () => {
      const formData = new FormData()
      formData.set('password', 'NewSecurePass123!')
      formData.set('confirmPassword', 'NewSecurePass123!')

      const res = await resetPasswordAction({ error: null }, formData)

      expect(res).toEqual({ error: null, success: true })
      expect(mockCreateClient).toHaveBeenCalledTimes(1)
      expect(mockUpdateUser).toHaveBeenCalledWith({
        password: 'NewSecurePass123!',
      })
      expect(mockSignOut).toHaveBeenCalledTimes(1)
    })

    it('still returns success if signOut errors after password was updated', async () => {
      mockSignOut.mockResolvedValue({ error: { message: 'Network hiccup', status: 500 } })

      const formData = new FormData()
      formData.set('password', 'NewSecurePass123!')
      formData.set('confirmPassword', 'NewSecurePass123!')

      const res = await resetPasswordAction({ error: null }, formData)

      expect(res).toEqual({ error: null, success: true })
    })
  })
})
