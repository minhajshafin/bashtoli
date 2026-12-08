import { test, expect } from '@playwright/test'
import {
  getAdminClient,
  createOrGetTestAdmin,
  loginViaUI,
  deleteTestUser,
} from './test-helpers'

test.describe('Admin Multi-Category & Bulk Product Actions', () => {
  const createdUserIds: string[] = []
  const createdCategoryIds: string[] = []
  const createdProductSlugs: string[] = []

  test.afterAll(async () => {
    const supabase = getAdminClient()

    if (createdProductSlugs.length > 0) {
      const { data: prods } = await supabase
        .from('products')
        .select('id')
        .in('slug', createdProductSlugs)
      const prodIds = (prods ?? []).map((p) => p.id)
      if (prodIds.length > 0) {
        await supabase.from('product_variants').delete().in('product_id', prodIds)
        await supabase.from('products').delete().in('id', prodIds)
      }
    }

    if (createdCategoryIds.length > 0) {
      await supabase.from('categories').delete().in('id', createdCategoryIds)
    }

    for (const userId of createdUserIds) {
      await deleteTestUser(userId, supabase)
    }
  })

  test('assigns a product to multiple categories, filters by both, and enforces Draft-first bulk delete', async ({
    page,
  }) => {
    const ts = Date.now()
    const supabase = getAdminClient()

    const admin = await createOrGetTestAdmin(
      `e2e-admin-bulk-${ts}@example.com`,
      `AdminBulk_${ts}_!aB`
    )
    createdUserIds.push(admin.id)

    const catAName = `E2E Multi A ${ts}`
    const catBName = `E2E Multi B ${ts}`
    const catASlug = `e2e-multi-a-${ts}`
    const catBSlug = `e2e-multi-b-${ts}`

    const { data: insertedCats, error: catErr } = await supabase
      .from('categories')
      .insert([
        { name: catAName, slug: catASlug, sort_order: 91 },
        { name: catBName, slug: catBSlug, sort_order: 92 },
      ])
      .select('id')
    expect(catErr).toBeNull()
    for (const row of insertedCats ?? []) createdCategoryIds.push(row.id)

    const prod1Name = `E2E Bulk One ${ts}`
    const prod1Slug = `e2e-bulk-one-${ts}`
    const prod2Name = `E2E Bulk Two ${ts}`
    const prod2Slug = `e2e-bulk-two-${ts}`
    createdProductSlugs.push(prod1Slug, prod2Slug)

    await loginViaUI(page, admin.email, admin.password)

    // 1. Create Product 1 with two categories via /admin/products/new
    await page.goto('/admin/products/new')
    await expect(
      page.getByRole('heading', { name: 'Create Product', level: 1 })
    ).toBeVisible({
      timeout: 15000,
    })

    await expect(async () => {
      await page.getByLabel(/Product Name/i).fill(prod1Name)
      await expect(page.getByLabel(/URL Slug/i)).toHaveValue(prod1Slug)
    }).toPass({ timeout: 10000 })
    await expect(page.getByLabel(/Product Name/i)).toHaveValue(prod1Name)
    await page.getByLabel(/Base Price/i).fill('320')
    await page.getByLabel('Initial Stock').fill('12')
    await page.locator('label[for="product-active"]').click()

    await page.getByRole('checkbox', { name: catAName }).check()
    await page.getByRole('checkbox', { name: catBName }).check()

    await expect(page.getByLabel(/Product Name/i)).toHaveValue(prod1Name)
    await page.locator('#product-form-submit').click()
    await expect(page).toHaveURL(/\/admin\/products\/[0-9a-f-]+/, { timeout: 15000 })

    // 2. Verify storefront category filters & PDP display both categories
    await page.goto(`/products?category=${catASlug}`)
    await expect(
      page.getByRole('heading', { name: prod1Name })
    ).toBeVisible({ timeout: 15000 })

    await page.goto(`/products?category=${catBSlug}`)
    await expect(
      page.getByRole('heading', { name: prod1Name })
    ).toBeVisible({ timeout: 15000 })

    await page.goto(`/products/${prod1Slug}`)
    await expect(page.getByRole('link', { name: catAName })).toBeVisible({ timeout: 15000 })
    await expect(page.getByRole('link', { name: catBName })).toBeVisible()

    // 3. Seed second Draft product matching same search prefix for bulk action tests
    const { data: p2, error: p2Err } = await supabase
      .from('products')
      .insert({
        name: prod2Name,
        slug: prod2Slug,
        base_price: 180,
        active: false,
        category_id: insertedCats?.[0]?.id ?? null,
      })
      .select('id')
      .single()
    expect(p2Err).toBeNull()
    if (p2 && insertedCats?.[0]?.id) {
      await supabase.from('product_categories').insert({
        product_id: p2.id,
        category_id: insertedCats[0].id,
      })
    }

    // 4. Open /admin/products unfiltered at desktop 1280x600 to verify pinned top bar & internal table scroll
    await page.setViewportSize({ width: 1280, height: 600 })
    await page.goto('/admin/products')
    await expect(
      page.getByRole('heading', { name: 'Products', level: 1 })
    ).toBeVisible({ timeout: 15000 })
    const tableScrollMetrics = await page.evaluate(() => {
      const region = document.querySelector('.admin-products-table-region') as HTMLElement | null
      if (!region) return null
      if (region.scrollHeight > region.clientHeight) {
        region.scrollTop = 180
      }
      return {
        canScroll: region.scrollHeight > region.clientHeight,
        scrolledTop: region.scrollTop,
        mainScrollTop: document.querySelector('#admin-main-content')?.scrollTop ?? 0,
      }
    })
    expect(tableScrollMetrics).not.toBeNull()
    if (tableScrollMetrics?.canScroll) {
      expect(tableScrollMetrics.scrolledTop).toBeGreaterThan(0)
      expect(tableScrollMetrics.mainScrollTop).toBe(0)
      const selectAllBox = await page
        .getByRole('checkbox', { name: 'Select all products on this page' })
        .boundingBox()
      expect(selectAllBox?.y ?? -1).toBeGreaterThan(0)
    }

    // Open /admin/products filtered to this run at mobile 360px to check responsive toolbar
    await page.setViewportSize({ width: 360, height: 800 })
    await page.goto(`/admin/products?search=${encodeURIComponent(String(ts))}`)
    await expect(page.getByText(prod1Name)).toBeVisible({ timeout: 15000 })
    const hasOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1
    )
    expect(hasOverflow).toBe(false)

    // 5. Select all filtered products on desktop viewport and test Draft-first delete
    await page.setViewportSize({ width: 1280, height: 800 })
    await expect(page.getByText(prod1Name)).toBeVisible({ timeout: 15000 })
    await expect(page.getByText(prod2Name)).toBeVisible()

    await page.getByRole('checkbox', { name: 'Select all products on this page' }).click()
    await expect(page.getByText('2 selected')).toBeVisible()

    // Bulk-add Category B to both selected products and verify category filter works
    await page.getByRole('button', { name: 'Edit Categories' }).click()
    const categoryDialog = page.getByRole('dialog')
    await expect(
      categoryDialog.getByRole('heading', { name: 'Edit Categories' })
    ).toBeVisible()
    await categoryDialog.getByRole('checkbox', { name: new RegExp(catBName) }).check()
    await categoryDialog.getByRole('button', { name: 'Apply to 2 products' }).click()
    await expect(categoryDialog).toBeHidden({ timeout: 10000 })

    await page.getByLabel('Filter products by category').selectOption(catBSlug)
    await expect(page).toHaveURL(new RegExp(`category=${catBSlug}`), { timeout: 15000 })
    await expect(page.getByText('2 selected')).toBeHidden({ timeout: 10000 })
    await expect(page.getByText(prod1Name)).toBeVisible({ timeout: 15000 })
    await expect(page.getByText(prod2Name)).toBeVisible()

    // Verify clickable category item count on /admin/categories navigates back to filtered products
    await page.goto('/admin/categories')
    await expect(
      page.getByRole('link', { name: `View 2 products in ${catBName}` })
    ).toBeVisible({ timeout: 15000 })
    await page.getByRole('link', { name: `View 2 products in ${catBName}` }).click()
    await expect(page).toHaveURL(new RegExp(`category=${catBSlug}`), { timeout: 15000 })
    await expect(page.getByText(prod1Name)).toBeVisible({ timeout: 15000 })
    await expect(page.getByText(prod2Name)).toBeVisible()

    // Select both via Shift-click range selection and test bulk Feature
    await page.getByRole('checkbox', { name: `Select ${prod1Name}` }).click()
    await page
      .getByRole('checkbox', { name: `Select ${prod2Name}` })
      .click({ modifiers: ['Shift'] })
    await expect(page.getByText('2 selected')).toBeVisible()

    await page.getByRole('button', { name: 'Feature', exact: true }).click()
    await expect(
      page.getByRole('switch', { name: `Toggle ${prod1Name} featured` })
    ).toHaveAttribute('aria-checked', 'true', { timeout: 10000 })
    await expect(
      page.getByRole('switch', { name: `Toggle ${prod2Name} featured` })
    ).toHaveAttribute('aria-checked', 'true', { timeout: 10000 })

    // Bulk-set exact price via Edit Price dialog
    await page.getByRole('button', { name: 'Edit Price' }).click()
    const priceDialog = page.getByRole('dialog')
    await expect(
      priceDialog.getByRole('heading', { name: 'Edit Prices' })
    ).toBeVisible()
    await priceDialog.getByRole('radio', { name: 'Set Price' }).click()
    await priceDialog.getByLabel('New Base Price (BDT)').fill('250')
    await priceDialog.getByRole('button', { name: 'Apply to 2 products' }).click()
    await expect(priceDialog).toBeHidden({ timeout: 10000 })
    await expect(page.getByText('Tk 250.00')).toHaveCount(2, { timeout: 10000 })

    // Attempt Delete while prod1 is Active -> prompts Change to Draft
    await page.getByRole('button', { name: 'Delete', exact: true }).click()
    await expect(
      page.getByRole('dialog').getByRole('button', { name: 'Change to Draft' })
    ).toBeVisible()
    await page.getByRole('dialog').getByRole('button', { name: 'Change to Draft' }).click()
    await expect(page.getByRole('dialog')).toBeHidden({ timeout: 10000 })

    // Selection remains intact -> click Delete again -> Delete Products
    await expect(page.getByText('2 selected')).toBeVisible({ timeout: 10000 })
    await page.getByRole('button', { name: 'Delete', exact: true }).click()
    await expect(
      page.getByRole('dialog').getByRole('button', { name: 'Delete Products' })
    ).toBeVisible()
    await page.getByRole('dialog').getByRole('button', { name: 'Delete Products' }).click()

    await expect(page.getByText('No products found')).toBeVisible({ timeout: 15000 })
  })
})
