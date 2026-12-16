-- ============================================================================
-- MADROSC CRM — PHASE 2D: ACQUISITION COMMAND, TALK-TIME TELEMETRY,
-- EXECUTIVE QUOTAS, TWO-WAY TASK DELEGATION & UNIFIED PARTY SEARCH
-- Target Supabase project: uxstrrdgyqdrcrpqtkwq
-- Strictly additive & idempotent. Zero regression on Phase 1 / Phase 2A-2C.
-- ============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Ensure user_roles.name exists safely for helper functions
ALTER TABLE IF EXISTS public.user_roles
    ADD COLUMN IF NOT EXISTS name TEXT;

-- ============================================================================
-- 1. CALL TALK-TIME & CONNECT TELEMETRY ON `public.lead_activities`
-- ============================================================================

ALTER TABLE IF EXISTS public.lead_activities
    ADD COLUMN IF NOT EXISTS duration_seconds INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS is_connected BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS idx_lead_activities_call_telemetry
    ON public.lead_activities (is_demo, activity_type, created_at DESC);

-- ============================================================================
-- 2. EXECUTIVE MONTHLY QUOTAS (`public.acquisition_targets`)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.acquisition_targets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    month_key TEXT NOT NULL,
    executive_name TEXT NOT NULL,
    target_revenue NUMERIC(14,2) NOT NULL DEFAULT 500000,
    target_conversions INTEGER NOT NULL DEFAULT 4,
    is_demo BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (month_key, executive_name, is_demo)
);

CREATE INDEX IF NOT EXISTS idx_acquisition_targets_lookup
    ON public.acquisition_targets (is_demo, month_key DESC, executive_name);

ALTER TABLE public.acquisition_targets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "acquisition_targets_select" ON public.acquisition_targets;
CREATE POLICY "acquisition_targets_select"
    ON public.acquisition_targets FOR SELECT
    TO authenticated
    USING (
        public.is_approved_user()
        AND (is_demo = TRUE OR public.has_leads_workspace_access())
    );

DROP POLICY IF EXISTS "acquisition_targets_manage" ON public.acquisition_targets;
CREATE POLICY "acquisition_targets_manage"
    ON public.acquisition_targets FOR ALL
    TO authenticated
    USING (
        public.is_approved_user()
        AND public.current_pharma_role() IN ('super_admin', 'sales_manager')
    )
    WITH CHECK (
        public.is_approved_user()
        AND public.current_pharma_role() IN ('super_admin', 'sales_manager')
    );

-- ============================================================================
-- 3. TWO-WAY DELEGATED TASKS & MANAGEMENT ESCALATIONS (`public.acquisition_tasks`)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.acquisition_tasks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    priority TEXT NOT NULL DEFAULT 'Medium' CHECK (priority IN ('High', 'Medium', 'Low')),
    due_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '4 hours'),
    status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'In Progress', 'Replied / Approved', 'Completed')),
    created_by TEXT NOT NULL,
    assigned_to TEXT NOT NULL,
    entity_type TEXT CHECK (entity_type IN ('LEAD', 'CLIENT')),
    entity_id UUID,
    entity_name TEXT,
    entity_phone TEXT,
    assignee_response TEXT,
    responded_at TIMESTAMPTZ,
    reminder_count INTEGER NOT NULL DEFAULT 0,
    last_reminded_at TIMESTAMPTZ,
    is_demo BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_acquisition_tasks_lookup
    ON public.acquisition_tasks (is_demo, status, due_at ASC);

CREATE INDEX IF NOT EXISTS idx_acquisition_tasks_actors
    ON public.acquisition_tasks (is_demo, assigned_to, created_by);

ALTER TABLE public.acquisition_tasks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "acquisition_tasks_select" ON public.acquisition_tasks;
CREATE POLICY "acquisition_tasks_select"
    ON public.acquisition_tasks FOR SELECT
    TO authenticated
    USING (
        public.is_approved_user()
        AND (
            is_demo = TRUE
            OR public.current_pharma_role() IN ('super_admin', 'sales_manager')
            OR LOWER(TRIM(assigned_to)) = LOWER(TRIM(public.current_exec_name()))
            OR LOWER(TRIM(created_by)) = LOWER(TRIM(public.current_exec_name()))
        )
    );

DROP POLICY IF EXISTS "acquisition_tasks_insert" ON public.acquisition_tasks;
CREATE POLICY "acquisition_tasks_insert"
    ON public.acquisition_tasks FOR INSERT
    TO authenticated
    WITH CHECK (
        public.is_approved_user()
        AND (is_demo = TRUE OR public.has_leads_workspace_access())
    );

DROP POLICY IF EXISTS "acquisition_tasks_update" ON public.acquisition_tasks;
CREATE POLICY "acquisition_tasks_update"
    ON public.acquisition_tasks FOR UPDATE
    TO authenticated
    USING (
        public.is_approved_user()
        AND (
            is_demo = TRUE
            OR public.current_pharma_role() IN ('super_admin', 'sales_manager')
            OR LOWER(TRIM(assigned_to)) = LOWER(TRIM(public.current_exec_name()))
            OR LOWER(TRIM(created_by)) = LOWER(TRIM(public.current_exec_name()))
        )
    )
    WITH CHECK (
        public.is_approved_user()
        AND (
            is_demo = TRUE
            OR public.current_pharma_role() IN ('super_admin', 'sales_manager')
            OR LOWER(TRIM(assigned_to)) = LOWER(TRIM(public.current_exec_name()))
            OR LOWER(TRIM(created_by)) = LOWER(TRIM(public.current_exec_name()))
        )
    );

DROP POLICY IF EXISTS "acquisition_tasks_delete" ON public.acquisition_tasks;
CREATE POLICY "acquisition_tasks_delete"
    ON public.acquisition_tasks FOR DELETE
    TO authenticated
    USING (
        public.is_approved_user()
        AND public.current_pharma_role() IN ('super_admin', 'sales_manager')
    );

-- ============================================================================
-- 4. GLOBAL UNIFIED PARTY & LEAD SEARCH RPC (`search_leads_and_clients`)
-- ============================================================================

DROP FUNCTION IF EXISTS public.search_leads_and_clients(TEXT, BOOLEAN);

CREATE OR REPLACE FUNCTION public.search_leads_and_clients(
    p_query TEXT,
    p_is_demo BOOLEAN DEFAULT FALSE
)
RETURNS TABLE (
    entity_type TEXT,
    id UUID,
    code TEXT,
    firm_name TEXT,
    contact_person TEXT,
    phone TEXT,
    district TEXT,
    state TEXT,
    stage_or_status TEXT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_q TEXT := TRIM(COALESCE(p_query, ''));
    v_digits TEXT := regexp_replace(v_q, '\D', '', 'g');
BEGIN
    IF v_q = '' THEN
        RETURN QUERY
        SELECT
            'LEAD'::TEXT AS entity_type,
            l.id,
            l.lead_code AS code,
            l.firm_name,
            l.contact_person,
            l.phone_normalized AS phone,
            l.district,
            l.state,
            l.stage AS stage_or_status
        FROM public.leads l
        WHERE l.is_demo = COALESCE(p_is_demo, FALSE)
          AND l.stage NOT IN ('Lost')
        ORDER BY l.updated_at DESC
        LIMIT 10;
        RETURN;
    END IF;

    RETURN QUERY
    (
        SELECT
            'LEAD'::TEXT AS entity_type,
            l.id,
            l.lead_code AS code,
            l.firm_name,
            l.contact_person,
            l.phone_normalized AS phone,
            l.district,
            l.state,
            l.stage AS stage_or_status
        FROM public.leads l
        WHERE l.is_demo = COALESCE(p_is_demo, FALSE)
          AND (
              l.firm_name ILIKE ('%' || v_q || '%')
              OR l.contact_person ILIKE ('%' || v_q || '%')
              OR l.lead_code ILIKE ('%' || v_q || '%')
              OR (v_digits <> '' AND l.phone_normalized LIKE ('%' || v_digits || '%'))
          )
        ORDER BY l.updated_at DESC
        LIMIT 8
    )
    UNION ALL
    (
        SELECT
            'CLIENT'::TEXT AS entity_type,
            c.id,
            COALESCE(c.gstin, 'PARTNER')::TEXT AS code,
            COALESCE(c.firm_name, c.name)::TEXT AS firm_name,
            COALESCE(c.person_name, COALESCE(c.firm_name, c.name))::TEXT AS contact_person,
            regexp_replace(COALESCE(c.contact, ''), '\D', '', 'g')::TEXT AS phone,
            COALESCE(c.district, '')::TEXT AS district,
            COALESCE(c.state, '')::TEXT AS state,
            COALESCE(c.monopoly_status, 'Partner')::TEXT AS stage_or_status
        FROM public.customers c
        WHERE COALESCE(c.tier, 'Bronze') <> 'Dead'
          AND (
              COALESCE(c.firm_name, c.name) ILIKE ('%' || v_q || '%')
              OR COALESCE(c.person_name, '') ILIKE ('%' || v_q || '%')
              OR (v_digits <> '' AND regexp_replace(COALESCE(c.contact, ''), '\D', '', 'g') LIKE ('%' || v_digits || '%'))
          )
        ORDER BY c.last_updated DESC NULLS LAST
        LIMIT 7
    )
    LIMIT 15;
END;
$$;

GRANT EXECUTE ON FUNCTION public.search_leads_and_clients(TEXT, BOOLEAN) TO authenticated;

-- ============================================================================
-- 5. SEED DEMO TARGETS, CALL DURATIONS & TWO-WAY TASKS (`is_demo = TRUE`)
-- ============================================================================

DO $$
DECLARE
    v_curr_month TEXT := TO_CHAR(NOW(), 'YYYY-MM');
BEGIN
    -- 5A. Executive Monthly Quotas for December 2026 (+ current month fallback)
    INSERT INTO public.acquisition_targets (month_key, executive_name, target_revenue, target_conversions, is_demo)
    VALUES
        ('2026-12', 'Sneha M.', 600000, 5, TRUE),
        ('2026-12', 'Arjun V.', 500000, 4, TRUE),
        ('2026-12', 'Rajesh K.', 500000, 4, TRUE),
        ('2026-12', 'Sneha M.', 600000, 5, FALSE),
        ('2026-12', 'Arjun V.', 500000, 4, FALSE),
        ('2026-12', 'Rajesh K.', 500000, 4, FALSE)
    ON CONFLICT (month_key, executive_name, is_demo) DO NOTHING;

    IF v_curr_month <> '2026-12' THEN
        INSERT INTO public.acquisition_targets (month_key, executive_name, target_revenue, target_conversions, is_demo)
        VALUES
            (v_curr_month, 'Sneha M.', 600000, 5, TRUE),
            (v_curr_month, 'Arjun V.', 500000, 4, TRUE),
            (v_curr_month, 'Rajesh K.', 500000, 4, TRUE),
            (v_curr_month, 'Sneha M.', 600000, 5, FALSE),
            (v_curr_month, 'Arjun V.', 500000, 4, FALSE),
            (v_curr_month, 'Rajesh K.', 500000, 4, FALSE)
        ON CONFLICT (month_key, executive_name, is_demo) DO NOTHING;
    END IF;

    -- 5B. Backfill realistic talk-time (95-540s) on seeded demo connected calls
    UPDATE public.lead_activities
       SET duration_seconds = 95 + ((ABS(('x' || SUBSTR(MD5(id::text), 1, 6))::bit(24)::int)) % 445),
           is_connected = TRUE
     WHERE is_demo = TRUE
       AND activity_type = 'Call'
       AND duration_seconds = 0
       AND COALESCE(outcome, '') !~* 'busy|no answer|not qualified|lost|voicemail';

    -- 5C. Seed 8 realistic Acquisition Tasks & Management Escalations (`is_demo = TRUE`)
    IF NOT EXISTS (SELECT 1 FROM public.acquisition_tasks WHERE is_demo = TRUE) THEN
        INSERT INTO public.acquisition_tasks (
            title, description, priority, due_at, status, created_by, assigned_to,
            entity_type, entity_name, entity_phone, assignee_response, responded_at,
            reminder_count, last_reminded_at, is_demo
        ) VALUES
        (
            'Approve 10+2 Intro Scheme on Doaba Opening Order',
            'Prospect committed ₹1.85L initial ortho-gastro order if extra 10+2 scheme is approved for Karnal monopoly launch.',
            'High',
            NOW() + INTERVAL '2 hours',
            'Pending',
            'Sneha M.',
            'Management',
            'LEAD',
            'Doaba Healthcare Distributors',
            '9815423019',
            NULL,
            NULL,
            1,
            NOW() - INTERVAL '35 minutes',
            TRUE
        ),
        (
            'Verify DL 20B/21B Renewal Receipt & Clear ₹1.2L Dispatch',
            'Form 21B renewal challan uploaded; needs compliance greenlight so Chandigarh hub ships sample + opening billing today.',
            'High',
            NOW() - INTERVAL '3 hours',
            'In Progress',
            'Arjun V.',
            'Accounts',
            'LEAD',
            'Awadh Medicos & Agencies',
            '9415022871',
            NULL,
            NULL,
            1,
            NOW() - INTERVAL '90 minutes',
            TRUE
        ),
        (
            'Written District Monopoly Stamp Letter Sign-off — Ambala',
            'Ambala Cantt syndicate finalizing ₹1.95L first indent; requested signed 100% Monopoly addendum PDF.',
            'High',
            NOW() + INTERVAL '4 hours',
            'Replied / Approved',
            'Sneha M.',
            'Management',
            'LEAD',
            'Ambala Pharma Syndicate',
            '9896044321',
            'Approved! Monopoly addendum PDF uploaded to Vault. Share with 72h lock priority.',
            NOW() - INTERVAL '45 minutes',
            0,
            NULL,
            TRUE
        ),
        (
            'Collect Trackon AWB & Share Tracking Link for Visual Aid Kit',
            'Confirm sample box dispatch docket for Sahyadri Curewell and send live courier link on WhatsApp.',
            'Medium',
            NOW() - INTERVAL '2 hours',
            'Pending',
            'Rajesh K.',
            'Sneha M.',
            'LEAD',
            'Sahyadri Curewell Pharma',
            '9823011458',
            NULL,
            NULL,
            0,
            NULL,
            TRUE
        ),
        (
            'Send Custom Cardiac-Diabetic Rate Card Sheet (PTS Net Rates)',
            'Prepare Telmisartan + Metformin SR comparative PTR/PTS comparison sheet before 5 PM callback.',
            'High',
            NOW() + INTERVAL '90 minutes',
            'Pending',
            'Management',
            'Sneha M.',
            'LEAD',
            'Malwa Pharma Distributors',
            '9814088772',
            NULL,
            NULL,
            0,
            NULL,
            TRUE
        ),
        (
            'Follow-Up Callback on Non-Monopoly Pricing & 15-Day First Bill Waiver',
            'District partner requested clarity on promotional kit allowance for 2nd expansion order.',
            'Medium',
            NOW() + INTERVAL '5 hours',
            'Pending',
            'Sneha M.',
            'Arjun V.',
            'LEAD',
            'Narmada Health Agencies',
            '9826012345',
            NULL,
            NULL,
            0,
            NULL,
            TRUE
        ),
        (
            'Confirm Opening GST E-Invoice & MR Bag Stock Allocation',
            'Onboarded partner awaiting initial promo kit count confirmation from dispatch desk.',
            'Low',
            NOW() - INTERVAL '1 day',
            'Completed',
            'Rajesh K.',
            'Accounts',
            'CLIENT',
            'Surya Meditech Agencies',
            '9876543210',
            'Dispatched 2 MR bags + Visual Aid via Blue Dart (LR #BD449201).',
            NOW() - INTERVAL '18 hours',
            0,
            NULL,
            TRUE
        ),
        (
            'Special Freight Rebate Approval for North-East Sample Air-Cargo',
            'Seeking 50% air-freight subsidy for urgent Guwahati starter visual aid kit.',
            'Medium',
            NOW() + INTERVAL '6 hours',
            'Replied / Approved',
            'Rajesh K.',
            'Management',
            'LEAD',
            'Brahmaputra Lifecare',
            '9435019283',
            'Approved air-cargo dispatch up to ₹1,200 subsidy for qualified 20B/21B distributors.',
            NOW() - INTERVAL '2 hours',
            0,
            NULL,
            TRUE
        );
    END IF;
END $$;

COMMIT;
