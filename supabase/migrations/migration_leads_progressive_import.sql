-- ============================================================================
-- SURGICAL UPGRADE: FRICTIONLESS LEAD IMPORTER + PROGRESSIVE PROFILING
-- Target Supabase project: uxstrrdgyqdrcrpqtkwq
-- STRICTLY ADDITIVE, IDEMPOTENT & SCHEMA-ONLY.
-- ZERO INSERT / UPDATE / DELETE statements on live production leads.
-- Preserves all existing RLS policies and Leads Zero-Download DLP rules.
-- ============================================================================

BEGIN;

-- 1. Relax NOT NULL constraints on state and district so unconfirmed leads
--    store NULL cleanly without polluting official State/District lists.
ALTER TABLE public.leads
    ALTER COLUMN state DROP NOT NULL;

ALTER TABLE public.leads
    ALTER COLUMN district DROP NOT NULL;

-- 2. Add progressive profiling columns
--    Existing live rows remain location_confirmed = true / firm_name_confirmed = true.
ALTER TABLE public.leads
    ADD COLUMN IF NOT EXISTS location_confirmed BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE public.leads
    ADD COLUMN IF NOT EXISTS raw_location_hint TEXT;

ALTER TABLE public.leads
    ADD COLUMN IF NOT EXISTS firm_name_confirmed BOOLEAN NOT NULL DEFAULT true;

-- 3. Helpful index for instant "Needs Details / Location Pending" filtering
CREATE INDEX IF NOT EXISTS idx_leads_pending_confirmation
    ON public.leads (location_confirmed, firm_name_confirmed)
    WHERE location_confirmed = false OR firm_name_confirmed = false;

COMMIT;
