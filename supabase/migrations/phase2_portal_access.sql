-- ============================================================================
-- MADROSC CRM — PORTAL ACCESS SEPARATION (`portal_access` GATE)
-- Target Supabase project: uxstrrdgyqdrcrpqtkwq
-- Safe, additive, and idempotent.
-- ============================================================================

BEGIN;

-- 1. Add portal_access column to public.user_roles
DO $$ BEGIN
    ALTER TABLE public.user_roles
        ADD COLUMN portal_access TEXT NOT NULL DEFAULT 'partner_crm'
        CHECK (portal_access IN ('partner_crm', 'acquisition_portal', 'both'));
EXCEPTION
    WHEN duplicate_column THEN NULL;
END $$;

-- 2. Backfill existing Super Admins / legacy admins and Primary Owner to 'both'
UPDATE public.user_roles
SET portal_access = 'both'
WHERE LOWER(email) = 'mirmehrajahmad31@gmail.com'
   OR role::text = 'admin'
   OR enterprise_role = 'super_admin';

-- 3. Ensure protect_primary_owner_role() also protects portal_access = 'both'
CREATE OR REPLACE FUNCTION public.protect_primary_owner_role()
RETURNS TRIGGER AS $$
BEGIN
    IF LOWER(OLD.email) = 'mirmehrajahmad31@gmail.com' THEN
        NEW.role := 'admin';
        NEW.enterprise_role := 'super_admin';
        NEW.status := 'approved';
        NEW.is_approved := true;
        NEW.portal_access := 'both';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS trg_protect_primary_owner_role ON public.user_roles;
CREATE TRIGGER trg_protect_primary_owner_role
    BEFORE UPDATE ON public.user_roles
    FOR EACH ROW
    EXECUTE FUNCTION public.protect_primary_owner_role();

-- 4. Set default portal_access = 'both' when new Super Admin is created
CREATE OR REPLACE FUNCTION public.ensure_super_admin_portal_access()
RETURNS TRIGGER AS $$
BEGIN
    IF LOWER(NEW.email) = 'mirmehrajahmad31@gmail.com'
       OR NEW.role::text = 'admin'
       OR NEW.enterprise_role = 'super_admin' THEN
        IF NEW.portal_access IS NULL OR NEW.portal_access = 'partner_crm' THEN
            IF LOWER(NEW.email) = 'mirmehrajahmad31@gmail.com' THEN
                NEW.portal_access := 'both';
            END IF;
        END IF;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS trg_ensure_super_admin_portal_access ON public.user_roles;
CREATE TRIGGER trg_ensure_super_admin_portal_access
    BEFORE INSERT ON public.user_roles
    FOR EACH ROW
    EXECUTE FUNCTION public.ensure_super_admin_portal_access();

COMMIT;
