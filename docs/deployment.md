# Deployment

## Hosting

| Service | Role |
|---|---|
| Vercel | Next.js application hosting & edge runtime |
| Supabase | Database, auth, file storage |
| Upstash | Serverless Redis for distributed rate limiting |
| Resend | Transactional email notifications |

## Environments

### Local Development

1. Clone repository
2. Copy `.env.example` → `.env.local`
3. Fill in Supabase credentials (staging project), `ORDER_COOKIE_SECRET`, and optionally Upstash Redis / Resend credentials
4. Run `npm run dev`

### Staging / Preview

- Dedicated Supabase staging project
- Vercel Preview deployment (points strictly to staging credentials, never production)
- Upstash Redis staging database
- Resend test mode (optional locally; required in Vercel Preview scope per `lib/env.ts`)

### Production

- Dedicated Supabase production project (`ap-southeast-1` Singapore) with daily backups or PITR enabled
- Vercel production deployment
- Upstash Redis production REST credentials (`UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN`)
- Resend production API key & verified sending domain
- Vercel Web Analytics enabled via `AnalyticsIdle` (`@vercel/analytics/react`)
- Domain: `bashtoli.vercel.app` (or custom domain `bashtoli.com` once configured)

## Environment Variables

All environment variables are documented in [`.env.example`](../.env.example) and validated at boot via `lib/env.ts` (`instrumentation.ts`). Never reveal, log, or commit real values.

### Required in Production & Preview (Vercel)

Every variable below must be set in **both** the **Production** and **Preview** Vercel scopes (with separate staging values in Preview and production values in Production):

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (must start with `sb_publishable_`; never use legacy `anon` keys)
- `SUPABASE_SECRET_KEY` (must start with `sb_secret_`; server-only, never use legacy `service_role` keys)
- `ORDER_COOKIE_SECRET` (minimum 32 characters; HMAC-SHA256 signing for guest order cookies)
- `UPSTASH_REDIS_REST_URL`
- `UPSTASH_REDIS_REST_TOKEN`
- `RESEND_API_KEY`
- `ADMIN_NOTIFICATION_EMAIL`
- `NEXT_PUBLIC_APP_URL` (canonical URL without trailing slash; save as Vercel non-secret Config so it stays editable)

### Optional / Tooling Variables

- `E2E_SUPABASE_URL`: Required locally to run Playwright E2E tests (must strictly equal `NEXT_PUBLIC_SUPABASE_URL`; blocks accidental runs against production)
- `SCRIPT_TARGET_URL`: Required to run standalone database scripts (`seed-db`, `seed:demo`, `test-rpc`)
- `RESEND_FROM_EMAIL`: Verified sender header (defaults to `Bashtoli <orders@bashtoli.com>`)
- `SUGGESTION_RECIPIENT_EMAIL`: Separate inbox for homepage suggestions (defaults to `ADMIN_NOTIFICATION_EMAIL`)
- `NEXT_PUBLIC_WHATSAPP_NUMBER`: E.164 WhatsApp support number without `+` (defaults to `8801825414737`)

**Critical:** `SUPABASE_SECRET_KEY` must never be exposed to the browser or imported by Client Components (`lib/supabase/server.ts` enforces `server-only`).

## Vercel Configuration

Configured in `vercel.json`:
- Framework: `nextjs`
- Region: `sin1` (Singapore) — ensures sub-50ms latency to Bangladesh customers and sub-5ms latency to Supabase in `ap-southeast-1`.

## Supabase Production Setup

1. **Create Project**: In [Supabase Dashboard](https://supabase.com/dashboard), create a new project in region **Singapore (`ap-southeast-1`)**.
2. **Apply Database Schema**:
   - **Option A (Recommended)**: Open **SQL Editor** → **New Query**, paste the entire contents of [`supabase/scripts/master-schema.sql`](../supabase/scripts/master-schema.sql), and click **Run**.
   - **Option B (Sequential Migrations)**: Run the 7 migrations in order from `supabase/migrations/`:
     1. `001_types_and_extensions.sql` (Enums, extensions, `app_private` schema)
     2. `002_core_tables.sql` (16 core tables and relational constraints)
     3. `003_indexes.sql` (Storefront and search performance indexes)
     4. `004_functions_and_triggers.sql` (Audit loggers, order number generator, atomic RPCs)
     5. `005_row_level_security.sql` (Hardened RLS policies for all 16 tables)
     6. `006_storage.sql` (`product-images` bucket and RLS policies)
     7. `007_table_grants.sql` (Explicit least-privilege `GRANT`/`REVOKE` permissions on all 16 tables)
3. **Verify Storage Bucket**: In **Storage** → verify the `product-images` bucket exists with public read access and a 5 MB file limit (`5242880` bytes). All storefront imagery (product gallery, category covers, hero slides) resides in this single bucket.
4. **Configure Supabase Auth (Email OTP & SMTP)**:
   - Under **Authentication → Providers → Email**, verify **Confirm email** is enabled, keep OTP length at 6–8 digits, and set an appropriate expiry (e.g. `900` seconds / 15 minutes). Enable leaked-password protection if available on your project tier.
   - Under **Authentication → Email Templates**, configure **Confirm signup** and **Reset Password** to display the numeric OTP (`{{ .Token }}`) rather than confirmation/reset links (immune to email link scanners and cross-device friendly):
     - Confirm signup: `<p>Your Bashtoli verification code is: <strong>{{ .Token }}</strong></p>`
     - Reset Password: `<p>Your Bashtoli password reset code is: <strong>{{ .Token }}</strong></p>`
     - *(Note: `/api/auth/callback` remains active for PKCE/legacy fallback when Redirect URLs include `https://<your-domain>/api/auth/callback**` and `https://*.vercel.app/api/auth/callback**`.)*
   - Configure Custom SMTP in Supabase Auth settings using Resend SMTP and verify your domain's DNS records (SPF, DKIM, DMARC) in Resend.
5. **Confirm Backups & Never Seed Test Data in Production**:
   - Enable automated daily backups or Point-in-Time Recovery (PITR) on the production project.
   - Never run `supabase/scripts/seed-test-data.sql` or `npm run seed:demo` against production.
6. **Bootstrap Owner Admin Account**: See the step-by-step section below.

## Bootstrapping the First Admin User

After deploying the app, use this one-time SQL script to promote the first store owner account to `admin` (additional `staff` members can then be promoted via `/admin/staff`).

### Step-by-step

1. **Sign up** via the app's login page (or via Supabase Dashboard →
   Authentication → Add user).

2. **Copy the user UUID** from:
   `Supabase Dashboard → Authentication → Users → click the user row → copy UUID`

3. **Open the SQL script** at `supabase/scripts/bootstrap-admin.sql`.

4. **Replace `<USER_UUID>`** on line 19 with the real UUID, e.g.:
   ```sql
   target_user_id uuid := 'a1b2c3d4-e5f6-7890-abcd-ef1234567890';
   ```

5. **Run the script** in:
   `Supabase Dashboard → SQL Editor → paste → Run`

6. The script prints a `NOTICE` confirming the promotion and then returns
   a `SELECT` showing all admin profiles for verification.

### Fallback: manual dashboard update

If the SQL Editor is not available, update the role directly:

1. `Supabase Dashboard → Table Editor → profiles`
2. Find the row by user ID
3. Click the `role` cell → change value to `admin` → Save

### Production Safety Note

- Do **not** seed default admin credentials in production; have the store owner sign up via `/signup` and promote their UUID via `bootstrap-admin.sql`.
- The script is **idempotent** — safe to run multiple times on the same user.
- Running it on an already-admin user produces the same result.
- **Do not hardcode or commit user UUIDs** in the repository.

## Rate Limiting & Abuse Prevention (Upstash Redis)

Distributed rate limiting is enforced in `proxy.ts` (Next.js Edge middleware) and Server Actions using `@upstash/ratelimit` over HTTPS REST.

### Active Limits

| Key Prefix | Target Route / Action | Sliding Window Limit | Action on Exceeded |
|---|---|---|---|
| `rl:auth` | `/login`, `/signup`, `/forgot-password`, `/reset-password` (`POST` mutations) | **20 requests / 60 seconds** per IP | HTTP 429 + `Retry-After` header |
| `rl:otp-verify` | Signup & recovery OTP verification actions | **5 attempts / 15 minutes** per hashed email | Friendly throttle error in UI |
| `rl:otp-send` | Signup & recovery OTP send/resend actions | **5 sends / 15 minutes** per hashed email | Friendly throttle error in UI |
| `rl:order` | `/order/lookup`, `/order/:orderNumber`, `lookupOrder` | **5 requests / 60 seconds** per IP | HTTP 429 or friendly retry error |
| `rl:checkout` | `submitCheckout` (COD checkout submission) | **5 requests / 60 seconds** per IP | Friendly retry error in checkout UI |
| `rl:search` | `GET /api/search` | **30 requests / 60 seconds** per IP | HTTP 429 + `Retry-After` header |

### Edge IP Extraction & Security

Client IP is extracted in `lib/supabase/rate-limit.ts`:
- Uses `x-real-ip` (set by Vercel edge infrastructure, immune to client header spoofing).
- Falls back to the rightmost IP in `x-forwarded-for` (the entry appended by the trusted edge proxy, ignoring any client-injected prefixes).
- Normalizes loopback `::1` to `127.0.0.1`.

### Fail-Open Resilience Architecture

If `UPSTASH_REDIS_REST_URL` is unconfigured, or if Upstash experiences temporary downtime or connection timeouts, all rate limiters automatically fail open (`{ limited: false }`) with diagnostic console errors. This ensures legitimate customer checkouts and logins are never blocked during infrastructure disruptions.

### Operational Runbook: Rate Limit Management

1. **Unblocking a Legitimate IP:**
   If a legitimate user or office IP is temporarily rate limited:
   ```bash
   # Connect via Upstash CLI or Web Console
   DEL rl:auth:<IP_ADDRESS>
   DEL rl:checkout:<IP_ADDRESS>
   ```
2. **Adjusting Thresholds for Flash Sales / Promotions:**
   Adjust the sliding window parameters in `lib/supabase/rate-limit.ts` (e.g. `Ratelimit.slidingWindow(20, '60 s')`) and deploy.

---

## Observability & Error Monitoring

Bashtoli uses a cloud-native observability stack optimized for Next.js on Vercel:

1. **Vercel Web Analytics & Core Web Vitals:**
   - Lazy-loaded via `AnalyticsIdle` (`@vercel/analytics/react`) in [`app/layout.tsx`](../app/layout.tsx).
   - Monitors live pageviews, referrers, geo-distribution, and Web Vitals without cookies or PII collection.
   - Permitted via Content-Security-Policy headers allowing `https://va.vercel-scripts.com` and `https://vitals.vercel-insights.com`.

2. **Vercel Serverless Function & Edge Runtime Logs:**
   - Streaming logs for Server Action errors (sanitized without raw PII/details), failed database operations, and Resend email dispatches.

---

## Post-Launch Schema Migration Workflow

- Migrations `001`–`006` are immutable; never edit them retrospectively.
- Add every schema change as a new numbered migration (`008_*.sql` onward) and regenerate [`supabase/scripts/master-schema.sql`](../supabase/scripts/master-schema.sql) with `node scripts/build-master-schema.mjs`.
- Keep migrations backward-compatible with running production code (add nullable/default columns first; include matching RLS and `GRANT`/`REVOKE` statements in the same migration).
- Validate every migration on **Staging** (SQL smoke test [`supabase/tests/place_order_smoke.sql`](../supabase/tests/place_order_smoke.sql) + Playwright) before applying it to Production.

---

## Release Verification & Smoke Test

### Pre-Merge Verification

- [ ] `npm run lint` passes with 0 errors
- [ ] `npx tsc --noEmit` passes
- [ ] `npm test` passes (62 Vitest unit test suites, 518 tests)
- [ ] `npm run build` succeeds
- [ ] `npm run test:e2e` passes on staging (21 tests across 10 Playwright spec files) when auth, checkout, orders, admin, or E2E-covered UI changed
- [ ] All required `lib/env.ts` variables exist in both Production and Preview Vercel scopes

### Live Smoke Test (Preview / Production)

- [ ] Browse catalog and verify storefront imagery & variants load
- [ ] Test Email OTP signup verification and 3-step forgot-password recovery (`/forgot-password` -> OTP -> `/reset-password`)
- [ ] Place a Cash on Delivery (COD) order at `/checkout` and verify redirection to `/order/[orderNumber]` with guest token access
- [ ] Verify order emails arrive (`customer` receipt when email provided, and owner alert at `ADMIN_NOTIFICATION_EMAIL`)
- [ ] Log in to `/admin/orders`, verify order details, and transition status (`pending` -> `confirmed`)
- [ ] Verify cancellation restores variant stock via `increment_stock`

## Rollback Plan

- Vercel instant rollback to previous successful deployment.
- Database migrations are backward-compatible.
- Staging environment remains available for hotfix verification.

## Monitoring Post-Launch

| Tool | What to Watch |
|---|---|
| Vercel Runtime Logs | Server Action errors, 5xx responses, Resend dispatches |
| Vercel Analytics | Real-user page traffic, top referrers, Web Vitals (LCP, INP, CLS) |
| Upstash Redis Console | Rate limiting key hits, command volume, latency |
| Supabase Dashboard | Postgres connections, disk IOPS, auth sessions |
| Resend Dashboard | Email delivery rates, bounce / spam reports |
