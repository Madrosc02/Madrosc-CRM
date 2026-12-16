-- ============================================================================
-- MADROSC CRM — SINGLE-LINK MULTI-WORKSPACE ISOLATION & ATOMIC HANDOVER
-- Target Supabase project: uxstrrdgyqdrcrpqtkwq
-- Builds cleanly on phase2_leads_engine.sql & phase2_portal_access.sql
-- Safe, additive, and idempotent.
-- ============================================================================

BEGIN;

-- 1. Extend public.leads with Conversion Attribution & CRM Handover Executive
ALTER TABLE IF EXISTS public.leads
    ADD COLUMN IF NOT EXISTS converted_by TEXT,
    ADD COLUMN IF NOT EXISTS allocated_crm_executive TEXT;

-- 2. Add `workspace_access` to public.user_roles ('partner_crm', 'leads_acquisition', 'both')
DO $$ BEGIN
    ALTER TABLE public.user_roles
        ADD COLUMN workspace_access TEXT NOT NULL DEFAULT 'partner_crm'
        CHECK (workspace_access IN ('partner_crm', 'leads_acquisition', 'both'));
EXCEPTION
    WHEN duplicate_column THEN NULL;
END $$;

-- Backfill workspace_access cleanly from portal_access, enterprise_role, legacy role, and primary owner
UPDATE public.user_roles
SET workspace_access = CASE
    WHEN LOWER(email) = 'mirmehrajahmad31@gmail.com' THEN 'both'
    WHEN role::text = 'admin' OR enterprise_role = 'super_admin' THEN 'both'
    WHEN COALESCE(portal_access, '') = 'both' THEN 'both'
    WHEN COALESCE(portal_access, '') = 'acquisition_portal' THEN 'leads_acquisition'
    ELSE 'partner_crm'
END;

-- Keep primary owner permanently unlocked across both workspaces
CREATE OR REPLACE FUNCTION public.protect_primary_owner_role()
RETURNS TRIGGER AS $$
BEGIN
    IF LOWER(OLD.email) = 'mirmehrajahmad31@gmail.com' THEN
        NEW.role := 'admin';
        NEW.enterprise_role := 'super_admin';
        NEW.status := 'approved';
        NEW.is_approved := true;
        NEW.portal_access := 'both';
        NEW.workspace_access := 'both';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS trg_protect_primary_owner_role ON public.user_roles;
CREATE TRIGGER trg_protect_primary_owner_role
    BEFORE UPDATE ON public.user_roles
    FOR EACH ROW
    EXECUTE FUNCTION public.protect_primary_owner_role();

-- 3. Strengthen RLS on leads, lead_activities, and lead_sample_dispatches
CREATE OR REPLACE FUNCTION public.can_view_all_leads()
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_role TEXT;
    v_legacy TEXT;
    v_ws TEXT;
BEGIN
    SELECT ur.enterprise_role, ur.role::text, ur.workspace_access
      INTO v_role, v_legacy, v_ws
      FROM public.user_roles ur
     WHERE ur.user_id = auth.uid()
     LIMIT 1;

    RETURN (
        v_legacy = 'admin'
        OR v_role IN ('super_admin', 'sales_manager')
        OR v_ws = 'both'
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.has_leads_workspace_access()
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_ws TEXT;
    v_role TEXT;
    v_legacy TEXT;
BEGIN
    SELECT ur.workspace_access, ur.enterprise_role, ur.role::text
      INTO v_ws, v_role, v_legacy
      FROM public.user_roles ur
     WHERE ur.user_id = auth.uid()
     LIMIT 1;

    RETURN (
        v_legacy = 'admin'
        OR v_role = 'super_admin'
        OR COALESCE(v_ws, 'partner_crm') IN ('leads_acquisition', 'both')
    );
END;
$$;

DROP POLICY IF EXISTS "leads_rbac_select" ON public.leads;
CREATE POLICY "leads_rbac_select"
    ON public.leads FOR SELECT
    TO authenticated
    USING (
        public.is_approved_user()
        AND (
            is_demo = TRUE
            OR (
                public.has_leads_workspace_access()
                AND (
                    public.can_view_all_leads()
                    OR LOWER(TRIM(assigned_to)) = LOWER(TRIM(public.current_exec_name()))
                )
            )
        )
    );

DROP POLICY IF EXISTS "leads_rbac_insert" ON public.leads;
CREATE POLICY "leads_rbac_insert"
    ON public.leads FOR INSERT
    TO authenticated
    WITH CHECK (
        public.is_approved_user()
        AND (
            is_demo = TRUE
            OR (
                public.has_leads_workspace_access()
                AND (
                    public.can_view_all_leads()
                    OR LOWER(TRIM(assigned_to)) = LOWER(TRIM(public.current_exec_name()))
                )
            )
        )
    );

DROP POLICY IF EXISTS "leads_rbac_update" ON public.leads;
CREATE POLICY "leads_rbac_update"
    ON public.leads FOR UPDATE
    TO authenticated
    USING (
        public.is_approved_user()
        AND (
            is_demo = TRUE
            OR (
                public.has_leads_workspace_access()
                AND (
                    public.can_view_all_leads()
                    OR LOWER(TRIM(assigned_to)) = LOWER(TRIM(public.current_exec_name()))
                )
            )
        )
    )
    WITH CHECK (
        public.is_approved_user()
        AND (
            is_demo = TRUE
            OR (
                public.has_leads_workspace_access()
                AND (
                    public.can_view_all_leads()
                    OR LOWER(TRIM(assigned_to)) = LOWER(TRIM(public.current_exec_name()))
                )
            )
        )
    );

DROP POLICY IF EXISTS "leads_rbac_delete" ON public.leads;
CREATE POLICY "leads_rbac_delete"
    ON public.leads FOR DELETE
    TO authenticated
    USING (
        public.is_approved_user()
        AND public.can_view_all_leads()
    );

DROP POLICY IF EXISTS "lead_activities_rbac_all" ON public.lead_activities;
CREATE POLICY "lead_activities_rbac_all"
    ON public.lead_activities FOR ALL
    TO authenticated
    USING (
        public.is_approved_user()
        AND EXISTS (
            SELECT 1 FROM public.leads l
             WHERE l.id = lead_activities.lead_id
               AND (
                   l.is_demo = TRUE
                   OR (
                       public.has_leads_workspace_access()
                       AND (
                           public.can_view_all_leads()
                           OR LOWER(TRIM(l.assigned_to)) = LOWER(TRIM(public.current_exec_name()))
                       )
                   )
               )
        )
    )
    WITH CHECK (
        public.is_approved_user()
        AND EXISTS (
            SELECT 1 FROM public.leads l
             WHERE l.id = lead_activities.lead_id
               AND (
                   l.is_demo = TRUE
                   OR (
                       public.has_leads_workspace_access()
                       AND (
                           public.can_view_all_leads()
                           OR LOWER(TRIM(l.assigned_to)) = LOWER(TRIM(public.current_exec_name()))
                       )
                   )
               )
        )
    );

DROP POLICY IF EXISTS "lead_sample_dispatches_rbac_all" ON public.lead_sample_dispatches;
CREATE POLICY "lead_sample_dispatches_rbac_all"
    ON public.lead_sample_dispatches FOR ALL
    TO authenticated
    USING (
        public.is_approved_user()
        AND EXISTS (
            SELECT 1 FROM public.leads l
             WHERE l.id = lead_sample_dispatches.lead_id
               AND (
                   l.is_demo = TRUE
                   OR (
                       public.has_leads_workspace_access()
                       AND (
                           public.can_view_all_leads()
                           OR LOWER(TRIM(l.assigned_to)) = LOWER(TRIM(public.current_exec_name()))
                       )
                   )
               )
        )
    )
    WITH CHECK (
        public.is_approved_user()
        AND EXISTS (
            SELECT 1 FROM public.leads l
             WHERE l.id = lead_sample_dispatches.lead_id
               AND (
                   l.is_demo = TRUE
                   OR (
                       public.has_leads_workspace_access()
                       AND (
                           public.can_view_all_leads()
                           OR LOWER(TRIM(l.assigned_to)) = LOWER(TRIM(public.current_exec_name()))
                       )
                   )
               )
        )
    );

-- 4. Cost-Masked Pitch Catalog RPC for Acquisition Reps (no purchase_rate, vendor_name, or margin columns)
CREATE OR REPLACE FUNCTION public.fetch_pitch_catalog_products()
RETURNS TABLE (
    id UUID,
    brand_name TEXT,
    composition TEXT,
    mrp NUMERIC,
    packing TEXT,
    segment TEXT,
    hsn_code TEXT,
    gst_percentage NUMERIC,
    clinical_uses TEXT[],
    lifecycle_tag TEXT,
    peak_season_months TEXT[],
    status TEXT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT
        p.id,
        p.brand_name,
        p.composition,
        p.mrp,
        p.packing,
        p.segment,
        p.hsn_code,
        p.gst_percentage,
        p.clinical_uses,
        p.lifecycle_tag,
        p.peak_season_months,
        p.status
    FROM public.products p
    WHERE COALESCE(p.status, 'Active') = 'Active'
    ORDER BY p.brand_name ASC;
$$;

-- 5. Enhanced Atomic Handover RPC (`convert_lead_to_client`)
-- Accepts p_allocated_crm_executive & p_converted_by, creates welcome onboarding task, and preserves ROI attribution
CREATE OR REPLACE FUNCTION public.convert_lead_to_client(
    p_lead_id UUID,
    p_gstin TEXT,
    p_dl_20b_number TEXT,
    p_dl_20b_expiry DATE,
    p_dl_21b_number TEXT,
    p_dl_21b_expiry DATE,
    p_state TEXT,
    p_district TEXT,
    p_territory_lock_type TEXT,
    p_credit_limit NUMERIC DEFAULT 300000,
    p_credit_days INTEGER DEFAULT 30,
    p_payment_terms TEXT DEFAULT 'NEFT',
    p_admin_override BOOLEAN DEFAULT FALSE,
    p_actor_email TEXT DEFAULT NULL,
    p_actor_name TEXT DEFAULT NULL,
    p_allocated_crm_executive TEXT DEFAULT 'Sneha M.',
    p_converted_by TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_lead public.leads%ROWTYPE;
    v_gstin TEXT := UPPER(TRIM(COALESCE(p_gstin, '')));
    v_dl20b TEXT := TRIM(COALESCE(p_dl_20b_number, ''));
    v_dl21b TEXT := TRIM(COALESCE(p_dl_21b_number, ''));
    v_state TEXT := TRIM(COALESCE(p_state, ''));
    v_district TEXT := TRIM(COALESCE(p_district, ''));
    v_lock_type TEXT := CASE WHEN LOWER(TRIM(COALESCE(p_territory_lock_type, ''))) = 'monopoly' THEN 'Monopoly' ELSE 'Non-Monopoly' END;
    v_allocated_exec TEXT := COALESCE(NULLIF(TRIM(p_allocated_crm_executive), ''), 'Sneha M.');
    v_converted_by TEXT;
    v_is_super_admin BOOLEAN := FALSE;
    v_conflict_client TEXT;
    v_new_client_id UUID;
    v_tags TEXT[];
    v_act RECORD;
    v_actor_email TEXT;
    v_actor_name TEXT;
    v_dl_earliest DATE;
BEGIN
    SELECT * INTO v_lead
      FROM public.leads
     WHERE id = p_lead_id
     FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Lead % not found', p_lead_id;
    END IF;

    IF v_lead.stage = 'Converted' THEN
        RAISE EXCEPTION 'Lead % is already converted to client %', v_lead.lead_code, v_lead.converted_client_id;
    END IF;

    IF v_state = '' OR v_district = '' THEN
        RAISE EXCEPTION 'State and District are mandatory to convert a franchise partner';
    END IF;

    -- Verify Super Admin status if admin_override is requested
    SELECT EXISTS (
        SELECT 1 FROM public.user_roles ur
         WHERE ur.user_id = auth.uid()
           AND (ur.enterprise_role = 'super_admin' OR ur.role = 'admin')
    ) INTO v_is_super_admin;

    IF NOT COALESCE(p_admin_override, FALSE) THEN
        IF v_gstin !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$' THEN
            RAISE EXCEPTION 'Valid 15-character GSTIN is required before onboarding (got: %)', COALESCE(NULLIF(v_gstin, ''), 'empty');
        END IF;
        IF v_dl20b = '' OR v_dl21b = '' THEN
            RAISE EXCEPTION 'Both Drug License Form 20B and Form 21B numbers are required';
        END IF;
    ELSIF NOT v_is_super_admin THEN
        RAISE EXCEPTION 'Only Super Admin can override statutory GSTIN/DL compliance gates';
    END IF;

    -- Territory Monopoly conflict guard against active clients
    IF v_lock_type = 'Monopoly' THEN
        SELECT COALESCE(c.firm_name, c.name)
          INTO v_conflict_client
          FROM public.customers c
         WHERE COALESCE(c.tier, 'Bronze') <> 'Dead'
           AND c.monopoly_status = 'Monopoly'
           AND LOWER(TRIM(c.state)) = LOWER(v_state)
           AND public.normalize_district_key(c.district) = public.normalize_district_key(v_district)
         LIMIT 1;

        IF v_conflict_client IS NULL THEN
            SELECT COALESCE(c.firm_name, c.name)
              INTO v_conflict_client
              FROM public.customer_territories ct
              JOIN public.customers c ON c.id = ct.customer_id
             WHERE COALESCE(c.tier, 'Bronze') <> 'Dead'
               AND ct.monopoly_status = 'Monopoly'
               AND LOWER(TRIM(ct.state)) = LOWER(v_state)
               AND public.normalize_district_key(ct.district) = public.normalize_district_key(v_district)
             LIMIT 1;
        END IF;

        IF v_conflict_client IS NOT NULL THEN
            RAISE EXCEPTION 'Territory conflict: % already holds active Monopoly rights in %, %',
                v_conflict_client, v_district, v_state;
        END IF;
    END IF;

    -- Resolve actor info
    SELECT COALESCE(NULLIF(TRIM(p_actor_email), ''), ur.email, 'system@madroscpharma.in'),
           COALESCE(NULLIF(TRIM(p_actor_name), ''), ur.name, v_lead.assigned_to)
      INTO v_actor_email, v_actor_name
      FROM public.user_roles ur
     WHERE ur.user_id = auth.uid()
     LIMIT 1;

    v_actor_email := COALESCE(v_actor_email, COALESCE(NULLIF(TRIM(p_actor_email), ''), 'system@madroscpharma.in'));
    v_actor_name := COALESCE(v_actor_name, COALESCE(NULLIF(TRIM(p_actor_name), ''), v_lead.assigned_to));
    v_converted_by := COALESCE(NULLIF(TRIM(p_converted_by), ''), v_lead.assigned_to, v_actor_name);

    v_tags := ARRAY[
        FORMAT('Owner:%s', v_allocated_exec),
        FORMAT('CreditLimit:%s', COALESCE(p_credit_limit, 300000)),
        FORMAT('CreditDays:%s', COALESCE(p_credit_days, 30)),
        FORMAT('Source:%s', v_lead.source),
        FORMAT('LeadCode:%s', v_lead.lead_code),
        FORMAT('NewPartnerHandover:%s', TO_CHAR(NOW(), 'YYYY-MM-DD'))
    ];

    IF v_dl20b <> '' THEN
        v_tags := ARRAY_APPEND(v_tags, FORMAT('DL20BNo:%s', v_dl20b));
    END IF;
    IF v_dl21b <> '' THEN
        v_tags := ARRAY_APPEND(v_tags, FORMAT('DL21BNo:%s', v_dl21b));
    END IF;
    IF v_gstin <> '' THEN
        v_tags := ARRAY_APPEND(v_tags, FORMAT('GSTIN:%s', v_gstin));
    END IF;
    IF COALESCE(ARRAY_LENGTH(v_lead.interested_segments, 1), 0) > 0 THEN
        v_tags := v_tags || v_lead.interested_segments;
    END IF;

    v_dl_earliest := COALESCE(LEAST(p_dl_20b_expiry, p_dl_21b_expiry), p_dl_20b_expiry, p_dl_21b_expiry);

    INSERT INTO public.customers (
        name,
        firm_name,
        person_name,
        email,
        contact,
        alternate_contact,
        avatar,
        tier,
        monopoly_status,
        state,
        district,
        city,
        gstin,
        dl_expiry_date,
        dl_20b_expiry,
        dl_21b_expiry,
        agreement_signed,
        agreement_status,
        covered_divisions,
        monthly_potential,
        preferred_payment_mode,
        sales_this_month,
        avg_6_mo_sales,
        outstanding_balance,
        days_since_last_order,
        tags,
        last_updated
    ) VALUES (
        v_lead.firm_name,
        v_lead.firm_name,
        v_lead.contact_person,
        v_lead.email,
        v_lead.phone_normalized,
        v_lead.alternate_phone,
        FORMAT('https://i.pravatar.cc/150?u=%s', v_lead.id),
        'Bronze',
        v_lock_type,
        v_state,
        v_district,
        v_lead.city_town,
        NULLIF(v_gstin, ''),
        v_dl_earliest,
        p_dl_20b_expiry,
        p_dl_21b_expiry,
        TRUE,
        'Signed',
        COALESCE(v_lead.interested_segments, '{}'),
        COALESCE(v_lead.expected_first_order_value, 0),
        COALESCE(NULLIF(TRIM(p_payment_terms), ''), 'NEFT'),
        0,
        0,
        0,
        0,
        v_tags,
        NOW()
    )
    RETURNING id INTO v_new_client_id;

    -- Primary territory entry
    INSERT INTO public.customer_territories (customer_id, state, district, monopoly_status)
    VALUES (v_new_client_id, v_state, v_district, v_lock_type);

    -- Copy pre-conversion lead_activities into client remarks timeline
    FOR v_act IN
        SELECT activity_type, outcome, notes, performed_by, created_at
          FROM public.lead_activities
         WHERE lead_id = p_lead_id
         ORDER BY created_at ASC
    LOOP
        INSERT INTO public.remarks (customer_id, remark, "user", timestamp, sentiment)
        VALUES (
            v_new_client_id,
            FORMAT('[Pre-Conversion %s%s] %s',
                v_act.activity_type,
                CASE WHEN v_act.outcome IS NOT NULL THEN ' · ' || v_act.outcome ELSE '' END,
                COALESCE(v_act.notes, 'Touchpoint logged prior to onboarding')
            ),
            COALESCE(v_act.performed_by, v_converted_by),
            v_act.created_at,
            'Positive'
        );
    END LOOP;

    -- Log handover remark
    INSERT INTO public.remarks (customer_id, remark, "user", timestamp, sentiment)
    VALUES (
        v_new_client_id,
        FORMAT('Handover from Acquisition (%s · %s): Converted by %s, allocated to Partner CRM Executive %s. %s rights in %s, %s · Opening Credit Limit ₹%s (%sd %s).',
            v_lead.lead_code,
            v_lead.source,
            v_converted_by,
            v_allocated_exec,
            v_lock_type,
            v_district,
            v_state,
            TO_CHAR(COALESCE(p_credit_limit, 300000), 'FM99,99,99,990'),
            COALESCE(p_credit_days, 30),
            COALESCE(p_payment_terms, 'NEFT')
        ),
        v_actor_name,
        NOW(),
        'Positive'
    );

    -- Create onboarding follow-up task for the allocated Partner CRM executive
    INSERT INTO public.tasks (
        customer_id,
        customer_name,
        task,
        due_date,
        completed,
        task_type,
        priority,
        assigned_executive
    ) VALUES (
        v_new_client_id,
        v_lead.firm_name,
        FORMAT('[TaskType:General Follow-Up | Priority:High | Exec:%s] New Partner Onboarded — Welcome Call & First Order Setup (%s, %s)',
            v_allocated_exec,
            v_district,
            v_state
        ),
        NOW() + INTERVAL '4 hours',
        FALSE,
        'General Follow-Up',
        'High',
        v_allocated_exec
    );

    -- Lock the lead as Converted & read-only, preserving converted_by for Acquisition ROI
    UPDATE public.leads
       SET stage = 'Converted',
           converted_client_id = v_new_client_id,
           converted_at = NOW(),
           converted_by = v_converted_by,
           allocated_crm_executive = v_allocated_exec,
           territory_lock_type = v_lock_type,
           state = v_state,
           district = v_district,
           gstin = COALESCE(NULLIF(v_gstin, ''), gstin),
           dl_20b_number = COALESCE(NULLIF(v_dl20b, ''), dl_20b_number),
           dl_20b_expiry = COALESCE(p_dl_20b_expiry, dl_20b_expiry),
           dl_21b_number = COALESCE(NULLIF(v_dl21b, ''), dl_21b_number),
           dl_21b_expiry = COALESCE(p_dl_21b_expiry, dl_21b_expiry),
           license_readiness = CASE WHEN v_gstin <> '' AND v_dl20b <> '' AND v_dl21b <> '' THEN 'Verified 20B/21B + GST' ELSE license_readiness END,
           monopoly_reserved_until = NULL,
           updated_at = NOW()
     WHERE id = p_lead_id;

    INSERT INTO public.lead_activities (lead_id, activity_type, outcome, notes, performed_by, is_demo)
    VALUES (
        p_lead_id,
        'Stage Change',
        'Converted',
        FORMAT('Converted by %s and handed over to Partner CRM Executive %s (%s in %s, %s).',
            v_converted_by, v_allocated_exec, v_lock_type, v_district, v_state),
        v_actor_name,
        v_lead.is_demo
    );

    INSERT INTO public.admin_audit_logs (
        actor_email,
        actor_name,
        action_category,
        action_title,
        target_record,
        details,
        severity
    ) VALUES (
        v_actor_email,
        v_actor_name,
        'Monopoly Territory',
        FORMAT('Lead Converted & Handed Over (%s)', v_lock_type),
        FORMAT('%s (%s)', v_lead.firm_name, v_lead.lead_code),
        FORMAT('Promoted lead %s to partner %s in %s, %s (%s). Converted by %s; allocated to %s with ₹%s credit limit.%s',
            v_lead.lead_code,
            v_new_client_id,
            v_district,
            v_state,
            v_lock_type,
            v_converted_by,
            v_allocated_exec,
            TO_CHAR(COALESCE(p_credit_limit, 300000), 'FM99,99,99,990'),
            CASE WHEN p_admin_override THEN ' [Super Admin Compliance Override]' ELSE '' END
        ),
        CASE WHEN p_admin_override THEN 'warning' ELSE 'info' END
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'lead_id', p_lead_id,
        'client_id', v_new_client_id,
        'firm_name', v_lead.firm_name,
        'state', v_state,
        'district', v_district,
        'territory_lock_type', v_lock_type,
        'allocated_crm_executive', v_allocated_exec,
        'converted_by', v_converted_by
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.can_view_all_leads() TO authenticated;
GRANT EXECUTE ON FUNCTION public.has_leads_workspace_access() TO authenticated;
GRANT EXECUTE ON FUNCTION public.fetch_pitch_catalog_products() TO authenticated;
GRANT EXECUTE ON FUNCTION public.convert_lead_to_client(UUID, TEXT, TEXT, DATE, TEXT, DATE, TEXT, TEXT, TEXT, NUMERIC, INTEGER, TEXT, BOOLEAN, TEXT, TEXT, TEXT, TEXT) TO authenticated;

COMMIT;
