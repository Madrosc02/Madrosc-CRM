-- ============================================================================
-- ADMIN GOVERNANCE, 4-TIER PHARMA RBAC, APPROVALS & IMMUTABLE AUDIT LOGS
-- Target Supabase project: uxstrrdgyqdrcrpqtkwq
-- Safe to re-run (idempotent)
-- ============================================================================

BEGIN;

-- 1. Extend public.user_roles with Pharma RBAC & Profile metadata
DO $$ BEGIN
    ALTER TABLE public.user_roles
        ADD COLUMN enterprise_role TEXT NOT NULL DEFAULT 'inside_sales_executive';
EXCEPTION WHEN duplicate_column THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE public.user_roles ADD COLUMN designation TEXT;
EXCEPTION WHEN duplicate_column THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE public.user_roles ADD COLUMN mobile TEXT;
EXCEPTION WHEN duplicate_column THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE public.user_roles ADD COLUMN assigned_states TEXT[] NOT NULL DEFAULT '{}';
EXCEPTION WHEN duplicate_column THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE public.user_roles ADD COLUMN assigned_territories TEXT[] NOT NULL DEFAULT '{}';
EXCEPTION WHEN duplicate_column THEN NULL;
END $$;

DO $$ BEGIN
    ALTER TABLE public.user_roles ADD COLUMN last_login_at TIMESTAMPTZ;
EXCEPTION WHEN duplicate_column THEN NULL;
END $$;

-- Backfill enterprise_role from legacy binary role & enforce primary owner protection
UPDATE public.user_roles
SET enterprise_role = CASE
    WHEN LOWER(email) = 'mirmehrajahmad31@gmail.com' THEN 'super_admin'
    WHEN role::text = 'admin' THEN 'super_admin'
    ELSE 'inside_sales_executive'
END
WHERE enterprise_role IS NULL
   OR (role::text = 'admin' AND enterprise_role = 'inside_sales_executive')
   OR LOWER(email) = 'mirmehrajahmad31@gmail.com';

UPDATE public.user_roles
SET role = 'admin',
    status = 'approved',
    is_approved = true,
    enterprise_role = 'super_admin',
    designation = COALESCE(NULLIF(designation, ''), 'Managing Director & Primary Owner')
WHERE LOWER(email) = 'mirmehrajahmad31@gmail.com';

-- Trigger: prevent accidental self-revocation or role demotion of primary owner account
CREATE OR REPLACE FUNCTION public.protect_primary_owner_role()
RETURNS TRIGGER AS $$
BEGIN
    IF LOWER(OLD.email) = 'mirmehrajahmad31@gmail.com' THEN
        NEW.role := 'admin';
        NEW.enterprise_role := 'super_admin';
        NEW.status := 'approved';
        NEW.is_approved := true;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS trg_protect_primary_owner_role ON public.user_roles;
CREATE TRIGGER trg_protect_primary_owner_role
    BEFORE UPDATE ON public.user_roles
    FOR EACH ROW
    EXECUTE FUNCTION public.protect_primary_owner_role();

-- 2. Role Permission Matrix table
CREATE TABLE IF NOT EXISTS public.role_permission_matrix (
    role_id TEXT PRIMARY KEY
        CHECK (role_id IN ('super_admin', 'sales_manager', 'inside_sales_executive', 'accounts_compliance')),
    permissions JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_by TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

ALTER TABLE public.role_permission_matrix ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated users can read permission matrix" ON public.role_permission_matrix;
CREATE POLICY "Authenticated users can read permission matrix"
    ON public.role_permission_matrix FOR SELECT
    TO authenticated
    USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "Admins can manage permission matrix" ON public.role_permission_matrix;
CREATE POLICY "Admins can manage permission matrix"
    ON public.role_permission_matrix FOR ALL
    TO authenticated
    USING (public.is_admin())
    WITH CHECK (public.is_admin());

INSERT INTO public.role_permission_matrix (role_id, permissions)
VALUES
    ('super_admin', '{"viewCogsAndMargin": true, "bulkExportCsv": true, "overrideMarginFloors": true, "lockMonopolyDistricts": true, "editDeleteInvoices": true, "manageSystemSettings": true}'::jsonb),
    ('sales_manager', '{"viewCogsAndMargin": true, "bulkExportCsv": true, "overrideMarginFloors": true, "lockMonopolyDistricts": true, "editDeleteInvoices": false, "manageSystemSettings": false}'::jsonb),
    ('inside_sales_executive', '{"viewCogsAndMargin": false, "bulkExportCsv": false, "overrideMarginFloors": false, "lockMonopolyDistricts": false, "editDeleteInvoices": false, "manageSystemSettings": false}'::jsonb),
    ('accounts_compliance', '{"viewCogsAndMargin": true, "bulkExportCsv": true, "overrideMarginFloors": false, "lockMonopolyDistricts": false, "editDeleteInvoices": true, "manageSystemSettings": false}'::jsonb)
ON CONFLICT (role_id) DO NOTHING;

-- 3. Maker-Checker Approvals Queue table
CREATE TABLE IF NOT EXISTS public.admin_approvals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    request_type TEXT NOT NULL
        CHECK (request_type IN ('credit_limit', 'sub_floor_discount', 'monopoly_lock')),
    customer_id UUID REFERENCES public.customers(id) ON DELETE SET NULL,
    partner_name TEXT NOT NULL,
    state_district TEXT,
    requested_by TEXT NOT NULL,
    requester_role TEXT DEFAULT 'Inside-Sales Executive',
    current_value TEXT,
    requested_value TEXT NOT NULL,
    justification TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'approved', 'rejected')),
    manager_remark TEXT,
    reviewed_by TEXT,
    reviewed_at TIMESTAMPTZ,
    metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_admin_approvals_status ON public.admin_approvals(status, created_at DESC);

ALTER TABLE public.admin_approvals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated users can read and submit approvals" ON public.admin_approvals;
CREATE POLICY "Authenticated users can read and submit approvals"
    ON public.admin_approvals FOR SELECT
    TO authenticated
    USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "Authenticated users can submit approvals" ON public.admin_approvals;
CREATE POLICY "Authenticated users can submit approvals"
    ON public.admin_approvals FOR INSERT
    TO authenticated
    WITH CHECK (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "Admins can review approvals" ON public.admin_approvals;
CREATE POLICY "Admins can review approvals"
    ON public.admin_approvals FOR UPDATE
    TO authenticated
    USING (public.is_admin())
    WITH CHECK (public.is_admin());

-- 4. Immutable Audit & Security Logs table
CREATE TABLE IF NOT EXISTS public.admin_audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    event_timestamp TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    actor_email TEXT NOT NULL,
    actor_name TEXT,
    action_category TEXT NOT NULL
        CHECK (action_category IN (
            'CSV Exports',
            'Invoices',
            'Credit Limits',
            'Monopoly Territory',
            'User & RBAC',
            'Approvals',
            'Security'
        )),
    action_title TEXT NOT NULL,
    target_record TEXT NOT NULL,
    details TEXT NOT NULL,
    severity TEXT NOT NULL DEFAULT 'info'
        CHECK (severity IN ('info', 'warning', 'critical')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_ts ON public.admin_audit_logs(event_timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_cat ON public.admin_audit_logs(action_category);

ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins can read audit logs" ON public.admin_audit_logs;
CREATE POLICY "Admins can read audit logs"
    ON public.admin_audit_logs FOR SELECT
    TO authenticated
    USING (public.is_admin());

DROP POLICY IF EXISTS "Authenticated users can append audit logs" ON public.admin_audit_logs;
CREATE POLICY "Authenticated users can append audit logs"
    ON public.admin_audit_logs FOR INSERT
    TO authenticated
    WITH CHECK (auth.uid() IS NOT NULL);

-- Note: No UPDATE or DELETE policies are granted on admin_audit_logs to preserve immutability.

GRANT SELECT, INSERT, UPDATE ON public.role_permission_matrix TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.admin_approvals TO authenticated;
GRANT SELECT, INSERT ON public.admin_audit_logs TO authenticated;

COMMIT;
