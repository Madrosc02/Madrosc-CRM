-- ============================================================================
-- PHASE 7C: SUPER-ADMIN PO/PI EDIT & SOFT-DELETE CONTROLS + REVISION AUDIT
-- Target Supabase project: uxstrrdgyqdrcrpqtkwq
-- STRICTLY ADDITIVE, IDEMPOTENT & SCHEMA-ONLY.
-- ZERO DROP TABLE / TRUNCATE / DELETE / INSERT statements on live data.
-- Verified PO tables: public.purchase_orders, public.purchase_order_items
-- Verified PI table:  public.lead_proformas (shared across Partner CRM & Leads)
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. CENTRAL SUPER-ADMIN GATEKEEPER: public.is_madrosc_super_admin()
--    Returns TRUE ONLY for mirmehrajahmad31@gmail.com OR a verified
--    enterprise_role = 'super_admin' row in public.user_roles.
--    Regular sales/staff/manager users ALWAYS return FALSE.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_madrosc_super_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT (
        LOWER(COALESCE(auth.jwt() ->> 'email', '')) = 'mirmehrajahmad31@gmail.com'
        OR EXISTS (
            SELECT 1
            FROM public.user_roles ur
            WHERE ur.user_id = auth.uid()
              AND (
                  LOWER(COALESCE(ur.email, '')) = 'mirmehrajahmad31@gmail.com'
                  OR (
                      COALESCE(NULLIF(TRIM(to_jsonb(ur) ->> 'enterprise_role'), ''), '') = 'super_admin'
                      AND COALESCE((to_jsonb(ur) ->> 'is_active')::BOOLEAN, true) = true
                  )
              )
        )
    );
$$;

REVOKE ALL ON FUNCTION public.is_madrosc_super_admin() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.is_madrosc_super_admin() FROM anon;
GRANT EXECUTE ON FUNCTION public.is_madrosc_super_admin() TO authenticated;

-- ----------------------------------------------------------------------------
-- 2. SOFT-DELETE & REVISION AUDIT COLUMNS ON public.purchase_orders
-- ----------------------------------------------------------------------------
ALTER TABLE public.purchase_orders
    ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;

ALTER TABLE public.purchase_orders
    ADD COLUMN IF NOT EXISTS deleted_by UUID REFERENCES auth.users(id);

ALTER TABLE public.purchase_orders
    ADD COLUMN IF NOT EXISTS delete_reason TEXT;

ALTER TABLE public.purchase_orders
    ADD COLUMN IF NOT EXISTS revision_no INTEGER NOT NULL DEFAULT 1;

ALTER TABLE public.purchase_orders
    ADD COLUMN IF NOT EXISTS last_edited_at TIMESTAMPTZ;

ALTER TABLE public.purchase_orders
    ADD COLUMN IF NOT EXISTS last_edited_by UUID REFERENCES auth.users(id);

CREATE INDEX IF NOT EXISTS idx_purchase_orders_active
    ON public.purchase_orders (deleted_at)
    WHERE deleted_at IS NULL;

-- ----------------------------------------------------------------------------
-- 3. SOFT-DELETE & REVISION AUDIT COLUMNS ON public.lead_proformas (PIs)
-- ----------------------------------------------------------------------------
ALTER TABLE public.lead_proformas
    ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;

ALTER TABLE public.lead_proformas
    ADD COLUMN IF NOT EXISTS deleted_by UUID REFERENCES auth.users(id);

ALTER TABLE public.lead_proformas
    ADD COLUMN IF NOT EXISTS delete_reason TEXT;

ALTER TABLE public.lead_proformas
    ADD COLUMN IF NOT EXISTS revision_no INTEGER NOT NULL DEFAULT 1;

ALTER TABLE public.lead_proformas
    ADD COLUMN IF NOT EXISTS last_edited_at TIMESTAMPTZ;

ALTER TABLE public.lead_proformas
    ADD COLUMN IF NOT EXISTS last_edited_by UUID REFERENCES auth.users(id);

CREATE INDEX IF NOT EXISTS idx_lead_proformas_active
    ON public.lead_proformas (deleted_at)
    WHERE deleted_at IS NULL;

-- ----------------------------------------------------------------------------
-- 4. STRICT SUPER-ADMIN-ONLY DELETE RLS POLICIES
--    Non-admin users can NEVER hard-delete POs, PO items, or PIs.
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS purchase_orders_delete_purchase ON public.purchase_orders;
DROP POLICY IF EXISTS purchase_orders_delete_super_admin ON public.purchase_orders;
CREATE POLICY purchase_orders_delete_super_admin
    ON public.purchase_orders
    FOR DELETE
    TO authenticated
    USING (public.is_madrosc_super_admin());

DROP POLICY IF EXISTS purchase_order_items_delete_purchase ON public.purchase_order_items;
DROP POLICY IF EXISTS purchase_order_items_delete_super_admin ON public.purchase_order_items;
CREATE POLICY purchase_order_items_delete_super_admin
    ON public.purchase_order_items
    FOR DELETE
    TO authenticated
    USING (public.is_madrosc_super_admin());

DROP POLICY IF EXISTS lead_proformas_delete_super_admin ON public.lead_proformas;
CREATE POLICY lead_proformas_delete_super_admin
    ON public.lead_proformas
    FOR DELETE
    TO authenticated
    USING (public.is_madrosc_super_admin());

-- Ensure UPDATE on lead_proformas stays strictly protected:
-- non-admins cannot soft-delete/restore (deleted_at is restricted to Super Admin via trigger below).
CREATE OR REPLACE FUNCTION public.guard_po_pi_soft_delete()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF (NEW.deleted_at IS DISTINCT FROM OLD.deleted_at)
       OR (NEW.deleted_by IS DISTINCT FROM OLD.deleted_by)
       OR (NEW.delete_reason IS DISTINCT FROM OLD.delete_reason)
    THEN
        IF NOT public.is_madrosc_super_admin() THEN
            RAISE EXCEPTION 'Unauthorized: only Super Admin can delete or restore this document.';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_purchase_orders_soft_delete ON public.purchase_orders;
CREATE TRIGGER trg_guard_purchase_orders_soft_delete
    BEFORE UPDATE ON public.purchase_orders
    FOR EACH ROW
    EXECUTE FUNCTION public.guard_po_pi_soft_delete();

DROP TRIGGER IF EXISTS trg_guard_lead_proformas_soft_delete ON public.lead_proformas;
CREATE TRIGGER trg_guard_lead_proformas_soft_delete
    BEFORE UPDATE ON public.lead_proformas
    FOR EACH ROW
    EXECUTE FUNCTION public.guard_po_pi_soft_delete();

COMMIT;
