'use client'

import React, { useEffect, useState } from 'react'
import Link from 'next/link'
import {
  verifyRecoveryOtpAction,
  resendRecoveryOtpAction,
} from '@/lib/actions/auth'
import { createClient } from '@/lib/supabase/client'
import { OtpVerificationForm } from '@/components/storefront/otp-verification-form'
import { ResetPasswordForm } from '@/components/storefront/reset-password-form'

export default function ResetPasswordPage() {
  const [authStatus, setAuthStatus] = useState<'checking' | 'valid' | 'needs-otp'>('checking')

  useEffect(() => {
    let mounted = true

    async function checkAuth() {
      // 1. Support any in-flight legacy implicit hash redirects (#access_token=...)
      if (typeof window !== 'undefined' && window.location.hash.includes('access_token=')) {
        try {
          const hash = window.location.hash.substring(1)
          const params = new URLSearchParams(hash)
          const accessToken = params.get('access_token')
          const refreshToken = params.get('refresh_token')

          if (accessToken && refreshToken) {
            const res = await fetch('/api/auth/callback', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                access_token: accessToken,
                refresh_token: refreshToken,
              }),
            })

            if (res.ok && mounted) {
              window.history.replaceState(null, '', window.location.pathname)
              setAuthStatus('valid')
              return
            }
          }
        } catch {
          // Fall through to getUser check
        }
      }

      // 2. Check if a cookie-backed recovery session is already active
      try {
        const supabase = createClient()
        const {
          data: { user },
        } = await supabase.auth.getUser()

        if (mounted) {
          setAuthStatus(user ? 'valid' : 'needs-otp')
        }
      } catch {
        if (mounted) {
          setAuthStatus('needs-otp')
        }
      }
    }

    checkAuth()
    return () => {
      mounted = false
    }
  }, [])

  if (authStatus === 'checking') {
    return (
      <div className="w-full max-w-md bg-forest-900/95 text-cream-50 border border-forest-800/90 rounded-3xl p-5 sm:p-8 shadow-2xl backdrop-blur-md">
        <div className="py-12 text-center space-y-3 animate-in fade-in duration-200">
          <div className="h-8 w-8 mx-auto animate-spin rounded-full border-2 border-gold-400/20 border-t-gold-400" />
          <p className="text-xs text-forest-300 font-medium">Verifying reset session...</p>
        </div>
      </div>
    )
  }

  if (authStatus === 'needs-otp') {
    return (
      <OtpVerificationForm
        kicker="Account Recovery"
        title="Verify Reset Code"
        description="Enter your email address and the password reset code from your inbox, or request a new code."
        email=""
        allowEmailEdit
        submitLabel="Verify Code"
        pendingLabel="Verifying Code..."
        verifyAction={verifyRecoveryOtpAction}
        resendAction={resendRecoveryOtpAction}
        initialCooldown={0}
        onVerified={() => setAuthStatus('valid')}
        footerHint={
          <div className="space-y-1">
            <p>
              <Link
                href="/forgot-password"
                className="font-bold text-gold-400 hover:text-gold-300 underline underline-offset-4 decoration-gold-400/40 hover:decoration-gold-300 inline-block py-1 transition-colors"
              >
                Request a new reset code
              </Link>
            </p>
            <p>
              <Link
                href="/login"
                className="text-forest-300 hover:text-gold-300 inline-block py-1 transition-colors"
              >
                Back to Sign In
              </Link>
            </p>
          </div>
        }
      />
    )
  }

  return <ResetPasswordForm autoFocusHeading />
}
