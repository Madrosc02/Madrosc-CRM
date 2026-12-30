-- ============================================================================
-- MADROSC CRM — PHASE 16: ZERO-DUPLICATE SMART NOTIFICATIONS & CALLBACK SYNC
-- Target Supabase project: uxstrrdgyqdrcrpqtkwq
-- STRICTLY ADDITIVE, IDEMPOTENT & SCHEMA-ONLY.
-- ZERO DROP / TRUNCATE / DELETE / INSERT demo rows.
-- Safe to run multiple times on live production data.
-- ============================================================================

BEGIN;

-- 1. Upgrade public.crm_notifications with server-side idempotency & ack/snooze tracking
ALTER TABLE IF EXISTS public.crm_notifications
    ADD COLUMN IF NOT EXISTS dedupe_key TEXT,
    ADD COLUMN IF NOT EXISTS acknowledged_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS snoozed_until TIMESTAMPTZ;

-- Prevent duplicate alarm rows across multiple browser tabs, devices, or reloads
CREATE UNIQUE INDEX IF NOT EXISTS idx_crm_notifications_recipient_dedupe
    ON public.crm_notifications (recipient_user_id, dedupe_key)
    WHERE dedupe_key IS NOT NULL;

-- Fast workspace-scoped feed lookup (Partner CRM vs Madrosc Growth isolation)
CREATE INDEX IF NOT EXISTS idx_crm_notifications_workspace_feed
    ON public.crm_notifications (recipient_user_id, workspace, is_read, created_at DESC);

-- 2. Helpful partial index for closing/syncing open Scheduled Callback tasks by lead/customer
CREATE INDEX IF NOT EXISTS idx_tasks_open_lead_callbacks
    ON public.tasks (lead_id, completed)
    WHERE lead_id IS NOT NULL AND completed = FALSE;

CREATE INDEX IF NOT EXISTS idx_tasks_open_customer_callbacks
    ON public.tasks (customer_id, completed)
    WHERE customer_id IS NOT NULL AND completed = FALSE;

COMMIT;
