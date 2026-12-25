-- Phase 9C: Exact Date + Time Call Scheduler & Live On-Screen Alarm Sync
-- Strictly additive, idempotent, schema-only migration.
-- ZERO DROP / TRUNCATE / DELETE / demo INSERT statements.
-- Safe to run on live production Supabase PostgreSQL (uxstrrdgyqdrcrpqtkwq).

-- 1. Partner CRM customers: add timezone-aware exact callback timestamp + owner + note
ALTER TABLE public.customers
  ADD COLUMN IF NOT EXISTS next_follow_up_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS next_follow_up_owner_id UUID REFERENCES auth.users(id),
  ADD COLUMN IF NOT EXISTS next_follow_up_note TEXT;

CREATE INDEX IF NOT EXISTS idx_customers_next_followup_at
  ON public.customers (next_follow_up_at)
  WHERE next_follow_up_at IS NOT NULL;

-- 2. Madrosc Growth leads: reuse existing `next_followup_at TIMESTAMPTZ` (verified in phase2_leads_engine.sql)
--    so there is NO redundant duplicate timestamp column.
ALTER TABLE public.leads
  ADD COLUMN IF NOT EXISTS next_followup_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS next_followup_owner_id UUID REFERENCES auth.users(id),
  ADD COLUMN IF NOT EXISTS next_followup_note TEXT;

CREATE INDEX IF NOT EXISTS idx_leads_next_followup_at
  ON public.leads (next_followup_at)
  WHERE next_followup_at IS NOT NULL;

-- 3. Helpful composite index on tasks for fast Scheduled Callback alarm lookups
CREATE INDEX IF NOT EXISTS idx_tasks_due_date_open
  ON public.tasks (due_date)
  WHERE completed = FALSE;
