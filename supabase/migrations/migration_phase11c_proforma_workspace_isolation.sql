-- ============================================================================
-- PHASE 11C: STRICT PROFORMA WORKSPACE ISOLATION (PARTNER CRM vs. ACQUISITION)
-- Target Supabase project: uxstrrdgyqdrcrpqtkwq
-- STRICTLY ADDITIVE & IDEMPOTENT (ZERO DROP TABLE, ZERO TRUNCATE, ZERO DELETE).
-- Safe to re-run multiple times in the Supabase SQL Editor.
--
-- What this migration guarantees:
--   1. Adds `workspace` ('partner_crm' | 'acquisition') + safe backfill on
--      public.lead_proformas (preserving all Partner CRM proformas untouched).
--   2. Ensures `lead_id` (UUID REFERENCES public.leads(id)) exists and is
--      nullable so Partner CRM proformas keep lead_id IS NULL and Acquisition
--      proformas keep customer_id IS NULL.
--   3. Widens `lead_proformas_status_check` safely to include 'Accepted'.
--   4. Replaces permissive RLS policies on public.lead_proformas with strict
--      workspace-isolated SELECT / INSERT / UPDATE policies and Super-Admin-only
--      DELETE policy (with explicit ::text casts on ur.role & ur.enterprise_role).
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. ADDITIVE WORKSPACE & LEAD BINDING COLUMNS ON public.lead_proformas
-- ----------------------------------------------------------------------------
ALTER TABLE IF EXISTS public.lead_proformas
    ADD COLUMN IF NOT EXISTS workspace TEXT NOT NULL DEFAULT 'partner_crm';

ALTER TABLE IF EXISTS public.lead_proformas
    ADD COLUMN IF NOT EXISTS lead_id UUID REFERENCES public.leads(id) ON DELETE CASCADE;

ALTER TABLE IF EXISTS public.lead_proformas
    ADD COLUMN IF NOT EXISTS customer_id UUID REFERENCES public.customers(id) ON DELETE SET NULL;

ALTER TABLE IF EXISTS public.lead_proformas
    ADD COLUMN IF NOT EXISTS entity_context TEXT NOT NULL DEFAULT 'CLIENT';

DO $$
BEGIN
    IF to_regclass('public.lead_proformas') IS NOT NULL THEN
        ALTER TABLE public.lead_proformas
            ALTER COLUMN lead_id DROP NOT NULL;
    END IF;
EXCEPTION
    WHEN OTHERS THEN NULL;
END $$;

-- Idempotent CHECK constraint for workspace IN ('partner_crm', 'acquisition')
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
           AND pg_get_constraintdef(c.oid) ~* '\mworkspace\M'
    LOOP
        EXECUTE format('ALTER TABLE public.lead_proformas DROP CONSTRAINT IF EXISTS %I', v_conname);
    END LOOP;

    ALTER TABLE public.lead_proformas
        ADD CONSTRAINT lead_proformas_workspace_check
        CHECK (workspace IN ('partner_crm', 'acquisition'));
END $$;

-- Safely widen status CHECK constraint additively to include 'Accepted'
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
                'Accepted',
                'Approved',
                'Shared',
                'Converted',
                'Expired',
                'Cancelled'
            )
        );
END $$;

-- ----------------------------------------------------------------------------
-- 2. SAFE NON-DESTRUCTIVE BACKFILL & WORKSPACE INDEXES
--    Only reclassifies rows bound to a lead (with customer_id IS NULL),
--    explicitly marked entity_context = 'LEAD' (without customer_id), or LPI-#.
--    All Partner CRM proformas stay untouched as 'partner_crm'.
-- ----------------------------------------------------------------------------
UPDATE public.lead_proformas
   SET workspace = 'acquisition'
 WHERE workspace IS DISTINCT FROM 'acquisition'
   AND customer_id IS NULL
   AND (
       lead_id IS NOT NULL
       OR UPPER(COALESCE(entity_context, '')) = 'LEAD'
       OR UPPER(COALESCE(proforma_number, '')) LIKE 'LPI-%'
   );

CREATE INDEX IF NOT EXISTS idx_lead_proformas_workspace_date
    ON public.lead_proformas (workspace, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_lead_proformas_workspace_active_date
    ON public.lead_proformas (workspace, is_demo, created_at DESC)
    WHERE deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_lead_proformas_lead_id
    ON public.lead_proformas (lead_id)
    WHERE lead_id IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 3. WORKSPACE-ISOLATED HELPER FUNCTIONS (SAFE ::text ENUM CASTS)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.current_proforma_workspace_access()
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT CASE
        WHEN LOWER(COALESCE(auth.jwt() ->> 'email', '')) = 'mirmehrajahmad31@gmail.com'
          OR public.is_super_admin_user()
            THEN 'both'
        ELSE COALESCE(
            (
                SELECT CASE
                    WHEN LOWER(COALESCE(NULLIF(TRIM(to_jsonb(ur) ->> 'workspace_access'), ''), '')) IN ('partner_crm', 'leads_acquisition', 'both')
                        THEN LOWER(TRIM(to_jsonb(ur) ->> 'workspace_access'))
                    WHEN LOWER(COALESCE(NULLIF(TRIM(to_jsonb(ur) ->> 'portal_access'), ''), '')) = 'acquisition_portal'
                        THEN 'leads_acquisition'
                    WHEN LOWER(COALESCE(NULLIF(TRIM(to_jsonb(ur) ->> 'portal_access'), ''), '')) IN ('partner_crm', 'both')
                        THEN LOWER(TRIM(to_jsonb(ur) ->> 'portal_access'))
                    WHEN LOWER(COALESCE(ur.role::text, '')) = 'admin'
                      OR LOWER(COALESCE(ur.enterprise_role::text, '')) = 'super_admin'
                        THEN 'both'
                    ELSE 'partner_crm'
                END
                FROM public.user_roles ur
                WHERE ur.user_id = auth.uid()
                  AND COALESCE((to_jsonb(ur) ->> 'is_active')::BOOLEAN, TRUE) = TRUE
                  AND COALESCE((to_jsonb(ur) ->> 'is_approved')::BOOLEAN, TRUE) = TRUE
                  AND LOWER(COALESCE(NULLIF(TRIM(to_jsonb(ur) ->> 'status'), ''), 'approved')) = 'approved'
                LIMIT 1
            ),
            'none'
        )
    END;
$$;

CREATE OR REPLACE FUNCTION public.can_access_proforma_workspace(p_workspace TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT
        public.is_active_crm_user()
        AND (
            public.is_super_admin_user()
            OR (
                p_workspace = 'partner_crm'
                AND public.current_proforma_workspace_access() IN ('partner_crm', 'both')
            )
            OR (
                p_workspace = 'acquisition'
                AND public.current_proforma_workspace_access() IN ('leads_acquisition', 'both')
            )
        );
$$;

CREATE OR REPLACE FUNCTION public.matches_current_user_label(p_label TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT
        NULLIF(TRIM(COALESCE(p_label, '')), '') IS NOT NULL
        AND (
            LOWER(TRIM(p_label)) = LOWER(TRIM(COALESCE(public.current_exec_name(), '')))
            OR LOWER(TRIM(p_label)) = LOWER(TRIM(COALESCE(SPLIT_PART(auth.jwt() ->> 'email', '@', 1), '')))
            OR LOWER(TRIM(p_label)) = LOWER(TRIM(COALESCE(auth.jwt() ->> 'email', '')))
            OR EXISTS (
                SELECT 1
                FROM public.user_roles ur
                WHERE ur.user_id = auth.uid()
                  AND (
                      LOWER(TRIM(p_label)) = LOWER(TRIM(COALESCE(to_jsonb(ur) ->> 'display_name', '')))
                      OR LOWER(TRIM(p_label)) = LOWER(TRIM(COALESCE(to_jsonb(ur) ->> 'name', '')))
                      OR LOWER(TRIM(p_label)) = LOWER(TRIM(COALESCE(ur.email, '')))
                      OR LOWER(TRIM(p_label)) = LOWER(TRIM(SPLIT_PART(COALESCE(ur.email, ''), '@', 1)))
                  )
            )
        );
$$;

CREATE OR REPLACE FUNCTION public.can_access_proforma_row(
    p_workspace TEXT,
    p_lead_id UUID,
    p_customer_id UUID,
    p_created_by TEXT,
    p_is_demo BOOLEAN
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT
        public.can_access_proforma_workspace(p_workspace)
        AND (
            public.is_super_admin_user()
            OR COALESCE(p_is_demo, FALSE) = TRUE
            OR (
                p_workspace = 'partner_crm'
                AND (
                    EXISTS (
                        SELECT 1
                        FROM public.user_roles ur
                        WHERE ur.user_id = auth.uid()
                          AND COALESCE((to_jsonb(ur) ->> 'is_active')::BOOLEAN, TRUE) = TRUE
                          AND COALESCE((to_jsonb(ur) ->> 'is_approved')::BOOLEAN, TRUE) = TRUE
                          AND LOWER(COALESCE(NULLIF(TRIM(to_jsonb(ur) ->> 'status'), ''), 'approved')) = 'approved'
                          AND (
                              LOWER(COALESCE(ur.role::text, '')) IN ('admin', 'manager')
                              OR LOWER(COALESCE(ur.enterprise_role::text, '')) IN (
                                  'super_admin',
                                  'sales_manager',
                                  'accounts_billing',
                                  'accounts_compliance'
                              )
                          )
                    )
                    OR public.matches_current_user_label(p_created_by)
                    OR (
                        p_customer_id IS NOT NULL
                        AND EXISTS (
                            SELECT 1
                            FROM public.customers c
                            WHERE c.id = p_customer_id
                              AND (
                                  (to_jsonb(c) ->> 'owner_user_id') = auth.uid()::text
                                  OR EXISTS (
                                      SELECT 1
                                      FROM unnest(COALESCE(c.tags, ARRAY[]::TEXT[])) AS t
                                      WHERE LOWER(t) LIKE 'owner:%'
                                        AND public.matches_current_user_label(SUBSTRING(t FROM 7))
                                  )
                              )
                        )
                    )
                )
            )
            OR (
                p_workspace = 'acquisition'
                AND (
                    public.can_view_all_leads()
                    OR (
                        p_lead_id IS NOT NULL
                        AND EXISTS (
                            SELECT 1
                            FROM public.leads l
                            WHERE l.id = p_lead_id
                              AND (
                                  COALESCE(NULLIF(TRIM(l.assigned_to), ''), 'Unassigned') = 'Unassigned'
                                  OR public.matches_current_user_label(l.assigned_to)
                              )
                        )
                    )
                    OR (
                        p_lead_id IS NULL
                        AND public.matches_current_user_label(p_created_by)
                    )
                )
            )
        );
$$;

REVOKE ALL ON FUNCTION public.current_proforma_workspace_access() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.can_access_proforma_workspace(TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.matches_current_user_label(TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.can_access_proforma_row(TEXT, UUID, UUID, TEXT, BOOLEAN) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.current_proforma_workspace_access() TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_access_proforma_workspace(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.matches_current_user_label(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_access_proforma_row(TEXT, UUID, UUID, TEXT, BOOLEAN) TO authenticated;

-- ----------------------------------------------------------------------------
-- 4. REPLACE BROAD RLS POLICIES ON public.lead_proformas WITH WORKSPACE RLS
-- ----------------------------------------------------------------------------
DO $$
DECLARE
    pol RECORD;
BEGIN
    IF to_regclass('public.lead_proformas') IS NULL THEN
        RETURN;
    END IF;

    ALTER TABLE public.lead_proformas ENABLE ROW LEVEL SECURITY;

    FOR pol IN
        SELECT policyname
          FROM pg_policies
         WHERE schemaname = 'public'
           AND tablename = 'lead_proformas'
    LOOP
        EXECUTE format('DROP POLICY IF EXISTS %I ON public.lead_proformas', pol.policyname);
    END LOOP;
END $$;

CREATE POLICY "lead_proformas_select_phase11c"
    ON public.lead_proformas
    FOR SELECT
    TO authenticated
    USING (
        public.can_access_proforma_row(workspace, lead_id, customer_id, created_by, is_demo)
    );

CREATE POLICY "lead_proformas_insert_phase11c"
    ON public.lead_proformas
    FOR INSERT
    TO authenticated
    WITH CHECK (
        workspace IN ('partner_crm', 'acquisition')
        AND (workspace <> 'acquisition' OR customer_id IS NULL)
        AND (workspace <> 'partner_crm' OR lead_id IS NULL)
        AND public.can_access_proforma_row(workspace, lead_id, customer_id, created_by, is_demo)
    );

CREATE POLICY "lead_proformas_update_phase11c"
    ON public.lead_proformas
    FOR UPDATE
    TO authenticated
    USING (
        public.can_access_proforma_row(workspace, lead_id, customer_id, created_by, is_demo)
    )
    WITH CHECK (
        workspace IN ('partner_crm', 'acquisition')
        AND (workspace <> 'acquisition' OR customer_id IS NULL)
        AND (workspace <> 'partner_crm' OR lead_id IS NULL)
        AND public.can_access_proforma_row(workspace, lead_id, customer_id, created_by, is_demo)
    );

CREATE POLICY "lead_proformas_delete_super_admin"
    ON public.lead_proformas
    FOR DELETE
    TO authenticated
    USING (
        public.is_super_admin_user()
    );

COMMIT;
