# Architecture

## 1. High-Level Overview

Bashtoli is a monolithic Next.js application (App Router) serving both the customer storefront and the administrative dashboard from a unified codebase. Supabase provides managed PostgreSQL, authentication, and file storage. Upstash Redis handles distributed edge rate limiting. Resend manages transactional email communications. Observability is powered by native Vercel Runtime Logging and `@vercel/analytics`.

```
┌────────────────────────────────────────────────────────────────────────┐
│                          Vercel (Edge & Hosting)                       │
│  ┌──────────────────────────────────────────────────────────────────┐  │
│  │                     Next.js App Router (16+)                     │  │
│  │  ┌──────────────┐  ┌───────────────┐  ┌───────────────────────┐  │  │
│  │  │  Storefront  │  │  Admin Panel  │  │ Server Actions / RPCs │  │  │
│  │  │   (Public)   │  │  (/admin/*)   │  │   (Zod-Validated)     │  │  │
│  │  └──────────────┘  └───────────────┘  └───────────────────────┘  │  │
│  │         │                  │                      │              │  │
│  │  ┌──────┴──────────────────┴──────────────────────┴───────────┐  │  │
│  │  │        Next.js Middleware (Session & Role Verification)    │  │  │
│  │  └────────────────────────────────────────────────────────────┘  │  │
│  └─────────────────────────────────┬────────────────────────────────┘  │
└────────────────────────────────────┼───────────────────────────────────┘
                                     │
         ┌───────────────────────────┼──────────────────────────┐
         ▼                           ▼                          ▼
   ┌───────────┐               ┌───────────┐              ┌───────────┐
   │ Supabase  │               │  Upstash  │              │  Resend   │
   │ Postgres, │               │ Serverless│              │  (Email   │
   │ Auth, &   │               │   Redis   │              │ Delivery) │
   │ Storage   │               │(RateLimit)│              └───────────┘
   └───────────┘               └───────────┘
         │                           │
         ▼                           ▼
   ┌───────────────────────────────────────┐
   │     Vercel Observability Suite        │
   │ (@vercel/analytics + Runtime Logging) │
   └───────────────────────────────────────┘
```

---

## 2. Application Layers

| Layer | Technology | Primary Responsibilities |
|---|---|---|
| **Presentation (Pages & Layouts)** | Next.js Server & Client Components | Renders responsive storefront, category grids, dynamic hero carousel, cart drawers, and administrative management dashboards. |
| **Mutation & Business Logic** | Next.js Server Actions | Encapsulates all state mutations (order creation, catalog editing, customer profile updates) backed by strict Zod schema validation. |
| **Route Protection & Security** | Next.js Proxy (`proxy.ts`) | Intercepts requests to enforce session validity, set security headers, inspect customer roles, and guard `/admin/*` routes from unauthorized access. |
| **Distributed Rate Limiting** | Upstash Redis (`@upstash/ratelimit`) | Enforces sliding-window limits on auth mutations (`rl:auth`), OTP send/verify (`rl:otp-send`, `rl:otp-verify`), guest order lookup (`rl:order`), checkout (`rl:checkout`), and product search (`rl:search`) with fail-open fallback. |
| **Data & Storage Access** | Supabase JavaScript SDK | Interacts with Supabase Auth, PostgreSQL tables, and the `product-images` storage bucket using cookie-based authentication headers. |
| **Database Security & Procedures** | PostgreSQL (Supabase) | Authoritative security via Row-Level Security (RLS), isolated `app_private` role helpers, and atomic transactional RPCs (`place_order`, `cancel_order`, `increment_stock`, `claim_guest_orders`). |

---

## 3. Route Structure

### Storefront (Public & Customer Account)

| Route | Access | Purpose |
|---|---|---|
| `/` | Public | Homepage with dynamic hero carousel, 7-slot category collage, and featured items |
| `/products` | Public | Catalog browsing with category filtering, search, sorting, and hybrid auto-scroll / Load More batching |
| `/products/[slug]` | Public | Product detail page (PDP) with multi-variant selectors, gallery, and stock indicator |
| `/bag` (`/cart` redirects to `/bag`) | Public | Shopping bag overview with quantity modification and checkout launch |
| `/checkout` | Public | Cash-on-Delivery (COD) checkout form (pre-filled for authenticated customers) |
| `/order/[orderNumber]` | Public | Order confirmation page with human-readable order number and WhatsApp deep link |
| `/order/lookup` | Public | Self-service guest order status lookup (Order Number + Phone Number) |
| `/account` | Authenticated | Customer account dashboard overview |
| `/account/orders` | Authenticated | Order history and real-time unclaimed guest order detection / linking prompt |
| `/account/addresses` | Authenticated | Saved shipping address management |
| `/account/wishlist` | Authenticated | Saved customer wishlist items (persisted across devices) |
| `/account/profile` | Authenticated | Personal details and password change |
| `/login`, `/signup`, `/forgot-password`, `/reset-password` | Public | Customer login, OTP signup verification, and 3-step OTP password recovery |
| `/about`, `/privacy`, `/terms` | Public | Store overview, privacy policy, and customer terms |
| `/api/products`, `/api/search`, `/api/auth/callback` | Public | Rate-limited catalog batching API, catalog search API, and legacy/PKCE auth callback bridge |

### Admin Dashboard (Protected: `staff` or `admin` role)

| Route | Allowed Roles | Purpose |
|---|---|---|
| `/admin` | Staff, Admin | Dashboard metrics: today's orders, revenue, pending queue, low-stock warnings |
| `/admin/orders` | Staff, Admin | Order fulfillment list, status filtering, and search |
| `/admin/orders/[id]` | Staff, Admin | Detailed order view, line items, customer notes, and status transitions |
| `/admin/products` | Staff, Admin | Catalog product management and search |
| `/admin/products/new` | Staff, Admin | Multi-step product creation with image uploads and variant generation |
| `/admin/products/[id]` | Staff, Admin | Product, image gallery, and SKU variant inventory editing |
| `/admin/categories` | Staff, Admin | Category creation, slug assignment, and display ordering |
| `/admin/storefront` | Staff, Admin | Visual merchandising: Hero carousel management and 7-slot category collage grid |
| `/admin/staff` | Admin only | Promote existing signed-up users to `staff` or demote `staff` to `customer` (recorded in `admin_audit_log`) |

---

## 4. Authentication & Authorization

### Auth Provider & Email OTP Flows
Supabase Auth manages user credentials in `auth.users`. An automatic database trigger (`trg_on_auth_user_created`) provisions a matching record in `public.profiles` with `role = 'customer'`.

- **Signup Confirmation**: `signupAction` registers the user and sends a 6-digit Email OTP (`verifySignupOtpAction` verifies `type: 'email'` and signs the user in automatically; `resendSignupOtpAction` resends the code).
- **Password Recovery**: 3-step Email OTP flow via `/forgot-password` (`forgotPasswordAction` -> `verifyRecoveryOtpAction` with `type: 'recovery'` -> `resetPasswordAction` on `/reset-password`). `/api/auth/callback` remains available as a PKCE/hash fallback.

### Role Hierarchy
- **`customer`**: Can browse, order, save addresses, maintain a persistent wishlist, and view personal order history.
- **`staff`**: Can access `/admin/*` to manage catalog products, variant stock, order fulfillment, and storefront visual merchandising.
- **`admin`**: Full system access, including staff role elevation/demotion and audit log inspection.

### Security Isolation & Privilege Hardening
To prevent unauthorized users from executing internal role check functions over PostgREST API endpoints, functions `is_admin()` and `is_staff_or_admin()` reside in an isolated schema: `app_private`. PostgreSQL's RLS engine accesses this schema internally, while PostgREST hides it from public API reflection.

Furthermore, database privileges are strictly hardened:
- **Column-level UPDATE on orders**: Authenticated users can only update the `status` column directly (`GRANT UPDATE (status) ON public.orders TO authenticated; REVOKE UPDATE ON public.orders FROM anon, authenticated;`). Direct modification of prices, totals, customer details, or `user_id` is blocked at the database level.
- **Anon Revokes**: All direct PostgREST access on sensitive tables (`orders`, `order_items`, `order_status_history`, `profiles`) is revoked from `anon` (`REVOKE ALL ... FROM anon;`). High-risk privileges (`TRUNCATE`, `TRIGGER`, `REFERENCES`) are revoked across all public tables from `anon` and `authenticated`.

---

## 5. Cart Architecture

```
Guest (Unauthenticated)                     Customer (Authenticated)
         │                                              │
         ▼                                              ▼
    localStorage                                  Supabase Tables
 (JSON serialized items)                    (carts + cart_items via RLS)
         │                                              │
         └───────────── On Customer Sign-In ────────────┘
                                │
                         Merge Strategy:
                         1. Max quantity resolution on duplicate variants
                         2. Deactivated or out-of-stock items pruned
                         3. Atomically written to DB via cart_add_or_increment RPC
```

---

## 6. Atomic Checkout Transaction (`place_order`)

Order placement executes within a single PostgreSQL transaction via the `place_order` stored procedure (restricted to `service_role` execution):

```sql
place_order(
  p_user_id          uuid,
  p_customer_name    text,
  p_phone            text,
  p_guest_email      text,
  p_address          text,
  p_notes            text,
  p_fulfillment_type text,
  p_delivery_zone    text,
  p_items            jsonb, -- [{ variant_id, product_id, qty, product_name }]
  p_idempotency_key  uuid DEFAULT NULL
) RETURNS jsonb
```

**Function Grants:**
- `REVOKE EXECUTE ON FUNCTION public.place_order(...) FROM PUBLIC, anon, authenticated;`
- `GRANT EXECUTE ON FUNCTION public.place_order(...) TO service_role;`

**Execution Steps:**
```
0. Idempotency Check:
   - If p_idempotency_key is provided and already exists in orders.idempotency_key, returns the existing order details (order_number, access_token, totals) immediately without duplicate insertion or stock decrements.
1. Delivery Fee Computation:
   - Evaluates fulfillment_type (delivery vs pickup) and delivery_zone (inside_dhaka: ৳70, outside_dhaka: ৳120).
2. Server-Authoritative Pricing:
   - Fetches prices directly from product_variants. Caller-submitted totals are ignored.
3. Advisory Locking:
   - Acquires pg_advisory_xact_lock(YYYYMMDD) to serialize daily order sequence generation (ORD-YYYYMMDD-NNNN).
4. Atomic Stock Decrement:
   - UPDATE product_variants SET stock_qty = stock_qty - qty WHERE id = variant_id AND stock_qty >= qty.
   - If ROW_COUNT == 0, the entire transaction rolls back immediately with INSUFFICIENT_STOCK.
5. Record Insertion:
   - Generates unguessable 64-character orders.access_token for private guest order tracking.
   - Creates orders row with idempotency_key, order_items snapshot, and order_status_history entry.
**Server Action Post-Commit (in `submitCheckout`):**
- Revalidates catalog/order paths and tags, then awaits `sendOrderEmails` (inside a non-blocking `try/catch` so email failures never break checkout).
```

---

## 7. Order Status Lifecycle, Cancellation, & Guest Claiming

```
pending ──────► confirmed ──────► shipped ──────► out_for_delivery ──────► delivered
   │                │
   ▼                ▼
cancelled       cancelled
   │
   └─► Restocks inventory atomically via increment_stock(variant_id, qty)
```

- **Customer Cancellation (`cancel_order` RPC)**:
  - Customers cancel orders exclusively via the `cancel_order(p_order_id uuid)` stored procedure. Direct `UPDATE` queries on `orders` for cancellation are disallowed.
  - Enforces strict checks: authenticated session owns the order (`user_id = auth.uid()`), status is `pending`, and order was created within the last 24 hours (`created_at > now() - interval '24 hours'`).
  - Atomically transitions status to `cancelled`, increments variant inventory stock via `increment_stock`, and appends an entry to `order_status_history`.
  - Grants: `REVOKE EXECUTE FROM PUBLIC, anon; GRANT EXECUTE TO authenticated, service_role;`
- **Staff Cancellation**: Permitted at any non-final status (`pending`, `confirmed`, `shipped`, `out_for_delivery`) via `updateOrderStatusAction`.
- **Restocking**: Cancellation invokes the atomic `increment_stock` RPC (`REVOKE FROM PUBLIC, anon, authenticated; GRANT TO service_role;`) to restore inventory without race conditions.
- **Guest Order Claiming (`find_unclaimed_guest_orders` & `claim_guest_orders`)**:
  - Authenticated customers can claim prior guest orders placed with their email address.
  - Security check: The caller's email in `auth.users` must be verified (`email_confirmed_at IS NOT NULL`). Accounts without confirmed email addresses cannot list or claim guest orders.
  - Grants: `REVOKE ALL FROM PUBLIC, anon; GRANT EXECUTE TO authenticated, service_role;`

---

## 8. Distributed Rate Limiting

Rate limiting is orchestrated via `@upstash/ratelimit` across `proxy.ts` (`lib/supabase/middleware.ts`), Server Actions, and API routes using `lib/supabase/rate-limit.ts`:

| Rate Limiter | Scope | Limit | Window | Action on Limit Exceeded |
|---|---|---|---|---|
| `authLimiter` | `rl:auth:<ip>` | 20 requests | 60 seconds | Auth page mutations (`POST` to `/login`, `/signup`, `/forgot-password`, `/reset-password`) return HTTP 429 + `Retry-After` |
| `otpVerifyLimiter` | `rl:otp-verify:<sha256(email)>` | 5 attempts | 15 minutes | Blocks repeated signup or recovery OTP verification attempts with retry message |
| `otpSendLimiter` | `rl:otp-send:<sha256(email)>` | 5 sends | 15 minutes | Blocks excessive OTP send/resend requests per email |
| `orderLookupLimiter` | `rl:order:<ip>` | 5 requests | 60 seconds | Protects `/order*` middleware routes (HTTP 429) and `lookupOrder` Server Action |
| `checkoutLimiter` | `rl:checkout:<ip>` | 5 attempts | 60 seconds | Protects `submitCheckout` validation and `place_order` RPC calls |
| `searchLimiter` | `rl:search:<ip>` | 30 requests | 60 seconds | Protects `GET /api/search` (returns HTTP 429 + `Retry-After`) |
| `catalogLimiter` | `rl:catalog:<ip>` | 60 requests | 60 seconds | Protects `GET /api/products` (returns HTTP 429 + `Retry-After`) |

**Fail-Open Guarantee**: If Upstash Redis is unreachable or unconfigured in non-production environments, rate limiters gracefully log a warning and allow legitimate customer traffic to proceed uninterrupted. In production runtime, missing Upstash credentials throw at startup/invocation.

---

## 9. Observability & Logging

- **Vercel Analytics**: Lazy-loaded client-side Web Vitals (LCP, INP, CLS) and page view analytics via `AnalyticsIdle` (`@vercel/analytics/react`) without tracking cookies.
- **Runtime Logging**: Structured Next.js server logs for order placement, Resend email dispatch, and sanitized Server Action errors.
- **Automated Test Suite**: 21 Playwright end-to-end tests across 10 spec files validating checkout, order token caching, OTP auth/recovery, guest claiming, admin fulfillment, admin RBAC/categories, visual CMS, keyboard drawer navigation, wishlist sync, and suggestions, alongside 62 Vitest unit test suites (518 tests).

---

## 10. Repository Directory Structure

```
bashtoli/
├── app/                        # Next.js App Router routes & layouts
│   ├── (auth)/                 # Auth routes (/login, /signup, /forgot-password, /reset-password)
│   ├── (storefront)/           # Public storefront & authenticated /account/* routes
│   ├── admin/                  # Protected administrative dashboard
│   ├── api/                    # Route handlers (/api/products, /api/search, /api/auth/callback)
│   └── layout.tsx              # Root HTML layout & fonts
├── components/                 # React UI components
│   ├── admin/                  # Admin-specific management controls
│   ├── storefront/             # Storefront header, footer, carousel, collage, skeletons, profile
│   └── ui/                     # Reusable design system primitives
├── lib/                        # Shared utility libraries
│   ├── actions/                # Next.js Server Actions (mutations: admin-guard, auth, checkout, etc.)
│   ├── cart/                   # Cart context & localStorage persistence
│   ├── config/                 # Delivery fees & application constants
│   ├── constants/              # Shared domain constants (hero slides)
│   ├── email/                  # Resend templates and mail dispatchers
│   ├── env.ts                  # Boot-time validated environment variables
│   ├── hooks/                  # Custom React hooks (useHydrated)
│   ├── order/                  # Order access control & DTOs (resolveOrderAccess)
│   ├── queries/                # Database query helpers (cart, catalog, orders)
│   ├── supabase/               # Client, server, admin, proxy middleware, rate-limit, types
│   ├── utils/                  # Utility helpers (url, safe-redirect, action-error, order-token)
│   ├── validations/            # Zod validation schemas
│   └── wishlist/               # Wishlist state & optimistic context
├── proxy.ts                    # Next.js 16 edge proxy entry point (delegates to adminGuard)
├── supabase/                   # Database configuration
│   ├── migrations/             # Numbered production SQL migrations (001–007+)
│   ├── scripts/                # Master schema, test seed, and admin bootstrap scripts
│   └── tests/                  # SQL smoke test suites (place_order_smoke.sql)
├── tests/                      # Automated test suites
│   ├── e2e/                    # Playwright integration test specs
│   └── unit/                   # Vitest unit test suites
└── docs/                       # Permanent technical & operational documentation
```
