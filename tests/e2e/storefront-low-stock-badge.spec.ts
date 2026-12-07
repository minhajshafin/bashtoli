import { test, expect } from '@playwright/test'
import {
  ensureTestCatalog,
  createOrGetTestAdmin,
  loginViaUI,
  deleteTestUser,
  getAdminClient,
} from './test-helpers'

test.describe('Storefront Low Stock Badge', () => {
  test.beforeAll(async () => {
    await ensureTestCatalog()
  })

  test('alerts customers with Only N left badge on low-stock cards & PDP, stays hidden on healthy stock, and clears after restock', async ({
    page,
    context,
  }) => {
    const suffix = Date.now().toString().slice(-6)
    const adminEmail = `e2e-admin-sf-low-${suffix}@example.com`
    const adminPassword = `AdminPass_${suffix}_Sf!`
    const admin = await createOrGetTestAdmin(adminEmail, adminPassword)
    const supabase = getAdminClient()

    const createdProductIds: string[] = []
    const createdVariantIds: string[] = []

    const lowName = `E2E Storefront Low ${suffix}`
    const lowSlug = `e2e-sf-low-${suffix}`
    const healthyName = `E2E Storefront Healthy ${suffix}`
    const healthySlug = `e2e-sf-healthy-${suffix}`

    try {
      const { data: lowProd, error: lowErr } = await supabase
        .from('products')
        .insert({
          name: lowName,
          slug: lowSlug,
          base_price: 220,
          active: true,
          featured: true,
        })
        .select('id')
        .single()
      if (lowErr || !lowProd) throw new Error(`Seed lowProd failed: ${lowErr?.message}`)
      createdProductIds.push(lowProd.id)

      const { data: lowVar, error: lowVarErr } = await supabase
        .from('product_variants')
        .insert({
          product_id: lowProd.id,
          sku: `E2E-SF-LOW-${suffix}`,
          price: 220,
          stock_qty: 3,
          active: true,
          option_values: { Size: 'A5' },
        })
        .select('id')
        .single()
      if (lowVarErr || !lowVar) throw new Error(`Seed lowVar failed: ${lowVarErr?.message}`)
      createdVariantIds.push(lowVar.id)

      const { data: healthyProd, error: hErr } = await supabase
        .from('products')
        .insert({
          name: healthyName,
          slug: healthySlug,
          base_price: 250,
          active: true,
        })
        .select('id')
        .single()
      if (hErr || !healthyProd) throw new Error(`Seed healthyProd failed: ${hErr?.message}`)
      createdProductIds.push(healthyProd.id)

      const { data: healthyVar, error: hVarErr } = await supabase
        .from('product_variants')
        .insert({
          product_id: healthyProd.id,
          sku: `E2E-SF-OK-${suffix}`,
          price: 250,
          stock_qty: 25,
          active: true,
          option_values: {},
        })
        .select('id')
        .single()
      if (hVarErr || !healthyVar) throw new Error(`Seed healthyVar failed: ${hVarErr?.message}`)
      createdVariantIds.push(healthyVar.id)

      // 1. Catalog view at 360px mobile viewport: low-stock card shows "Only 3 left"; healthy card does not
      await page.setViewportSize({ width: 360, height: 640 })
      await page.goto(`/products?q=${encodeURIComponent(suffix)}`)

      const mainArea = page.getByRole('main')
      const lowCard = mainArea.locator('div.group', { hasText: lowName }).filter({ hasText: 'Buy Now' })
      const healthyCard = mainArea
        .locator('div.group', { hasText: healthyName })
        .filter({ hasText: 'Buy Now' })

      await expect(lowCard).toBeVisible({ timeout: 15000 })
      await expect(healthyCard).toBeVisible({ timeout: 15000 })
      await expect(lowCard.getByLabel('Low stock: only 3 left')).toContainText('Only 3 left')
      await expect(healthyCard.getByText(/Only \d+ left/i)).toHaveCount(0)

      const hasOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth
      )
      expect(hasOverflow).toBe(false)

      // 2. Product Detail Page shows low-stock alert before/after option selection
      await page.setViewportSize({ width: 1280, height: 800 })
      await page.goto(`/products/${lowSlug}`)
      await expect(mainArea.getByRole('heading', { name: lowName, level: 1 })).toBeVisible({
        timeout: 15000,
      })
      await expect(mainArea.getByText('Only 3 left', { exact: true })).toBeVisible()
      await expect(mainArea.getByText(/left in stock/i)).toHaveCount(0)
      await expect(mainArea.getByText(/available\)/i)).toHaveCount(0)

      // 3. Restock via admin studio -> verifies immediate homepage, PDP & catalog invalidation + goBack refresh
      await loginViaUI(page, admin.email, admin.password)
      await page.goto(`/admin/products/${lowProd.id}`)
      const stockInput = page.getByLabel('Stock quantity for A5')
      const saveBtn = page.locator('#product-form-submit')

      // Populate featured cache cleanly at stock=4, warm `/` in a storefront tab, and move forward to `/products`
      await expect(async () => {
        await stockInput.fill('4')
        await expect(saveBtn).toBeVisible()
        await expect(saveBtn).toBeEnabled()
      }).toPass({ timeout: 10000 })
      await saveBtn.click()
      await expect(page.getByRole('status')).toContainText('Variants updated.', { timeout: 15000 })

      const storeTab = await context.newPage()
      try {
        await storeTab.setViewportSize({ width: 1280, height: 800 })
        await storeTab.goto('/')
        const homeCard = storeTab
          .locator(`.carousel-card-item:has-text("${lowName}") >> visible=true`)
        await expect(homeCard).toBeVisible({ timeout: 15000 })
        await expect(homeCard.getByLabel('Low stock: only 4 left')).toContainText('Only 4 left')

        await storeTab.locator('#featured-view-all-link').click()
        await expect(storeTab).toHaveURL(/\/products$/, { timeout: 15000 })

        // Restock to 12 units -> clears badge on `/` (including browser Back restore), PDP, and `/products`
        await expect(async () => {
          await stockInput.fill('12')
          await expect(saveBtn).toBeVisible()
          await expect(saveBtn).toBeEnabled()
        }).toPass({ timeout: 10000 })
        await saveBtn.click()
        await expect(page.getByRole('status')).toContainText('Variants updated.', { timeout: 15000 })

        await storeTab.goBack()
        await expect(storeTab).toHaveURL(/\/$/, { timeout: 15000 })
        await expect(homeCard.getByText(/Only \d+ left/i)).toHaveCount(0, { timeout: 15000 })
      } finally {
        await storeTab.close()
      }

      await page.goto(`/products/${lowSlug}`)
      await expect(mainArea.getByText(/Only \d+ left/i)).toHaveCount(0)
      await expect(mainArea.getByText('In Stock', { exact: true })).toBeVisible()
      await expect(mainArea.getByText(/available\)/i)).toHaveCount(0)

      await page.goto(`/products?q=${encodeURIComponent(suffix)}`)
      const restockedCard = mainArea
        .locator('div.group', { hasText: lowName })
        .filter({ hasText: 'Buy Now' })
      await expect(restockedCard).toBeVisible({ timeout: 15000 })
      await expect(restockedCard.getByText(/Only \d+ left/i)).toHaveCount(0)
    } finally {
      if (createdVariantIds.length > 0) {
        await supabase.from('product_variants').delete().in('id', createdVariantIds)
      }
      if (createdProductIds.length > 0) {
        await supabase.from('products').delete().in('id', createdProductIds)
      }
      await deleteTestUser(admin.id)
    }
  })
})
