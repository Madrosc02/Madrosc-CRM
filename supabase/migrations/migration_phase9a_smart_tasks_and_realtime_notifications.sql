-- ============================================================================
-- MADROSC CRM — PHASE 9A: UNIFIED SMART TASK COMMAND CENTER &
-- GLOBAL REAL-TIME TASK / SCHEDULED-CALL NOTIFICATIONS
-- Target Supabase project: uxstrrdgyqdrcrpqtkwq
-- STRICTLY ADDITIVE, IDEMPOTENT & SCHEMA-ONLY.
-- ZERO DROP / TRUNCATE / DELETE / INSERT demo rows.
-- Safe to run multiple times on live production data.
-- ============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. UPGRADE EXISTING `public.tasks` TABLE (SAFE ADDITIVE COLUMNS)
-- ----------------------------------------------------------------------------

ALTER TABLE IF EXISTS public.tasks
    ADD COLUMN IF NOT EXISTS title TEXT,
    ADD COLUMN IF NOT EXISTS priority TEXT NOT NULL DEFAULT 'Medium',
    ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'Follow-Up',
    ADD COLUMN IF NOT EXISTS workspace TEXT NOT NULL DEFAULT 'partner_crm',
    ADD COLUMN IF NOT EXISTS assigned_to_user_id UUID REFERENCES auth.users(id),
    ADD COLUMN IF NOT EXISTS assigned_to_name TEXT,
    ADD COLUMN IF NOT EXISTS assigned_to_role TEXT,
    ADD COLUMN IF NOT EXISTS created_by_user_id UUID REFERENCES auth.users(id),
    ADD COLUMN IF NOT EXISTS created_by_name TEXT,
    ADD COLUMN IF NOT EXISTS lead_id UUID,
    ADD COLUMN IF NOT EXISTS entity_name TEXT,
    ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS completed_by_user_id UUID REFERENCES auth.users(id),
    ADD COLUMN IF NOT EXISTS completion_note TEXT,
    ADD COLUMN IF NOT EXISTS reminder_notified_at TIMESTAMPTZ;

-- Allow internal/admin & lead-linked tasks (only drops NOT NULL if currently set)
DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'tasks'
          AND column_name = 'customer_id'
          AND is_nullable = 'NO'
    ) THEN
        EXECUTE 'ALTER TABLE public.tasks ALTER COLUMN customer_id DROP NOT NULL';
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_tasks_assignee_status_due
    ON public.tasks (assigned_to_user_id, completed, due_date);

CREATE INDEX IF NOT EXISTS idx_tasks_creator_status
    ON public.tasks (created_by_user_id, completed);

-- ----------------------------------------------------------------------------
-- 2. CREATE REAL-TIME NOTIFICATIONS VAULT (`public.crm_notifications`)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.crm_notifications (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    recipient_user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    sender_user_id UUID REFERENCES auth.users(id),
    sender_name TEXT,
    type TEXT NOT NULL, -- 'task_assigned' | 'task_completed' | 'task_nudge' | 'scheduled_call_due'
    priority TEXT NOT NULL DEFAULT 'Medium', -- 'Urgent' | 'High' | 'Medium' | 'Low'
    title TEXT NOT NULL,
    message TEXT,
    workspace TEXT NOT NULL DEFAULT 'partner_crm',
    entity_type TEXT, -- 'task' | 'customer' | 'lead'
    entity_id TEXT,
    action_url TEXT,
    is_read BOOLEAN NOT NULL DEFAULT FALSE,
    read_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_crm_notifications_recipient_feed
    ON public.crm_notifications (recipient_user_id, is_read, created_at DESC);

ALTER TABLE public.crm_notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "crm_notifications_select_own" ON public.crm_notifications;
CREATE POLICY "crm_notifications_select_own"
    ON public.crm_notifications FOR SELECT
    TO authenticated
    USING (auth.uid() = recipient_user_id);

DROP POLICY IF EXISTS "crm_notifications_update_own" ON public.crm_notifications;
CREATE POLICY "crm_notifications_update_own"
    ON public.crm_notifications FOR UPDATE
    TO authenticated
    USING (auth.uid() = recipient_user_id)
    WITH CHECK (auth.uid() = recipient_user_id);

DROP POLICY IF EXISTS "crm_notifications_delete_own" ON public.crm_notifications;
CREATE POLICY "crm_notifications_delete_own"
    ON public.crm_notifications FOR DELETE
    TO authenticated
    USING (auth.uid() = recipient_user_id);

DROP POLICY IF EXISTS "crm_notifications_insert_auth" ON public.crm_notifications;
CREATE POLICY "crm_notifications_insert_auth"
    ON public.crm_notifications FOR INSERT
    TO authenticated
    WITH CHECK (auth.uid() IS NOT NULL);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.crm_notifications TO authenticated;

-- ----------------------------------------------------------------------------
-- 3. SAFELY ENABLE SUPABASE REALTIME FOR INSTANT PUSH
-- ----------------------------------------------------------------------------

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = 'crm_notifications'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.crm_notifications;
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = 'tasks'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.tasks;
    END IF;
END $$;

COMMIT;
