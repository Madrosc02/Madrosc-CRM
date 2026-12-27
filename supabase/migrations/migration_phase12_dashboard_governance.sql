-- ============================================================================
-- Phase 12: Commercial Overview Governance Persistence (Strictly Additive)
-- Project: uxstrrdgyqdrcrpqtkwq (Madrosc CRM)
-- Purpose:
--   1. Move executive quotas & roles from browser localStorage to Supabase
--   2. Sync resolved Action Queue alerts across devices & admins
--   3. Store configurable 90-day dynamic partner tier thresholds
-- Guardrails: Schema-only, idempotent, zero DROP/TRUNCATE/DELETE/demo INSERT.
-- ============================================================================

BEGIN;

-- 1. Executive Monthly Quotas & Role Labels
CREATE TABLE IF NOT EXISTS public.dashboard_executive_settings (
    owner_name TEXT PRIMARY KEY,
    monthly_quota NUMERIC(14,2),
    role_label TEXT,
    updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_dashboard_exec_settings_updated
    ON public.dashboard_executive_settings (updated_at DESC);

ALTER TABLE public.dashboard_executive_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "dashboard_exec_settings_select" ON public.dashboard_executive_settings;
CREATE POLICY "dashboard_exec_settings_select"
    ON public.dashboard_executive_settings
    FOR SELECT
    TO authenticated
    USING (
        EXISTS (
            SELECT 1
            FROM public.user_roles ur
            WHERE ur.user_id = auth.uid()
              AND COALESCE((to_jsonb(ur)->>'is_active')::BOOLEAN, TRUE) = TRUE
        )
    );

DROP POLICY IF EXISTS "dashboard_exec_settings_write" ON public.dashboard_executive_settings;
CREATE POLICY "dashboard_exec_settings_write"
    ON public.dashboard_executive_settings
    FOR ALL
    TO authenticated
    USING (
        EXISTS (
            SELECT 1
            FROM public.user_roles ur
            WHERE ur.user_id = auth.uid()
              AND COALESCE((to_jsonb(ur)->>'is_active')::BOOLEAN, TRUE) = TRUE
              AND (
                  LOWER(COALESCE(ur.role::text, '')) IN ('admin', 'manager')
                  OR LOWER(COALESCE(ur.enterprise_role::text, '')) IN ('super_admin', 'sales_manager')
              )
        )
        OR LOWER(COALESCE(auth.jwt()->>'email', '')) = 'mirmehrajahmad31@gmail.com'
    )
    WITH CHECK (
        EXISTS (
            SELECT 1
            FROM public.user_roles ur
            WHERE ur.user_id = auth.uid()
              AND COALESCE((to_jsonb(ur)->>'is_active')::BOOLEAN, TRUE) = TRUE
              AND (
                  LOWER(COALESCE(ur.role::text, '')) IN ('admin', 'manager')
                  OR LOWER(COALESCE(ur.enterprise_role::text, '')) IN ('super_admin', 'sales_manager')
              )
        )
        OR LOWER(COALESCE(auth.jwt()->>'email', '')) = 'mirmehrajahmad31@gmail.com'
    );

-- 2. Cross-Device Resolved Action Queue Alerts
CREATE TABLE IF NOT EXISTS public.dashboard_resolved_alerts (
    partner_id TEXT PRIMARY KEY,
    alert_signature TEXT NOT NULL,
    resolved_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    resolved_by_email TEXT,
    resolved_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_dashboard_resolved_alerts_at
    ON public.dashboard_resolved_alerts (resolved_at DESC);

ALTER TABLE public.dashboard_resolved_alerts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "dashboard_resolved_alerts_select" ON public.dashboard_resolved_alerts;
CREATE POLICY "dashboard_resolved_alerts_select"
    ON public.dashboard_resolved_alerts
    FOR SELECT
    TO authenticated
    USING (
        EXISTS (
            SELECT 1
            FROM public.user_roles ur
            WHERE ur.user_id = auth.uid()
              AND COALESCE((to_jsonb(ur)->>'is_active')::BOOLEAN, TRUE) = TRUE
        )
    );

DROP POLICY IF EXISTS "dashboard_resolved_alerts_write" ON public.dashboard_resolved_alerts;
CREATE POLICY "dashboard_resolved_alerts_write"
    ON public.dashboard_resolved_alerts
    FOR ALL
    TO authenticated
    USING (
        EXISTS (
            SELECT 1
            FROM public.user_roles ur
            WHERE ur.user_id = auth.uid()
              AND COALESCE((to_jsonb(ur)->>'is_active')::BOOLEAN, TRUE) = TRUE
        )
    )
    WITH CHECK (
        EXISTS (
            SELECT 1
            FROM public.user_roles ur
            WHERE ur.user_id = auth.uid()
              AND COALESCE((to_jsonb(ur)->>'is_active')::BOOLEAN, TRUE) = TRUE
        )
    );

-- 3. Configurable Dynamic 90-Day Tier Governance Thresholds
CREATE TABLE IF NOT EXISTS public.dashboard_tier_config (
    id TEXT PRIMARY KEY DEFAULT 'default',
    platinum_90d NUMERIC(14,2) NOT NULL DEFAULT 300000,
    gold_90d NUMERIC(14,2) NOT NULL DEFAULT 150000,
    silver_90d NUMERIC(14,2) NOT NULL DEFAULT 50000,
    updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.dashboard_tier_config ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "dashboard_tier_config_select" ON public.dashboard_tier_config;
CREATE POLICY "dashboard_tier_config_select"
    ON public.dashboard_tier_config
    FOR SELECT
    TO authenticated
    USING (
        EXISTS (
            SELECT 1
            FROM public.user_roles ur
            WHERE ur.user_id = auth.uid()
              AND COALESCE((to_jsonb(ur)->>'is_active')::BOOLEAN, TRUE) = TRUE
        )
    );

DROP POLICY IF EXISTS "dashboard_tier_config_write" ON public.dashboard_tier_config;
CREATE POLICY "dashboard_tier_config_write"
    ON public.dashboard_tier_config
    FOR ALL
    TO authenticated
    USING (
        EXISTS (
            SELECT 1
            FROM public.user_roles ur
            WHERE ur.user_id = auth.uid()
              AND COALESCE((to_jsonb(ur)->>'is_active')::BOOLEAN, TRUE) = TRUE
              AND (
                  LOWER(COALESCE(ur.role::text, '')) = 'admin'
                  OR LOWER(COALESCE(ur.enterprise_role::text, '')) = 'super_admin'
              )
        )
        OR LOWER(COALESCE(auth.jwt()->>'email', '')) = 'mirmehrajahmad31@gmail.com'
    )
    WITH CHECK (
        EXISTS (
            SELECT 1
            FROM public.user_roles ur
            WHERE ur.user_id = auth.uid()
              AND COALESCE((to_jsonb(ur)->>'is_active')::BOOLEAN, TRUE) = TRUE
              AND (
                  LOWER(COALESCE(ur.role::text, '')) = 'admin'
                  OR LOWER(COALESCE(ur.enterprise_role::text, '')) = 'super_admin'
              )
        )
        OR LOWER(COALESCE(auth.jwt()->>'email', '')) = 'mirmehrajahmad31@gmail.com'
    );

-- 4. Editable Per-State Monthly Quotas (Territory Matrix)
CREATE TABLE IF NOT EXISTS public.dashboard_state_quotas (
    state_name TEXT PRIMARY KEY,
    monthly_quota NUMERIC(14,2),
    updated_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.dashboard_state_quotas ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "dashboard_state_quotas_select" ON public.dashboard_state_quotas;
CREATE POLICY "dashboard_state_quotas_select"
    ON public.dashboard_state_quotas
    FOR SELECT
    TO authenticated
    USING (
        EXISTS (
            SELECT 1
            FROM public.user_roles ur
            WHERE ur.user_id = auth.uid()
              AND COALESCE((to_jsonb(ur)->>'is_active')::BOOLEAN, TRUE) = TRUE
        )
    );

DROP POLICY IF EXISTS "dashboard_state_quotas_write" ON public.dashboard_state_quotas;
CREATE POLICY "dashboard_state_quotas_write"
    ON public.dashboard_state_quotas
    FOR ALL
    TO authenticated
    USING (
        EXISTS (
            SELECT 1
            FROM public.user_roles ur
            WHERE ur.user_id = auth.uid()
              AND COALESCE((to_jsonb(ur)->>'is_active')::BOOLEAN, TRUE) = TRUE
              AND (
                  LOWER(COALESCE(ur.role::text, '')) IN ('admin', 'manager')
                  OR LOWER(COALESCE(ur.enterprise_role::text, '')) IN ('super_admin', 'sales_manager')
              )
        )
        OR LOWER(COALESCE(auth.jwt()->>'email', '')) = 'mirmehrajahmad31@gmail.com'
    )
    WITH CHECK (
        EXISTS (
            SELECT 1
            FROM public.user_roles ur
            WHERE ur.user_id = auth.uid()
              AND COALESCE((to_jsonb(ur)->>'is_active')::BOOLEAN, TRUE) = TRUE
              AND (
                  LOWER(COALESCE(ur.role::text, '')) IN ('admin', 'manager')
                  OR LOWER(COALESCE(ur.enterprise_role::text, '')) IN ('super_admin', 'sales_manager')
              )
        )
        OR LOWER(COALESCE(auth.jwt()->>'email', '')) = 'mirmehrajahmad31@gmail.com'
    );

GRANT SELECT, INSERT, UPDATE, DELETE ON public.dashboard_executive_settings TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.dashboard_resolved_alerts TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.dashboard_tier_config TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.dashboard_state_quotas TO authenticated;

COMMIT;
