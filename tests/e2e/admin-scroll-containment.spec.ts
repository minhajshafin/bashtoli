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

      await expect
        .poll(() =>
          page.evaluate(() => {
            const el = document.querySelector('#admin-main-content')
            return el ? el.scrollHeight > el.clientHeight : false
          })
        )
        .toBe(true)

      await page.mouse.move(700, 400)
      await page.mouse.wheel(0, 2000)
      await expect
        .poll(() =>
          page.evaluate(() => ({
            scrollY: window.scrollY,
            scrolledMain: (document.querySelector('#admin-main-content')?.scrollTop ?? 0) > 0,
          }))
        )
        .toEqual({ scrollY: 0, scrolledMain: true })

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

  test('confirm dialog renders opaque themed surface, backdrop, and compact width', async ({
    page,
  }) => {
    const adminEmail = `e2e-admin-dialog-${Date.now()}@example.com`
    const adminPassword = `AdminPass_${Date.now()}_${Math.random().toString(36).slice(2, 8)}!`
    const admin = await createOrGetTestAdmin(adminEmail, adminPassword)
    const { getAdminClient } = await import('./test-helpers')
    const supabase = getAdminClient()
    let tempSlideId: string | null = null

    try {
      const { data: insertedSlide } = await supabase
        .from('hero_slides')
        .insert({
          image_url:
            'https://images.unsplash.com/photo-1544816155-12df9643f363?auto=format&fit=crop&q=80&w=1200',
          alt_text: 'E2E Dialog Temp Slide',
          badge_text: 'E2E Temp',
          badge_color_preset: 'gold',
          link_url: '/products',
          subtext: 'Temporary slide for dialog check',
          sort_order: 99,
          active: false,
        })
        .select('id')
        .single()
      tempSlideId = insertedSlide?.id ?? null

      await loginViaUI(page, admin.email, admin.password)
      await page.setViewportSize({ width: 1280, height: 800 })
      await page.goto('/admin/products')
      await expect(page.getByRole('heading', { name: 'Products', level: 1 })).toBeVisible({
        timeout: 15000,
      })
      await expect(page.getByText(/Failed to load products/i)).toHaveCount(0)

      await page.goto('/admin/storefront')
      await expect(page.getByRole('heading', { name: 'Storefront Settings' })).toBeVisible({
        timeout: 15000,
      })

      await page.locator('button[title="Delete slide"]:enabled').last().click()
      const dialog = page.locator('dialog.admin-dialog')
      await expect(dialog).toBeVisible({ timeout: 5000 })
      await page.waitForTimeout(300)

      const readMetrics = () =>
        page.evaluate(() => {
          const d = document.querySelector('dialog.admin-dialog') as HTMLDialogElement | null
          const card = d?.firstElementChild as HTMLElement | null
          const dangerBtn = Array.from(d?.querySelectorAll('button') ?? []).pop() as
            | HTMLElement
            | undefined
          const csD = d ? getComputedStyle(d) : null
          const csCard = card ? getComputedStyle(card) : null
          const csBtn = dangerBtn ? getComputedStyle(dangerBtn) : null
          const csBackdrop = d ? getComputedStyle(d, '::backdrop') : null
          return {
            dialogWidth: d?.getBoundingClientRect().width ?? 0,
            maxWidth: csD?.maxWidth ?? '',
            cardBg: csCard?.backgroundColor ?? '',
            cardBorder: csCard?.borderColor ?? '',
            btnBg: csBtn?.backgroundColor ?? '',
            backdropBg: csBackdrop?.backgroundColor ?? '',
            insideAdminTheme: Boolean(d?.closest('.admin-theme')),
          }
        })

      // 1. Light theme check
      const lightMetrics = await readMetrics()
      expect(lightMetrics.insideAdminTheme).toBe(true)
      expect(lightMetrics.dialogWidth).toBeLessThanOrEqual(384)
      expect(lightMetrics.dialogWidth).toBeGreaterThan(280)
      expect(lightMetrics.cardBg).toBe('rgb(252, 252, 253)')
      expect(lightMetrics.btnBg).toBe('rgb(172, 32, 41)')
      expect(lightMetrics.backdropBg).not.toBe('rgba(0, 0, 0, 0)')

      // 2. Toggle to Dark theme explicitly and verify opaque dark dialog + backdrop
      await page.getByRole('button', { name: 'Cancel' }).click()
      await expect(dialog).toBeHidden({ timeout: 5000 })
      await page.locator('#admin-theme-toggle').click()
      await page.locator('button[title="Delete slide"]:enabled').last().click()
      await expect(dialog).toBeVisible({ timeout: 5000 })
      await page.waitForTimeout(300)

      const darkMetrics = await readMetrics()
      expect(darkMetrics.insideAdminTheme).toBe(true)
      expect(darkMetrics.dialogWidth).toBeLessThanOrEqual(384)
      expect(darkMetrics.cardBg).toBe('rgb(23, 27, 30)')
      expect(darkMetrics.btnBg).toBe('rgb(247, 135, 141)')
      expect(darkMetrics.backdropBg).not.toBe('rgba(0, 0, 0, 0)')
    } finally {
      if (tempSlideId) {
        await supabase.from('hero_slides').delete().eq('id', tempSlideId)
      }
      await deleteTestUser(admin.id, supabase)
    }
  })
})
