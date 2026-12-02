'use server'

import { redirect } from 'next/navigation'
import { headers } from 'next/headers'
import { createClient, createImplicitAuthClient } from '@/lib/supabase/server'
import {
  loginSchema,
  signupSchema,
  verifyEmailOtpSchema,
  resendEmailOtpSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
} from '@/lib/validations/auth'
import { safeRedirectPath } from '@/lib/utils/safe-redirect'
import { sanitizeActionError, mapAuthError, mapOtpError } from '@/lib/utils/action-error'
import {
  checkAuthRateLimit,
  checkOtpSendRateLimit,
  checkOtpVerifyRateLimit,
} from '@/lib/supabase/rate-limit'

export type LoginState = {
  error: string | null
  needsVerification?: boolean
  unconfirmedEmail?: string
  fieldErrors?: Partial<Record<'email' | 'password', string[]>>
}

export type SignupState = {
  error: string | null
  success?: boolean
  email?: string
  fieldErrors?: Partial<Record<'fullName' | 'email' | 'password' | 'confirmPassword', string[]>>
}

export type OtpVerifyState = {
  error: string | null
  verified?: boolean
  email?: string
  fieldErrors?: Partial<Record<'email' | 'token', string[]>>
}

export type OtpResendState = {
  error: string | null
  success?: boolean
  message?: string
  fieldErrors?: Partial<Record<'email', string[]>>
}

export type ForgotPasswordState = {
  error: string | null
  success?: boolean
  email?: string
  fieldErrors?: Partial<Record<'email', string[]>>
}

export type ResetPasswordState = {
  error: string | null
  success?: boolean
  fieldErrors?: Partial<Record<'password' | 'confirmPassword', string[]>>
}

function isSupabaseRateLimitError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false
  const authError = err as { message?: string; code?: string; status?: number }
  return Boolean(
    authError.message?.toLowerCase().includes('rate limit') ||
      authError.code === 'over_email_send_rate_limit' ||
      authError.code === 'over_request_rate_limit' ||
      authError.status === 429
  )
}

async function resolvePostAuthTarget(
  supabase: Awaited<ReturnType<typeof createClient>>,
  userId: string,
  redirectTo: string,
  defaultCustomerPath: string
): Promise<string> {
  const safeTarget = safeRedirectPath(redirectTo, '')
  if (safeTarget) {
    return safeTarget
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('role')
    .eq('id', userId)
    .maybeSingle()

  if (profile?.role === 'staff' || profile?.role === 'admin') {
    return '/admin'
  }

  return defaultCustomerPath
}

/**
 * Server Action: Customer and admin log in.
 * Checks inputs with Zod, invokes Supabase Auth, resolves role redirects.
 */
export async function loginAction(
  _prevState: LoginState,
  formData: FormData
): Promise<LoginState> {
  const reqHeaders = await headers()
  const rl = await checkAuthRateLimit(reqHeaders)
  if (rl.limited) {
    return {
      error: 'Too many login attempts. Please wait a moment before trying again.',
    }
  }

  const email = formData.get('email') as string
  const password = formData.get('password') as string
  const redirectTo = (formData.get('redirectTo') as string) || ''

  const parsed = loginSchema.safeParse({ email, password })
  if (!parsed.success) {
    return {
      error: 'Please fix the errors below.',
      fieldErrors: parsed.error.flatten().fieldErrors,
    }
  }

  const supabase = await createClient()
  let targetPath: string | null = null

  try {
    const { data, error } = await supabase.auth.signInWithPassword({
      email: parsed.data.email,
      password: parsed.data.password,
    })

    if (error) {
      const errCode = (error as { code?: string }).code
      if (
        errCode === 'email_not_confirmed' ||
        error.message.includes('Email not confirmed') ||
        (error.status === 400 && error.message.toLowerCase().includes('confirm'))
      ) {
        return {
          error:
            'Please verify your email address before logging in. Enter your verification code or request a new one.',
          needsVerification: true,
          unconfirmedEmail: parsed.data.email,
        }
      }
      sanitizeActionError('auth:login', error)
      return {
        error: 'Invalid email or password. Please try again.',
      }
    }

    if (!data.user) {
      return { error: 'Invalid email or password. Please try again.' }
    }

    targetPath = await resolvePostAuthTarget(supabase, data.user.id, redirectTo, '/products')
  } catch (err) {
    return {
      error: sanitizeActionError(
        'auth:login',
        err,
        'An unexpected authentication error occurred. Please try again.'
      ),
    }
  }

  if (targetPath) {
    redirect(targetPath)
  }

  return { error: null }
}

/**
 * Server Action: Customer sign up.
 * Creates an unconfirmed account and sends an email verification OTP.
 */
export async function signupAction(
  _prevState: SignupState,
  formData: FormData
): Promise<SignupState> {
  const reqHeaders = await headers()
  const rl = await checkAuthRateLimit(reqHeaders)
  if (rl.limited) {
    return {
      error: 'Too many signup attempts. Please wait a moment before trying again.',
    }
  }

  const fullName = formData.get('fullName') as string
  const email = formData.get('email') as string
  const password = formData.get('password') as string
  const confirmPassword = formData.get('confirmPassword') as string
  const redirectTo = (formData.get('redirectTo') as string) || ''

  const parsed = signupSchema.safeParse({
    fullName,
    email,
    password,
    confirmPassword,
  })

  if (!parsed.success) {
    return {
      error: 'Please fix the errors below.',
      fieldErrors: parsed.error.flatten().fieldErrors,
    }
  }

  const otpSendRl = await checkOtpSendRateLimit(parsed.data.email)
  if (otpSendRl.limited) {
    return {
      error: 'Too many verification emails requested for this address. Please wait a few minutes and try again.',
    }
  }

  const supabase = await createClient()
  let immediateRedirectPath: string | null = null

  try {
    const { data, error } = await supabase.auth.signUp({
      email: parsed.data.email,
      password: parsed.data.password,
      options: {
        data: {
          full_name: parsed.data.fullName,
        },
      },
    })

    if (error) {
      return {
        error: mapAuthError(error),
      }
    }

    // If email confirmations are disabled in the environment, signUp returns an active session.
    if (data.session && data.user) {
      immediateRedirectPath = await resolvePostAuthTarget(
        supabase,
        data.user.id,
        redirectTo,
        '/account'
      )
    } else {
      return {
        error: null,
        success: true,
        email: parsed.data.email,
      }
    }
  } catch (err) {
    return {
      error: mapAuthError(err),
    }
  }

  if (immediateRedirectPath) {
    redirect(immediateRedirectPath)
  }

  return { error: null, success: true, email: parsed.data.email }
}

/**
 * Server Action: Verify email OTP code sent during signup (or unconfirmed login).
 * Establishes cookie session and redirects to the intended destination.
 */
export async function verifySignupOtpAction(
  _prevState: OtpVerifyState,
  formData: FormData
): Promise<OtpVerifyState> {
  const reqHeaders = await headers()
  const rl = await checkAuthRateLimit(reqHeaders)
  if (rl.limited) {
    return {
      error: 'Too many verification attempts. Please wait a moment before trying again.',
    }
  }

  const email = formData.get('email') as string
  const token = formData.get('token') as string
  const redirectTo = (formData.get('redirectTo') as string) || ''

  const parsed = verifyEmailOtpSchema.safeParse({ email, token })
  if (!parsed.success) {
    return {
      error: 'Please enter a valid email address and verification code.',
      fieldErrors: parsed.error.flatten().fieldErrors,
    }
  }

  const otpVerifyRl = await checkOtpVerifyRateLimit(parsed.data.email)
  if (otpVerifyRl.limited) {
    return {
      error: 'Too many incorrect code attempts. Please wait 15 minutes or request a new code.',
    }
  }

  const supabase = await createClient()
  let targetPath: string | null = null

  try {
    const { data, error } = await supabase.auth.verifyOtp({
      email: parsed.data.email,
      token: parsed.data.token,
      type: 'email',
    })

    if (error || !data.user) {
      return {
        error: mapOtpError(
          error,
          'Invalid or expired verification code. Please check the code or request a new one.'
        ),
      }
    }

    targetPath = await resolvePostAuthTarget(supabase, data.user.id, redirectTo, '/account')
  } catch (err) {
    return {
      error: mapOtpError(err),
    }
  }

  if (targetPath) {
    redirect(targetPath)
  }

  return { error: null, verified: true, email: parsed.data.email }
}

/**
 * Server Action: Resend signup email verification OTP.
 * Returns generic confirmation regardless of account existence to prevent enumeration.
 */
export async function resendSignupOtpAction(
  _prevState: OtpResendState,
  formData: FormData
): Promise<OtpResendState> {
  const reqHeaders = await headers()
  const rl = await checkAuthRateLimit(reqHeaders)
  if (rl.limited) {
    return {
      error: 'Too many requests. Please wait a moment before trying again.',
    }
  }

  const email = formData.get('email') as string
  const parsed = resendEmailOtpSchema.safeParse({ email })
  if (!parsed.success) {
    return {
      error: 'Please enter a valid email address.',
      fieldErrors: parsed.error.flatten().fieldErrors,
    }
  }

  const otpSendRl = await checkOtpSendRateLimit(parsed.data.email)
  if (otpSendRl.limited) {
    return {
      error: 'Too many verification emails requested. Please wait a few minutes before trying again.',
    }
  }

  const supabase = createImplicitAuthClient()

  try {
    const { error } = await supabase.auth.resend({
      type: 'signup',
      email: parsed.data.email,
    })

    if (error) {
      if (isSupabaseRateLimitError(error)) {
        return {
          error: 'Email rate limit exceeded. Please wait a minute before trying again.',
        }
      }
      sanitizeActionError('auth:resendSignupOtp', error)
    }
  } catch (err) {
    if (isSupabaseRateLimitError(err)) {
      return {
        error: 'Email rate limit exceeded. Please wait a minute before trying again.',
      }
    }
    sanitizeActionError('auth:resendSignupOtp', err)
  }

  return {
    error: null,
    success: true,
    message: 'If an unconfirmed account exists for that email, a fresh verification code has been sent.',
  }
}

/**
 * Server Action: Sign out current session.
 * Clears cookie session state and redirects to storefront catalog.
 */
export async function logoutAction(): Promise<void> {
  const supabase = await createClient()
  await supabase.auth.signOut()
  redirect('/products')
}

/**
 * Server Action: Forgot Password (Step 1).
 * Triggers password recovery OTP email via stateless client.
 * Returns success regardless of user existence to avoid user enumeration.
 */
export async function forgotPasswordAction(
  _prevState: ForgotPasswordState,
  formData: FormData
): Promise<ForgotPasswordState> {
  const reqHeaders = await headers()
  const rl = await checkAuthRateLimit(reqHeaders)
  if (rl.limited) {
    return {
      error: 'Too many password reset requests. Please wait a moment before trying again.',
    }
  }

  const email = formData.get('email') as string

  const parsed = forgotPasswordSchema.safeParse({ email })
  if (!parsed.success) {
    return {
      error: 'Please fix the errors below.',
      fieldErrors: parsed.error.flatten().fieldErrors,
    }
  }

  const otpSendRl = await checkOtpSendRateLimit(parsed.data.email)
  if (otpSendRl.limited) {
    return {
      error: 'Too many reset codes requested for this email. Please wait a few minutes before trying again.',
    }
  }

  const supabase = createImplicitAuthClient()

  try {
    const { error } = await supabase.auth.resetPasswordForEmail(parsed.data.email)

    if (error) {
      if (isSupabaseRateLimitError(error)) {
        return {
          error: 'Email rate limit exceeded. Please wait a few minutes before trying again.',
        }
      }
      sanitizeActionError('auth:forgotPassword', error)
    }
  } catch (err: unknown) {
    if (isSupabaseRateLimitError(err)) {
      return {
        error: 'Email rate limit exceeded. Please wait a few minutes before trying again.',
      }
    }
    sanitizeActionError('auth:forgotPassword', err)
  }

  return {
    error: null,
    success: true,
    email: parsed.data.email,
  }
}

/**
 * Server Action: Resend Forgot Password recovery OTP.
 */
export async function resendRecoveryOtpAction(
  _prevState: OtpResendState,
  formData: FormData
): Promise<OtpResendState> {
  const reqHeaders = await headers()
  const rl = await checkAuthRateLimit(reqHeaders)
  if (rl.limited) {
    return {
      error: 'Too many requests. Please wait a moment before trying again.',
    }
  }

  const email = formData.get('email') as string
  const parsed = resendEmailOtpSchema.safeParse({ email })
  if (!parsed.success) {
    return {
      error: 'Please enter a valid email address.',
      fieldErrors: parsed.error.flatten().fieldErrors,
    }
  }

  const otpSendRl = await checkOtpSendRateLimit(parsed.data.email)
  if (otpSendRl.limited) {
    return {
      error: 'Too many reset codes requested. Please wait a few minutes before trying again.',
    }
  }

  const supabase = createImplicitAuthClient()

  try {
    const { error } = await supabase.auth.resetPasswordForEmail(parsed.data.email)

    if (error) {
      if (isSupabaseRateLimitError(error)) {
        return {
          error: 'Email rate limit exceeded. Please wait a minute before trying again.',
        }
      }
      sanitizeActionError('auth:resendRecoveryOtp', error)
    }
  } catch (err) {
    if (isSupabaseRateLimitError(err)) {
      return {
        error: 'Email rate limit exceeded. Please wait a minute before trying again.',
      }
    }
    sanitizeActionError('auth:resendRecoveryOtp', err)
  }

  return {
    error: null,
    success: true,
    message: 'If a matching account exists, a fresh reset code has been sent.',
  }
}

/**
 * Server Action: Forgot Password (Step 2).
 * Verifies the recovery OTP code and establishes a recovery session cookie.
 */
export async function verifyRecoveryOtpAction(
  _prevState: OtpVerifyState,
  formData: FormData
): Promise<OtpVerifyState> {
  const reqHeaders = await headers()
  const rl = await checkAuthRateLimit(reqHeaders)
  if (rl.limited) {
    return {
      error: 'Too many verification attempts. Please wait a moment before trying again.',
    }
  }

  const email = formData.get('email') as string
  const token = formData.get('token') as string

  const parsed = verifyEmailOtpSchema.safeParse({ email, token })
  if (!parsed.success) {
    return {
      error: 'Please enter a valid email address and verification code.',
      fieldErrors: parsed.error.flatten().fieldErrors,
    }
  }

  const otpVerifyRl = await checkOtpVerifyRateLimit(parsed.data.email)
  if (otpVerifyRl.limited) {
    return {
      error: 'Too many incorrect code attempts. Please wait 15 minutes or request a new code.',
    }
  }

  const supabase = await createClient()

  try {
    const { data, error } = await supabase.auth.verifyOtp({
      email: parsed.data.email,
      token: parsed.data.token,
      type: 'recovery',
    })

    if (error || !data.user) {
      return {
        error: mapOtpError(
          error,
          'Invalid or expired reset code. Please check the code or request a new one.'
        ),
      }
    }

    return {
      error: null,
      verified: true,
      email: parsed.data.email,
    }
  } catch (err) {
    return {
      error: mapOtpError(err),
    }
  }
}

/**
 * Server Action: Reset Password (Step 3).
 * Updates user password in Supabase Auth and clears the temporary recovery session.
 */
export async function resetPasswordAction(
  _prevState: ResetPasswordState,
  formData: FormData
): Promise<ResetPasswordState> {
  const reqHeaders = await headers()
  const rl = await checkAuthRateLimit(reqHeaders)
  if (rl.limited) {
    return {
      error: 'Too many password reset attempts. Please wait a moment before trying again.',
    }
  }

  const password = formData.get('password') as string
  const confirmPassword = formData.get('confirmPassword') as string

  const parsed = resetPasswordSchema.safeParse({ password, confirmPassword })
  if (!parsed.success) {
    return {
      error: 'Please fix the errors below.',
      fieldErrors: parsed.error.flatten().fieldErrors,
    }
  }

  const supabase = await createClient()

  try {
    const { error } = await supabase.auth.updateUser({
      password: parsed.data.password,
    })

    if (error) {
      return {
        error: mapAuthError(error),
      }
    }

    // Clear the temporary recovery session so "Go to Sign In" lands on /login
    // rather than auto-redirecting with an active session cookie.
    const { error: signOutError } = await supabase.auth.signOut()
    if (signOutError) {
      sanitizeActionError('auth:resetPassword:signOut', signOutError)
    }

    return {
      error: null,
      success: true,
    }
  } catch (err) {
    return {
      error: mapAuthError(err),
    }
  }
}
