-- ============================================================================
-- PHASE 6A: SECURITY DLP LOCK, ACTIVE-USER REVOCATION, 1-CLICK OFFBOARDING,
--           QUOTE-TO-CASH PROFORMA LIFECYCLE & SILENT PARTNER CHURN RADAR
-- Target Supabase project: uxstrrdgyqdrcrpqtkwq
-- STRICTLY SCHEMA / POLICY / FUNCTION-ONLY (ADDITIVE & IDEMPOTENT).
-- ZERO INSERT / UPDATE / DELETE statements on live production tables.
-- Preserves protect_primary_owner_role() for mirmehrajahmad31@gmail.com.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. DEACTIVATION METADATA ON public.user_roles
-- ----------------------------------------------------------------------------
ALTER TABLE IF EXISTS public.user_roles
    ADD COLUMN IF NOT EXISTS deactivated_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS deactivated_by TEXT;

-- ----------------------------------------------------------------------------
-- 2. ACTIVE-USER & SUPER-ADMIN HELPER FUNCTIONS
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_super_admin_user()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.user_roles ur
        WHERE ur.user_id = auth.uid()
          AND (
              LOWER(ur.email) = 'mirmehrajahmad31@gmail.com'
              OR ur.role::TEXT = 'admin'
              OR COALESCE(NULLIF(TRIM(to_jsonb(ur)->>'enterprise_role'), ''), '') = 'super_admin'
          )
    );
$$;

CREATE OR REPLACE FUNCTION public.is_active_crm_user()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.user_roles ur
        WHERE ur.user_id = auth.uid()
          AND (
              LOWER(ur.email) = 'mirmehrajahmad31@gmail.com'
              OR (
                  COALESCE((to_jsonb(ur)->>'is_active')::BOOLEAN, TRUE) = TRUE
                  AND COALESCE(NULLIF(TRIM(to_jsonb(ur)->>'status'), ''), 'approved') = 'approved'
              )
          )
    );
$$;

GRANT EXECUTE ON FUNCTION public.is_super_admin_user() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_active_crm_user() TO authenticated;

-- ----------------------------------------------------------------------------
-- 3. EXPORT AUDIT LOGS TABLE (DLP FORENSICS)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.export_audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_email TEXT NOT NULL,
    user_role TEXT NOT NULL DEFAULT 'user',
    export_type TEXT NOT NULL
        CHECK (export_type IN ('PROFORMA_PDF', 'ADMIN_LEADS_EXPORT', 'BLOCKED_ATTEMPT')),
    entity_ref TEXT,
    record_count INTEGER NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_export_audit_logs_created_at
    ON public.export_audit_logs (created_at DESC);

ALTER TABLE public.export_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS export_audit_logs_select_admin ON public.export_audit_logs;
CREATE POLICY export_audit_logs_select_admin
    ON public.export_audit_logs
    FOR SELECT
    TO authenticated
    USING (public.is_super_admin_user());

DROP POLICY IF EXISTS export_audit_logs_insert_active ON public.export_audit_logs;
CREATE POLICY export_audit_logs_insert_active
    ON public.export_audit_logs
    FOR INSERT
    TO authenticated
    WITH CHECK (public.is_active_crm_user());

-- ----------------------------------------------------------------------------
-- 4. SERVER-SIDE ANTI-POACHING SELECT RLS ON public.leads & lead_activities
-- ----------------------------------------------------------------------------
DROP POLICY IF EXISTS leads_select_scoped_phase6a ON public.leads;
CREATE POLICY leads_select_scoped_phase6a
    ON public.leads
    FOR SELECT
    TO authenticated
    USING (
        public.is_active_crm_user()
        AND (
            public.is_super_admin_user()
            OR public.can_view_all_leads()
            OR COALESCE(NULLIF(TRIM(assigned_to), ''), 'Unassigned') = 'Unassigned'
            OR LOWER(TRIM(assigned_to)) = LOWER(TRIM(public.current_exec_name()))
            OR EXISTS (
                SELECT 1
                FROM public.user_roles ur
                WHERE ur.user_id = auth.uid()
                  AND (
                      LOWER(TRIM(leads.assigned_to)) = LOWER(TRIM(COALESCE(to_jsonb(ur)->>'display_name', '')))
                      OR LOWER(TRIM(leads.assigned_to)) = LOWER(TRIM(COALESCE(to_jsonb(ur)->>'name', '')))
                      OR LOWER(TRIM(leads.assigned_to)) = LOWER(TRIM(ur.email))
                  )
            )
        )
    );

DROP POLICY IF EXISTS lead_activities_select_scoped_phase6a ON public.lead_activities;
CREATE POLICY lead_activities_select_scoped_phase6a
    ON public.lead_activities
    FOR SELECT
    TO authenticated
    USING (
        public.is_active_crm_user()
        AND (
            public.is_super_admin_user()
            OR public.can_view_all_leads()
            OR EXISTS (
                SELECT 1
                FROM public.leads l
                WHERE l.id = lead_activities.lead_id
                  AND (
                      COALESCE(NULLIF(TRIM(l.assigned_to), ''), 'Unassigned') = 'Unassigned'
                      OR LOWER(TRIM(l.assigned_to)) = LOWER(TRIM(public.current_exec_name()))
                  )
            )
        )
    );

-- ----------------------------------------------------------------------------
-- 5. 1-CLICK OFFBOARDING & ATOMIC REASSIGNMENT RPC
--    Strictly restricted to Super Admin.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.offboard_and_reassign_user(
    p_target_user_id UUID,
    p_reassign_to_name TEXT,
    p_reassign_to_user_id UUID DEFAULT NULL,
    p_performed_by TEXT DEFAULT 'Super Admin'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_target_email TEXT;
    v_target_name TEXT;
    v_leads_moved INTEGER := 0;
    v_tasks_moved INTEGER := 0;
    v_replacement TEXT := NULLIF(TRIM(COALESCE(p_reassign_to_name, '')), '');
BEGIN
    IF NOT public.is_super_admin_user() THEN
        RAISE EXCEPTION 'Forbidden: Only Super Admin can offboard users.';
    END IF;

    SELECT
        ur.email,
        COALESCE(
            NULLIF(TRIM(to_jsonb(ur)->>'display_name'), ''),
            NULLIF(TRIM(to_jsonb(ur)->>'name'), ''),
            SPLIT_PART(ur.email, '@', 1)
        )
      INTO v_target_email, v_target_name
      FROM public.user_roles ur
     WHERE ur.user_id = p_target_user_id;

    IF v_target_email IS NULL THEN
        RAISE EXCEPTION 'Target user not found in user_roles.';
    END IF;

    IF LOWER(v_target_email) = 'mirmehrajahmad31@gmail.com' THEN
        RAISE EXCEPTION 'Protected primary Super Admin owner cannot be offboarded.';
    END IF;

    UPDATE public.user_roles
       SET is_active = FALSE,
           status = 'rejected',
           deactivated_at = NOW(),
           deactivated_by = p_performed_by
     WHERE user_id = p_target_user_id;

    IF v_replacement IS NOT NULL THEN
        UPDATE public.leads
           SET assigned_to = v_replacement,
               updated_at = NOW()
         WHERE stage NOT IN ('Converted', 'Lost')
           AND (
               LOWER(TRIM(assigned_to)) = LOWER(TRIM(v_target_name))
               OR LOWER(TRIM(assigned_to)) = LOWER(TRIM(v_target_email))
           );
        GET DIAGNOSTICS v_leads_moved = ROW_COUNT;

        IF to_regclass('public.acquisition_tasks') IS NOT NULL THEN
            UPDATE public.acquisition_tasks
               SET assigned_to = v_replacement,
                   updated_at = NOW()
             WHERE status <> 'Completed'
               AND (
                   LOWER(TRIM(assigned_to)) = LOWER(TRIM(v_target_name))
                   OR LOWER(TRIM(assigned_to)) = LOWER(TRIM(v_target_email))
               );
            GET DIAGNOSTICS v_tasks_moved = ROW_COUNT;
        END IF;
    END IF;

    IF to_regclass('public.admin_audit_logs') IS NOT NULL THEN
        INSERT INTO public.admin_audit_logs (
            actor_email,
            actor_name,
            category,
            action_title,
            target_record,
            details,
            severity
        ) VALUES (
            COALESCE(p_performed_by, 'Super Admin'),
            COALESCE(p_performed_by, 'Super Admin'),
            'Security',
            'Employee Offboarded & Reassigned',
            v_target_email,
            FORMAT(
                'Revoked access for %s (%s). Reassigned %s open lead(s) and %s pending task(s) to %s.',
                v_target_name,
                v_target_email,
                v_leads_moved,
                v_tasks_moved,
                COALESCE(v_replacement, 'Unassigned')
            ),
            'warning'
        );
    END IF;

    RETURN jsonb_build_object(
        'offboarded_email', v_target_email,
        'offboarded_name', v_target_name,
        'reassigned_to', COALESCE(v_replacement, 'Unassigned'),
        'leads_reassigned', v_leads_moved,
        'tasks_reassigned', v_tasks_moved
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.offboard_and_reassign_user(UUID, TEXT, UUID, TEXT) TO authenticated;

-- ----------------------------------------------------------------------------
-- 6. QUOTE-TO-CASH PROFORMA LIFECYCLE FIELDS ON public.lead_proformas
-- ----------------------------------------------------------------------------
ALTER TABLE IF EXISTS public.lead_proformas
    ADD COLUMN IF NOT EXISTS fulfillment_status TEXT NOT NULL DEFAULT 'Draft',
    ADD COLUMN IF NOT EXISTS sent_to_party_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS payment_expected_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS marg_bill_number TEXT;

-- ----------------------------------------------------------------------------
-- 7. SILENT PARTNER CHURN RADAR RPC (`fetch_silent_partner_churn_alerts`)
--    Detects:
--      1. Broken Reorder Rhythm: days_since_last_order > GREATEST(avg_reorder * 1.5, 30)
--      2. Wallet-Share Drop: last 30d billing dropped >= 35% vs prior 6m avg monthly sale
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fetch_silent_partner_churn_alerts()
RETURNS TABLE (
    customer_id UUID,
    firm_name TEXT,
    assigned_executive TEXT,
    alert_type TEXT,
    days_since_last_order INTEGER,
    avg_reorder_days INTEGER,
    avg_6m_monthly_sale NUMERIC,
    recent_monthly_sale NUMERIC,
    drop_pct NUMERIC,
    last_order_date DATE
)
LANGUAGE sql
STABLE
SECURITY INVOKER
AS $$
    WITH valid_invoices AS (
        SELECT
            i.customer_id,
            i.date::DATE AS inv_date,
            COALESCE(i.total_amount, 0)::NUMERIC AS amount
        FROM public.invoices i
        WHERE COALESCE(i.reconciliation_source, 'CRM') <> 'SUPERSEDED_BY_MARG'
          AND COALESCE(i.is_demo, FALSE) = FALSE
    ),
    stats AS (
        SELECT
            c.id AS customer_id,
            COALESCE(NULLIF(TRIM(c.firm_name), ''), c.name) AS firm_name,
            COALESCE(
                (
                    SELECT NULLIF(TRIM(SPLIT_PART(t, ':', 2)), '')
                    FROM unnest(COALESCE(c.tags, '{}'::TEXT[])) t
                    WHERE t ILIKE 'Owner:%' OR t ILIKE 'Exec:%'
                    LIMIT 1
                ),
                'Unassigned'
            ) AS assigned_executive,
            MAX(vi.inv_date) AS last_order_date,
            COALESCE(
                GREATEST(0, (CURRENT_DATE - MAX(vi.inv_date))::INTEGER),
                COALESCE(c.days_since_last_order, 0)
            ) AS days_since_last_order,
            CASE
                WHEN COUNT(DISTINCT vi.inv_date) >= 2
                THEN GREATEST(
                    15,
                    ROUND(
                        ((MAX(vi.inv_date) - MIN(vi.inv_date))::NUMERIC)
                        / GREATEST(1, COUNT(DISTINCT vi.inv_date) - 1)
                    )::INTEGER
                )
                ELSE 30
            END AS avg_reorder_days,
            COALESCE(
                NULLIF(
                    ROUND(
                        COALESCE(
                            SUM(vi.amount) FILTER (
                                WHERE vi.inv_date >= (CURRENT_DATE - INTERVAL '180 days')::DATE
                                  AND vi.inv_date < (CURRENT_DATE - INTERVAL '30 days')::DATE
                            ),
                            0
                        ) / 5.0,
                        2
                    ),
                    0
                ),
                ROUND(COALESCE(c.avg_6_mo_sales, 0)::NUMERIC, 2)
            ) AS avg_6m_monthly_sale,
            ROUND(
                COALESCE(
                    SUM(vi.amount) FILTER (WHERE vi.inv_date >= (CURRENT_DATE - INTERVAL '30 days')::DATE),
                    0
                ),
                2
            ) AS recent_monthly_sale
        FROM public.customers c
        LEFT JOIN valid_invoices vi ON vi.customer_id = c.id
        WHERE COALESCE(c.tier, 'Bronze') <> 'Dead'
        GROUP BY c.id, c.firm_name, c.name, c.tags, c.days_since_last_order, c.avg_6_mo_sales
    ),
    flagged AS (
        SELECT
            s.*,
            CASE
                WHEN s.avg_6m_monthly_sale > 0
                THEN ROUND(((s.avg_6m_monthly_sale - s.recent_monthly_sale) / s.avg_6m_monthly_sale) * 100, 1)
                ELSE 0
            END AS drop_pct
        FROM stats s
    )
    SELECT
        f.customer_id,
        f.firm_name,
        f.assigned_executive,
        CASE
            WHEN f.days_since_last_order > GREATEST(ROUND(f.avg_reorder_days * 1.5)::INTEGER, 30)
            THEN 'Broken Reorder Rhythm'
            ELSE 'Wallet-Share Drop'
        END AS alert_type,
        f.days_since_last_order,
        f.avg_reorder_days,
        f.avg_6m_monthly_sale,
        f.recent_monthly_sale,
        GREATEST(0, f.drop_pct) AS drop_pct,
        f.last_order_date
    FROM flagged f
    WHERE f.last_order_date IS NOT NULL
      AND (
          f.days_since_last_order > GREATEST(ROUND(f.avg_reorder_days * 1.5)::INTEGER, 30)
          OR (f.avg_6m_monthly_sale >= 10000 AND f.drop_pct >= 35)
      )
    ORDER BY
        CASE
            WHEN f.days_since_last_order > GREATEST(ROUND(f.avg_reorder_days * 1.5)::INTEGER, 30) THEN 0
            ELSE 1
        END,
        f.avg_6m_monthly_sale DESC,
        f.days_since_last_order DESC
    LIMIT 50;
$$;

GRANT EXECUTE ON FUNCTION public.fetch_silent_partner_churn_alerts() TO authenticated;

COMMIT;
