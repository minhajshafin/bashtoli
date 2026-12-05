# Database Schema

Auth is handled by Supabase `auth.users`. Application data lives in `profiles` and related tables.

## 1. Entity Relationship Overview

```
auth.users
    │
    └── profiles (1:1)
            │
            ├── addresses (1:N)
            ├── carts (1:1)
            │       └── cart_items (1:N) → product_variants
            ├── wishlist (1:N) → products
            └── orders (1:N)
                    └── order_items (1:N) → products, product_variants

categories (M:N) ◄──► product_categories ◄──► products (1:N) → product_images
                                                         (1:N) → product_options (1:N) → product_option_values
                                                         (1:N) → product_variants
```

## 2. Tables

### profiles

Extends Supabase Auth users with application-specific data.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid (PK, FK) | References `auth.users.id` |
| `role` | enum | `customer` \| `staff` \| `admin` |
| `full_name` | text | |
| `phone` | text | |
| `created_at` | timestamptz | |
| `updated_at` | timestamptz | |

### categories

| Column | Type | Notes |
|---|---|---|
| `id` | uuid (PK) | |
| `name` | text | |
| `slug` | text | Unique |
| `sort_order` | integer | Display ordering |
| `is_featured` | boolean | Homepage 7-slot category collage toggle |
| `image_url` | text | Category cover photo URL |
| `featured_order` | integer | Position in homepage collage (1-7) |
| `created_at` | timestamptz | |

### products

| Column | Type | Notes |
|---|---|---|
| `id` | uuid (PK) | |
| `name` | text | |
| `slug` | text | Unique |
| `description` | text | |
| `category_id` | uuid (FK, nullable) | Legacy/primary category sync (`categories.id`); paired with `product_categories` |
| `base_price` | numeric | Reference price; variants may override |
| `active` | boolean | Draft vs active toggle |
| `featured` | boolean | Show in home page featured section; default false |
| `created_at` | timestamptz | |
| `updated_at` | timestamptz | |

### product_categories

Many-to-many join table assigning products to zero, one, or multiple categories. Backfilled automatically from `products.category_id` in migration `008`.

| Column | Type | Notes |
|---|---|---|
| `product_id` | uuid (PK, FK) | → `products.id` (`ON DELETE CASCADE`) |
| `category_id` | uuid (PK, FK) | → `categories.id` (`ON DELETE CASCADE`) |
| `created_at` | timestamptz | Assignment timestamp |

### product_images

| Column | Type | Notes |
|---|---|---|
| `id` | uuid (PK) | |
| `product_id` | uuid (FK) | → products.id |
| `url` | text | Supabase Storage URL |
| `alt_text` | text | |
| `sort_order` | integer | Gallery ordering |

### product_options

Defines option axes for admin UI (e.g. Size, Color).

| Column | Type | Notes |
|---|---|---|
| `id` | uuid (PK) | |
| `product_id` | uuid (FK) | → products.id |
| `name` | text | e.g. "Size", "Color" |
| `sort_order` | integer | |

### product_option_values

Values per option (e.g. S/M/L, Red/Blue).

| Column | Type | Notes |
|---|---|---|
| `id` | uuid (PK) | |
| `option_id` | uuid (FK) | → product_options.id |
| `value` | text | e.g. "L", "Red" |
| `sort_order` | integer | |

### product_variants

One row per sellable SKU.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid (PK) | |
| `product_id` | uuid (FK) | → products.id |
| `sku` | text | Optional |
| `option_values` | jsonb | e.g. `{"size":"L","color":"Red"}` |
| `stock_qty` | integer | Current stock |
| `price` | numeric | Absolute price for this SKU |
| `active` | boolean | |
| `created_at` | timestamptz | |
| `updated_at` | timestamptz | |

### addresses

| Column | Type | Notes |
|---|---|---|
| `id` | uuid (PK) | |
| `user_id` | uuid (FK) | → profiles.id |
| `label` | text | e.g. "Home", "Work" |
| `full_address` | text | |
| `phone` | text | |
| `is_default` | boolean | One default per user |
| `created_at` | timestamptz | |
| `updated_at` | timestamptz | |

### carts

| Column | Type | Notes |
|---|---|---|
| `id` | uuid (PK) | |
| `user_id` | uuid (FK) | → profiles.id |
| `created_at` | timestamptz | |
| `updated_at` | timestamptz | |

### cart_items

| Column | Type | Notes |
|---|---|---|
| `id` | uuid (PK) | |
| `cart_id` | uuid (FK) | → carts.id |
| `variant_id` | uuid (FK) | → product_variants.id |
| `qty` | integer | |

### wishlist

| Column | Type | Notes |
|---|---|---|
| `id` | uuid (PK) | |
| `user_id` | uuid (FK) | → profiles.id |
| `product_id` | uuid (FK) | → products.id |
| `created_at` | timestamptz | |

**Constraint:** UNIQUE (`user_id`, `product_id`)

### orders

| Column | Type | Notes |
|---|---|---|
| `id` | uuid (PK) | |
| `order_number` | text | Unique, indexed. Format: `ORD-YYYYMMDD-NNNN` |
| `access_token` | text | Unguessable 64-hex-char token for private guest tracking (unique, indexed) |
| `idempotency_key` | uuid (nullable) | Unique, indexed. Client-provided UUID per checkout attempt; guarantees single-execution idempotency |
| `user_id` | uuid (FK, nullable) | → profiles.id; null for guest orders |
| `customer_name` | text | |
| `phone` | text | |
| `guest_email` | text (nullable) | |
| `address` | text | |
| `notes` | text | |
| `fulfillment_type` | enum | `delivery` \| `pickup` |
| `delivery_zone` | enum (nullable) | `inside_dhaka` \| `outside_dhaka`; null when fulfillment is pickup |
| `subtotal` | numeric | |
| `delivery_fee` | numeric | ৳70 inside Dhaka, ৳120 outside Dhaka, 0 for pickup |
| `total` | numeric | |
| `status` | enum | `pending` \| `confirmed` \| `shipped` \| `out_for_delivery` \| `delivered` \| `cancelled` |
| `created_at` | timestamptz | |
| `updated_at` | timestamptz | |

### order_items

Snapshot of purchased items at time of order.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid (PK) | |
| `order_id` | uuid (FK) | → orders.id |
| `product_id` | uuid (FK) | → products.id |
| `variant_id` | uuid (FK) | → product_variants.id |
| `qty` | integer | |
| `price_at_purchase` | numeric | Price snapshot |
| `product_name` | text | Name snapshot |

### order_status_history

| Column | Type | Notes |
|---|---|---|
| `id` | uuid (PK) | |
| `order_id` | uuid (FK) | → orders.id |
| `status` | enum | Status at time of change |
| `changed_by` | uuid (FK) | → profiles.id |
| `changed_at` | timestamptz | |

### hero_slides

| Column | Type | Notes |
|---|---|---|
| `id` | uuid (PK) | |
| `image_url` | text | Supabase Storage URL |
| `alt_text` | text | Accessible image description |
| `badge_text` | text | Pill badge label (e.g. "New Collection") |
| `badge_color_preset` | text | `gold` \| `forest` \| `crimson` \| `ocean` \| `slate` |
| `link_url` | text | Destination link (e.g. `/products`) |
| `subtext` | text | Carousel subtitle |
| `sort_order` | integer | Display ordering |
| `active` | boolean | Toggle slide visibility |
| `created_at` | timestamptz | |
| `updated_at` | timestamptz | |

### admin_audit_log

Immutable security audit log of privileged administrative actions.

| Column | Type | Notes |
|---|---|---|
| `id` | uuid (PK) | |
| `performed_by` | uuid (FK) | → profiles.id (admin who performed change) |
| `action` | text | `promote` \| `demote` |
| `target_user_id` | uuid | Target customer account |
| `target_email` | text | Target email snapshot |
| `old_role` | text | Previous role |
| `new_role` | text | Assigned role |
| `created_at` | timestamptz | Immutable timestamp |

### store_settings

Singleton store-wide operational settings row (`id = 1`, seeded with `low_stock_threshold = 5` by migration `009`).

| Column | Type | Notes |
|---|---|---|
| `id` | integer (PK) | Fixed singleton key (`DEFAULT 1 CHECK (id = 1)`) |
| `low_stock_threshold` | integer | Shared low-stock alert threshold (`0..100`, default `5`; `0` disables alerts) |
| `updated_at` | timestamptz | Managed automatically by `trg_store_settings_updated_at` |

## 3. Indexes

Create upfront:

| Table | Column(s) | Purpose |
|---|---|---|
| `orders` | `status` | Filter by status |
| `orders` | `user_id` | Customer orders list lookups |
| `order_items` | `order_id` | Order items lookup by order |
| `order_status_history` | `order_id` | Order status transition history lookups |
| `addresses` | `user_id` | Customer saved address lookups |
| `products` | `category_id` | Legacy primary category filtering |
| `product_categories` | `category_id` | Storefront & admin multi-category filtering (`idx_product_categories_category_id`) |
| `products` | `active` | Storefront queries |
| `product_variants` | `product_id` | Variant lookups |
| `product_options` | `product_id` | Product options lookup by parent product |
| `product_option_values` | `option_id` | Option values lookup by option |

## 4. Row-Level Security (RLS) Policies

### products / categories / product_categories

| Operation | Rule |
|---|---|
| SELECT | Public (`active = true` products only for storefront `products` and `product_categories`) |
| INSERT/UPDATE/DELETE | `staff` or `admin` role |

### orders

| Operation | Rule |
|---|---|
| SELECT (customer) | Own orders (`user_id` match) |
| SELECT (staff/admin) | All orders |
| INSERT | Server action only (service role via `place_order` RPC) |
| UPDATE | Staff/admin via RLS; restricted to `status` column only (`GRANT UPDATE (status) TO authenticated; REVOKE UPDATE FROM anon, authenticated`) |
| Customer Cancel | Via `cancel_order` RPC only (24h pending rule; direct UPDATE disallowed) |
| Guest lookup | Server action only via constant-time `access_token` check or signed phone verification cookie |

> **Column-Level UPDATE & Privilege Hardening**: Direct UPDATE on `public.orders` is restricted exclusively to the `status` column for authenticated users (`GRANT UPDATE (status) ON public.orders TO authenticated; REVOKE UPDATE ON public.orders FROM anon, authenticated;`). Direct modification of prices, totals, line items, user ID, or delivery addresses is rejected at the database level. Direct PostgREST access to sensitive tables (`orders`, `order_items`, `order_status_history`, `profiles`) is completely revoked from `anon`. Furthermore, `TRUNCATE`, `TRIGGER`, and `REFERENCES` are revoked across all public tables from `anon` and `authenticated`.

### profiles

| Operation | Rule |
|---|---|
| SELECT/UPDATE | Own profile |
| Role management | `admin` only |

### carts / cart_items / wishlist / addresses

| Operation | Rule |
|---|---|
| All | Own data only (`user_id` match) |

### store_settings

| Operation | Rule |
|---|---|
| SELECT | Public (anon/storefront and authenticated can read current threshold) |
| INSERT / UPDATE | `staff` or `admin` role (`id = 1` enforced in `WITH CHECK`) |
| DELETE | Revoked for `anon` and `authenticated` |

## 5. Inventory Rules

| Scenario | Rule |
|---|---|
| Checkout with insufficient stock | Reject with clear message; do not create order |
| Concurrent orders for last item | DB transaction: `UPDATE ... WHERE stock_qty >= qty`; fail if 0 rows affected |
| Order cancelled | Restock all items in `order_items` |
| Deactivated product | Hidden from storefront; cart shows "unavailable" |

No reservation holds for v1 — transactional stock decrement at order creation is sufficient at this order volume.

## 6. Cascade Delete Rules

| Parent deleted | Child behavior |
|---|---|
| `products` | Keep as Draft if referenced in `order_items` (block active delete); otherwise CASCADE to `product_categories`, `product_images`, `product_options`, `product_option_values`, `product_variants` |
| `product_options` | CASCADE to `product_option_values` |
| `categories` | Blocked by application if `product_categories` rows exist; at DB level `ON DELETE CASCADE` on `product_categories` and `SET NULL` on `products.category_id` |
| `orders` | CASCADE to `order_items`, `order_status_history` |
| `carts` | CASCADE to `cart_items` |
| `profiles` | CASCADE to `addresses`, `carts`, `wishlist`; SET NULL on `orders.user_id` |

> **Tech debt:** `product_variants.option_values` is JSONB with no FK to `product_option_values`. Application-layer Server Actions must validate JSONB values match existing option values on every variant create/update.

## 7. Delivery Zone Configuration

Delivery fees are hardcoded constants in `lib/config/delivery.ts` — no database settings table needed for v1.

| Zone | Fee (BDT) | `delivery_zone` enum value |
|---|---|---|
| Inside Dhaka | 70 | `inside_dhaka` |
| Outside Dhaka | 120 | `outside_dhaka` |
| Pickup | 0 (free) | — (use `fulfillment_type = pickup`) |

## 8. Order Number Generation

Format: `ORD-YYYYMMDD-NNNN`

Example: `ORD-20260703-0042`

- Date prefix for human readability
- Sequential counter per day
- Unique constraint + index on `orders.order_number`

## 9. Database Migrations

The database schema consists of **6 immutable baseline migrations** (`001`–`006`) plus append-only post-launch migrations (`007+`) in `supabase/migrations/`:

| Migration File | Description |
|---|---|
| `001_types_and_extensions.sql` | Enables PostgreSQL extensions (`uuid-ossp`, `pgcrypto`), creates application ENUMs (`user_role`, `fulfillment_type`, `order_status`, `delivery_zone`), and provisions the `app_private` security schema. |
| `002_core_tables.sql` | DDL for all 16 application tables (`profiles`, `categories`, `products`, `product_images`, `product_options`, `product_option_values`, `product_variants`, `addresses`, `carts`, `cart_items`, `wishlist`, `orders`, `order_items`, `order_status_history`, `hero_slides`, `admin_audit_log`) with foreign key constraints, checks, unique index on `orders.access_token`, and defaults. |
| `003_indexes.sql` | High-performance query indexes for storefront navigation (`idx_products_category_id`, `idx_products_active`), variant lookups (`idx_variants_product_id`), featured collage (`idx_categories_featured`), hero slides (`idx_hero_slides_sort`), and order querying (`idx_orders_order_number`, `idx_orders_status`, `idx_orders_user_id`). |
| `004_functions_and_triggers.sql` | Automated timestamp triggers (`set_updated_at`), audit log immutability trigger (`prevent_audit_log_modification`), auth user signup hook (`handle_new_user`), `app_private` helper functions (`is_admin`, `is_staff_or_admin`), advisory-locked order generator (`generate_order_number`), and atomic RPCs (`place_order` with access token generation, `cancel_order` with 24h placement rule, `increment_stock`, `cart_add_or_increment`, `find_unclaimed_guest_orders`, `claim_guest_orders` email-only). Hardened with `SET search_path = public` and least-privilege permission grants. |
| `005_row_level_security.sql` | Enables RLS on all 16 tables with non-recursive, hardened security policies. Restricts customer access to owned data, protects draft catalog items, isolates admin role updates, and prevents public listing of sensitive records. |
| `006_storage.sql` | Provisions the `product-images` storage bucket (5 MB limit; JPEG, PNG, WebP), sets staff/admin storage RLS policies, and establishes initial table-level privilege hardening (restricts authenticated `orders` UPDATE to `(status)`, revokes direct table access from `anon`, and revokes `TRUNCATE`/`TRIGGER`/`REFERENCES`). |
| `007_table_grants.sql` | Ensures explicit `GRANT`/`REVOKE` permissions and sequence grants across all 16 public tables (catalog public read + staff/admin write; customer CRUD on `profiles`, `addresses`, `carts`, `cart_items`, `wishlist`; `orders` restricted to `SELECT` + `UPDATE (status)` + `cancel_order` RPC) and reloads the PostgREST schema cache (`NOTIFY pgrst, 'reload schema'`). |
| `008_product_categories.sql` | Creates the `public.product_categories` many-to-many join table with `idx_product_categories_category_id`, backfills existing `products.category_id` links, configures RLS policies (active products readable publicly; all reads and writes allowed for `staff`/`admin`), applies least-privilege `GRANT`/`REVOKE`, and reloads PostgREST schema cache. |
| `009_store_settings.sql` | Creates the singleton `public.store_settings` table (`id = 1`, `low_stock_threshold integer DEFAULT 5 CHECK (0..100)`), attaches `set_updated_at()`, configures RLS (public `SELECT`; `staff`/`admin` `INSERT`/`UPDATE`), revokes `DELETE`/`TRUNCATE`/`TRIGGER`/`REFERENCES`, and reloads PostgREST schema cache. |

> **Tip (One-Click Dashboard Provisioning)**: For manual setup in the Supabase Web Dashboard SQL Editor, a concatenated master script is provided at [`supabase/scripts/master-schema.sql`](../supabase/scripts/master-schema.sql). Copy and paste this single file to provision the entire schema in one step. Future schema changes must be added as new numbered migrations (`010_*.sql` onward) and concatenated into `master-schema.sql` via `node scripts/build-master-schema.mjs`.

## 10. Security Hardening & Isolation Architecture

- **`app_private` Schema**: Non-exposed schema hidden from PostgREST API. Internal security functions `is_admin()` and `is_staff_or_admin()` reside here to prevent unauthorized PostgREST RPC execution while remaining fully accessible to PostgreSQL's Row-Level Security engine.
- **Atomic Operations & Stored Procedures**:
  - `place_order`:
    - **Signature**:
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
    - **Grants**: `REVOKE EXECUTE ON FUNCTION public.place_order(...) FROM PUBLIC, anon, authenticated; GRANT EXECUTE ON FUNCTION public.place_order(...) TO service_role;`
    - **Behavior**: Server-authoritative checkout transaction. Computes delivery fees and looks up variant prices directly from database; ignores client pricing. Uses advisory locking to generate unique sequential order numbers. Decrements variant stock atomically (rolling back with `INSUFFICIENT_STOCK` if unavailable). Generates unguessable 64-char `access_token`. Honors `p_idempotency_key` to guarantee single-execution idempotency on checkout retries.
  - `cancel_order`:
    - **Signature**: `cancel_order(p_order_id uuid) RETURNS void`
    - **Grants**: `REVOKE EXECUTE ON FUNCTION public.cancel_order(uuid) FROM PUBLIC, anon; GRANT EXECUTE ON FUNCTION public.cancel_order(uuid) TO authenticated, service_role;`
    - **Behavior**: Allows authenticated owners (`user_id = auth.uid()`) to safely self-cancel pending orders within 24 hours of placement. Atomically updates status to `cancelled`, restores inventory stock via `increment_stock`, and appends an entry to `order_status_history`. Direct table updates for order cancellation are prohibited.
  - `increment_stock`:
    - **Signature**: `increment_stock(p_variant_id uuid, p_qty int) RETURNS void`
    - **Grants**: `REVOKE EXECUTE ON FUNCTION public.increment_stock(uuid, int) FROM PUBLIC, anon, authenticated; GRANT EXECUTE ... TO service_role;`
    - **Behavior**: Atomically restores variant stock quantities upon order cancellation.
  - `cart_add_or_increment`:
    - **Signature**: `cart_add_or_increment(p_cart_id uuid, p_variant_id uuid, p_qty int) RETURNS void`
    - **Grants**: `REVOKE ALL ON FUNCTION public.cart_add_or_increment(uuid, uuid, int) FROM PUBLIC, anon; GRANT EXECUTE ... TO authenticated, service_role;`
    - **Behavior**: Atomically inserts or increments cart items using `ON CONFLICT (cart_id, variant_id) DO UPDATE`.
  - `find_unclaimed_guest_orders` & `claim_guest_orders`:
    - **Signatures**:
      - `find_unclaimed_guest_orders() RETURNS TABLE(id uuid, order_number text, created_at timestamptz, total numeric)`
      - `claim_guest_orders(p_order_ids uuid[] DEFAULT NULL) RETURNS int`
    - **Grants**: `REVOKE ALL FROM PUBLIC, anon; GRANT EXECUTE TO authenticated, service_role;`
    - **Behavior**: Confirmed-email only. Strictly verifies `auth.users.email_confirmed_at IS NOT NULL` before querying or claiming guest orders with matching `guest_email`. Accounts without confirmed email addresses cannot list or link guest orders.
- **Table Privilege Hardening & Column-Level Grants (`006_storage.sql` & `007_table_grants.sql`)**:
  - `REVOKE UPDATE ON public.orders FROM anon, authenticated;`
  - `GRANT UPDATE (status) ON public.orders TO authenticated;` (Staff/admins can update order fulfillment status, but cannot alter totals, prices, items, user IDs, or delivery details).
  - `REVOKE ALL ON public.orders, public.order_items, public.order_status_history, public.profiles FROM anon;` (Disallows direct PostgREST querying or manipulation from anonymous callers).
  - `REVOKE TRUNCATE, TRIGGER, REFERENCES ON ALL TABLES IN SCHEMA public FROM anon, authenticated;` (Revokes dangerous DDL privileges).
  - `007_table_grants.sql` explicitly sets table and sequence grants across all 16 public tables (`service_role` full access; public read on active catalog/storefront tables; authenticated CRUD on customer-owned tables) and executes `NOTIFY pgrst, 'reload schema'`.

## 11. Database Smoke Testing

A self-contained SQL smoke test script is provided in [`supabase/tests/place_order_smoke.sql`](../supabase/tests/place_order_smoke.sql) to verify checkout RPC behavior without persisting test artifacts.

### What it Tests
1. **Pickup Orders (a)**: Calls `place_order` for a pickup item without an idempotency key, verifying non-null subtotal and total, `delivery_fee = 0`, and database persistence.
2. **Idempotent Duplicate Execution (b)**: Calls `place_order` twice with the same `idempotency_key`, verifying:
   - Identical `order_number` and `access_token` are returned on both calls.
   - Variant inventory `stock_qty` decrements exactly once (first attempt only).
   - Only a single order row is written to `public.orders`.
3. **Delivery Fees (c)**: Verifies exact fee calculations:
   - `inside_dhaka` adds ৳70.
   - `outside_dhaka` adds ৳120.

### Running the Smoke Tests
The script is wrapped in a `BEGIN ... ROLLBACK` transaction block, making it completely safe to execute against local or remote development databases without altering data or stock quantities.

#### Method 1: Supabase Web Dashboard (SQL Editor)
1. Open your Supabase Dashboard -> **SQL Editor**.
2. Open or paste [`supabase/tests/place_order_smoke.sql`](../supabase/tests/place_order_smoke.sql).
3. Click **Run**.
4. Confirm the success notice:
   ```
   NOTICE: SUCCESS: All place_order smoke tests passed (pickup non-null total, idempotency stock single decrement, and delivery zone fees).
   ```

#### Method 2: psql Command Line
```bash
psql "$DATABASE_URL" -f supabase/tests/place_order_smoke.sql
```

