# Decision Log & Open Items

This document tracks technical, operational, and business policy decisions made throughout the project lifecycle, along with deferred features earmarked for post-launch releases (v1.1+).

---

## 1. Resolved Decisions (v1.0 Launch Scope)

All foundational architectural, operational, and policy decisions for the initial production launch have been resolved and implemented in code:

| Decision Area | Status | Final Resolution | Implemented In |
|---|---|---|---|
| **Delivery Fee Calculation** | ✅ Resolved | Zone-based flat rates: **৳70 inside Dhaka**, **৳120 outside Dhaka**. Store pickup is **৳0 (free)**. | `lib/config/delivery.ts`, `004_functions_and_triggers.sql` |
| **Shipping Regions** | ✅ Resolved | Dhaka Metropolitan Area (`inside_dhaka`) and all other Bangladesh districts (`outside_dhaka`). | `components/storefront/checkout-form.tsx`, `orders` table |
| **Payment Model** | ✅ Resolved | **Cash on Delivery (COD)** exclusively for v1. Customers pay courier upon parcel inspection. | `lib/actions/checkout.ts`, `place_order` RPC |
| **Customer Cancellation Window** | ✅ Resolved | Customers can cancel strictly within **24 hours** of order placement and only while status is **`pending`**, enforced atomically via the `cancel_order` `SECURITY DEFINER` RPC (direct customer `UPDATE` blocked). | `004_functions_and_triggers.sql`, `lib/actions/customer-cancel-order.ts` |
| **Staff Access & Roles** | ✅ Resolved | Three-tier hierarchy (`customer`, `staff`, `admin`). Staff manage catalog and fulfillment; Admin promotes/demotes staff accounts (recorded in `admin_audit_log`). | `app_private` schema, `/admin/staff` |
| **Image Storage Strategy** | ✅ Resolved | Single public Supabase storage bucket (`product-images`, 5 MB limit). File metadata listing restricted to authenticated staff/admins to prevent scraping. | `006_storage.sql`, `lib/utils/admin-upload.ts` |
| **Slug Generation** | ✅ Resolved | Automatic kebab-case slugification with server-side validation and database UNIQUE constraint. | `lib/validations/product.ts` |
| **Storefront Visual Merchandising** | ✅ Resolved | Database-backed dynamic **Hero Carousel** and **7-slot Category Collage Grid** managed via `/admin/storefront`. | `hero-slides-manager.tsx`, `category-collage-manager.tsx` |
| **Customer Suggestions** | ✅ Resolved | Storefront homepage Special Requests form with silent honeypot anti-spam trap and Resend email delivery. | `lib/actions/suggestions.ts` |
| **Rate Limiting Architecture** | ✅ Resolved | Serverless sliding-window rate limiting via **Upstash Redis** (`rl:auth`, `rl:otp-verify`, `rl:otp-send`, `rl:order`, `rl:checkout`, `rl:search`, `rl:catalog`) with fail-open fallback in non-prod environments. | `lib/supabase/rate-limit.ts` |
| **Shop Catalog Pagination** | ✅ Resolved | Replaced numbered page links on `/products` with hybrid progressive loading: 20-item SSR initial grid, up to 2 automatic `IntersectionObserver` scroll batches (to 60 items), and an explicit "Load More" fallback via `GET /api/products` so the footer remains reachable. | `app/(storefront)/products/page.tsx`, `components/storefront/product-catalog-grid.tsx`, `app/api/products/route.ts` |
| **Observability Strategy** | ✅ Resolved | Lazy-loaded `@vercel/analytics/react` (`AnalyticsIdle`) for Core Web Vitals and Vercel runtime logging for errors. | `app/layout.tsx`, `components/analytics-idle.tsx` |
| **Database Migration Model** | ✅ Resolved | **6 immutable baseline migrations** (`001`–`006`) plus append-only post-launch migrations (`007+`, starting with `007_table_grants.sql`) and concatenated `master-schema.sql`. | `supabase/migrations/` |

---

## 2. Refactors & Oversized Components

Early refactoring passes consolidated auth guards, base-URL resolution, address management, pure order access control (`resolveOrderAccess`), DTO redaction, action error sanitization, and admin components. Remaining storefront files exceeding the 300-line guideline are tracked for future cleanup alongside storefront UI updates:

| Task | Component / File | Current Scope | Plan |
|---|---|---|---|
| **Admin Product Studio** | `components/admin/product-form.tsx` (326 lines) & `variant-table.tsx` (226 lines) | ✅ Split | Extracted `product-studio-header.tsx`, `product-general-card.tsx`, `product-sidebar-cards.tsx`, `variant-row.tsx`, and `product-row-controls.tsx` during the admin adaptive workspace redesign. |
| **Admin Storefront CMS** | `hero-slides-manager.tsx` (281 lines) & `category-collage-manager.tsx` (253 lines) | ✅ Split | Extracted `hero-slide-card.tsx`, `hero-slide-create-form.tsx`, `collage-slot-card.tsx`, and `collage-available-grid.tsx`. |
| **Product Detail UI** | `app/(storefront)/products/[slug]/product-client.tsx` | 470 lines | Move into `components/storefront/` and separate gallery/variant state helpers during future PDP polish. |
| **Checkout Pipeline** | `components/storefront/checkout-form.tsx` | 738 lines | Modularize into order summary, saved address selector, sticky mobile action dock, and form state manager. |
| **Other UI files >300 lines** | `components/storefront/product-card.tsx` (345 lines), `components/storefront/image-gallery.tsx` (329 lines), `components/admin/order-list.tsx` (318 lines) | >300 lines | Track for incremental extraction when touching those views. |

- **Double Server-Rendering & Suspense Fallback Investigation**: Investigate whether dynamic page content is server-rendered twice (Suspense fallback + streamed boundary). Measure document size and hydration cost on a dynamic page before and after when revisiting storefront performance.

---

## 3. Accepted Risks & Operational Limits

The following architectural and operational constraints have been reviewed and accepted for production:

1. **Content Security Policy (CSP) uses `'unsafe-inline'` Scripts**:
   - Next.js App Router inline bootstrap and hydration scripts currently require `'unsafe-inline'` in `script-src` and `style-src`. In production, `'unsafe-eval'` is strictly stripped from the CSP header, but dynamic per-request nonces have not yet been wired into `lib/supabase/middleware.ts`. A migration to strict cryptographic nonces (`'nonce-...'`) is slated for post-launch.
2. **Per-IP Rate Limits on Shared Mobile Networks (CGNAT)**:
   - In Bangladesh, major telecom operators (Grameenphone, Banglalink, Robi) route substantial mobile subscriber traffic through Carrier-Grade NAT (CGNAT), where thousands of cellular devices share identical public IPv4 gateway addresses.
   - Sliding-window per-IP limits (`rl:auth`: 20 req/60s, `rl:order`: 5 req/60s, `rl:checkout`: 5 attempts/60s, `rl:search`: 30 req/60s; OTP verification/sending `rl:otp-verify` & `rl:otp-send` are scoped 5 attempts/15 min per SHA-256 hashed email rather than IP) could theoretically throttle distinct mobile shoppers on the IP-scoped limiters during traffic spikes. Limits are monitored via Upstash console and tuned in `lib/supabase/rate-limit.ts` if needed.
3. **Fail-Open Rate Limiting Policy (Non-Prod / Transient Errors)**:
   - If Upstash Redis is unreachable or times out at runtime, rate-limiting middleware and server actions fail open (logging a warning and permitting requests to continue) so genuine checkouts and logins are not dropped during Redis incidents. In production startup without Upstash credentials configured, `rate-limit.ts` fails fast.
4. **Build-Time Dev-Only Advisories**:
   - `npm audit` reports build-time advisories residing in transitive dependencies of `eslint-config-next` and related developer tooling. Because these dependencies execute strictly at build/test time on trusted developer machines or Vercel build runners and are never shipped in the runtime JavaScript bundle, they represent zero runtime risk to production users.
5. **Next.js 16 `partialPrefetching` Configuration**:
   - `next.config.ts` enables `cacheComponents: true` alongside `experimental.partialPrefetching: true`. Cache Components and Partial Prerendering behavior should be reviewed cleanly during Next.js minor/major upgrades.

---

## 4. Deferred Features (v1.1+ Roadmap)

The following items are deferred for post-launch evaluation after the store owner begins live fulfillment:

| Feature | Priority | Technical Impact | Notes |
|---|---|---|---|
| **Local SMS Notifications** | Medium | Third-party SMS gateway integration (e.g. SSL Wireless or Twilio) | Automated SMS dispatched when courier marks parcel `out_for_delivery`. |
| **Mobile Banking / Digital Payments** | High | bKash / Nagad / SSLCommerz gateway integration | Optional online prepayment before courier dispatch. |
| **Formal Returns & Exchange Portal** | Low | New customer return request workflow | Owner handles returns via phone/WhatsApp during initial launch phase. |
| **Advanced Sales & Inventory Reporting** | Low | Additional charts and CSV export endpoints | Basic operational metrics and low-stock alerts are sufficient for initial order volume. |
| **Automated Inventory Reservation** | Low | Temporary cart hold with countdown timer | Not needed for current order volume; transactional stock decrement at order creation is sufficient. |
| **Supabase JWT Signing Keys** | Low | Auth token signing architecture | Migrate to Supabase JWT signing keys (separate from API keys; user access tokens are still signed by the shared JWT secret). Not required for launch. |

---

## 5. Maintenance Notice

> [!NOTE]
> Following project completion and launch, this document serves as a permanent record of design decisions.
