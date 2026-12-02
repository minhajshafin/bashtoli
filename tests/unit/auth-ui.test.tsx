import React from 'react'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { AuthForm } from '@/components/storefront/auth-form'
import ForgotPasswordPage from '@/app/(auth)/forgot-password/page'

const mockLoginAction = vi.fn()
const mockSignupAction = vi.fn()
const mockVerifySignupOtpAction = vi.fn()
const mockResendSignupOtpAction = vi.fn()
const mockForgotPasswordAction = vi.fn()
const mockVerifyRecoveryOtpAction = vi.fn()
const mockResendRecoveryOtpAction = vi.fn()
const mockResetPasswordAction = vi.fn()

vi.mock('next/link', () => ({
  default: ({
    children,
    href,
    ...rest
  }: {
    children: React.ReactNode
    href: string
  } & React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}))

vi.mock('@/lib/actions/auth', () => ({
  loginAction: (...args: unknown[]) => mockLoginAction(...args),
  signupAction: (...args: unknown[]) => mockSignupAction(...args),
  verifySignupOtpAction: (...args: unknown[]) => mockVerifySignupOtpAction(...args),
  resendSignupOtpAction: (...args: unknown[]) => mockResendSignupOtpAction(...args),
  forgotPasswordAction: (...args: unknown[]) => mockForgotPasswordAction(...args),
  verifyRecoveryOtpAction: (...args: unknown[]) => mockVerifyRecoveryOtpAction(...args),
  resendRecoveryOtpAction: (...args: unknown[]) => mockResendRecoveryOtpAction(...args),
  resetPasswordAction: (...args: unknown[]) => mockResetPasswordAction(...args),
}))

describe('OTP Auth & Recovery UI flows', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('transitions signup form to OTP verification screen after signup succeeds', async () => {
    mockSignupAction.mockResolvedValueOnce({
      error: null,
      success: true,
      email: 'newcustomer@example.com',
    })

    render(<AuthForm type="signup" />)

    fireEvent.change(screen.getByLabelText(/Full Name/i), {
      target: { value: 'Minhaj Shafin' },
    })
    fireEvent.change(screen.getByLabelText(/Email Address/i), {
      target: { value: 'newcustomer@example.com' },
    })
    fireEvent.change(screen.getByLabelText(/^Password$/i), {
      target: { value: 'StrongPass123!' },
    })
    fireEvent.change(screen.getByLabelText(/Confirm Password/i), {
      target: { value: 'StrongPass123!' },
    })

    fireEvent.click(screen.getByRole('button', { name: 'Create Account' }))

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Verify Your Email' })).toBeInTheDocument()
    })

    const otpInput = screen.getByLabelText(/Verification Code/i)
    expect(otpInput).toHaveAttribute('inputmode', 'numeric')
    expect(otpInput).toHaveAttribute('autocomplete', 'one-time-code')
    expect(screen.getByText('newcustomer@example.com')).toBeInTheDocument()
  })

  it('transitions login form to OTP verification screen when account email is unconfirmed', async () => {
    mockLoginAction.mockResolvedValueOnce({
      error: 'Please verify your email address before logging in.',
      needsVerification: true,
      unconfirmedEmail: 'unconfirmed@example.com',
    })

    render(<AuthForm type="login" />)

    fireEvent.change(screen.getByLabelText(/Email Address/i), {
      target: { value: 'unconfirmed@example.com' },
    })
    fireEvent.change(screen.getByLabelText(/^Password$/i), {
      target: { value: 'StrongPass123!' },
    })

    fireEvent.click(screen.getByRole('button', { name: 'Sign In' }))

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Verify Your Email' })).toBeInTheDocument()
    })

    expect(screen.getByText('unconfirmed@example.com')).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Resend Verification Code' })
    ).not.toBeDisabled()
  })

  it('walks through Forgot Password Step 1 (Email) -> Step 2 (OTP) -> Step 3 (New Password)', async () => {
    mockForgotPasswordAction.mockResolvedValueOnce({
      error: null,
      success: true,
      email: 'recover@example.com',
    })
    mockVerifyRecoveryOtpAction.mockResolvedValueOnce({
      error: null,
      verified: true,
      email: 'recover@example.com',
    })
    mockResetPasswordAction.mockResolvedValueOnce({
      error: null,
      success: true,
    })

    render(<ForgotPasswordPage />)

    // Step 1: Enter email
    expect(screen.getByRole('heading', { name: 'Forgot Password' })).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText(/Email Address/i), {
      target: { value: 'recover@example.com' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Send Reset Code' }))

    // Step 2: Enter OTP code
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Enter Reset Code' })).toBeInTheDocument()
    })
    expect(screen.getByText('recover@example.com')).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText(/Verification Code/i), {
      target: { value: '123456' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Verify Code' }))

    // Step 3: Set new password
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'New Password' })).toBeInTheDocument()
    })

    fireEvent.change(screen.getByLabelText(/^New Password$/i), {
      target: { value: 'NewStrongPass123!' },
    })
    fireEvent.change(screen.getByLabelText(/Confirm New Password/i), {
      target: { value: 'NewStrongPass123!' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Reset Password' }))

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Password Reset Complete' })).toBeInTheDocument()
    })
    expect(screen.getByRole('link', { name: 'Go to Sign In' })).toHaveAttribute('href', '/login')
  })

  it('allows jumping straight to Step 2 with editable email when user already has a reset code', async () => {
    render(<ForgotPasswordPage />)

    fireEvent.click(screen.getByRole('button', { name: /Already have a reset code/i }))

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Enter Reset Code' })).toBeInTheDocument()
    })
    expect(screen.getByLabelText(/Email Address/i)).toBeInTheDocument()
    expect(screen.getByLabelText(/Verification Code/i)).toBeInTheDocument()
  })
})
