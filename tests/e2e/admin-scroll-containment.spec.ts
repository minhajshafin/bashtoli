import { test, expect } from '@playwright/test'
import {
  ensureTestCatalog,
  createOrGetTestAdmin,
  loginViaUI,
  deleteTestUser,
} from './test-helpers'

test.describe('Admin Shell Scroll Containment & Canvas Theme', () => {
  let createdAdminId: string | undefined

  test.beforeAll(async () => {
    await ensureTestCatalog()
  })

  test.afterAll(async () => {
    if (createdAdminId) {
      await deleteTestUser(createdAdminId)
    }
  })

  test('prevents root document scrolling past admin shell and matches root canvas background to admin theme', async ({
    browser,
  }) => {
    const adminEmail = `e2e-admin-scroll-${Date.now()}@example.com`
    const adminPassword = `AdminPass_${Date.now()}_${Math.random().toString(36).slice(2, 8)}!`
    const admin = await createOrGetTestAdmin(adminEmail, adminPassword)
    createdAdminId = admin.id

    const context = await browser.newContext({
      viewport: { width: 1440, height: 800 },
      colorScheme: 'dark',
    })
    const page = await context.newPage()

    try {
      await loginViaUI(page, admin.email, admin.password)

      const routes = [
        '/admin',
        '/admin/products',
        '/admin/products/f1111111-1111-1111-1111-111111111111',
        '/admin/staff',
      ]

      const viewports = [
        { width: 1440, height: 800 },
        { width: 1440, height: 350 },
        { width: 360, height: 640 },
      ]

      for (const vp of viewports) {
        await page.setViewportSize(vp)
        for (const route of routes) {
          await page.goto(route)
          const main = page.locator('#admin-main-content')
          await expect(main).toBeVisible({ timeout: 15000 })

          const metrics = await page.evaluate(() => {
            window.scrollTo(0, 500)
            return {
              scrollHeight: document.documentElement.scrollHeight,
              innerHeight: window.innerHeight,
              scrollWidth: document.documentElement.scrollWidth,
              innerWidth: window.innerWidth,
              scrollY: window.scrollY,
              bodyBg: getComputedStyle(document.body).backgroundColor,
              htmlBg: getComputedStyle(document.documentElement).backgroundColor,
            }
          })

          expect(metrics.scrollHeight).toBe(metrics.innerHeight)
          expect(metrics.scrollWidth).toBe(metrics.innerWidth)
          expect(metrics.scrollY).toBe(0)
          expect(metrics.bodyBg).toBe('rgb(16, 19, 21)')
          expect(metrics.htmlBg).toBe('rgb(16, 19, 21)')
        }
      }

      // Verify wheel scrolling stays isolated to #admin-main-content on product edit
      await page.setViewportSize({ width: 1440, height: 800 })
      await page.goto('/admin/products/f1111111-1111-1111-1111-111111111111')
      await expect(page.getByRole('heading', { name: 'Variants' })).toBeVisible({
        timeout: 15000,
      })

      await page.mouse.move(100, 400)
      await page.mouse.wheel(0, 600)
      expect(await page.evaluate(() => window.scrollY)).toBe(0)

      await page.mouse.move(700, 400)
      await page.mouse.wheel(0, 2000)
      await expect
        .poll(() =>
          page.evaluate(() => ({
            scrollY: window.scrollY,
            mainScrollTop: document.querySelector('#admin-main-content')?.scrollTop ?? 0,
          }))
        )
        .toMatchObject({ scrollY: 0 })

      const mainScrollTop = await page.evaluate(
        () => document.querySelector('#admin-main-content')?.scrollTop ?? 0
      )
      expect(mainScrollTop).toBeGreaterThan(0)

      // Toggling to light mode updates root & body canvas background too
      await page.locator('#admin-theme-toggle').click()
      const lightCanvas = await page.evaluate(() => ({
        bodyBg: getComputedStyle(document.body).backgroundColor,
        htmlBg: getComputedStyle(document.documentElement).backgroundColor,
      }))
      expect(lightCanvas.bodyBg).toBe('rgb(247, 248, 249)')
      expect(lightCanvas.htmlBg).toBe('rgb(247, 248, 249)')

      // Storefront retains its cream canvas outside /admin
      await page.goto('/')
      await expect(page.locator('main')).toBeVisible({ timeout: 15000 })
      const storefrontBg = await page.evaluate(
        () => getComputedStyle(document.body).backgroundColor
      )
      expect(storefrontBg).toBe('rgb(244, 237, 224)')
    } finally {
      await context.close()
    }
  })
})
