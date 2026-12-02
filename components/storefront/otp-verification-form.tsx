'use client'

import React, { useActionState, useEffect, useRef, useState } from 'react'
import type { OtpResendState, OtpVerifyState } from '@/lib/actions/auth'

interface OtpVerificationFormProps {
  kicker: string
  title: string
  description: string
  email: string
  allowEmailEdit?: boolean
  submitLabel: string
  pendingLabel: string
  verifyAction: (prevState: OtpVerifyState, formData: FormData) => Promise<OtpVerifyState>
  resendAction: (prevState: OtpResendState, formData: FormData) => Promise<OtpResendState>
  redirectTo?: string
  initialCooldown?: number
  initialInfoBanner?: string | null
  onVerified?: (result: OtpVerifyState) => void
  onBack?: () => void
  backLabel?: string
  footerHint?: React.ReactNode
}

const initialVerifyState: OtpVerifyState = { error: null }
const initialResendState: OtpResendState = { error: null }

export function OtpVerificationForm({
  kicker,
  title,
  description,
  email,
  allowEmailEdit = false,
  submitLabel,
  pendingLabel,
  verifyAction,
  resendAction,
  redirectTo = '',
  initialCooldown = 60,
  initialInfoBanner = null,
  onVerified,
  onBack,
  backLabel = 'Back',
  footerHint,
}: OtpVerificationFormProps) {
  const [currentEmail, setCurrentEmail] = useState(email)
  const [cooldown, setCooldown] = useState(initialCooldown)
  const headingRef = useRef<HTMLHeadingElement>(null)

  const [verifyState, verifyFormAction, isVerifying] = useActionState(
    async (prevState: OtpVerifyState, formData: FormData) => {
      const res = await verifyAction(prevState, formData)
      if (res.verified && onVerified) {
        onVerified(res)
      }
      return res
    },
    initialVerifyState
  )

  const [resendState, resendFormAction, isResending] = useActionState(
    async (prevState: OtpResendState, formData: FormData) => {
      const res = await resendAction(prevState, formData)
      if (res.success) {
        setCooldown(60)
      }
      return res
    },
    initialResendState
  )

  useEffect(() => {
    headingRef.current?.focus()
  }, [])

  useEffect(() => {
    if (cooldown <= 0) return
    const timer = window.setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [cooldown])

  const activeError = verifyState.error || resendState.error
  const statusMessage = !resendState.error ? resendState.message || initialInfoBanner : null

  return (
    <div className="w-full max-w-md bg-forest-900/95 text-cream-50 border border-forest-800/90 rounded-3xl p-5 sm:p-8 shadow-2xl backdrop-blur-md selection:bg-gold-500/25 selection:text-gold-200">
      {onBack && (
        <div className="mb-4">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs text-forest-300 hover:text-gold-300 font-medium py-1.5 group transition-colors cursor-pointer"
          >
            <span className="transition-transform group-hover:-translate-x-0.5">&larr;</span>
            <span>{backLabel}</span>
          </button>
        </div>
      )}

      <div className="mb-5">
        <p className="text-[10px] uppercase tracking-[0.25em] text-gold-400 font-bold mb-1">
          {kicker}
        </p>
        <h1
          ref={headingRef}
          tabIndex={-1}
          className="text-xl sm:text-2xl text-cream-50 font-medium tracking-tight font-display focus:outline-hidden"
        >
          {title}
        </h1>
        <p className="mt-1 text-xs text-forest-200/90 font-light leading-relaxed">
          {description}
        </p>
      </div>

      {activeError && (
        <div
          role="alert"
          className="mb-4 flex items-start gap-2.5 rounded-xl bg-terracotta-950/70 border border-terracotta-500/40 px-3.5 py-2.5 text-xs font-medium text-terracotta-200 animate-in fade-in duration-200"
        >
          <svg className="h-4 w-4 shrink-0 mt-0.5 text-terracotta-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
          </svg>
          <span>{activeError}</span>
        </div>
      )}

      {statusMessage && (
        <div
          role="status"
          aria-live="polite"
          className="mb-4 flex items-start gap-2.5 rounded-xl bg-forest-950/80 border border-gold-500/35 px-3.5 py-2.5 text-xs font-medium text-gold-200 animate-in fade-in duration-200"
        >
          <svg className="h-4 w-4 shrink-0 mt-0.5 text-gold-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
          </svg>
          <span>{statusMessage}</span>
        </div>
      )}

      <form action={verifyFormAction} className="space-y-4">
        {redirectTo && <input type="hidden" name="redirectTo" value={redirectTo} />}

        {allowEmailEdit ? (
          <div className="space-y-1.5">
            <label
              htmlFor="otp-email"
              className="block text-[11px] font-sans font-semibold uppercase tracking-[0.16em] text-gold-300"
            >
              Email Address
            </label>
            <input
              id="otp-email"
              name="email"
              type="email"
              autoComplete="username"
              spellCheck={false}
              required
              value={currentEmail}
              onChange={(e) => setCurrentEmail(e.target.value)}
              disabled={isVerifying}
              aria-invalid={Boolean(verifyState.fieldErrors?.email)}
              className="block w-full h-12 rounded-xl border border-forest-700 bg-forest-950/80 px-4 text-base sm:text-sm text-cream-50 placeholder:text-forest-400 focus:border-gold-400 focus:bg-forest-950 focus:outline-hidden focus:ring-2 focus:ring-gold-500/25 transition-colors font-sans"
              placeholder="you@example.com"
            />
            {verifyState.fieldErrors?.email && (
              <p className="text-[11px] font-medium text-terracotta-300 mt-0.5">
                {verifyState.fieldErrors.email[0]}
              </p>
            )}
          </div>
        ) : (
          <div className="rounded-xl border border-forest-800 bg-forest-950/60 px-3.5 py-2.5 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[10px] uppercase tracking-[0.16em] text-forest-400 font-semibold">
                Code sent to
              </p>
              <p className="text-xs text-cream-50 font-medium truncate">{currentEmail}</p>
            </div>
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="shrink-0 text-[11px] font-semibold text-gold-400 hover:text-gold-300 underline underline-offset-4 py-1.5 px-1 cursor-pointer transition-colors"
              >
                Change
              </button>
            )}
            <input type="hidden" name="email" value={currentEmail} />
          </div>
        )}

        <div className="space-y-1.5">
          <label
            htmlFor="otp-token"
            className="block text-[11px] font-sans font-semibold uppercase tracking-[0.16em] text-gold-300"
          >
            Verification Code
          </label>
          <p id="otp-token-help" className="text-[11px] text-forest-300 font-light">
            Enter the 6- to 8-digit code from your email (check spam/promotions if missing).
          </p>
          <input
            id="otp-token"
            name="token"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="\d{6,8}"
            maxLength={8}
            spellCheck={false}
            autoCorrect="off"
            autoCapitalize="none"
            enterKeyHint="done"
            required
            disabled={isVerifying}
            aria-describedby="otp-token-help"
            aria-invalid={Boolean(verifyState.fieldErrors?.token || verifyState.error)}
            className="block w-full h-12 rounded-xl border border-forest-700 bg-forest-950/80 px-4 text-center text-lg sm:text-base font-mono tracking-[0.35em] text-cream-50 placeholder:text-forest-500 placeholder:tracking-normal placeholder:font-sans placeholder:text-sm focus:border-gold-400 focus:bg-forest-950 focus:outline-hidden focus:ring-2 focus:ring-gold-500/25 transition-colors"
            placeholder="000000"
          />
          {verifyState.fieldErrors?.token && (
            <p className="text-[11px] font-medium text-terracotta-300 mt-0.5">
              {verifyState.fieldErrors.token[0]}
            </p>
          )}
        </div>

        <div className="pt-1">
          <button
            type="submit"
            disabled={isVerifying || isResending}
            className="btn-accent flex w-full h-12 items-center justify-center gap-2 rounded-xl px-4 text-xs font-bold uppercase tracking-wider disabled:cursor-not-allowed disabled:opacity-60 shadow-xs active:scale-[0.99]"
          >
            {isVerifying ? (
              <>
                <svg className="h-4 w-4 animate-spin text-current" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z" />
                </svg>
                {pendingLabel}
              </>
            ) : (
              submitLabel
            )}
          </button>
        </div>
      </form>

      <form action={resendFormAction} className="mt-4 pt-4 border-t border-forest-800/90 text-center space-y-2">
        <input type="hidden" name="email" value={currentEmail} />
        <button
          type="submit"
          disabled={isResending || isVerifying || cooldown > 0 || !currentEmail.trim()}
          className="inline-flex h-11 w-full items-center justify-center rounded-xl border border-forest-700/80 bg-forest-950/60 px-4 text-xs font-semibold text-cream-100 hover:bg-forest-800 hover:text-gold-300 hover:border-gold-500/40 disabled:cursor-not-allowed disabled:opacity-50 transition-colors cursor-pointer"
        >
          {isResending
            ? 'Sending Code...'
            : cooldown > 0
              ? `Resend Code in ${cooldown}s`
              : 'Resend Verification Code'}
        </button>
        {footerHint && <div className="pt-1 text-xs text-forest-300">{footerHint}</div>}
      </form>
    </div>
  )
}
