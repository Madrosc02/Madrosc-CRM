-- ============================================================================
-- MADROSC CRM — PHASE 10B: ACTIVITY INTELLIGENCE UPGRADES
-- (Per-Executive Custom Targets, Leave/Field Visit Toggle & Coaching Log)
-- Target Supabase project: uxstrrdgyqdrcrpqtkwq
-- STRICTLY ADDITIVE, IDEMPOTENT & SCHEMA-ONLY.
-- ZERO DROP / TRUNCATE / DELETE / fake demo INSERT statements.
-- ============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. Per-Executive Custom Daily Targets & Leave / Field Visit Status
CREATE TABLE IF NOT EXISTS public.crm_activity_exec_overrides (
    id TEXT PRIMARY KEY, -- `${user_key}__${date_ist || 'default'}`
    user_key TEXT NOT NULL,
    user_name TEXT NOT NULL,
    date_ist TEXT, -- NULL means standing default target; 'YYYY-MM-DD' means date-specific status/target
    custom_call_target INTEGER,
    day_status TEXT NOT NULL DEFAULT 'active' CHECK (day_status IN ('active', 'leave', 'field_visit')),
    note TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_crm_activity_exec_overrides_lookup
    ON public.crm_activity_exec_overrides (user_key, date_ist);

-- 2. Manager Coaching Replay Log (Keeps crm_activity_events permanently immutable!)
CREATE TABLE IF NOT EXISTS public.crm_activity_coaching_log (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_id TEXT NOT NULL,
    executive_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    executive_name TEXT NOT NULL,
    coached_by_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    coached_by_name TEXT NOT NULL,
    note TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_crm_activity_coaching_event
    ON public.crm_activity_coaching_log (event_id, created_at DESC);

-- 3. Strict Admin/Manager RLS (Reuses public.is_activity_monitor_admin() from Phase 10)
ALTER TABLE public.crm_activity_exec_overrides ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_activity_coaching_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "crm_activity_exec_overrides_select_admin" ON public.crm_activity_exec_overrides;
CREATE POLICY "crm_activity_exec_overrides_select_admin"
    ON public.crm_activity_exec_overrides FOR SELECT
    TO authenticated
    USING (public.is_activity_monitor_admin() OR user_key = auth.uid()::text);

DROP POLICY IF EXISTS "crm_activity_exec_overrides_upsert_admin" ON public.crm_activity_exec_overrides;
CREATE POLICY "crm_activity_exec_overrides_upsert_admin"
    ON public.crm_activity_exec_overrides FOR INSERT
    TO authenticated
    WITH CHECK (public.is_activity_monitor_admin());

DROP POLICY IF EXISTS "crm_activity_exec_overrides_update_admin" ON public.crm_activity_exec_overrides;
CREATE POLICY "crm_activity_exec_overrides_update_admin"
    ON public.crm_activity_exec_overrides FOR UPDATE
    TO authenticated
    USING (public.is_activity_monitor_admin())
    WITH CHECK (public.is_activity_monitor_admin());

DROP POLICY IF EXISTS "crm_activity_coaching_log_select_admin" ON public.crm_activity_coaching_log;
CREATE POLICY "crm_activity_coaching_log_select_admin"
    ON public.crm_activity_coaching_log FOR SELECT
    TO authenticated
    USING (public.is_activity_monitor_admin());

DROP POLICY IF EXISTS "crm_activity_coaching_log_insert_admin" ON public.crm_activity_coaching_log;
CREATE POLICY "crm_activity_coaching_log_insert_admin"
    ON public.crm_activity_coaching_log FOR INSERT
    TO authenticated
    WITH CHECK (public.is_activity_monitor_admin());

GRANT SELECT, INSERT, UPDATE ON public.crm_activity_exec_overrides TO authenticated;
GRANT SELECT, INSERT ON public.crm_activity_coaching_log TO authenticated;

COMMIT;
