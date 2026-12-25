-- ============================================================================
-- MADROSC CRM — PHASE 10: MNC-GRADE EXECUTIVE ACTIVITY COMMAND CENTER
-- Target Supabase project: uxstrrdgyqdrcrpqtkwq
-- STRICTLY ADDITIVE, IDEMPOTENT & SCHEMA-ONLY.
-- ZERO DROP / TRUNCATE / DELETE / fake demo INSERT statements.
-- Safe to run multiple times on live production data.
-- ============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. IMMUTABLE AUDIT LEDGER: `public.crm_activity_events`
--    (NO UPDATE or DELETE RLS policies — logs are permanently tamper-proof.)
--    Trade-Secret Firewall: Sales workspaces only ('partner_crm', 'leads_acquisition', 'tasks').
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.crm_activity_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    user_email TEXT,
    user_name TEXT,
    workspace TEXT NOT NULL CHECK (workspace IN ('partner_crm', 'leads_acquisition', 'tasks')),
    action_type TEXT NOT NULL,
    entity_type TEXT,
    entity_id TEXT,
    entity_name TEXT,
    district_state TEXT,
    outcome TEXT,
    summary_text TEXT,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_crm_activity_events_date_user_ws
    ON public.crm_activity_events (created_at DESC, user_id, workspace);

CREATE INDEX IF NOT EXISTS idx_crm_activity_events_action_type
    ON public.crm_activity_events (action_type, created_at DESC);

-- ----------------------------------------------------------------------------
-- 2. ADMIN-EDITABLE BENCHMARKS: `public.crm_activity_settings`
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.crm_activity_settings (
    id TEXT PRIMARY KEY DEFAULT 'default',
    work_start_ist TEXT NOT NULL DEFAULT '09:30',
    work_end_ist TEXT NOT NULL DEFAULT '18:00',
    daily_call_target INTEGER NOT NULL DEFAULT 50,
    partner_call_target INTEGER NOT NULL DEFAULT 50,
    growth_call_target INTEGER NOT NULL DEFAULT 50,
    idle_gap_minutes INTEGER NOT NULL DEFAULT 30,
    late_start_grace_minutes INTEGER NOT NULL DEFAULT 15,
    lunch_start_ist TEXT NOT NULL DEFAULT '13:00',
    lunch_end_ist TEXT NOT NULL DEFAULT '14:00',
    lunch_grace_minutes INTEGER NOT NULL DEFAULT 45,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO public.crm_activity_settings (id)
VALUES ('default')
ON CONFLICT (id) DO NOTHING;

-- ----------------------------------------------------------------------------
-- 3. STRICT TAMPER-PROOF RLS POLICIES
-- ----------------------------------------------------------------------------

ALTER TABLE public.crm_activity_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_activity_settings ENABLE ROW LEVEL SECURITY;

-- Helper: true for Super Admin owner email OR admin/manager roles in public.user_roles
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
                  LOWER(COALESCE(ur.role::text, '')) IN ('admin', 'manager')
                  OR LOWER(COALESCE(ur.enterprise_role::text, '')) IN ('super_admin', 'sales_manager')
              )
        )
    );
$$;

-- crm_activity_events: INSERT own only, SELECT own OR all if Admin/Manager. NO UPDATE / NO DELETE!
DROP POLICY IF EXISTS "crm_activity_events_insert_own" ON public.crm_activity_events;
CREATE POLICY "crm_activity_events_insert_own"
    ON public.crm_activity_events FOR INSERT
    TO authenticated
    WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "crm_activity_events_select_rbac" ON public.crm_activity_events;
CREATE POLICY "crm_activity_events_select_rbac"
    ON public.crm_activity_events FOR SELECT
    TO authenticated
    USING (
        user_id = auth.uid()
        OR public.is_activity_monitor_admin()
    );

-- Explicitly revoke UPDATE & DELETE from authenticated role for belt-and-suspenders immutability
REVOKE UPDATE, DELETE ON public.crm_activity_events FROM authenticated;
GRANT SELECT, INSERT ON public.crm_activity_events TO authenticated;

-- crm_activity_settings: SELECT all authenticated, INSERT/UPDATE only Admin/Manager
DROP POLICY IF EXISTS "crm_activity_settings_select_auth" ON public.crm_activity_settings;
CREATE POLICY "crm_activity_settings_select_auth"
    ON public.crm_activity_settings FOR SELECT
    TO authenticated
    USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "crm_activity_settings_insert_admin" ON public.crm_activity_settings;
CREATE POLICY "crm_activity_settings_insert_admin"
    ON public.crm_activity_settings FOR INSERT
    TO authenticated
    WITH CHECK (public.is_activity_monitor_admin());

DROP POLICY IF EXISTS "crm_activity_settings_update_admin" ON public.crm_activity_settings;
CREATE POLICY "crm_activity_settings_update_admin"
    ON public.crm_activity_settings FOR UPDATE
    TO authenticated
    USING (public.is_activity_monitor_admin())
    WITH CHECK (public.is_activity_monitor_admin());

GRANT SELECT, INSERT, UPDATE ON public.crm_activity_settings TO authenticated;

-- ----------------------------------------------------------------------------
-- 4. SAFELY ENABLE SUPABASE REALTIME
-- ----------------------------------------------------------------------------

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = 'crm_activity_events'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.crm_activity_events;
    END IF;
END $$;

COMMIT;
