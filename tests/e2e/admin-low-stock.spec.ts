import { test, expect } from '@playwright/test'
import {
  ensureTestCatalog,
  createOrGetTestAdmin,
  loginViaUI,
  deleteTestUser,
  getAdminClient,
} from './test-helpers'

test.describe('Admin Low Stock Alert System', () => {
  test.beforeAll(async () => {
    await ensureTestCatalog()
  })

  test('filters out inactive variants and draft products, updates threshold, validates 360px layout, and refreshes after restock', async ({
    page,
  }) => {
    const uniqueSuffix = Date.now().toString().slice(-6)
    const adminEmail = `e2e-admin-lowstock-${uniqueSuffix}@example.com`
    const adminPassword = `AdminPass_${uniqueSuffix}_Ls!`
    const admin = await createOrGetTestAdmin(adminEmail, adminPassword)
    const supabase = getAdminClient()

    const createdProductIds: string[] = []
    const createdVariantIds: string[] = []

    const activeName = `E2E Low Stock Item ${uniqueSuffix}`
    const inactiveVarName = `E2E Inactive Variant Item ${uniqueSuffix}`
    const draftProdName = `E2E Draft Low Stock Item ${uniqueSuffix}`

    try {
      const { data: prodA, error: errA } = await supabase
        .from('products')
        .insert({
          name: activeName,
          slug: `e2e-low-act-${uniqueSuffix}`,
          base_price: 150,
          active: true,
        })
        .select('id')
        .single()
      if (errA || !prodA) throw new Error(`Seed prodA failed: ${errA?.message}`)
      createdProductIds.push(prodA.id)

      const { data: varA, error: errVarA } = await supabase
        .from('product_variants')
        .insert({
          product_id: prodA.id,
          sku: `E2E-LOW-ACT-${uniqueSuffix}`,
          price: 150,
          stock_qty: 2,
          active: true,
          option_values: { Size: 'M' },
        })
        .select('id')
        .single()
      if (errVarA || !varA) throw new Error(`Seed varA failed: ${errVarA?.message}`)
      createdVariantIds.push(varA.id)

      const { data: prodB, error: errB } = await supabase
        .from('products')
        .insert({
          name: inactiveVarName,
          slug: `e2e-low-inact-${uniqueSuffix}`,
          base_price: 120,
          active: true,
        })
        .select('id')
        .single()
      if (errB || !prodB) throw new Error(`Seed prodB failed: ${errB?.message}`)
      createdProductIds.push(prodB.id)

      const { data: varB, error: errVarB } = await supabase
        .from('product_variants')
        .insert({
          product_id: prodB.id,
          sku: `E2E-LOW-INACT-${uniqueSuffix}`,
          price: 120,
          stock_qty: 0,
          active: false,
          option_values: {},
        })
        .select('id')
        .single()
      if (errVarB || !varB) throw new Error(`Seed varB failed: ${errVarB?.message}`)
      createdVariantIds.push(varB.id)

      const { data: prodC, error: errC } = await supabase
        .from('products')
        .insert({
          name: draftProdName,
          slug: `e2e-low-draft-${uniqueSuffix}`,
          base_price: 90,
          active: false,
        })
        .select('id')
        .single()
      if (errC || !prodC) throw new Error(`Seed prodC failed: ${errC?.message}`)
      createdProductIds.push(prodC.id)

      const { data: varC, error: errVarC } = await supabase
        .from('product_variants')
        .insert({
          product_id: prodC.id,
          sku: `E2E-LOW-DRAFT-${uniqueSuffix}`,
          price: 90,
          stock_qty: 0,
          active: true,
          option_values: {},
        })
        .select('id')
        .single()
      if (errVarC || !varC) throw new Error(`Seed varC failed: ${errVarC?.message}`)
      createdVariantIds.push(varC.id)

      await loginViaUI(page, admin.email, admin.password)
      await page.setViewportSize({ width: 1280, height: 800 })
      await page.goto('/admin')

      const panel = page.locator('#low-stock-panel')
      await expect(panel).toBeVisible({ timeout: 15000 })
      await expect(panel).toContainText(activeName)
      await expect(panel).toContainText('2 left')
      await expect(panel.getByText(inactiveVarName)).toHaveCount(0)
      await expect(panel.getByText(draftProdName)).toHaveCount(0)

      // Update threshold to 1 -> persists in DB across navigation/reload, hides stock=2 item on Admin & PDP
      const thresholdSpinbutton = panel.getByRole('spinbutton', { name: 'Threshold' })
      await expect(async () => {
        await thresholdSpinbutton.fill('1')
        await expect(thresholdSpinbutton).toHaveValue('1')
      }).toPass({ timeout: 10000 })
      await panel.getByRole('button', { name: 'Update' }).click()

      await expect(page.getByText('Low-stock threshold updated to 1 units.')).toBeVisible({
        timeout: 15000,
      })
      await expect(page).toHaveURL(/\/admin$/)
      await expect(panel.getByText(activeName)).toHaveCount(0)
      await expect(panel).toContainText('Active variants at or below 1 units')

      // Navigate away and reload to verify persistence (no URL-param reset)
      await page
        .getByRole('navigation', { name: 'Admin Sections' })
        .getByRole('link', { name: 'Products' })
        .click()
      await expect(page).toHaveURL(/\/admin\/products$/)
      await page
        .getByRole('navigation', { name: 'Admin Sections' })
        .getByRole('link', { name: 'Dashboard' })
        .click()
      await expect(page).toHaveURL(/\/admin$/)
      await page.reload()
      await expect(panel.getByRole('spinbutton', { name: 'Threshold' })).toHaveValue('1', {
        timeout: 15000,
      })
      await expect(panel.getByText(activeName)).toHaveCount(0)

      // Storefront PDP picks up threshold=1 dynamically (stock=2 is now In Stock, not low)
      await page.goto(`/products/e2e-low-act-${uniqueSuffix}`)
      const mainArea = page.getByRole('main')
      await expect(mainArea.getByRole('heading', { name: activeName, level: 1 })).toBeVisible({
        timeout: 15000,
      })
      await expect(mainArea.getByText('In Stock', { exact: true })).toBeVisible()
      await expect(mainArea.getByText(/Only \d+ left/i)).toHaveCount(0)

      // Return to /admin and Reset back to default 5
      await page.goto('/admin')
      await expect(panel.getByRole('button', { name: 'Reset' })).toBeVisible({ timeout: 15000 })
      await panel.getByRole('button', { name: 'Reset' }).click()
      await expect(page.getByText('Low-stock threshold updated to 5 units.')).toBeVisible({
        timeout: 15000,
      })
      await expect(panel.getByRole('spinbutton', { name: 'Threshold' })).toHaveValue('5')
      await expect(panel).toContainText(activeName)

      // 360px mobile viewport layout check
      await page.setViewportSize({ width: 360, height: 640 })
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth
      )
      expect(overflow).toBe(false)
      await page.setViewportSize({ width: 1280, height: 800 })

      // Navigate via Restock link, update stock to 20, return to Dashboard, and confirm cleared
      await panel.locator(`#admin-edit-low-stock-${varA.id}`).click()
      await expect(page).toHaveURL(new RegExp(`/admin/products/${prodA.id}$`))

      const stockInput = page.getByLabel('Stock quantity for M')
      const saveBtn = page.locator('#product-form-submit')
      await expect(async () => {
        await stockInput.fill('20')
        await expect(saveBtn).toBeVisible()
        await expect(saveBtn).toBeEnabled()
      }).toPass({ timeout: 10000 })
      await saveBtn.click()
      await expect(page.getByRole('status')).toContainText('Variants updated.', { timeout: 15000 })

      await page
        .getByRole('navigation', { name: 'Admin Sections' })
        .getByRole('link', { name: 'Dashboard' })
        .click()
      await expect(page).toHaveURL(/\/admin$/)
      await expect(page.locator('#low-stock-panel').getByText(activeName)).toHaveCount(0)
    } finally {
      try {
        await supabase
          .from('store_settings')
          .upsert({ id: 1, low_stock_threshold: 5, updated_at: new Date().toISOString() })
      } catch {
        // Ignore cleanup failure if migration 009 is not yet applied
      }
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
