/**
 * E2E Locators and Suspense Streaming:
 * app/(storefront)/layout.tsx streams a guest StorefrontLayoutFallback containing
 * page content before swapping in the real shell. During this swap, the DOM briefly
 * contains both a visible fallback copy and a hidden streamed copy.
 *
 * Locators that match hidden elements (e.g. locator('text=...')) can match two elements
 * and fail Playwright strict mode. E2E locators must therefore ignore hidden elements:
 * - headings: page.getByRole('heading', { name: '...' })
 * - buttons: page.getByRole('button', { name: '...' })
 * - plain text with no role: page.locator('text=... >> visible=true')
 */

import fs from 'node:fs'
import path from 'node:path'
import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js'
import type { Page } from '@playwright/test'
import { expect } from '@playwright/test'

/**
 * Loads environment variables from .env.local if not already present.
 */
export function loadEnv(): void {
  const envPath = path.resolve(process.cwd(), '.env.local')
  if (fs.existsSync(envPath)) {
    const content = fs.readFileSync(envPath, 'utf8')
    for (const line of content.split('\n')) {
      const trimmed = line.trim()
      if (!trimmed || trimmed.startsWith('#')) continue
      const eqIdx = trimmed.indexOf('=')
      if (eqIdx !== -1) {
        const key = trimmed.slice(0, eqIdx).trim()
        const val = trimmed.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, '')
        if (!process.env[key]) {
          process.env[key] = val
        }
      }
    }
  }
}

/**
 * Creates an administrative Supabase client using the secret key.
 */
export function getAdminClient(): SupabaseClient {
  loadEnv()

  const e2eUrl = process.env.E2E_SUPABASE_URL
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const key = process.env.SUPABASE_SECRET_KEY

  if (!e2eUrl || e2eUrl !== url) {
    throw new Error(
      'Safety check failed: E2E_SUPABASE_URL must be explicitly set and equal NEXT_PUBLIC_SUPABASE_URL to execute administrative test operations.'
    )
  }

  if (!url || !key) {
    throw new Error('Supabase URL or Secret Key missing in environment.')
  }

  return createClient(url, key, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  })
}

/**
 * Pre-seeds the database with a consistent test category, product, variant, and image.
 */
export async function ensureTestCatalog(): Promise<void> {
  const supabase = getAdminClient()

  // 1. Ensure test category
  const { error: catErr } = await supabase.from('categories').upsert({
    id: 'c1111111-1111-1111-1111-111111111111',
    name: 'E2E Test Category',
    slug: 'e2e-test-category',
    sort_order: 999,
  })
  if (catErr) console.warn('Catalog seed error (category):', catErr.message)

  // 2. Ensure test product
  const { error: prodErr } = await supabase.from('products').upsert({
    id: 'f1111111-1111-1111-1111-111111111111',
    category_id: 'c1111111-1111-1111-1111-111111111111',
    name: 'E2E Test Bamboo Product',
    slug: 'e2e-test-bamboo-product',
    description: 'An active bamboo test product seeded for Playwright checkout flow tests.',
    base_price: 250.00,
    active: true,
  })
  if (prodErr) console.warn('Catalog seed error (product):', prodErr.message)

  // 2b. Ensure test product category association
  const { error: prodCatErr } = await supabase.from('product_categories').upsert(
    {
      product_id: 'f1111111-1111-1111-1111-111111111111',
      category_id: 'c1111111-1111-1111-1111-111111111111',
    },
    { onConflict: 'product_id,category_id' }
  )
  if (prodCatErr) console.warn('Catalog seed error (product_categories):', prodCatErr.message)

  // 3. Ensure test variant with positive stock
  const { error: varErr } = await supabase.from('product_variants').upsert({
    id: 'd1111111-1111-1111-1111-111111111111',
    product_id: 'f1111111-1111-1111-1111-111111111111',
    sku: 'E2E-TEST-SKU-001',
    price: 250.00,
    stock_qty: 150,
    active: true,
    option_values: {},
  })
  if (varErr) console.warn('Catalog seed error (variant):', varErr.message)

  // 4. Ensure test product image
  const { error: imgErr } = await supabase.from('product_images').upsert({
    id: 'e1111111-1111-1111-1111-111111111111',
    product_id: 'f1111111-1111-1111-1111-111111111111',
    url: 'https://images.unsplash.com/photo-1544816155-12df9643f363?auto=format&fit=crop&q=80&w=600',
    sort_order: 0,
    alt_text: 'E2E Test Bamboo Product',
  })
  if (imgErr) console.warn('Catalog seed error (image):', imgErr.message)

  // 5. Ensure test hero slide for admin storefront tests
  const { error: slideErr } = await supabase.from('hero_slides').upsert({
    id: 'a1111111-1111-1111-1111-111111111111',
    image_url: 'https://images.unsplash.com/photo-1544816155-12df9643f363?auto=format&fit=crop&q=80&w=1200',
    alt_text: 'E2E Hero Slide',
    badge_text: 'New Collection',
    badge_color_preset: 'gold',
    link_url: '/products',
    subtext: 'Discover handcrafted stationery essentials.',
    sort_order: 0,
    active: true,
  })
  if (slideErr) console.warn('Catalog seed error (hero slide):', slideErr.message)
}

/**
 * Checks if a Supabase auth error indicates the user is already registered.
 */
function isAlreadyRegisteredError(error: { code?: string; message?: string }): boolean {
  const code = (error.code ?? '').toLowerCase()
  const msg = (error.message ?? '').toLowerCase()
  return (
    code === 'email_exists' ||
    code === 'user_already_exists' ||
    msg.includes('already registered') ||
    msg.includes('already been registered') ||
    msg.includes('user already exists') ||
    msg.includes('email exists')
  )
}

/**
 * Finds an auth user by email, paginating auth.admin.listUsers({ page, perPage: 1000 })
 * until the email is found or the last page is reached.
 */
export async function findUserByEmail(
  email: string,
  client?: SupabaseClient
): Promise<User | null> {
  const supabase = client ?? getAdminClient()
  const targetEmail = email.toLowerCase()
  let page = 1

  while (true) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 1000 })
    if (error || !data?.users || data.users.length === 0) {
      break
    }

    const found = data.users.find((u) => u.email?.toLowerCase() === targetEmail)
    if (found) {
      return found
    }

    if (data.nextPage) {
      page = data.nextPage
    } else if (data.lastPage && page < data.lastPage) {
      page++
    } else {
      break
    }
  }

  return null
}

/**
 * Deletes a test user by user ID using administrative service-role privileges.
 */
export async function deleteTestUser(userId: string, client?: SupabaseClient): Promise<void> {
  const supabase = client ?? getAdminClient()
  const { error } = await supabase.auth.admin.deleteUser(userId)
  if (error) {
    console.warn(`Failed to delete test user ${userId}:`, error.message)
  }
}

/**
 * Prunes stale E2E test auth users whose email matches /^e2e-(claim|admin)-.*@example\.com$/
 * and are older than 1 hour.
 * Must NOT delete the fixed e2e-wishlist-user.
 * Runs only after the E2E_SUPABASE_URL guard has passed (enforced via getAdminClient).
 */
export async function pruneStaleTestUsers(client?: SupabaseClient): Promise<number> {
  const supabase = client ?? getAdminClient()
  const staleRegex = /^e2e-(claim|admin)-.*@example\.com$/i
  const oneHourAgo = Date.now() - 60 * 60 * 1000
  let page = 1
  let deletedCount = 0

  while (true) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: 1000 })
    if (error || !data?.users || data.users.length === 0) {
      break
    }

    for (const user of data.users) {
      const email = user.email ?? ''
      // Safety: Never delete the fixed wishlist user
      if (email.toLowerCase().includes('wishlist')) {
        continue
      }

      if (staleRegex.test(email)) {
        const createdAt = new Date(user.created_at).getTime()
        if (createdAt < oneHourAgo) {
          const { error: delErr } = await supabase.auth.admin.deleteUser(user.id)
          if (!delErr) {
            deletedCount++
          } else {
            console.warn(`Failed to prune stale test user ${email} (${user.id}):`, delErr.message)
          }
        }
      }
    }

    if (data.nextPage) {
      page = data.nextPage
    } else if (data.lastPage && page < data.lastPage) {
      page++
    } else {
      break
    }
  }

  return deletedCount
}

/**
 * Deletes a single synthetic test order by ID.
 */
export async function deleteTestOrder(orderId: string): Promise<void> {
  const supabase = getAdminClient()
  const { error } = await supabase.from('orders').delete().eq('id', orderId)
  if (error) {
    console.warn(`Failed to delete test order ${orderId}:`, error.message)
  }
}

/**
 * Prunes stale synthetic ORD-19990101-* test orders created more than 1 hour ago.
 */
export async function pruneStaleTestOrders(): Promise<number> {
  const supabase = getAdminClient()
  const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString()
  const { data, error } = await supabase
    .from('orders')
    .delete()
    .like('order_number', 'ORD-19990101-%')
    .lt('created_at', oneHourAgo)
    .select('id')

  if (error) {
    console.warn('Failed to prune stale test orders:', error.message)
    return 0
  }
  return data?.length ?? 0
}

/**
 * Creates or retrieves a confirmed admin user for testing with profiles.role = 'admin'.
 */
export async function createOrGetTestAdmin(
  email = `e2e-admin-${Date.now()}@example.com`,
  password = `AdminPass_${Date.now()}_${Math.random().toString(36).slice(2, 8)}!`
): Promise<{ id: string; email: string; password: string }> {
  const supabase = getAdminClient()

  // Check if user already exists across all paginated users
  const existing = await findUserByEmail(email, supabase)

  let userId: string

  if (existing) {
    userId = existing.id
    // Update password to known test password and ensure email is confirmed
    await supabase.auth.admin.updateUserById(userId, {
      password,
      email_confirm: true,
      user_metadata: { full_name: 'E2E Admin' },
    })
  } else {
    const { data: newUser, error } = await supabase.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: 'E2E Admin' },
    })
    if (error) {
      if (isAlreadyRegisteredError(error)) {
        const fallback = await findUserByEmail(email, supabase)
        if (!fallback) {
          throw new Error(`Failed to create test admin ${email}: already registered but lookup failed: ${error.message}`)
        }
        userId = fallback.id
        await supabase.auth.admin.updateUserById(userId, {
          password,
          email_confirm: true,
          user_metadata: { full_name: 'E2E Admin' },
        })
      } else {
        throw new Error(`Failed to create test admin ${email}: ${error.message}`)
      }
    } else if (!newUser?.user) {
      throw new Error(`Failed to create test admin ${email}: no user returned`)
    } else {
      userId = newUser.user.id
    }
  }

  // Update profile to admin role
  const { error: profileErr } = await supabase
    .from('profiles')
    .update({
      role: 'admin',
      full_name: 'E2E Admin',
    })
    .eq('id', userId)

  if (profileErr) {
    throw new Error(`Failed to set admin role in profile for ${email}: ${profileErr.message}`)
  }

  return { id: userId, email, password }
}

/**
 * Creates or retrieves a confirmed customer user for testing.
 */
export async function createOrGetTestCustomer(
  email: string,
  password = 'testpassword123',
  fullName = 'Test Customer',
  phone = '01712345678'
): Promise<{ id: string; email: string; password: string; phone: string }> {
  const supabase = getAdminClient()

  // Check if user already exists across all paginated users
  const existing = await findUserByEmail(email, supabase)

  let userId: string

  if (existing) {
    userId = existing.id
    // Update password to known test password and ensure email is confirmed
    await supabase.auth.admin.updateUserById(userId, {
      password,
      email_confirm: true,
      user_metadata: { full_name: fullName },
    })
  } else {
    const { data: newUser, error } = await supabase.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: fullName },
    })
    if (error) {
      if (isAlreadyRegisteredError(error)) {
        const fallback = await findUserByEmail(email, supabase)
        if (!fallback) {
          throw new Error(`Failed to create test customer ${email}: already registered but lookup failed: ${error.message}`)
        }
        userId = fallback.id
        await supabase.auth.admin.updateUserById(userId, {
          password,
          email_confirm: true,
          user_metadata: { full_name: fullName },
        })
      } else {
        throw new Error(`Failed to create test customer ${email}: ${error.message}`)
      }
    } else if (!newUser?.user) {
      throw new Error(`Failed to create test customer ${email}: no user returned`)
    } else {
      userId = newUser.user.id
    }
  }

  // Update profile phone and full name
  await supabase
    .from('profiles')
    .update({
      phone,
      full_name: fullName,
    })
    .eq('id', userId)

  return { id: userId, email, password, phone }
}

/**
 * Helper to log in a user through the UI form.
 */
export async function loginViaUI(page: Page, email: string, password = 'mypassword123'): Promise<void> {
  await resetRateLimits()
  await page.goto('/login')
  await expect(page.getByRole('heading', { name: /Welcome Back|Member Sign In/i })).toBeVisible()

  await page.fill('input#email', email)
  await page.fill('input#password', password)
  await page.click('button[type="submit"]')

  // Wait for redirection away from login page
  await page.waitForURL((url) => !url.pathname.includes('/login'), { timeout: 15000 })
}

/**
 * Creates an unclaimed guest order matching an email and phone number.
 */
export async function createTestGuestOrder(
  email: string,
  phone = '01712345678',
  customerName = 'Test Guest User'
): Promise<{ id: string; order_number: string; access_token: string }> {
  await resetRateLimits()
  const supabase = getAdminClient()
  await ensureTestCatalog()

  const randomSuffix = Math.floor(1000 + Math.random() * 9000).toString()
  const orderNumber = `ORD-19990101-${randomSuffix}`

  const { data: order, error: orderErr } = await supabase
    .from('orders')
    .insert({
      order_number: orderNumber,
      idempotency_key: crypto.randomUUID(),
      user_id: null,
      customer_name: customerName,
      phone,
      guest_email: email,
      address: '123 Test Street, Gulshan, Dhaka',
      fulfillment_type: 'delivery',
      delivery_zone: 'inside_dhaka',
      subtotal: 250,
      delivery_fee: 70,
      total: 320,
      status: 'pending',
    })
    .select('id, order_number, access_token')
    .single()

  if (orderErr || !order) {
    throw new Error(`Failed to create guest order: ${orderErr?.message}`)
  }

  // Insert order item
  await supabase.from('order_items').insert({
    order_id: order.id,
    product_id: 'f1111111-1111-1111-1111-111111111111',
    variant_id: 'd1111111-1111-1111-1111-111111111111',
    product_name: 'E2E Test Bamboo Product',
    price_at_purchase: 250,
    qty: 1,
  })

  return order
}

/**
 * Resets Upstash Redis rate limit keys so E2E test runs on 127.0.0.1
 * are not falsely throttled by sliding-window limiters.
 *
 * SAFETY GUARD:
 * Refuses to run if executed against production environment or if
 * the mandatory E2E staging URL guard is not present.
 */
export async function resetRateLimits(): Promise<void> {
  loadEnv()

  // 1. Guard against production environment variables
  if (process.env.VERCEL_ENV === 'production') {
    throw new Error('SAFETY VIOLATION: resetRateLimits() cannot be executed in production (VERCEL_ENV=production).')
  }

  // 2. Guard against missing or mismatched staging project URL
  const e2eUrl = process.env.E2E_SUPABASE_URL
  const currentUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
  if (!e2eUrl || e2eUrl !== currentUrl) {
    throw new Error(
      'SAFETY VIOLATION: resetRateLimits() is restricted to test environments with valid E2E_SUPABASE_URL.'
    )
  }

  if (process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN) {
    try {
      const { Redis } = await import('@upstash/redis')
      const redis = Redis.fromEnv()
      const keys = await redis.keys('rl:*')
      if (keys.length > 0) {
        await Promise.all(keys.map((k) => redis.del(k)))
      }
    } catch {
      // Ignore if Redis unreachable
    }
  }
}

