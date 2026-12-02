# Bashtoli Stationery

Modern e-commerce platform for a local stationery shop—focused on everyday stationery, notebooks, writing instruments, paper supplies, and desk essentials. Built with Next.js 16 (App Router), Supabase (PostgreSQL, Auth & Storage), Upstash Redis (Edge Rate Limiting), and Tailwind CSS.

---

## Features

- **Storefront**: Responsive catalog browsing, dynamic hero carousel, curated 7-slot category collage, product detail gallery, and multi-variant SKU selection.
- **Cart & Checkout**: Persistent guest bag, authenticated cart merging, and Cash on Delivery (COD) checkout with zone-based delivery fee computation (৳70 Inside Dhaka / ৳120 Outside Dhaka).
- **Customer Accounts**: Supabase authentication, saved shipping addresses, persistent cross-device wishlist, order history, and guest order claiming via atomic RPC.
- **Admin Dashboard (`/admin`)**: Order fulfillment workflow (`pending` → `delivered`), automatic stock restitution on cancellation, catalog and variant inventory management, dynamic storefront visual merchandising, and staff access control with immutable audit logs.
- **Security & Reliability**: Server-authoritative checkout totals, atomic inventory reservation, distributed rate limiting with fail-open fallback, honeypot bot defense, and non-circular Row-Level Security (RLS) policies.

---

## Documentation

For setup instructions, technical architecture, database schemas, and operational runbooks, please refer to the documentation in [`docs/`](./docs):

| Document | Purpose |
|---|---|
| **[System Architecture](./docs/architecture.md)** | System design, route structure, Email OTP auth flows, rate limiting, and directory layout |
| **[Database Schema & Migrations](./docs/database.md)** | Schema (`001–006` baseline + `007+` append-only migrations), master script, tables, RPCs, and RLS policies |
| **[Setup & Deployment Guide](./docs/deployment.md)** | Local setup, Supabase Auth (Email OTP/SMTP), Upstash Redis, Vercel env vars, and release smoke tests |
| **[Store Owner Guide & Runbook](./docs/admin-guide.md)** | Step-by-step operations manual for staff, visual CMS controls, and incident runbooks |
| **[Testing & QA](./docs/testing.md)** | 47 Vitest unit test suites and 19 Playwright E2E regression tests (9 specs) |
| **[Demo Catalog Guide](./docs/demo-catalog.md)** | Demo catalog structure, placeholder generator, and staging seed procedures |
| **[Decision Log & Open Items](./docs/open-items.md)** | Resolved architectural decisions, remaining refactors, accepted risks, and v1.1+ roadmap |
