'use client'

import React, { useActionState, useState } from 'react'
import Link from 'next/link'
import {
  forgotPasswordAction,
  verifyRecoveryOtpAction,
  resendRecoveryOtpAction,
  type ForgotPasswordState,
} from '@/lib/actions/auth'
import { OtpVerificationForm } from '@/components/storefront/otp-verification-form'
import { ResetPasswordForm } from '@/components/storefront/reset-password-form'

type RecoveryStep = 'email' | 'otp' | 'new-password'

const initialState: ForgotPasswordState = {
  error: null,
}

export default function ForgotPasswordPage() {
  const [step, setStep] = useState<RecoveryStep>('email')
  const [recoveryEmail, setRecoveryEmail] = useState('')
  const [allowEmailEdit, setAllowEmailEdit] = useState(false)
  const [initialCooldown, setInitialCooldown] = useState(60)

  const [state, formAction, isPending] = useActionState(
    async (prevState: ForgotPasswordState, formData: FormData) => {
      const res = await forgotPasswordAction(prevState, formData)
      if (res.success && res.email) {
        setRecoveryEmail(res.email)
        setAllowEmailEdit(false)
        setInitialCooldown(60)
        setStep('otp')
      }
      return res
    },
    initialState
  )

  if (step === 'otp') {
    return (
      <OtpVerificationForm
        kicker="Account Recovery · Step 2 of 3"
        title="Enter Reset Code"
        description={
          allowEmailEdit
            ? 'Enter your email address and the password reset code from your inbox.'
            : 'If a matching account exists, we sent a verification code to your email. Enter it below to continue.'
        }
        email={recoveryEmail}
        allowEmailEdit={allowEmailEdit}
        submitLabel="Verify Code"
        pendingLabel="Verifying Code..."
        verifyAction={verifyRecoveryOtpAction}
        resendAction={resendRecoveryOtpAction}
        initialCooldown={initialCooldown}
        onVerified={(res) => {
          if (res.email) {
            setRecoveryEmail(res.email)
          }
          setStep('new-password')
        }}
        onBack={() => setStep('email')}
        backLabel="Back to Email"
        footerHint={
          <span>
            Remembered your password?{' '}
            <Link
              href="/login"
              className="font-bold text-gold-400 hover:text-gold-300 underline underline-offset-4 decoration-gold-400/40 hover:decoration-gold-300 inline-block py-1 transition-colors"
            >
              Sign in
            </Link>
          </span>
        }
      />
    )
  }

  if (step === 'new-password') {
    return (
      <ResetPasswordForm
        kicker="Account Recovery · Step 3 of 3"
        description="Code verified. Choose a strong new password for your account."
        autoFocusHeading
      />
    )
  }

  return (
    <div className="w-full max-w-md bg-forest-900/95 text-cream-50 border border-forest-800/90 rounded-3xl p-5 sm:p-8 shadow-2xl backdrop-blur-md selection:bg-gold-500/25 selection:text-gold-200">
      {/* Back Link */}
      <div className="mb-4">
        <Link
          href="/login"
          className="inline-flex items-center gap-1.5 text-xs text-forest-300 hover:text-gold-300 font-medium py-1 group transition-colors"
        >
          <span className="transition-transform group-hover:-translate-x-0.5">&larr;</span>
          <span>Back to Sign In</span>
        </Link>
      </div>

      <div className="mb-5">
        <p className="text-[10px] uppercase tracking-[0.25em] text-gold-400 font-bold mb-1">
          Account Recovery · Step 1 of 3
        </p>
        <h1 className="text-xl sm:text-2xl text-cream-50 font-medium tracking-tight font-display">
          Forgot Password
        </h1>
        <p className="mt-1 text-xs text-forest-200/90 font-light leading-relaxed">
          Enter your email address and we will send you a verification code to reset your password.
        </p>
      </div>

      <form action={formAction} className="space-y-4">
        {state.error && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-xl bg-terracotta-950/70 border border-terracotta-500/40 px-3.5 py-2.5 text-xs font-medium text-terracotta-200 animate-in fade-in duration-200"
          >
            <svg className="h-4 w-4 shrink-0 mt-0.5 text-terracotta-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
            </svg>
            <span>{state.error}</span>
          </div>
        )}

        <div className="space-y-1.5">
          <label htmlFor="email" className="block text-[11px] font-sans font-semibold uppercase tracking-[0.16em] text-gold-300">
            Email Address
          </label>
          <input
            id="email"
            name="email"
            type="email"
            autoComplete="username"
            spellCheck={false}
            required
            disabled={isPending}
            aria-invalid={Boolean(state.fieldErrors?.email)}
            className="block w-full h-12 rounded-xl border border-forest-700 bg-forest-950/80 px-4 text-base sm:text-sm text-cream-50 placeholder:text-forest-400 focus:border-gold-400 focus:bg-forest-950 focus:outline-hidden focus:ring-2 focus:ring-gold-500/25 transition-colors font-sans"
            placeholder="you@example.com"
          />
          {state.fieldErrors?.email && (
            <p className="text-[11px] font-medium text-terracotta-300 mt-0.5">{state.fieldErrors.email[0]}</p>
          )}
        </div>

        <div className="pt-2">
          <button
            type="submit"
            disabled={isPending}
            className="btn-accent flex w-full h-12 items-center justify-center gap-2 rounded-xl px-4 text-xs font-bold uppercase tracking-wider disabled:opacity-60 shadow-xs active:scale-[0.99]"
          >
            {isPending ? 'Sending Code...' : 'Send Reset Code'}
          </button>
        </div>

        <div className="text-center pt-3 border-t border-forest-800/90 space-y-1.5">
          <p className="text-xs text-forest-300">
            <button
              type="button"
              onClick={() => {
                setRecoveryEmail('')
                setAllowEmailEdit(true)
                setInitialCooldown(0)
                setStep('otp')
              }}
              className="font-semibold text-gold-400 hover:text-gold-300 underline underline-offset-4 decoration-gold-400/40 hover:decoration-gold-300 py-1 cursor-pointer transition-colors"
            >
              Already have a reset code? Verify it here
            </button>
          </p>
          <p className="text-xs text-forest-300">
            Remembered your password?{' '}
            <Link
              href="/login"
              className="font-bold text-gold-400 hover:text-gold-300 underline underline-offset-4 decoration-gold-400/40 hover:decoration-gold-300 inline-block py-1 transition-colors"
            >
              Sign in
            </Link>
          </p>
        </div>
      </form>
    </div>
  )
}
