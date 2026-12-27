-- ============================================================================
-- Phase 13: Hard Backend Role Isolation for Partner CRM & Owner Control Tower
-- Project: uxstrrdgyqdrcrpqtkwq (Madrosc CRM)
-- Purpose:
--   1. Add optional owner_user_id UUID column to public.customers
--   2. Add helper functions for Admin/Manager vs Sales Executive scoping
--   3. Scope SELECT on customers, sales, invoices, payments, tasks, remarks so
--      Sales Executives physically CANNOT read another rep's parties via API/DevTools
--   4. Super Admin (mirmehrajahmad31@gmail.com), Admin, Manager & Accounts keep full visibility
-- Guardrails: Strictly additive/idempotent, zero DROP TABLE, zero TRUNCATE, zero demo DELETE/INSERT.
-- ============================================================================

BEGIN;

-- 1. Optional canonical owner UUID FK on customers (Owner:<name> tag still supported!)
ALTER TABLE IF EXISTS public.customers
    ADD COLUMN IF NOT EXISTS owner_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_customers_owner_user_id
    ON public.customers (owner_user_id);

-- 2. Role & Ownership Helpers (SECURITY DEFINER with safe search_path & ENUM ::text casts)
CREATE OR REPLACE FUNCTION public.is_partner_admin_or_manager()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT
        LOWER(COALESCE(auth.jwt()->>'email', '')) = 'mirmehrajahmad31@gmail.com'
        OR EXISTS (
            SELECT 1
            FROM public.user_roles ur
            WHERE ur.user_id = auth.uid()
              AND COALESCE((to_jsonb(ur)->>'is_active')::BOOLEAN, TRUE) = TRUE
              AND COALESCE(LOWER(ur.status::text), 'approved') = 'approved'
              AND (
                  LOWER(COALESCE(ur.role::text, '')) IN ('admin', 'manager')
                  OR LOWER(COALESCE(ur.enterprise_role::text, '')) IN (
                      'super_admin',
                      'sales_manager',
                      'accounts_billing',
                      'accounts_compliance'
                  )
              )
        );
$$;

CREATE OR REPLACE FUNCTION public.customer_visible_to_current_user(
    c_owner_user_id UUID,
    c_tags TEXT[]
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT
        public.is_partner_admin_or_manager()
        OR c_owner_user_id = auth.uid()
        OR EXISTS (
            SELECT 1
            FROM unnest(COALESCE(c_tags, ARRAY[]::TEXT[])) AS t
            WHERE LOWER(t) LIKE 'owner:%'
              AND (
                  LOWER(TRIM(SUBSTRING(t FROM 7))) = LOWER(TRIM(COALESCE(split_part(auth.jwt()->>'email', '@', 1), '')))
                  OR LOWER(TRIM(SUBSTRING(t FROM 7))) = LOWER(TRIM(COALESCE(public.current_exec_name(), '')))
              )
        );
$$;

-- 3. Apply Scoped SELECT Policies Atomically (prevents permissive OR-bypass!)
DO $$
DECLARE
    tbl TEXT;
    pol RECORD;
BEGIN
    FOREACH tbl IN ARRAY ARRAY['customers', 'sales', 'invoices', 'payments', 'tasks', 'remarks']
    LOOP
        IF to_regclass('public.' || tbl) IS NOT NULL THEN
            FOR pol IN
                SELECT policyname
                FROM pg_policies
                WHERE schemaname = 'public'
                  AND tablename = tbl
                  AND cmd = 'SELECT'
            LOOP
                EXECUTE format('DROP POLICY IF EXISTS %I ON public.%I', pol.policyname, tbl);
            END LOOP;
        END IF;
    END LOOP;
END $$;

-- customers
DO $$
BEGIN
    IF to_regclass('public.customers') IS NOT NULL THEN
        ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
        CREATE POLICY "customers_select_phase13_scoped"
            ON public.customers FOR SELECT TO authenticated
            USING (
                COALESCE((to_jsonb(customers)->>'is_demo')::BOOLEAN, FALSE) = TRUE
                OR public.customer_visible_to_current_user(owner_user_id, tags)
            );
    END IF;
END $$;

-- Child tables scoped strictly via parent customer ownership
DO $$
DECLARE
    child_tbl TEXT;
BEGIN
    FOREACH child_tbl IN ARRAY ARRAY['sales', 'invoices', 'payments', 'tasks', 'remarks']
    LOOP
        IF to_regclass('public.' || child_tbl) IS NOT NULL THEN
            EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', child_tbl);
            EXECUTE format($fmt$
                CREATE POLICY "%s_select_phase13_scoped"
                    ON public.%I FOR SELECT TO authenticated
                    USING (
                        public.is_partner_admin_or_manager()
                        OR EXISTS (
                            SELECT 1
                            FROM public.customers c
                            WHERE c.id::text = %I.customer_id::text
                              AND (
                                  COALESCE((to_jsonb(c)->>'is_demo')::BOOLEAN, FALSE) = TRUE
                                  OR public.customer_visible_to_current_user(c.owner_user_id, c.tags)
                              )
                        )
                    )
            $fmt$, child_tbl, child_tbl, child_tbl);
        END IF;
    END LOOP;
END $$;

COMMIT;
