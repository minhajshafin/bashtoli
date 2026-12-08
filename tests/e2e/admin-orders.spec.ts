import { test, expect } from '@playwright/test'
import {
  ensureTestCatalog,
  createOrGetTestAdmin,
  createTestGuestOrder,
  loginViaUI,
  deleteTestUser,
  deleteTestOrder,
} from './test-helpers'

test.describe('Admin Order Lifecycle & Fulfillment', () => {
  let createdAdminId: string | undefined
  let seedOrder: { id: string; order_number: string } | undefined

  test.beforeAll(async () => {
    await ensureTestCatalog()
    seedOrder = await createTestGuestOrder('admin-order-seed@example.com')
  })

  test.afterAll(async () => {
    if (seedOrder?.id) {
      await deleteTestOrder(seedOrder.id)
    }
    if (createdAdminId) {
      await deleteTestUser(createdAdminId)
    }
  })

  test('admin should view orders list, inspect order details, and transition status', async ({ page }) => {
    expect(seedOrder).toBeDefined()
    const targetOrder = seedOrder!

    // 1. Provision dedicated E2E admin with random credentials
    const adminEmail = `e2e-admin-orders-${Date.now()}@example.com`
    const adminPassword = `AdminPass_${Date.now()}_${Math.random().toString(36).slice(2, 8)}!`
    const admin = await createOrGetTestAdmin(adminEmail, adminPassword)
    createdAdminId = admin.id

    // Log in via UI as admin
    await loginViaUI(page, admin.email, admin.password)

    // 2. Navigate to Admin Orders list and filter to the seeded order
    await page.goto('/admin/orders')
    await expect(page.getByRole('heading', { name: 'Orders', level: 1 })).toBeVisible()

    await page.fill('#admin-orders-search', targetOrder.order_number)
    await page.getByRole('button', { name: 'Filter' }).click()

    // 3. Open the exact seeded order
    const orderDetailLink = page.locator(`#admin-view-order-${targetOrder.order_number}`)
    await expect(orderDetailLink).toBeVisible({ timeout: 15000 })
    await orderDetailLink.click()

    // 4. Verify order details page renders the seeded order
    await expect(page).toHaveURL(new RegExp(`/admin/orders/${targetOrder.id}$`))
    const orderHeading = page.getByRole('heading', { name: targetOrder.order_number })
    await expect(orderHeading).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Purchased Items' })).toBeVisible()

    // 5. Verify initial pending status and transition to confirmed (fail if not pending)
    const statusSelect = page.locator('select#order-status-select-input')
    await expect(statusSelect).toBeVisible()
    await expect(statusSelect).toHaveValue('pending')

    await statusSelect.selectOption('confirmed')

    // Verify select, header status badge, and status history reflect confirmed
    await expect(statusSelect).toHaveValue('confirmed', { timeout: 10000 })
    await expect(orderHeading.locator('..')).toContainText(/confirmed/i, { timeout: 10000 })

    const historySection = page.getByRole('heading', { name: 'Status History' }).locator('..')
    await expect(historySection).toContainText('Confirmed', { timeout: 10000 })

    // 6. Navigate back to /admin/orders, select the order via checkbox, and bulk-ship it
    await page.goto('/admin/orders')
    await expect(page.getByRole('heading', { name: 'Orders', level: 1 })).toBeVisible()
    await page.fill('#admin-orders-search', targetOrder.order_number)
    await page.getByRole('button', { name: 'Filter' }).click()

    const orderCheckbox = page.getByRole('checkbox', {
      name: `Select order ${targetOrder.order_number}`,
    })
    await expect(orderCheckbox).toBeVisible({ timeout: 15000 })
    await orderCheckbox.click()
    await expect(page.getByText('1 selected')).toBeVisible()

    await page.getByRole('button', { name: 'Ship', exact: true }).click()
    const orderRow = page.locator('tr', { hasText: targetOrder.order_number })
    await expect(orderRow).toContainText(/shipped/i, { timeout: 10000 })
  })
})
