# Bashtoli Stationery

E-commerce platform for a Dhaka stationery shop featuring everyday stationery, notebooks, writing instruments, paper supplies, and desk essentials.

**Live Storefront:** [bashtoli.vercel.app](https://bashtoli.vercel.app)

Built with Next.js 16.4 (App Router), React 19, TypeScript, Tailwind CSS 4, Supabase (PostgreSQL, Auth, Storage, RLS), Upstash Redis, Resend, and Zod, deployed to Vercel (`sin1`).

---

## Features

- **Storefront**: Responsive catalog browsing (`/products`), rate-limited search API (`/api/search`), dynamic hero carousel, curated 7-slot category collage, multi-variant PDP, and homepage sourcing requests (`#suggest`) with honeypot spam defense.
- **Cart & COD Checkout**: Persistent guest bag (`/bag`, with `/cart` redirect), authenticated cart merging on sign-in, server-authoritative pricing and atomic stock decrement via `place_order` RPC with idempotency keys, flat delivery zones (৳70 Inside Dhaka / ৳120 Outside Dhaka / ৳0 Store Pickup), token-protected order receipts, and guest lookup (`/order/lookup`).
- **Customer Accounts & Email OTP Auth**: Password login, 6-digit Email OTP signup verification and 3-step forgot-password recovery (`/forgot-password` → OTP → `/reset-password`), saved addresses, cross-device wishlist, 24-hour self-service pending-order cancellation (`cancel_order` RPC), and confirmed-email guest order claiming.
- **Admin Dashboard (`/admin`)**: Adaptive light/dark workspace for order fulfillment (`pending` → `confirmed` → `shipped` → `out_for_delivery` → `delivered`, automatic restock on `cancelled`), product & SKU variant studio, category & hero slide CMS, configurable low-stock alerts, and admin-only staff role management (`admin_audit_log`).
- **Security & Observability**: Boot-time environment validation (`lib/env.ts`), non-recursive RLS with isolated `app_private` helpers, explicit table/column grants (`007_table_grants.sql`), `proxy.ts` security headers & CSP, sliding-window Upstash rate limiting (`rl:auth`, `rl:otp-send`, `rl:otp-verify`, `rl:order`, `rl:checkout`, `rl:search`), and lazy-loaded `@vercel/analytics/react` telemetry.

---

## Quick Start (Local Development)

### 1. Install Dependencies

```bash
npm install
```

### 2. Configure Environment Variables

```bash
cp .env.example .env.local
```

Populate `.env.local` using your **staging** Supabase project (`NEXT_PUBLIC_SUPABASE_URL`, `sb_publishable_...`, `sb_secret_...`) and a 32+ character `ORDER_COOKIE_SECRET`. Upstash Redis and Resend keys are optional locally (non-production rate limiting fails open and emails log warnings), but all 9 required variables in [`lib/env.ts`](./lib/env.ts) must be configured in Vercel **Production** and **Preview** scopes. See [`.env.example`](./.env.example) and [Setup & Deployment Guide](./docs/deployment.md).

### 3. Provision Staging Database

Run [`supabase/scripts/master-schema.sql`](./supabase/scripts/master-schema.sql) in the Supabase SQL Editor (or apply migrations `001`–`007` sequentially from [`supabase/migrations/`](./supabase/migrations)).

Optional staging setup:
- Sign up through `/signup` and promote your UUID via [`supabase/scripts/bootstrap-admin.sql`](./supabase/scripts/bootstrap-admin.sql) for `/admin` access.
- Populate realistic staging catalog data using `npm run seed:demo` (dry run by default; see [Demo Catalog Guide](./docs/demo-catalog.md)).

### 4. Start the Dev Server

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

---

## Available Scripts

| Command | Description |
|---|---|
| `npm run dev` | Start Next.js development server (`localhost:3000`) |
| `npm run build` | Build production Next.js application |
| `npm run start` | Start production Next.js server |
| `npm run lint` | Run ESLint |
| `npm test` | Run Vitest unit tests (62 suites, 518 tests) |
| `npm run test:watch` | Run Vitest in watch mode |
| `npm run test:coverage` | Run Vitest with V8 coverage report (`@vitest/coverage-v8`) |
| `npm run test:e2e` | Run Playwright E2E suite (21 tests across 10 specs; staging only, requires matching `E2E_SUPABASE_URL`) |
| `npm run seed:demo` | Dry-run staging demo catalog importer (pass `-- --apply --confirm-host=<staging-host>` to write, or `-- --reset-demo` to remove) |

To rebuild [`supabase/scripts/master-schema.sql`](./supabase/scripts/master-schema.sql) after adding new `008+` migrations, run:

```bash
node scripts/build-master-schema.mjs
```

---

## Project Layout

```text
bashtoli/
├── app/            # Next.js App Router pages ((auth), (storefront), admin, api)
├── components/     # Storefront, admin, and shared UI components
├── lib/            # Server Actions, queries, Supabase clients, Zod schemas, rate limiting, email templates
├── proxy.ts        # Next.js 16 edge proxy (session refresh, CSP/security headers, rate limit, /admin guard)
├── supabase/       # Migrations (001–007+), master schema/bootstrap scripts, SQL smoke tests, demo seed
├── scripts/        # CLI utilities (schema builder, staging demo importer, E2E seed, Lighthouse)
├── tests/          # Vitest unit suites (tests/unit) and Playwright E2E specs (tests/e2e)
└── docs/           # Architecture, database, deployment, admin operations, testing, and decision docs
```

---

## Documentation

Refer to [`docs/`](./docs) for detailed technical, operational, and testing documentation:

| Document | Purpose |
|---|---|
| **[System Architecture](./docs/architecture.md)** | System design, route structure, Email OTP auth flows, rate limiting, and directory layout |
| **[Database Schema & Migrations](./docs/database.md)** | Schema (`001–006` baseline + `007+` append-only migrations), master script, tables, RPCs, and RLS policies |
| **[Setup & Deployment Guide](./docs/deployment.md)** | Local setup, Supabase Auth (Email OTP/SMTP), Upstash Redis, Vercel env vars, and release smoke tests |
| **[Store Owner Guide & Runbook](./docs/admin-guide.md)** | Step-by-step operations manual for staff, visual CMS controls, and incident runbooks |
| **[Testing & QA](./docs/testing.md)** | 62 Vitest unit test suites (518 tests) and 21 Playwright E2E regression tests (10 specs) |
| **[Demo Catalog Guide](./docs/demo-catalog.md)** | Demo catalog structure, placeholder generator, and staging seed procedures |
| **[Decision Log & Open Items](./docs/open-items.md)** | Resolved architectural decisions, remaining refactors, accepted risks, and v1.1+ roadmap |
