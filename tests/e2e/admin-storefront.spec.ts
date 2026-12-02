import { test, expect } from '@playwright/test'
import {
  ensureTestCatalog,
  createOrGetTestAdmin,
  loginViaUI,
  deleteTestUser,
} from './test-helpers'

test.describe('Admin Storefront Customization', () => {
  let createdAdminId: string | undefined

  test.beforeAll(async () => {
    await ensureTestCatalog()
  })

  test.afterAll(async () => {
    if (createdAdminId) {
      await deleteTestUser(createdAdminId)
    }
  })

  test('admin should update hero slide badge and reflect on storefront homepage', async ({ page }) => {
    // 1. Provision dedicated E2E admin with random credentials
    const adminEmail = `e2e-admin-storefront-${Date.now()}@example.com`
    const adminPassword = `AdminPass_${Date.now()}_${Math.random().toString(36).slice(2, 8)}!`
    const admin = await createOrGetTestAdmin(adminEmail, adminPassword)
    createdAdminId = admin.id

    // Log in as admin
    await loginViaUI(page, admin.email, admin.password)

    // 2. Navigate to Storefront Management
    await page.goto('/admin/storefront')
    await expect(page.getByRole('heading', { name: 'Storefront Settings', level: 1 })).toBeVisible()

    // 3. Target the first hero slide card (#1) so homepage initial slide matches
    const slideOneCard = page
      .locator('section[aria-labelledby="hero-slides-heading"] span', { hasText: /^#1$/ })
      .locator('xpath=ancestor::div[contains(@class,"rounded-2xl")][1]')
    const editButton = slideOneCard.getByRole('button', { name: 'Edit Badge / Text' })
    await expect(editButton).toBeVisible({ timeout: 15000 })
    await editButton.click()

    // 4. Locate the Badge Text input scoped to slide #1
    const badgeInput = slideOneCard.getByLabel('Badge Text')
    await expect(badgeInput).toBeVisible()

    const originalBadge = await badgeInput.inputValue()
    const testBadge = 'E2E Hero ' + Date.now().toString().slice(-4)

    try {
      // Fill new badge text and save
      await badgeInput.fill(testBadge)

      const saveButton = slideOneCard.getByRole('button', { name: 'Save Changes' })
      await expect(saveButton).toBeVisible()
      await saveButton.click()

      await expect(
        page.locator('section[aria-labelledby="hero-slides-heading"]').getByRole('status')
      ).toContainText('Slide updated successfully', {
        timeout: 15000,
      })

      // 5. Navigate to storefront homepage and confirm badge updates
      await page.goto('/')
      await expect(page.locator('body')).toContainText(testBadge, { timeout: 15000 })
    } finally {
      // 6. Cleanup: revert slide #1 to original badge even if assertions fail
      await page.goto('/admin/storefront')
      const cleanupCard = page
        .locator('section[aria-labelledby="hero-slides-heading"] span', { hasText: /^#1$/ })
        .locator('xpath=ancestor::div[contains(@class,"rounded-2xl")][1]')
      await cleanupCard.getByRole('button', { name: 'Edit Badge / Text' }).click()
      await cleanupCard.getByLabel('Badge Text').fill(originalBadge || 'New Collection')
      await cleanupCard.getByRole('button', { name: 'Save Changes' }).click()
      await expect(
        page.locator('section[aria-labelledby="hero-slides-heading"]').getByRole('status')
      ).toContainText('Slide updated successfully', {
        timeout: 15000,
      })
    }
  })
})
