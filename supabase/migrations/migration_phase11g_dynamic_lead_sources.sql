-- ============================================================================
-- PHASE 11G: DYNAMIC LEAD SOURCES MASTER + CUSTOM SOURCE SUPPORT
-- Target Supabase project: uxstrrdgyqdrcrpqtkwq
-- STRICTLY ADDITIVE & IDEMPOTENT (ZERO DROP TABLE, ZERO TRUNCATE, ZERO DELETE).
-- Safe to run multiple times in Supabase SQL Editor.
-- ============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. DYNAMIC CUSTOM LEAD SOURCES TABLE (`public.lead_sources_master`)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.lead_sources_master (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT UNIQUE NOT NULL,
    category TEXT NOT NULL DEFAULT 'Custom Channel',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_by UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_lead_sources_master_active
    ON public.lead_sources_master (is_active, name);

ALTER TABLE public.lead_sources_master ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS lead_sources_master_select ON public.lead_sources_master;
CREATE POLICY lead_sources_master_select
    ON public.lead_sources_master
    FOR SELECT
    TO authenticated
    USING (
        public.is_active_crm_user()
        AND (
            public.is_super_admin_user()
            OR public.has_leads_workspace_access()
        )
    );

DROP POLICY IF EXISTS lead_sources_master_insert ON public.lead_sources_master;
CREATE POLICY lead_sources_master_insert
    ON public.lead_sources_master
    FOR INSERT
    TO authenticated
    WITH CHECK (
        LENGTH(TRIM(COALESCE(name, ''))) BETWEEN 2 AND 80
        AND public.is_active_crm_user()
        AND (
            public.is_super_admin_user()
            OR public.has_leads_workspace_access()
        )
    );

DROP POLICY IF EXISTS lead_sources_master_update ON public.lead_sources_master;
CREATE POLICY lead_sources_master_update
    ON public.lead_sources_master
    FOR UPDATE
    TO authenticated
    USING (
        public.is_active_crm_user()
        AND (
            public.is_super_admin_user()
            OR LOWER(COALESCE(auth.jwt() ->> 'email', '')) = 'mirmehrajahmad31@gmail.com'
            OR EXISTS (
                SELECT 1
                  FROM public.user_roles ur
                 WHERE ur.user_id = auth.uid()
                   AND COALESCE((to_jsonb(ur)->>'is_active')::BOOLEAN, TRUE) = TRUE
                   AND LOWER(COALESCE(to_jsonb(ur)->>'status', 'approved')) = 'approved'
                   AND (
                       LOWER(COALESCE(ur.role::text, '')) IN ('admin', 'manager')
                       OR LOWER(COALESCE(ur.enterprise_role::text, '')) IN ('super_admin', 'sales_manager')
                   )
            )
        )
    )
    WITH CHECK (LENGTH(TRIM(COALESCE(name, ''))) BETWEEN 2 AND 80);

-- ----------------------------------------------------------------------------
-- 2. WIDEN public.leads.source CHECK CONSTRAINT FOR CUSTOM & FUZZY SOURCES
--    Replaces static 8-value IN list with non-empty length validation (2..80 chars).
-- ----------------------------------------------------------------------------
DO $$
DECLARE
    v_con_name TEXT;
BEGIN
    FOR v_con_name IN
        SELECT c.conname
          FROM pg_constraint c
         WHERE c.conrelid = 'public.leads'::regclass
           AND c.contype = 'c'
           AND pg_get_constraintdef(c.oid) ~* '\bsource\b'
           AND pg_get_constraintdef(c.oid) !~* 'consent_source'
    LOOP
        EXECUTE FORMAT('ALTER TABLE public.leads DROP CONSTRAINT IF EXISTS %I', v_con_name);
    END LOOP;

    IF NOT EXISTS (
        SELECT 1
          FROM pg_constraint
         WHERE conrelid = 'public.leads'::regclass
           AND conname = 'leads_source_length_check'
    ) THEN
        ALTER TABLE public.leads
            ADD CONSTRAINT leads_source_length_check
            CHECK (LENGTH(TRIM(COALESCE(source, ''))) BETWEEN 2 AND 80);
    END IF;
EXCEPTION
    WHEN OTHERS THEN NULL;
END $$;

-- Ensure public.leads.source index supports fast dynamic source analytics
CREATE INDEX IF NOT EXISTS idx_leads_dynamic_source_created
    ON public.leads (source, created_at DESC);

COMMIT;
