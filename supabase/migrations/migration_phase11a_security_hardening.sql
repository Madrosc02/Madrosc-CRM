-- ============================================================================
-- PHASE 11A: SECURITY FORTRESS, RLS HARDENING & PRODUCT TRADE-SECRET FIREWALL
-- Target Supabase project: uxstrrdgyqdrcrpqtkwq
-- STRICTLY ADDITIVE & IDEMPOTENT (ZERO DROP TABLE / TRUNCATE / DELETE).
-- Safe to re-run multiple times in the Supabase SQL Editor.
--
-- What this migration fixes:
--   1. Hardens is_super_admin_user(), is_madrosc_super_admin(),
--      is_activity_monitor_admin(), and can_view_all_leads() to enforce
--      BOTH is_active = true AND status = 'approved' (with explicit ::text
--      casts on ur.role and ur.enterprise_role to prevent ERROR 22P02).
--   2. Tightens can_view_all_leads() so regular reps with workspace_access='both'
--      ONLY see their own/assigned leads (no cross-rep poaching).
--   3. Removes lingering permissive OR-leak RLS policies (leads_rbac_select,
--      lead_activities_rbac_all) and ensures Phase 6A/11A scoped policies
--      exclusively govern SELECT, INSERT, UPDATE, and DELETE on leads &
--      lead_activities (including strict active-user check).
--   4. Adds public.fetch_crm_products_safe() RPC as a database-level
--      trade-secret firewall: non-owner users NEVER receive purchase_rate,
--      manufacturer, manufacturer_name, vendor_name, or sourcing metadata
--      over the wire.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. HARDEN SECURITY HELPER FUNCTIONS (ACTIVE + APPROVED + SAFE ::text CASTS)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_super_admin_user()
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
                      COALESCE((to_jsonb(ur) ->> 'is_active')::BOOLEAN, TRUE) = TRUE
                      AND LOWER(COALESCE(NULLIF(TRIM(to_jsonb(ur) ->> 'status'), ''), 'approved')) = 'approved'
                      AND (
                          LOWER(COALESCE(ur.role::text, '')) = 'admin'
                          OR LOWER(COALESCE(ur.enterprise_role::text, '')) = 'super_admin'
                      )
                  )
              )
        )
    );
$$;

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
                      COALESCE((to_jsonb(ur) ->> 'is_active')::BOOLEAN, TRUE) = TRUE
                      AND LOWER(COALESCE(NULLIF(TRIM(to_jsonb(ur) ->> 'status'), ''), 'approved')) = 'approved'
                      AND LOWER(COALESCE(ur.enterprise_role::text, '')) = 'super_admin'
                  )
              )
        )
    );
$$;

CREATE OR REPLACE FUNCTION public.is_activity_monitor_admin()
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
                      COALESCE((to_jsonb(ur) ->> 'is_active')::BOOLEAN, TRUE) = TRUE
                      AND LOWER(COALESCE(NULLIF(TRIM(to_jsonb(ur) ->> 'status'), ''), 'approved')) = 'approved'
                      AND (
                          LOWER(COALESCE(ur.role::text, '')) IN ('admin', 'manager')
                          OR LOWER(COALESCE(ur.enterprise_role::text, '')) IN ('super_admin', 'sales_manager')
                      )
                  )
              )
        )
    );
$$;

CREATE OR REPLACE FUNCTION public.can_view_all_leads()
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
                      COALESCE((to_jsonb(ur) ->> 'is_active')::BOOLEAN, TRUE) = TRUE
                      AND LOWER(COALESCE(NULLIF(TRIM(to_jsonb(ur) ->> 'status'), ''), 'approved')) = 'approved'
                      AND (
                          LOWER(COALESCE(ur.role::text, '')) IN ('admin', 'manager')
                          OR LOWER(COALESCE(ur.enterprise_role::text, '')) IN ('super_admin', 'sales_manager')
                      )
                  )
              )
        )
    );
$$;

CREATE OR REPLACE FUNCTION public.is_active_crm_user()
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
                      COALESCE((to_jsonb(ur) ->> 'is_active')::BOOLEAN, TRUE) = TRUE
                      AND LOWER(COALESCE(NULLIF(TRIM(to_jsonb(ur) ->> 'status'), ''), 'approved')) = 'approved'
                  )
              )
        )
    );
$$;

REVOKE ALL ON FUNCTION public.is_super_admin_user() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_madrosc_super_admin() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_activity_monitor_admin() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.can_view_all_leads() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_active_crm_user() FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.is_super_admin_user() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_madrosc_super_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_activity_monitor_admin() TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_view_all_leads() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_active_crm_user() TO authenticated;

-- ----------------------------------------------------------------------------
-- 2. ELIMINATE PERMISSIVE RLS OR-LEAKS ON public.leads & public.lead_activities
-- ----------------------------------------------------------------------------

-- Drop older overly-permissive Phase 2 SELECT / FOR ALL policies that bypass Phase 6A
DROP POLICY IF EXISTS "leads_rbac_select" ON public.leads;
DROP POLICY IF EXISTS "leads_rbac_insert" ON public.leads;
DROP POLICY IF EXISTS "leads_rbac_update" ON public.leads;
DROP POLICY IF EXISTS "leads_rbac_delete" ON public.leads;
DROP POLICY IF EXISTS "lead_activities_rbac_all" ON public.lead_activities;

-- Recreate strict scoped SELECT policy on public.leads
DROP POLICY IF EXISTS leads_select_scoped_phase6a ON public.leads;
CREATE POLICY leads_select_scoped_phase6a
    ON public.leads
    FOR SELECT
    TO authenticated
    USING (
        public.is_active_crm_user()
        AND (
            public.is_super_admin_user()
            OR (
                public.has_leads_workspace_access()
                AND (
                    public.can_view_all_leads()
                    OR COALESCE(NULLIF(TRIM(assigned_to), ''), 'Unassigned') = 'Unassigned'
                    OR LOWER(TRIM(assigned_to)) = LOWER(TRIM(public.current_exec_name()))
                    OR EXISTS (
                        SELECT 1
                        FROM public.user_roles ur
                        WHERE ur.user_id = auth.uid()
                          AND (
                              LOWER(TRIM(leads.assigned_to)) = LOWER(TRIM(COALESCE(to_jsonb(ur) ->> 'display_name', '')))
                              OR LOWER(TRIM(leads.assigned_to)) = LOWER(TRIM(COALESCE(to_jsonb(ur) ->> 'name', '')))
                              OR LOWER(TRIM(leads.assigned_to)) = LOWER(TRIM(COALESCE(ur.email, '')))
                          )
                    )
                )
            )
        )
    );

-- Recreate strict INSERT / UPDATE / DELETE policies on public.leads (no unguarded is_demo OR-leak)
DROP POLICY IF EXISTS leads_insert_scoped_phase11a ON public.leads;
CREATE POLICY leads_insert_scoped_phase11a
    ON public.leads
    FOR INSERT
    TO authenticated
    WITH CHECK (
        public.is_active_crm_user()
        AND (
            public.is_super_admin_user()
            OR (
                public.has_leads_workspace_access()
                AND (
                    public.can_view_all_leads()
                    OR COALESCE(NULLIF(TRIM(assigned_to), ''), 'Unassigned') = 'Unassigned'
                    OR LOWER(TRIM(assigned_to)) = LOWER(TRIM(public.current_exec_name()))
                )
            )
        )
    );

DROP POLICY IF EXISTS leads_update_scoped_phase11a ON public.leads;
CREATE POLICY leads_update_scoped_phase11a
    ON public.leads
    FOR UPDATE
    TO authenticated
    USING (
        public.is_active_crm_user()
        AND (
            public.is_super_admin_user()
            OR (
                public.has_leads_workspace_access()
                AND (
                    public.can_view_all_leads()
                    OR COALESCE(NULLIF(TRIM(assigned_to), ''), 'Unassigned') = 'Unassigned'
                    OR LOWER(TRIM(assigned_to)) = LOWER(TRIM(public.current_exec_name()))
                )
            )
        )
    )
    WITH CHECK (
        public.is_active_crm_user()
        AND (
            public.is_super_admin_user()
            OR (
                public.has_leads_workspace_access()
                AND (
                    public.can_view_all_leads()
                    OR COALESCE(NULLIF(TRIM(assigned_to), ''), 'Unassigned') = 'Unassigned'
                    OR LOWER(TRIM(assigned_to)) = LOWER(TRIM(public.current_exec_name()))
                )
            )
        )
    );

DROP POLICY IF EXISTS leads_delete_scoped_phase11a ON public.leads;
CREATE POLICY leads_delete_scoped_phase11a
    ON public.leads
    FOR DELETE
    TO authenticated
    USING (
        public.is_active_crm_user()
        AND (
            public.is_super_admin_user()
            OR (public.has_leads_workspace_access() AND public.can_view_all_leads())
        )
    );

-- Recreate strict SELECT / INSERT / UPDATE / DELETE policies on public.lead_activities
-- (replaces old FOR ALL policy so SELECT cannot bypass Phase 6A scoping)
DROP POLICY IF EXISTS lead_activities_select_scoped_phase6a ON public.lead_activities;
CREATE POLICY lead_activities_select_scoped_phase6a
    ON public.lead_activities
    FOR SELECT
    TO authenticated
    USING (
        public.is_active_crm_user()
        AND (
            public.is_super_admin_user()
            OR (
                public.has_leads_workspace_access()
                AND (
                    public.can_view_all_leads()
                    OR EXISTS (
                        SELECT 1
                        FROM public.leads l
                        WHERE l.id = lead_activities.lead_id
                          AND (
                              COALESCE(NULLIF(TRIM(l.assigned_to), ''), 'Unassigned') = 'Unassigned'
                              OR LOWER(TRIM(l.assigned_to)) = LOWER(TRIM(public.current_exec_name()))
                          )
                    )
                )
            )
        )
    );

DROP POLICY IF EXISTS lead_activities_insert_scoped_phase11a ON public.lead_activities;
CREATE POLICY lead_activities_insert_scoped_phase11a
    ON public.lead_activities
    FOR INSERT
    TO authenticated
    WITH CHECK (
        public.is_active_crm_user()
        AND (
            public.is_super_admin_user()
            OR (
                public.has_leads_workspace_access()
                AND EXISTS (
                    SELECT 1
                    FROM public.leads l
                    WHERE l.id = lead_activities.lead_id
                      AND (
                          public.can_view_all_leads()
                          OR COALESCE(NULLIF(TRIM(l.assigned_to), ''), 'Unassigned') = 'Unassigned'
                          OR LOWER(TRIM(l.assigned_to)) = LOWER(TRIM(public.current_exec_name()))
                      )
                )
            )
        )
    );

DROP POLICY IF EXISTS lead_activities_update_scoped_phase11a ON public.lead_activities;
CREATE POLICY lead_activities_update_scoped_phase11a
    ON public.lead_activities
    FOR UPDATE
    TO authenticated
    USING (
        public.is_active_crm_user()
        AND (
            public.is_super_admin_user()
            OR (public.has_leads_workspace_access() AND public.can_view_all_leads())
        )
    )
    WITH CHECK (
        public.is_active_crm_user()
        AND (
            public.is_super_admin_user()
            OR (public.has_leads_workspace_access() AND public.can_view_all_leads())
        )
    );

DROP POLICY IF EXISTS lead_activities_delete_scoped_phase11a ON public.lead_activities;
CREATE POLICY lead_activities_delete_scoped_phase11a
    ON public.lead_activities
    FOR DELETE
    TO authenticated
    USING (
        public.is_active_crm_user()
        AND (
            public.is_super_admin_user()
            OR (public.has_leads_workspace_access() AND public.can_view_all_leads())
        )
    );

-- ----------------------------------------------------------------------------
-- 3. DATABASE-LEVEL TRADE-SECRET FIREWALL RPC FOR public.products
--    Strictly masks purchase_rate, manufacturer, manufacturer_name,
--    vendor_name, batch_moq, lead_time_days, safety_stock_days, and
--    artwork_status to NULL for anyone other than Super Admin Owner
--    (mirmehrajahmad31@gmail.com).
-- ----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.fetch_crm_products_safe();

CREATE OR REPLACE FUNCTION public.fetch_crm_products_safe()
RETURNS TABLE (
    id UUID,
    brand_name TEXT,
    composition TEXT,
    mrp NUMERIC,
    purchase_rate NUMERIC,
    packing TEXT,
    segment TEXT,
    hsn_code TEXT,
    gst_percentage NUMERIC,
    manufacturer TEXT,
    manufacturer_name TEXT,
    vendor_name TEXT,
    batch_moq NUMERIC,
    lead_time_days NUMERIC,
    safety_stock_days NUMERIC,
    artwork_status TEXT,
    indication_summary TEXT,
    search_keywords TEXT[],
    clinical_uses TEXT[],
    lifecycle_tag TEXT,
    peak_season_months TEXT[],
    status TEXT,
    created_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    WITH flags AS (
        SELECT
            public.is_active_crm_user() AS is_active,
            (LOWER(COALESCE(auth.jwt() ->> 'email', '')) = 'mirmehrajahmad31@gmail.com') AS is_owner
    )
    SELECT
        p.id,
        p.brand_name,
        p.composition,
        COALESCE((to_jsonb(p) ->> 'mrp')::NUMERIC, 0) AS mrp,
        CASE WHEN f.is_owner THEN (to_jsonb(p) ->> 'purchase_rate')::NUMERIC ELSE NULL::NUMERIC END AS purchase_rate,
        p.packing,
        p.segment,
        p.hsn_code,
        (to_jsonb(p) ->> 'gst_percentage')::NUMERIC AS gst_percentage,
        CASE WHEN f.is_owner THEN NULLIF(to_jsonb(p) ->> 'manufacturer', '') ELSE NULL::TEXT END AS manufacturer,
        CASE WHEN f.is_owner THEN NULLIF(to_jsonb(p) ->> 'manufacturer_name', '') ELSE NULL::TEXT END AS manufacturer_name,
        CASE WHEN f.is_owner THEN NULLIF(to_jsonb(p) ->> 'vendor_name', '') ELSE NULL::TEXT END AS vendor_name,
        CASE WHEN f.is_owner THEN (to_jsonb(p) ->> 'batch_moq')::NUMERIC ELSE NULL::NUMERIC END AS batch_moq,
        CASE WHEN f.is_owner THEN (to_jsonb(p) ->> 'lead_time_days')::NUMERIC ELSE NULL::NUMERIC END AS lead_time_days,
        CASE WHEN f.is_owner THEN (to_jsonb(p) ->> 'safety_stock_days')::NUMERIC ELSE NULL::NUMERIC END AS safety_stock_days,
        CASE WHEN f.is_owner THEN NULLIF(to_jsonb(p) ->> 'artwork_status', '') ELSE NULL::TEXT END AS artwork_status,
        NULLIF(to_jsonb(p) ->> 'indication_summary', '') AS indication_summary,
        CASE
            WHEN jsonb_typeof(to_jsonb(p) -> 'search_keywords') = 'array'
            THEN ARRAY(SELECT jsonb_array_elements_text(to_jsonb(p) -> 'search_keywords'))
            ELSE NULL::TEXT[]
        END AS search_keywords,
        CASE
            WHEN jsonb_typeof(to_jsonb(p) -> 'clinical_uses') = 'array'
            THEN ARRAY(SELECT jsonb_array_elements_text(to_jsonb(p) -> 'clinical_uses'))
            ELSE NULL::TEXT[]
        END AS clinical_uses,
        NULLIF(to_jsonb(p) ->> 'lifecycle_tag', '') AS lifecycle_tag,
        CASE
            WHEN jsonb_typeof(to_jsonb(p) -> 'peak_season_months') = 'array'
            THEN ARRAY(SELECT jsonb_array_elements_text(to_jsonb(p) -> 'peak_season_months'))
            ELSE NULL::TEXT[]
        END AS peak_season_months,
        p.status,
        p.created_at,
        p.updated_at
    FROM public.products p
    CROSS JOIN flags f
    WHERE f.is_active = TRUE
    ORDER BY p.brand_name ASC, p.id ASC;
$$;

REVOKE ALL ON FUNCTION public.fetch_crm_products_safe() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fetch_crm_products_safe() TO authenticated;

COMMIT;
