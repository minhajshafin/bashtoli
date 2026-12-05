import { test, expect } from '@playwright/test'
import {
  ensureTestCatalog,
  createOrGetTestAdmin,
  loginViaUI,
  deleteTestUser,
  getAdminClient,
} from './test-helpers'
import { extractProductImageStoragePath } from '../../lib/utils/storage-path'

const TINY_PNG_BUFFER = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
)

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

  test('deleting a hero slide with a Supabase-hosted image removes it from the storage bucket', async ({ page }) => {
    const adminEmail = `e2e-admin-hero-del-${Date.now()}@example.com`
    const adminPassword = `AdminPass_${Date.now()}_${Math.random().toString(36).slice(2, 8)}!`
    const admin = await createOrGetTestAdmin(adminEmail, adminPassword)

    const adminClient = getAdminClient()
    const uniqueSuffix = Date.now().toString().slice(-6)
    const fileName = `e2e-hero-${uniqueSuffix}.png`
    const storagePath = `hero-slides/${fileName}`
    const badgeLabel = `E2E Storage ${uniqueSuffix}`
    let createdSlideId: string | null = null
    let uploadedStoragePath: string | null = null

    try {
      // Seed the storage object and hero_slides row in Node so Chromium doesn't need direct cross-origin upload
      const { error: uploadError } = await adminClient.storage
        .from('product-images')
        .upload(storagePath, TINY_PNG_BUFFER, {
          contentType: 'image/png',
          upsert: false,
        })
      expect(uploadError).toBeNull()
      uploadedStoragePath = storagePath

      const { data: publicUrlData } = adminClient.storage
        .from('product-images')
        .getPublicUrl(storagePath)
      expect(extractProductImageStoragePath(publicUrlData.publicUrl)).toBe(storagePath)

      const { data: filesBefore, error: listBeforeErr } = await adminClient.storage
        .from('product-images')
        .list('hero-slides', { search: fileName })
      expect(listBeforeErr).toBeNull()
      expect(filesBefore?.some((f) => f.name === fileName)).toBe(true)

      const { data: createdSlide, error: insertError } = await adminClient
        .from('hero_slides')
        .insert({
          image_url: publicUrlData.publicUrl,
          alt_text: 'E2E Storage Cleanup Slide',
          badge_text: badgeLabel,
          badge_color_preset: 'gold',
          link_url: '/products',
          subtext: 'Storage cleanup test',
          sort_order: 99,
          active: false,
        })
        .select('id, image_url')
        .single()

      expect(insertError).toBeNull()
      expect(createdSlide).toBeTruthy()
      createdSlideId = createdSlide!.id

      await loginViaUI(page, admin.email, admin.password)
      await page.goto('/admin/storefront')
      await expect(page.getByRole('heading', { name: 'Storefront Settings', level: 1 })).toBeVisible()

      const heroSection = page.locator('section[aria-labelledby="hero-slides-heading"]')
      const targetCard = heroSection.locator('div.rounded-2xl', { hasText: badgeLabel })
      await expect(targetCard).toBeVisible({ timeout: 15000 })

      await targetCard.getByRole('button', { name: 'Delete' }).click()
      const dialog = page.locator('dialog.admin-dialog')
      await expect(dialog).toBeVisible({ timeout: 5000 })
      await dialog.getByRole('button', { name: 'Remove Slide' }).click()

      await expect(heroSection.getByRole('status')).toContainText('Slide deleted successfully.', {
        timeout: 15000,
      })

      const { data: remainingSlide } = await adminClient
        .from('hero_slides')
        .select('id')
        .eq('id', createdSlideId)
        .maybeSingle()
      expect(remainingSlide).toBeNull()
      createdSlideId = null

      const { data: filesAfter, error: listAfterErr } = await adminClient.storage
        .from('product-images')
        .list('hero-slides', { search: fileName })
      expect(listAfterErr).toBeNull()
      expect(filesAfter?.some((f) => f.name === fileName)).toBe(false)
      uploadedStoragePath = null
    } finally {
      if (createdSlideId) {
        await adminClient.from('hero_slides').delete().eq('id', createdSlideId)
      }
      if (uploadedStoragePath) {
        await adminClient.storage.from('product-images').remove([uploadedStoragePath])
      }
      await deleteTestUser(admin.id)
    }
  })
})
