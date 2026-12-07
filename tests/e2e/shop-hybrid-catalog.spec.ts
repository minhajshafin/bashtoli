import { test, expect } from '@playwright/test'
import { getAdminClient } from './test-helpers'

test.describe('Storefront Shop Hybrid Catalog', () => {
  test('auto-loads up to 2 scroll batches, stops at manual Load More fallback, and restores state on Back', async ({
    page,
  }) => {
    const suffix = Date.now().toString().slice(-6)
    const totalSeeded = 65
    const supabase = getAdminClient()

    const createdProductIds: string[] = []
    const createdVariantIds: string[] = []

    try {
      const baseTime = Date.now()
      const productPayload = Array.from({ length: totalSeeded }, (_, idx) => {
        const num = String(idx + 1).padStart(2, '0')
        const createdAt = new Date(baseTime - idx * 1000).toISOString()
        return {
          name: `E2E Hybrid ${suffix} Item ${num}`,
          slug: `e2e-hybrid-${suffix}-${num}`,
          base_price: 100 + idx,
          active: true,
          featured: false,
          created_at: createdAt,
        }
      })

      const { data: insertedProducts, error: prodErr } = await supabase
        .from('products')
        .insert(productPayload)
        .select('id, base_price')
      if (prodErr || !insertedProducts) {
        throw new Error(`Failed to seed hybrid E2E products: ${prodErr?.message}`)
      }
      for (const p of insertedProducts) {
        createdProductIds.push(p.id)
      }

      const variantPayload = insertedProducts.map((p, idx) => ({
        product_id: p.id,
        sku: `E2E-HYB-${suffix}-${idx + 1}`,
        price: p.base_price,
        stock_qty: 10,
        active: true,
        option_values: {},
      }))

      const { data: insertedVariants, error: varErr } = await supabase
        .from('product_variants')
        .insert(variantPayload)
        .select('id')
      if (varErr || !insertedVariants) {
        throw new Error(`Failed to seed hybrid E2E variants: ${varErr?.message}`)
      }
      for (const v of insertedVariants) {
        createdVariantIds.push(v.id)
      }

      // 1. Mobile 360px viewport: renders initial 20 items, zero overflow, >= 44px button touch target
      await page.setViewportSize({ width: 360, height: 640 })
      const catalogQuery = `E2E Hybrid ${suffix}`
      await page.goto(`/products?q=${encodeURIComponent(catalogQuery)}`)

      const mainArea = page.getByRole('main')
      await expect(mainArea.getByRole('heading', { name: `E2E Hybrid ${suffix} Item 01` })).toBeVisible({
        timeout: 15000,
      })
      await expect(mainArea.locator('text=Showing 20 of 65 pieces >> visible=true').first()).toBeVisible()

      const hasOverflow = await page.evaluate(
        () => document.documentElement.scrollWidth > document.documentElement.clientWidth
      )
      expect(hasOverflow).toBe(false)

      const firstBatchBtn = mainArea.getByRole('button', { name: /Show 20 more \(45 remaining\)/i })
      await expect(firstBatchBtn).toBeVisible()
      const btnBox = await firstBatchBtn.boundingBox()
      expect(btnBox).not.toBeNull()
      expect(btnBox!.height).toBeGreaterThanOrEqual(44)

      // 2. Scroll to trigger auto-load batch #1 (page 2 -> 40 items)
      const batch2ResPromise = page.waitForResponse(
        (res) => res.url().includes('/api/products') && res.url().includes('page=2') && res.status() === 200
      )
      await firstBatchBtn.scrollIntoViewIfNeeded()
      await batch2ResPromise

      await expect(mainArea.getByRole('heading', { name: `E2E Hybrid ${suffix} Item 40` })).toBeVisible({
        timeout: 15000,
      })

      // 3. Scroll to trigger auto-load batch #2 (page 3 -> 60 items)
      const secondBatchBtn = mainArea.getByRole('button', { name: /Show 20 more \(25 remaining\)/i })
      const batch3ResPromise = page.waitForResponse(
        (res) => res.url().includes('/api/products') && res.url().includes('page=3') && res.status() === 200
      )
      await secondBatchBtn.scrollIntoViewIfNeeded()
      await batch3ResPromise

      await expect(mainArea.getByRole('heading', { name: `E2E Hybrid ${suffix} Item 60` })).toBeVisible({
        timeout: 15000,
      })

      // 4. Hybrid guard: scrolling down again after 2 auto-loads keeps manual button without auto-fetching page 4
      const manualBtn = mainArea.getByRole('button', { name: /Show 5 more \(5 remaining\)/i })
      let unexpectedPage4Request = false
      const requestListener = (req: { url: () => string }) => {
        if (req.url().includes('/api/products') && req.url().includes('page=4')) {
          unexpectedPage4Request = true
        }
      }
      page.on('request', requestListener)
      await manualBtn.scrollIntoViewIfNeeded()
      await page.waitForTimeout(500)
      page.off('request', requestListener)
      expect(unexpectedPage4Request).toBe(false)
      await expect(manualBtn).toBeVisible()

      // 5. Clicking manual Load More loads final 5 items and shows end-of-catalog marker
      const batch4ResPromise = page.waitForResponse(
        (res) => res.url().includes('/api/products') && res.url().includes('page=4') && res.status() === 200
      )
      await manualBtn.click()
      await batch4ResPromise

      await expect(mainArea.getByRole('heading', { name: `E2E Hybrid ${suffix} Item 65` })).toBeVisible({
        timeout: 15000,
      })
      await expect(mainArea.locator('text=You\'ve viewed all 65 pieces >> visible=true')).toBeVisible()

      // 6. Navigate to a later item's PDP and goBack -> expanded catalog remains intact
      const item45Heading = mainArea.getByRole('heading', { name: `E2E Hybrid ${suffix} Item 45` })
      await item45Heading.scrollIntoViewIfNeeded()
      await item45Heading.getByRole('link').click()
      await expect(page).toHaveURL(new RegExp(`/products/e2e-hybrid-${suffix}-45$`))
      await expect(mainArea.getByRole('heading', { name: `E2E Hybrid ${suffix} Item 45`, level: 1 })).toBeVisible({
        timeout: 15000,
      })

      await page.goBack()
      await expect(page).toHaveURL(/\/products\?q=/)
      await expect(mainArea.getByRole('heading', { name: `E2E Hybrid ${suffix} Item 45` })).toBeVisible({
        timeout: 15000,
      })
    } finally {
      if (createdVariantIds.length > 0) {
        await supabase.from('product_variants').delete().in('id', createdVariantIds)
      }
      if (createdProductIds.length > 0) {
        await supabase.from('products').delete().in('id', createdProductIds)
      }
    }
  })
})
