import { test, expect } from '@playwright/test'
import {
  getAdminClient,
  createOrGetTestAdmin,
  createOrGetTestCustomer,
  loginViaUI,
  deleteTestUser,
} from './test-helpers'

test.describe('Admin RBAC & Categories Management', () => {
  const createdUserIds: string[] = []
  let createdCategorySlug: string | undefined

  test.afterAll(async () => {
    const supabase = getAdminClient()
    if (createdCategorySlug) {
      await supabase.from('categories').delete().eq('slug', createdCategorySlug)
    }
    for (const userId of createdUserIds) {
      await deleteTestUser(userId, supabase)
    }
  })

  test('redirects customers away from /admin and redirects staff away from /admin/staff', async ({
    page,
    browser,
  }) => {
    const ts = Date.now()
    const customer = await createOrGetTestCustomer(
      `e2e-admin-rbac-cust-${ts}@example.com`,
      `CustPass_${ts}_!aB`,
      'E2E Customer RBAC'
    )
    createdUserIds.push(customer.id)

    await loginViaUI(page, customer.email, customer.password)
    await page.goto('/admin')
    await expect(page).toHaveURL(/\/(?:\?.*)?$/, { timeout: 15000 })

    // Provision a staff-role account (middleware permits /admin/*, /admin/staff redirects non-admin)
    const staffEmail = `e2e-admin-rbac-staff-${ts}@example.com`
    const staffPassword = `StaffPass_${ts}_!aB`
    const staff = await createOrGetTestAdmin(staffEmail, staffPassword)
    createdUserIds.push(staff.id)

    const supabase = getAdminClient()
    const { error: downgradeErr } = await supabase
      .from('profiles')
      .update({ role: 'staff', full_name: 'E2E Staff RBAC' })
      .eq('id', staff.id)
    expect(downgradeErr).toBeNull()

    const staffContext = await browser.newContext()
    const staffPage = await staffContext.newPage()
    try {
      await loginViaUI(staffPage, staff.email, staff.password)

      await staffPage.goto('/admin')
      await expect(staffPage.getByRole('heading', { name: 'Dashboard', level: 1 })).toBeVisible({
        timeout: 15000,
      })

      await staffPage.goto('/admin/staff')
      await expect(staffPage).toHaveURL(/\/admin(?:\?.*)?$/, { timeout: 15000 })
    } finally {
      await staffContext.close()
    }
  })

  test('admin can view /admin/staff and create, edit, and delete a category', async ({ page }) => {
    const ts = Date.now()
    const admin = await createOrGetTestAdmin(
      `e2e-admin-rbac-owner-${ts}@example.com`,
      `OwnerPass_${ts}_!aB`
    )
    createdUserIds.push(admin.id)

    await loginViaUI(page, admin.email, admin.password)

    await page.goto('/admin/staff')
    await expect(page.getByRole('heading', { name: 'Staff Accounts', level: 1 })).toBeVisible({
      timeout: 15000,
    })
    await expect(page.getByRole('heading', { name: 'Add Staff Member' })).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Staff Directory' })).toBeVisible()

    const initialName = `E2E Desk Trays ${ts}`
    const updatedName = `E2E Bamboo Trays ${ts}`
    const slug = `e2e-desk-trays-${ts}`
    createdCategorySlug = slug

    await page.goto('/admin/categories')
    await expect(page.getByRole('heading', { name: 'Categories', level: 1 })).toBeVisible({
      timeout: 15000,
    })

    try {
      await page.locator('#new-category-btn').click()
      await expect(page.getByRole('heading', { name: 'New Category' })).toBeVisible()

      await page.fill('#category-name', initialName)
      await expect(page.locator('#category-slug')).toHaveValue(slug)
      await page.fill('#category-sort-order', '999')
      await page.locator('#category-form-submit').click()

      await expect(page).toHaveURL(/\/admin\/categories(?:\?.*)?$/, { timeout: 15000 })
      const createdRow = page.locator('tr', { hasText: initialName })
      await expect(createdRow).toBeVisible({ timeout: 15000 })

      await createdRow.getByRole('link', { name: `Edit ${initialName}` }).click()
      await expect(page.getByRole('heading', { name: 'Edit Category' })).toBeVisible()
      await page.fill('#category-name', updatedName)
      await page.locator('#category-form-submit').click()

      await expect(page).toHaveURL(/\/admin\/categories(?:\?.*)?$/, { timeout: 15000 })
      const updatedRow = page.locator('tr', { hasText: updatedName })
      await expect(updatedRow).toBeVisible({ timeout: 15000 })

      await updatedRow.getByRole('button', { name: `Delete ${updatedName}` }).click()
      await page.getByRole('button', { name: 'Delete Category' }).click()

      await expect(page.locator('tr', { hasText: updatedName })).toHaveCount(0, { timeout: 15000 })
      createdCategorySlug = undefined
    } finally {
      if (createdCategorySlug) {
        const supabase = getAdminClient()
        await supabase.from('categories').delete().eq('slug', createdCategorySlug)
      }
    }
  })
})
