-- ============================================================================
-- PHASE 5C: PROFORMA FREIGHT / FORWARDING CHARGES (SCHEMA-ONLY)
-- Target Supabase project: uxstrrdgyqdrcrpqtkwq
-- STRICTLY SCHEMA-ONLY (ADDITIVE & IDEMPOTENT).
-- ZERO INSERT / UPDATE / DELETE statements on live production tables.
-- ============================================================================

BEGIN;

ALTER TABLE IF EXISTS public.lead_proformas
    ADD COLUMN IF NOT EXISTS freight_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS freight_gst_pct NUMERIC(5, 2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS freight_gst_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS freight_note TEXT;

COMMIT;
