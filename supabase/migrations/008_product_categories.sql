-- ============================================================
-- 008_product_categories.sql
-- Adds many-to-many product-to-category association table
-- (public.product_categories) while keeping products.category_id
-- intact and nullable for zero-downtime backward compatibility.
-- ============================================================

-- ── 1. Join Table & Indexes ──────────────────────────────────
CREATE TABLE IF NOT EXISTS public.product_categories (
  product_id  uuid NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  category_id uuid NOT NULL REFERENCES public.categories(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (product_id, category_id)
);

CREATE INDEX IF NOT EXISTS idx_product_categories_category_id
  ON public.product_categories (category_id, product_id);

-- ── 2. Backfill From products.category_id (Idempotent) ───────
INSERT INTO public.product_categories (product_id, category_id)
SELECT id, category_id
FROM public.products
WHERE category_id IS NOT NULL
ON CONFLICT (product_id, category_id) DO NOTHING;

-- ── 3. Row-Level Security (RLS) ──────────────────────────────
ALTER TABLE public.product_categories ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "product_categories: public select active" ON public.product_categories;
CREATE POLICY "product_categories: public select active"
  ON public.product_categories FOR SELECT
  TO public
  USING (
    EXISTS (
      SELECT 1 FROM public.products p
      WHERE p.id = product_categories.product_id AND p.active = true
    )
  );

DROP POLICY IF EXISTS "product_categories: staff select all" ON public.product_categories;
CREATE POLICY "product_categories: staff select all"
  ON public.product_categories FOR SELECT
  TO authenticated
  USING (app_private.is_staff_or_admin());

DROP POLICY IF EXISTS "product_categories: staff/admin insert" ON public.product_categories;
CREATE POLICY "product_categories: staff/admin insert"
  ON public.product_categories FOR INSERT
  TO authenticated
  WITH CHECK (app_private.is_staff_or_admin());

DROP POLICY IF EXISTS "product_categories: staff/admin update" ON public.product_categories;
CREATE POLICY "product_categories: staff/admin update"
  ON public.product_categories FOR UPDATE
  TO authenticated
  USING (app_private.is_staff_or_admin())
  WITH CHECK (app_private.is_staff_or_admin());

DROP POLICY IF EXISTS "product_categories: staff/admin delete" ON public.product_categories;
CREATE POLICY "product_categories: staff/admin delete"
  ON public.product_categories FOR DELETE
  TO authenticated
  USING (app_private.is_staff_or_admin());

-- ── 4. Least-Privilege Grants & PostgREST Reload ─────────────
GRANT SELECT ON public.product_categories TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.product_categories TO authenticated;
GRANT ALL ON public.product_categories TO service_role;
REVOKE TRUNCATE, TRIGGER, REFERENCES ON public.product_categories FROM anon, authenticated;

NOTIFY pgrst, 'reload schema';
