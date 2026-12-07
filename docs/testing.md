# Testing & Observability

## Environments

| Environment | Purpose | Notes |
|---|---|---|
| Local | Development | Supabase local or dev project; Resend test mode |
| Staging | Pre-production validation | Recommended before launch |
| Production | Live site | Vercel deployment |

## Unit Testing (Vitest)

Unit tests live under `tests/unit/` (69 test suites, 567 tests) and cover validation schemas (including pre-validation trimming/normalization for staff email promotion, store settings threshold bounds, storefront catalog query params, and Bangladeshi address phone formats), edge middleware/CSP/rate limiters, URL/redirect safety helpers, delivery fee math, order access policies and redacted DTO rendering, auth/OTP actions and recovery UI, checkout/order status/lookup/CSV export, cart/wishlist state and merges, saved addresses, Resend order/suggestion email dispatches, persisted low-stock threshold settings, `/api/products` and `/api/search` routes, storefront catalog queries and hybrid progressive loading grid, admin catalog/bulk/multi-category/storefront actions, admin/dashboard queries, image upload validation, and storefront/admin UI components.

Coverage is powered by `@vitest/coverage-v8` (`vitest.config.ts`) across `lib/`, `components/`, and `app/` (excluding `lib/supabase/database.types.ts` and test files).

```bash
# Run all unit tests once
npm test

# Watch mode during local development
npm run test:watch

# Generate code coverage report
npm run test:coverage
```

## E2E Testing (Playwright)

Bashtoli features a 28-test Playwright regression suite across 15 spec files validating critical customer shopping journeys, hybrid catalog progressive loading, Email OTP auth & recovery, account synchronization workflows, customer suggestions, and admin operational & RBAC controls against a real Next.js server and staging Supabase database.

### Test Architecture & Seeding

- **Global Setup (`tests/e2e/global-setup.ts`)**: Prunes stale `e2e-claim` / `e2e-admin` test accounts and `ORD-19990101-*` test orders older than 1 hour, and resets Upstash rate limits before starting the run.
- **Test Helpers (`tests/e2e/test-helpers.ts`)**:
  - Automatically loads `.env.local` credentials and creates administrative Supabase clients (`getAdminClient()`).
  - Idempotently seeds an active test category, product (`E2E Test Bamboo Product`), variant, and high stock quantity via `ensureTestCatalog()`.
  - Creates or resets confirmed test customers (`createOrGetTestCustomer()`) and admin accounts (`createOrGetTestAdmin()`).
  - Seeds unclaimed guest orders (`createTestGuestOrder()`).
  - Standardizes UI login across customer and administrative roles (`loginViaUI()`).

### Test Suites & Coverage

| Test Spec | Journey Covered | Key Verifications |
|---|---|---|
| `tests/e2e/checkout.spec.ts` | **Guest Checkout & Order Verification Gate** | PDP browsing, add-to-bag, delivery zone selection, COD placement, `?token=` full receipt view, and phone verification gate / `/order/lookup`. |
| `tests/e2e/shop-hybrid-catalog.spec.ts` | **Shop Hybrid Catalog Loading** | 360px mobile viewport & 44px touch-target check, 20-item SSR initial batch, 2 auto-loaded scroll batches (`IntersectionObserver`), manual Load More fallback after 60 items, completion indicator, and Back-navigation state restoration. |
| `tests/e2e/storefront-low-stock-badge.spec.ts` | **Storefront Low-Stock Badge** | Renders single `Only N left` badge on homepage featured cards, low-stock catalog cards (`360x640` mobile check), and PDP price row without duplicate quantity-row pills; keeps healthy items badge-free; and clears badges across homepage (including browser Back restore), catalog, and PDP immediately after admin restock. |
| `tests/e2e/order-token-caching.spec.ts` | **Order Token & Cache Isolation** | Ensures HTML responses without valid tokens never contain customer PII and consecutive requests with different tokens are never cached. |
| `tests/e2e/auth-otp.spec.ts` | **Email OTP Auth & Recovery** | 360px mobile viewport layout check, unconfirmed signup verification via OTP code, and 3-step forgot-password recovery flow. |
| `tests/e2e/admin-orders.spec.ts` | **Admin Order Fulfillment** | Admin authentication, `/admin/orders` table lookup, order status transitions (`pending` → `confirmed`), and order history tracking. |
| `tests/e2e/admin-low-stock.spec.ts` | **Admin Low Stock Alert System** | Excludes inactive variants and draft products from alerts, verifies DB-persisted threshold update/reset (`store_settings`) across navigation/reload and storefront propagation, validates 360px viewport layout, and confirms alerts clear immediately after restocking. |
| `tests/e2e/admin-rbac-categories.spec.ts` | **Admin RBAC & Category Management** | Customer redirect off `/admin`, `staff` access to `/admin` + redirect off `/admin/staff`, `admin` access to `/admin/staff`, and category create → edit → delete CRUD lifecycle. |
| `tests/e2e/admin-products-bulk-categories.spec.ts` | **Admin Multi-Category & Bulk Actions** | Assigns a product to multiple categories, verifies storefront multi-category filtering and PDP badges, checks 360px responsive toolbar layout, and validates Select All + Draft-first bulk delete protection. |
| `tests/e2e/guest-order-claim.spec.ts` | **Guest Order Claiming & Account Sync** | Places a guest order with matching phone/email, logs into customer account, detects `ClaimOrdersPrompt` banner, and atomically claims orders via `claim_guest_orders` RPC. |
| `tests/e2e/account-wishlist.spec.ts` | **Wishlist Persistence & Sync** | **Guest:** Optimistic heart button toggle on product cards backed by `localStorage`.<br>**Customer:** Real-time database synchronization to Supabase and listing verification on `/account/wishlist`. |
| `tests/e2e/admin-storefront.spec.ts` | **Storefront CMS & Customization** | Admin customization of Hero Slide badge text in `/admin/storefront` reflected live on `/`, plus deleting a Supabase-hosted hero slide and verifying cleanup of both the DB row and Storage bucket object. |
| `tests/e2e/admin-scroll-containment.spec.ts` | **Admin Shell Scroll Containment & Theme** | Verifies zero root document overflow across `/admin/*` viewports (`1440x800`, `1440x350`, `360x640`), isolated `#admin-main-content` scrolling, admin/storefront canvas separation, and compact opaque confirm dialog theming in light & dark mode. |
| `tests/e2e/cart-drawer-keyboard.spec.ts` | **Cart Drawer Accessibility** | Opens drawer via keyboard, traps focus inside dialog, dismisses with `Escape`, and returns focus to trigger button. |
| `tests/e2e/suggestions.spec.ts` | **Customer Suggestions & Bot Defense** | **Valid:** Submits suggestion form and displays confirmation.<br>**Honeypot:** Hidden anti-spam trap triggers silent acknowledgment without sending email. |

### Running E2E Tests

```bash
# Run the entire E2E test suite (headless, sequential worker)
npm run test:e2e

# Run tests in interactive UI mode (recommended for local development)
npx playwright test --ui

# Run tests with a visible browser window (headed mode)
npx playwright test --headed

# Run a specific test suite
npx playwright test tests/e2e/checkout.spec.ts
npx playwright test tests/e2e/shop-hybrid-catalog.spec.ts
npx playwright test tests/e2e/storefront-low-stock-badge.spec.ts
npx playwright test tests/e2e/auth-otp.spec.ts
npx playwright test tests/e2e/order-token-caching.spec.ts
npx playwright test tests/e2e/admin-orders.spec.ts
npx playwright test tests/e2e/admin-low-stock.spec.ts
npx playwright test tests/e2e/admin-rbac-categories.spec.ts
npx playwright test tests/e2e/admin-products-bulk-categories.spec.ts
npx playwright test tests/e2e/guest-order-claim.spec.ts
npx playwright test tests/e2e/account-wishlist.spec.ts
npx playwright test tests/e2e/admin-storefront.spec.ts
npx playwright test tests/e2e/admin-scroll-containment.spec.ts
npx playwright test tests/e2e/cart-drawer-keyboard.spec.ts
npx playwright test tests/e2e/suggestions.spec.ts

# View HTML test execution and failure report
npx playwright show-report
```

### Debugging & Troubleshooting

- **Server Action Timing:** When asserting mutations triggered by Server Actions, ensure locators assert on state changes or wait for pending button states to clear (`await expect(button).toBeEnabled()`).
- **Database Authentication & RLS:** Test helpers leverage `getAdminClient()` using `SUPABASE_SECRET_KEY` to bypass schema caching anomalies during automated tests while standard Server Actions run against customer sessions.
- **Accidental Production Safety Guard (`E2E_SUPABASE_URL`):** `getAdminClient()` in `tests/e2e/test-helpers.ts` strictly validates that `process.env.E2E_SUPABASE_URL` is set and exactly equals `process.env.NEXT_PUBLIC_SUPABASE_URL`. This safeguard prevents accidental test fixture execution or database seeding against an unintended or production database instance. Both variables must match in `.env.local` for E2E tests to run.
- **Standalone Database Script Safety Guard (`SCRIPT_TARGET_URL`):** Standalone database scripts (`scripts/seed-db.ts`, `scripts/import-demo-catalog.ts`, `scripts/test-rpc.ts`) enforce a shared safety guard (`scripts/_guard.ts`) via `assertScriptTarget()`. Execution is refused unless `process.env.SCRIPT_TARGET_URL` is explicitly set and matches `process.env.NEXT_PUBLIC_SUPABASE_URL`. Before proceeding with any database mutation or call, the guard prints the target project hostname (never credentials or keys). In addition, `scripts/import-demo-catalog.ts` defaults to dry run, refuses execution in `production`, and requires `--apply --confirm-host=<hostname>` to execute writes.
- **Port Conflicts & Proxy Environments:** The Playwright configuration automatically starts a dev server on port 3000 via `webServer: { command: 'npm run dev', url: 'http://localhost:3000', reuseExistingServer: !process.env.CI }`. Ensure port 3000 is available or already running the current commit. If `HTTP_PROXY` / `HTTPS_PROXY` is set in the shell, run Playwright with `NO_PROXY=localhost,127.0.0.1 no_proxy=localhost,127.0.0.1 npm run test:e2e` so local health checks bypass the proxy.

## Observability & Error Monitoring

- **Vercel Web Analytics:** Enabled across all routes via `AnalyticsIdle` (`@vercel/analytics/react`).
- Observability and operational health are tracked directly through the Vercel dashboard and server-side console diagnostics.

## Email in Development

| Option | Notes |
|---|---|
| Resend test mode | Sends to verified addresses only |
| Mail catcher | Local SMTP capture (e.g. Mailpit) |

Use Resend test mode or a local mail catcher in development/staging; switch to a verified domain and production Resend API key in production.

## Manual Verification Checklist (Release QA)

### Storefront

- [ ] Product listing loads with category filters
- [ ] PDP shows images, variants, stock status
- [ ] Guest cart persists across page reloads
- [ ] Checkout rejects insufficient stock
- [ ] Order confirmation shows correct order number
- [ ] Guest order lookup works (order number + phone)
- [ ] WhatsApp link on confirmation page works
- [ ] Mobile responsive on 360px+ viewports

### Customer Accounts

- [ ] Sign up + Email OTP verification / log in / log out
- [ ] Forgot-password 3-step Email OTP recovery (`/forgot-password` -> OTP -> `/reset-password`)
- [ ] Cart merges on login (higher qty wins)
- [ ] Saved addresses pre-fill checkout
- [ ] Wishlist add/remove
- [ ] Order history shows past orders

### Admin

- [ ] Role guard blocks customers from `/admin/*`
- [ ] Product CRUD with variants and images
- [ ] Category management
- [ ] Order status workflow (all transitions)
- [ ] Cancelled order restocks inventory
- [ ] Low-stock indicator on dashboard
- [ ] Staff role management (admin only)

### SEO

- [ ] Product pages have dynamic meta tags
- [ ] JSON-LD Product schema on PDP
- [ ] Sitemap accessible
- [ ] robots.txt present

## Performance Targets

- Product listing page loads in <3s on 3G (mobile)
- Images optimized via Next.js `<Image>` (WebP, responsive sizes)
- No layout shift on image load (width/height set)
