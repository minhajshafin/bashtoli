import { test, expect } from '@playwright/test'
import {
  ensureTestCatalog,
  createOrGetTestCustomer,
  getAdminClient,
  loginViaUI,
} from './test-helpers'

test.describe('Account Wishlist Persistence & Interactions', () => {
  test.beforeAll(async () => {
    await ensureTestCatalog()
  })

  test('guest can toggle wishlist on product card with optimistic UI feedback', async ({ page }) => {
    await page.goto('/products?q=E2E+Test+Bamboo+Product')
    await expect(page).toHaveTitle(/Stationery Catalog|Products/i)
    await expect(page.getByRole('link', { name: 'E2E Test Bamboo Product' })).toBeVisible({ timeout: 15000 })

    // Wait for AuthAwareShell hydration so WishlistButton exits pending disabled state
    const addWishlistButton = page.getByRole('button', { name: 'Add to wishlist' })
    await expect(addWishlistButton).toBeVisible({ timeout: 15000 })
    await expect(addWishlistButton).toBeEnabled({ timeout: 15000 })

    // Click to add to wishlist
    await addWishlistButton.click()

    // Expect button to toggle to "Remove from wishlist"
    const removeWishlistButton = page.getByRole('button', { name: 'Remove from wishlist' })
    await expect(removeWishlistButton).toBeVisible({ timeout: 10000 })
    await expect(removeWishlistButton).toBeEnabled({ timeout: 10000 })

    // Click again to toggle back
    await removeWishlistButton.click()
    await expect(addWishlistButton).toBeVisible({ timeout: 10000 })
  })

  test('authenticated customer wishlist syncs to database and /account/wishlist', async ({ page }) => {
    const testEmail = 'e2e-wishlist-user@example.com'
    const customer = await createOrGetTestCustomer(testEmail, 'testpassword123', 'Wishlist Customer')

    // Clean any prior wishlist records for this customer
    const supabase = getAdminClient()
    await supabase.from('wishlist').delete().eq('user_id', customer.id)

    // 1. Log in as customer
    await loginViaUI(page, testEmail, 'testpassword123')

    // 2. Navigate to product detail page
    await page.goto('/products/e2e-test-bamboo-product')
    await expect(page.getByRole('heading', { name: 'E2E Test Bamboo Product' })).toBeVisible()

    const addWishlistButton = page.getByRole('button', { name: 'Add to wishlist' })
    await expect(addWishlistButton).toBeVisible({ timeout: 15000 })
    await expect(addWishlistButton).toBeEnabled({ timeout: 15000 })

    // Click to add to wishlist
    await addWishlistButton.click()
    const removeBtnPDP = page.getByRole('button', { name: 'Remove from wishlist' })
    await expect(removeBtnPDP).toBeVisible({ timeout: 10000 })
    await expect(removeBtnPDP).toBeEnabled({ timeout: 10000 })

    // 3. Navigate to /account/wishlist
    await page.goto('/account/wishlist')
    await expect(page).toHaveURL(/\/account\/wishlist/)
    await expect(page.getByRole('heading', { name: /My Wishlist/i })).toBeVisible()

    // 4. Verify the product appears on the wishlist page
    const pageBody = page.locator('body')
    await expect(pageBody).toContainText('E2E Test Bamboo Product')

    // 5. Remove the item using the card remove button
    const removeBtn = page.getByRole('button', { name: 'Remove E2E Test Bamboo Product from wishlist' })
    await expect(removeBtn).toBeVisible({ timeout: 10000 })
    await expect(removeBtn).toBeEnabled({ timeout: 10000 })
    await removeBtn.click()

    // 6. Verify item is removed
    await expect(removeBtn).toHaveCount(0, { timeout: 10000 })
  })
})
