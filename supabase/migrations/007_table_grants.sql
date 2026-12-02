-- ============================================================
-- 007_table_grants.sql
-- Explicit least-privilege table and sequence GRANT/REVOKE statements
-- for all 16 application tables in schema public.
-- Ensures fresh Supabase projects (where SQL Editor tables may not
-- inherit default anon/authenticated grants) work cleanly with RLS
-- while preserving column-level security on orders and anon revokes.
-- ============================================================

-- ── 1. Schema usage & service_role full access ───────────────
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;

-- ── 2. Public catalog & storefront tables ────────────────────
-- Anonymous visitors may read public catalog data (filtered by active RLS).
GRANT SELECT ON
  public.categories,
  public.products,
  public.product_images,
  public.product_options,
  public.product_option_values,
  public.product_variants,
  public.hero_slides
TO anon;

-- Authenticated staff/admin writes remain gated by RLS policies.
GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.categories,
  public.products,
  public.product_images,
  public.product_options,
  public.product_option_values,
  public.product_variants,
  public.hero_slides
TO authenticated;

-- ── 3. Customer & private tables (no anon access) ────────────
REVOKE ALL ON
  public.profiles,
  public.addresses,
  public.carts,
  public.cart_items,
  public.wishlist,
  public.orders,
  public.order_items,
  public.order_status_history,
  public.admin_audit_log
FROM anon;

-- Profiles are provisioned by handle_new_user() trigger and deleted via auth.admin.
GRANT SELECT, UPDATE ON public.profiles TO authenticated;

GRANT SELECT, INSERT, UPDATE, DELETE ON
  public.addresses,
  public.carts,
  public.cart_items,
  public.wishlist
TO authenticated;

-- ── 4. Orders & immutable audit tables ───────────────────────
-- Maintain column-level UPDATE (status) only on public.orders.
REVOKE INSERT, UPDATE, DELETE ON public.orders FROM authenticated;
GRANT SELECT ON public.orders TO authenticated;
GRANT UPDATE (status) ON public.orders TO authenticated;

REVOKE INSERT, UPDATE, DELETE ON public.order_items FROM authenticated;
GRANT SELECT ON public.order_items TO authenticated;

REVOKE UPDATE, DELETE ON public.order_status_history FROM authenticated;
GRANT SELECT, INSERT ON public.order_status_history TO authenticated;

REVOKE INSERT, UPDATE, DELETE ON public.admin_audit_log FROM authenticated;
GRANT SELECT ON public.admin_audit_log TO authenticated;

-- ── 5. Re-assert high-risk privilege revokes & reload PostgREST ──
REVOKE TRUNCATE, TRIGGER, REFERENCES ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
NOTIFY pgrst, 'reload schema';
