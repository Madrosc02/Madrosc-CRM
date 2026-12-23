-- ============================================================================
-- MADROSC CRM — PHASE 8A: SMART CALL MODE RESUME ("PICK UP WHERE I LEFT OFF")
-- Target Supabase project: uxstrrdgyqdrcrpqtkwq
-- Strictly additive & idempotent. Zero INSERT/DELETE data mutations.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.call_mode_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    workspace TEXT NOT NULL CHECK (workspace IN ('partner_crm', 'leads_acquisition')),
    last_entity_id TEXT,
    last_entity_name TEXT,
    last_entity_index INTEGER NOT NULL DEFAULT 0,
    last_entity_completed BOOLEAN NOT NULL DEFAULT false,
    called_today_ids TEXT[] NOT NULL DEFAULT '{}',
    session_date DATE NOT NULL DEFAULT (now() AT TIME ZONE 'Asia/Kolkata')::date,
    active_filters JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT call_mode_sessions_user_workspace_unique UNIQUE (user_id, workspace)
);

CREATE INDEX IF NOT EXISTS idx_call_mode_sessions_user_workspace
    ON public.call_mode_sessions (user_id, workspace);

ALTER TABLE public.call_mode_sessions ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public'
          AND tablename = 'call_mode_sessions'
          AND policyname = 'call_mode_sessions_select_own'
    ) THEN
        CREATE POLICY call_mode_sessions_select_own
            ON public.call_mode_sessions
            FOR SELECT
            TO authenticated
            USING (auth.uid() = user_id);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public'
          AND tablename = 'call_mode_sessions'
          AND policyname = 'call_mode_sessions_insert_own'
    ) THEN
        CREATE POLICY call_mode_sessions_insert_own
            ON public.call_mode_sessions
            FOR INSERT
            TO authenticated
            WITH CHECK (auth.uid() = user_id);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public'
          AND tablename = 'call_mode_sessions'
          AND policyname = 'call_mode_sessions_update_own'
    ) THEN
        CREATE POLICY call_mode_sessions_update_own
            ON public.call_mode_sessions
            FOR UPDATE
            TO authenticated
            USING (auth.uid() = user_id)
            WITH CHECK (auth.uid() = user_id);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE schemaname = 'public'
          AND tablename = 'call_mode_sessions'
          AND policyname = 'call_mode_sessions_delete_own'
    ) THEN
        CREATE POLICY call_mode_sessions_delete_own
            ON public.call_mode_sessions
            FOR DELETE
            TO authenticated
            USING (auth.uid() = user_id);
    END IF;
END $$;
