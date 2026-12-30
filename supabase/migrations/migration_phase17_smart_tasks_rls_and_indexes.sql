-- ============================================================================
-- MADROSC CRM — PHASE 17: FIX TASKS RLS FOR LEAD/INTERNAL TASKS & ADMIN VISIBILITY
-- Target Supabase project: uxstrrdgyqdrcrpqtkwq
-- STRICTLY ADDITIVE, IDEMPOTENT & SCHEMA-ONLY.
-- ZERO DROP TABLE / TRUNCATE / DELETE / demo INSERT rows.
-- ============================================================================

BEGIN;

-- 1. Fix public.tasks SELECT RLS policy so:
--    - Super Admin / Admin / Manager / Accounts see ALL tasks across all workspaces
--    - Sales Executives see:
--        (a) Any task assigned directly to them (assigned_to_user_id = auth.uid())
--        (b) Any task they created/delegated (created_by_user_id = auth.uid())
--        (c) Any Partner CRM task linked to a customer visible to them
--    Previously (Phase 13), Lead tasks & Internal tasks (customer_id IS NULL)
--    were silently blocked from non-admin executives!
DO $$
BEGIN
    IF to_regclass('public.tasks') IS NOT NULL THEN
        ALTER TABLE public.tasks ENABLE ROW LEVEL SECURITY;

        DROP POLICY IF EXISTS "tasks_select_phase13_scoped" ON public.tasks;
        DROP POLICY IF EXISTS "tasks_select_phase17_smart" ON public.tasks;

        CREATE POLICY "tasks_select_phase17_smart"
            ON public.tasks FOR SELECT
            TO authenticated
            USING (
                public.is_partner_admin_or_manager()
                OR assigned_to_user_id = auth.uid()
                OR created_by_user_id = auth.uid()
                OR (
                    customer_id IS NOT NULL
                    AND EXISTS (
                        SELECT 1
                        FROM public.customers c
                        WHERE c.id::text = tasks.customer_id::text
                          AND (
                              COALESCE((to_jsonb(c)->>'is_demo')::BOOLEAN, FALSE) = TRUE
                              OR public.customer_visible_to_current_user(c.owner_user_id, c.tags)
                          )
                    )
                )
            );
    END IF;
END $$;

-- 2. Helpful index for fast Admin "Unassigned" & "All Team" triage
CREATE INDEX IF NOT EXISTS idx_tasks_workspace_status_due
    ON public.tasks (workspace, completed, due_date);

CREATE INDEX IF NOT EXISTS idx_tasks_unassigned_open
    ON public.tasks (completed, due_date)
    WHERE assigned_to_user_id IS NULL AND completed = FALSE;

COMMIT;
