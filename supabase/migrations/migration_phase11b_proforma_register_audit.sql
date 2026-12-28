-- ============================================================================
-- PHASE 11B: PROFORMA COMMAND HUB v2 — REGISTER, AUDIT & LIFECYCLE COLUMNS
-- Strictly additive & idempotent migration for public.lead_proformas.
-- Live-safe: zero DROP TABLE, zero TRUNCATE, zero DELETE FROM, zero seed rows.
-- ============================================================================

BEGIN;

-- 1. Additive audit & conversion lifecycle columns on public.lead_proformas
ALTER TABLE IF EXISTS public.lead_proformas
    ADD COLUMN IF NOT EXISTS cancel_reason TEXT,
    ADD COLUMN IF NOT EXISTS cancelled_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS cancelled_by UUID,
    ADD COLUMN IF NOT EXISTS marg_bill_no TEXT,
    ADD COLUMN IF NOT EXISTS converted_at TIMESTAMPTZ;

-- 2. Register performance indexes (date-windowed queries & status tabs)
CREATE INDEX IF NOT EXISTS idx_lead_proformas_created_at_desc
    ON public.lead_proformas (is_demo, created_at DESC)
    WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_lead_proformas_status_created_at
    ON public.lead_proformas (is_demo, status, created_at DESC)
    WHERE deleted_at IS NULL;

-- 3. Safely widen lead_proformas.status CHECK constraint additively
--    Preserves legacy statuses ('Pending Approval', 'Shared') alongside
--    Register statuses ('Draft', 'Sent', 'Approved', 'Converted', 'Expired', 'Cancelled').
DO $$
DECLARE
    v_conname TEXT;
BEGIN
    IF to_regclass('public.lead_proformas') IS NULL THEN
        RETURN;
    END IF;

    FOR v_conname IN
        SELECT c.conname
          FROM pg_constraint c
         WHERE c.conrelid = 'public.lead_proformas'::regclass
           AND c.contype = 'c'
           AND pg_get_constraintdef(c.oid) ~* '\mstatus\M'
    LOOP
        EXECUTE format('ALTER TABLE public.lead_proformas DROP CONSTRAINT IF EXISTS %I', v_conname);
    END LOOP;

    ALTER TABLE public.lead_proformas
        ADD CONSTRAINT lead_proformas_status_check
        CHECK (
            status IN (
                'Draft',
                'Pending Approval',
                'Sent',
                'Approved',
                'Shared',
                'Converted',
                'Expired',
                'Cancelled'
            )
        );
END $$;

-- 4. Super-Admin-only permanent DELETE RLS policy (cast enums to ::text)
DROP POLICY IF EXISTS "lead_proformas_delete_super_admin" ON public.lead_proformas;
CREATE POLICY "lead_proformas_delete_super_admin"
    ON public.lead_proformas FOR DELETE
    TO authenticated
    USING (
        EXISTS (
            SELECT 1
              FROM auth.users au
             WHERE au.id = auth.uid()
               AND LOWER(COALESCE(au.email, '')) = 'mirmehrajahmad31@gmail.com'
        )
        OR EXISTS (
            SELECT 1
              FROM public.user_roles ur
             WHERE ur.user_id = auth.uid()
               AND COALESCE(ur.is_approved, TRUE) = TRUE
               AND (
                   LOWER(COALESCE(ur.enterprise_role::text, '')) = 'super_admin'
                   OR LOWER(COALESCE(ur.role::text, '')) = 'super_admin'
               )
        )
    );

COMMIT;
