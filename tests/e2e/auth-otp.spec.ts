import { test, expect } from '@playwright/test'
import {
  getAdminClient,
  deleteTestUser,
  resetRateLimits,
} from './test-helpers'

test.describe('Email OTP Auth & 3-Step Password Recovery', () => {
  const createdUserIds: string[] = []

  test.afterAll(async () => {
    for (const userId of createdUserIds) {
      await deleteTestUser(userId)
    }
  })

  test('renders auth & OTP screens cleanly at 360px mobile viewport without horizontal overflow', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 740 })

    await page.goto('/signup')
    await expect(page.getByRole('heading', { name: 'Create Account' })).toBeVisible()
    const signupOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    )
    expect(signupOverflow).toBe(false)

    await page.getByRole('button', { name: /Already have a verification code/i }).click()
    await expect(page.getByRole('heading', { name: 'Verify Your Email' })).toBeVisible()
    const otpInput = page.getByLabel('Verification Code')
    await expect(otpInput).toHaveAttribute('inputmode', 'numeric')
    await expect(otpInput).toHaveAttribute('autocomplete', 'one-time-code')

    const otpOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    )
    expect(otpOverflow).toBe(false)

    await page.goto('/forgot-password')
    await expect(page.getByRole('heading', { name: 'Forgot Password' })).toBeVisible()
    const forgotOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    )
    expect(forgotOverflow).toBe(false)
  })

  test('verifies unconfirmed account via OTP code from a fresh browser session', async ({
    page,
  }) => {
    await resetRateLimits()
    const admin = getAdminClient()
    const uniqueId = Date.now()
    const email = `e2e-claim-otp-signup-${uniqueId}@example.com`
    const password = 'InitialPassword123!'

    // Generate an unconfirmed user + real Supabase email OTP (simulating email receipt)
    const { data: linkData, error: linkError } = await admin.auth.admin.generateLink({
      type: 'signup',
      email,
      password,
      options: {
        data: { full_name: 'OTP Signup Tester' },
      },
    })

    expect(linkError).toBeNull()
    expect(linkData.user?.id).toBeTruthy()
    expect(linkData.properties?.email_otp).toBeTruthy()

    if (linkData.user?.id) {
      createdUserIds.push(linkData.user.id)
    }

    const emailOtp = linkData.properties!.email_otp

    // Logging in with unconfirmed email routes inline to OTP verification
    await page.goto('/login')
    await page.fill('input#email', email)
    await page.fill('input#password', password)
    await page.click('button[type="submit"]')

    await expect(page.getByRole('heading', { name: 'Verify Your Email' })).toBeVisible({
      timeout: 15000,
    })

    await page.fill('input#otp-token', emailOtp)
    await page.getByRole('button', { name: 'Verify & Continue' }).click()

    await page.waitForURL((url) => url.pathname === '/account', { timeout: 15000 })
    await expect(page).toHaveURL(/\/account/)
  })

  test('completes 3-step forgot password recovery (email -> OTP verify -> new password -> login)', async ({
    page,
  }) => {
    await resetRateLimits()
    const admin = getAdminClient()
    const uniqueId = Date.now()
    const email = `e2e-claim-otp-reset-${uniqueId}@example.com`
    const oldPassword = 'OldPassword123!'
    const newPassword = 'UpdatedStrongPass456!'

    const { data: created, error: createErr } = await admin.auth.admin.createUser({
      email,
      password: oldPassword,
      email_confirm: true,
      user_metadata: { full_name: 'OTP Recovery Tester' },
    })

    expect(createErr).toBeNull()
    expect(created.user?.id).toBeTruthy()
    if (created.user?.id) {
      createdUserIds.push(created.user.id)
    }

    const { data: recoveryLink, error: recoveryErr } = await admin.auth.admin.generateLink({
      type: 'recovery',
      email,
    })

    expect(recoveryErr).toBeNull()
    expect(recoveryLink.properties?.email_otp).toBeTruthy()
    const recoveryOtp = recoveryLink.properties!.email_otp

    // Step 1 -> jump to Step 2 ("Already have a reset code?") to avoid overwriting generated OTP
    await page.goto('/forgot-password')
    await expect(page.getByRole('heading', { name: 'Forgot Password' })).toBeVisible()
    await page.getByRole('button', { name: /Already have a reset code/i }).click()

    // Step 2: Verify recovery OTP code
    await expect(page.getByRole('heading', { name: 'Enter Reset Code' })).toBeVisible()
    await page.fill('input#otp-email', email)
    await page.fill('input#otp-token', recoveryOtp)
    await page.getByRole('button', { name: 'Verify Code' }).click()

    // Step 3: Enter new password
    await expect(page.getByRole('heading', { name: 'New Password' })).toBeVisible({
      timeout: 15000,
    })
    await page.fill('input#password', newPassword)
    await page.fill('input#confirmPassword', newPassword)
    await page.getByRole('button', { name: 'Reset Password' }).click()

    await expect(page.getByRole('heading', { name: 'Password Reset Complete' })).toBeVisible({
      timeout: 15000,
    })

    // Confirm temporary recovery session was cleared and new password works on /login
    await page.getByRole('link', { name: 'Go to Sign In' }).click()
    await expect(page).toHaveURL(/\/login/)

    await page.fill('input#email', email)
    await page.fill('input#password', newPassword)
    await page.click('button[type="submit"]')

    await page.waitForURL((url) => !url.pathname.includes('/login'), { timeout: 15000 })
  })
})
