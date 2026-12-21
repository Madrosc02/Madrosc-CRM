-- ============================================================================
-- PHASE 4B: PER-USER GRANULAR FEATURE VISIBILITY, AUTHORITIES & REAL TEAM RPC
-- Target Supabase project: uxstrrdgyqdrcrpqtkwq
-- STRICTLY SCHEMA / FUNCTION-ONLY (ADDITIVE & IDEMPOTENT).
-- ZERO INSERT / UPDATE / DELETE statements on live production tables.
-- Preserves protect_primary_owner_role() for mirmehrajahmad31@gmail.com.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. ADDITIVE PER-USER PERMISSION & DISPLAY COLUMNS ON public.user_roles
-- ----------------------------------------------------------------------------
ALTER TABLE IF EXISTS public.user_roles
    ADD COLUMN IF NOT EXISTS display_name TEXT,
    ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS visible_modules JSONB NOT NULL DEFAULT '{}'::jsonb,
    ADD COLUMN IF NOT EXISTS user_authorities JSONB NOT NULL DEFAULT '{}'::jsonb;

-- ----------------------------------------------------------------------------
-- 2. PRESERVE PRIMARY OWNER PROTECTION (mirmehrajahmad31@gmail.com)
--    Ensures owner can never lose Super Admin, active flag, or both workspaces.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.protect_primary_owner_role()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF LOWER(OLD.email) = 'mirmehrajahmad31@gmail.com' THEN
        NEW.role := 'admin';
        NEW.enterprise_role := 'super_admin';
        NEW.status := 'approved';
        NEW.is_approved := TRUE;
        NEW.is_active := TRUE;
        NEW.portal_access := 'both';
        NEW.workspace_access := 'both';
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_primary_owner_role ON public.user_roles;
CREATE TRIGGER trg_protect_primary_owner_role
    BEFORE UPDATE ON public.user_roles
    FOR EACH ROW
    EXECUTE FUNCTION public.protect_primary_owner_role();

-- ----------------------------------------------------------------------------
-- 3. REAL TEAM DIRECTORY RPC (`fetch_active_team_members`)
--    Returns all active approved users from public.user_roles for dropdowns,
--    leaderboards, task assignees, target matrices, and round-robin routing.
-- ----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.fetch_active_team_members();
DROP FUNCTION IF EXISTS public.fetch_active_team_members(TEXT);

CREATE OR REPLACE FUNCTION public.fetch_active_team_members(
    p_workspace TEXT DEFAULT NULL
)
RETURNS TABLE (
    user_id UUID,
    email TEXT,
    display_name TEXT,
    role TEXT,
    enterprise_role TEXT,
    workspace_access TEXT,
    is_active BOOLEAN
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT
        ur.user_id,
        ur.email,
        COALESCE(
            NULLIF(TRIM(to_jsonb(ur)->>'display_name'), ''),
            NULLIF(TRIM(to_jsonb(ur)->>'name'), ''),
            SPLIT_PART(ur.email, '@', 1)
        ) AS display_name,
        ur.role::TEXT AS role,
        COALESCE(NULLIF(TRIM(to_jsonb(ur)->>'enterprise_role'), ''), 'inside_sales_executive') AS enterprise_role,
        COALESCE(NULLIF(TRIM(to_jsonb(ur)->>'workspace_access'), ''), 'partner_crm') AS workspace_access,
        COALESCE((to_jsonb(ur)->>'is_active')::BOOLEAN, TRUE) AS is_active
    FROM public.user_roles ur
    WHERE COALESCE((to_jsonb(ur)->>'is_active')::BOOLEAN, TRUE) = TRUE
      AND COALESCE(NULLIF(TRIM(to_jsonb(ur)->>'status'), ''), 'approved') = 'approved'
      AND (
          NULLIF(TRIM(COALESCE(p_workspace, '')), '') IS NULL
          OR COALESCE(NULLIF(TRIM(to_jsonb(ur)->>'workspace_access'), ''), 'partner_crm') = 'both'
          OR COALESCE(NULLIF(TRIM(to_jsonb(ur)->>'workspace_access'), ''), 'partner_crm') = LOWER(TRIM(p_workspace))
          OR LOWER(ur.email) = 'mirmehrajahmad31@gmail.com'
      )
    ORDER BY
        CASE
            WHEN COALESCE(NULLIF(TRIM(to_jsonb(ur)->>'enterprise_role'), ''), '') = 'super_admin' THEN 0
            ELSE 1
        END,
        COALESCE(
            NULLIF(TRIM(to_jsonb(ur)->>'display_name'), ''),
            NULLIF(TRIM(to_jsonb(ur)->>'name'), ''),
            SPLIT_PART(ur.email, '@', 1)
        ) ASC;
$$;

GRANT EXECUTE ON FUNCTION public.fetch_active_team_members(TEXT) TO authenticated;

COMMIT;
