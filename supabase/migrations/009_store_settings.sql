-- ============================================================
-- 009_store_settings.sql
-- Adds singleton public.store_settings table for persisted
-- store-wide operational settings (low_stock_threshold default: 5).
-- Backward-compatible with pre-migration code (falls back to 5).
-- ============================================================

-- ── 1. Store Settings Table (Singleton Row id = 1) ──────────
CREATE TABLE IF NOT EXISTS public.store_settings (
  id                  integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  low_stock_threshold integer NOT NULL DEFAULT 5
    CHECK (low_stock_threshold >= 0 AND low_stock_threshold <= 100),
  updated_at          timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.store_settings (id, low_stock_threshold)
VALUES (1, 5)
ON CONFLICT (id) DO NOTHING;

DROP TRIGGER IF EXISTS trg_store_settings_updated_at ON public.store_settings;
CREATE TRIGGER trg_store_settings_updated_at
  BEFORE UPDATE ON public.store_settings
  FOR EACH ROW
  EXECUTE FUNCTION public.set_updated_at();

-- ── 2. Row-Level Security (RLS) ─────────────────────────────
ALTER TABLE public.store_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "store_settings: public select" ON public.store_settings;
CREATE POLICY "store_settings: public select"
  ON public.store_settings FOR SELECT
  TO public
  USING (true);

DROP POLICY IF EXISTS "store_settings: staff/admin insert" ON public.store_settings;
CREATE POLICY "store_settings: staff/admin insert"
  ON public.store_settings FOR INSERT
  TO authenticated
  WITH CHECK (app_private.is_staff_or_admin() AND id = 1);

DROP POLICY IF EXISTS "store_settings: staff/admin update" ON public.store_settings;
CREATE POLICY "store_settings: staff/admin update"
  ON public.store_settings FOR UPDATE
  TO authenticated
  USING (app_private.is_staff_or_admin())
  WITH CHECK (app_private.is_staff_or_admin() AND id = 1);

-- ── 3. Least-Privilege Grants & PostgREST Reload ────────────
GRANT SELECT ON public.store_settings TO anon;
GRANT SELECT, INSERT, UPDATE ON public.store_settings TO authenticated;
GRANT ALL ON public.store_settings TO service_role;
REVOKE DELETE ON public.store_settings FROM anon, authenticated;
REVOKE TRUNCATE, TRIGGER, REFERENCES ON public.store_settings FROM anon, authenticated;

NOTIFY pgrst, 'reload schema';
