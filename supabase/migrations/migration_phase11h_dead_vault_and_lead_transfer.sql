-- ============================================================================
-- PHASE 11H: STRICT DEAD LEADS VAULT ISOLATION + ATOMIC EXECUTIVE LEAD TRANSFER
-- Target Supabase project: uxstrrdgyqdrcrpqtkwq
-- STRICTLY ADDITIVE & IDEMPOTENT (ZERO DROP TABLE, ZERO TRUNCATE, ZERO DELETE).
-- Safe to run multiple times in Supabase SQL Editor.
-- ============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. TRANSFER, REACTIVATION & DEAD RE-INQUIRY COLUMNS ON public.leads
-- ----------------------------------------------------------------------------
ALTER TABLE IF EXISTS public.leads
    ADD COLUMN IF NOT EXISTS transferred_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS transferred_from TEXT,
    ADD COLUMN IF NOT EXISTS transferred_by TEXT,
    ADD COLUMN IF NOT EXISTS transfer_reason TEXT,
    ADD COLUMN IF NOT EXISTS reactivated_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS reactivated_by TEXT,
    ADD COLUMN IF NOT EXISTS pending_reinquiry_alert BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS pending_reinquiry_note TEXT;

CREATE INDEX IF NOT EXISTS idx_leads_transferred_at
    ON public.leads (assigned_to, transferred_at DESC)
    WHERE transferred_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_leads_pending_reinquiry
    ON public.leads (pending_reinquiry_alert)
    WHERE pending_reinquiry_alert = TRUE;

-- ----------------------------------------------------------------------------
-- 2. AUTHORIZATION HELPER FOR LEAD TRANSFER (OWNER + MANAGERS + DELEGATED REPS)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.can_user_transfer_leads()
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_email TEXT := LOWER(COALESCE(auth.jwt() ->> 'email', ''));
    v_ok BOOLEAN := FALSE;
BEGIN
    IF v_uid IS NULL THEN
        RETURN FALSE;
    END IF;

    IF v_email = 'mirmehrajahmad31@gmail.com' OR public.is_super_admin_user() OR public.can_view_all_leads() THEN
        RETURN TRUE;
    END IF;

    SELECT EXISTS (
        SELECT 1
          FROM public.user_roles ur
         WHERE ur.user_id = v_uid
           AND COALESCE((to_jsonb(ur)->>'is_active')::BOOLEAN, TRUE) = TRUE
           AND LOWER(COALESCE(to_jsonb(ur)->>'status', 'approved')) = 'approved'
           AND LOWER(COALESCE(to_jsonb(ur)->>'workspace_access', to_jsonb(ur)->>'portal_access', 'partner_crm')) IN ('leads_acquisition', 'both')
           AND (
               COALESCE((to_jsonb(ur)->'user_authorities'->>'can_reassign_leads')::BOOLEAN, FALSE) = TRUE
               OR COALESCE((to_jsonb(ur)->'user_authorities'->>'can_transfer_team_leads')::BOOLEAN, FALSE) = TRUE
           )
    )
    INTO v_ok;

    RETURN COALESCE(v_ok, FALSE);
END;
$$;

CREATE OR REPLACE FUNCTION public.can_user_transfer_any_team_lead()
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_email TEXT := LOWER(COALESCE(auth.jwt() ->> 'email', ''));
    v_ok BOOLEAN := FALSE;
BEGIN
    IF v_uid IS NULL THEN
        RETURN FALSE;
    END IF;

    IF v_email = 'mirmehrajahmad31@gmail.com' OR public.is_super_admin_user() OR public.can_view_all_leads() THEN
        RETURN TRUE;
    END IF;

    SELECT EXISTS (
        SELECT 1
          FROM public.user_roles ur
         WHERE ur.user_id = v_uid
           AND COALESCE((to_jsonb(ur)->>'is_active')::BOOLEAN, TRUE) = TRUE
           AND LOWER(COALESCE(to_jsonb(ur)->>'status', 'approved')) = 'approved'
           AND LOWER(COALESCE(to_jsonb(ur)->>'workspace_access', to_jsonb(ur)->>'portal_access', 'partner_crm')) IN ('leads_acquisition', 'both')
           AND (
               COALESCE((to_jsonb(ur)->'user_authorities'->>'can_transfer_team_leads')::BOOLEAN, FALSE) = TRUE
               OR COALESCE((to_jsonb(ur)->'user_authorities'->>'can_reassign_leads')::BOOLEAN, FALSE) = TRUE
           )
    )
    INTO v_ok;

    RETURN COALESCE(v_ok, FALSE);
END;
$$;

GRANT EXECUTE ON FUNCTION public.can_user_transfer_leads() TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_user_transfer_any_team_lead() TO authenticated;

-- ----------------------------------------------------------------------------
-- 3. AUTOMATIC DB SAFEGUARD TRIGGERS WHEN A LEAD IS MARKED DEAD (`stage = 'Lost'`)
--    Guarantees dead leads NEVER linger in alarms, sequences, holds, or open tasks.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_leads_dead_before_cleanup()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF NEW.stage = 'Lost' AND COALESCE(OLD.stage, '') <> 'Lost' THEN
        NEW.next_followup_at := NULL;
        NEW.next_followup_note := NULL;
        NEW.monopoly_reserved_until := NULL;
        NEW.sequence_id := NULL;
        NEW.sequence_step := 0;
        NEW.marked_dead_at := COALESCE(NEW.marked_dead_at, NOW());
    END IF;
    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_leads_dead_after_close_tasks()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF NEW.stage = 'Lost' AND COALESCE(OLD.stage, '') <> 'Lost' THEN
        IF to_regclass('public.tasks') IS NOT NULL THEN
            UPDATE public.tasks
               SET completed = TRUE,
                   completed_at = NOW(),
                   completion_note = COALESCE(completion_note, 'Auto-closed: Lead marked Dead / Lost')
             WHERE lead_id = NEW.id
               AND COALESCE(completed, FALSE) = FALSE;
        END IF;

        IF to_regclass('public.acquisition_tasks') IS NOT NULL THEN
            UPDATE public.acquisition_tasks
               SET status = 'Completed',
                   assignee_response = COALESCE(assignee_response, 'Auto-closed: Lead marked Dead / Lost'),
                   responded_at = COALESCE(responded_at, NOW()),
                   updated_at = NOW()
             WHERE entity_type = 'LEAD'
               AND entity_id = NEW.id
               AND status <> 'Completed';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_leads_dead_before_cleanup ON public.leads;
CREATE TRIGGER trg_leads_dead_before_cleanup
    BEFORE UPDATE ON public.leads
    FOR EACH ROW
    EXECUTE FUNCTION public.fn_leads_dead_before_cleanup();

DROP TRIGGER IF EXISTS trg_leads_dead_after_close_tasks ON public.leads;
CREATE TRIGGER trg_leads_dead_after_close_tasks
    AFTER UPDATE ON public.leads
    FOR EACH ROW
    EXECUTE FUNCTION public.fn_leads_dead_after_close_tasks();

-- ----------------------------------------------------------------------------
-- 4. EXPLICIT DEAD-LEAD REACTIVATION RPC (`public.reactivate_dead_lead`)
--    ONLY way a Dead lead re-enters active pipelines & calling queues.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reactivate_dead_lead(
    p_lead_id UUID,
    p_target_stage TEXT DEFAULT 'Qualified',
    p_reason TEXT DEFAULT NULL,
    p_assign_to TEXT DEFAULT NULL,
    p_next_followup_at TIMESTAMPTZ DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_lead public.leads%ROWTYPE;
    v_actor_name TEXT := 'Team';
    v_exec_name TEXT := '';
    v_target_stage TEXT := COALESCE(NULLIF(TRIM(p_target_stage), ''), 'Qualified');
    v_next_exec TEXT;
    v_followup TIMESTAMPTZ := COALESCE(p_next_followup_at, NOW() + INTERVAL '2 hours');
    v_ist_str TEXT := TO_CHAR(NOW() AT TIME ZONE 'Asia/Kolkata', 'DD Mon YYYY, HH12:MI AM') || ' IST';
    v_reason TEXT := NULLIF(TRIM(COALESCE(p_reason, '')), '');
    v_note TEXT;
BEGIN
    IF v_uid IS NULL OR NOT public.is_active_crm_user() THEN
        RAISE EXCEPTION 'Forbidden: Active authenticated CRM user required' USING ERRCODE = '42501';
    END IF;

    SELECT COALESCE(
               NULLIF(TRIM(to_jsonb(ur)->>'display_name'), ''),
               NULLIF(TRIM(to_jsonb(ur)->>'name'), ''),
               NULLIF(TRIM(ur.email), ''),
               'Team'
           )
      INTO v_actor_name
      FROM public.user_roles ur
     WHERE ur.user_id = v_uid
     LIMIT 1;
    v_actor_name := COALESCE(v_actor_name, 'Team');
    v_exec_name := LOWER(TRIM(COALESCE(public.current_exec_name(), v_actor_name)));

    SELECT * INTO v_lead
      FROM public.leads
     WHERE id = p_lead_id
     FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Lead % not found', p_lead_id;
    END IF;

    IF v_lead.stage <> 'Lost' THEN
        RAISE EXCEPTION 'Lead % is already active (Stage: %)', v_lead.lead_code, v_lead.stage;
    END IF;

    IF v_target_stage NOT IN ('New', 'Qualified', 'Price List / Sample Kit Sent', 'Pitching & Negotiation', 'Monopoly Reserved') THEN
        v_target_stage := 'Qualified';
    END IF;

    IF NOT (
        public.is_super_admin_user()
        OR public.can_view_all_leads()
        OR public.can_user_transfer_leads()
        OR LOWER(TRIM(COALESCE(v_lead.assigned_to, ''))) = v_exec_name
        OR COALESCE(NULLIF(TRIM(v_lead.assigned_to), ''), 'Unassigned') = 'Unassigned'
    ) THEN
        RAISE EXCEPTION 'Forbidden: Only owner, manager, or assigned executive may reactivate this dead lead' USING ERRCODE = '42501';
    END IF;

    v_next_exec := COALESCE(NULLIF(TRIM(p_assign_to), ''), v_lead.assigned_to, 'Unassigned');

    UPDATE public.leads
       SET stage = v_target_stage,
           assigned_to = v_next_exec,
           lost_reason = NULL,
           dead_reason_category = NULL,
           dead_reason_code = NULL,
           dead_note = NULL,
           marked_dead_at = NULL,
           pending_reinquiry_alert = FALSE,
           pending_reinquiry_note = NULL,
           reactivated_at = NOW(),
           reactivated_by = v_actor_name,
           next_followup_at = v_followup,
           sla_breached = FALSE,
           updated_at = NOW()
     WHERE id = p_lead_id
     RETURNING * INTO v_lead;

    v_note := FORMAT(
        'Reactivated from Dead Vault → %s by %s on %s%s',
        v_target_stage,
        v_actor_name,
        v_ist_str,
        CASE WHEN v_reason IS NOT NULL THEN ' · Reason: ' || v_reason ELSE '' END
    );

    INSERT INTO public.lead_activities (
        lead_id, activity_type, outcome, notes, performed_by, is_demo
    ) VALUES (
        p_lead_id,
        'Stage Change',
        'Reactivated from Dead',
        v_note,
        v_actor_name,
        COALESCE(v_lead.is_demo, FALSE)
    );

    RETURN TO_JSONB(v_lead);
END;
$$;

REVOKE ALL ON FUNCTION public.reactivate_dead_lead(UUID, TEXT, TEXT, TEXT, TIMESTAMPTZ) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reactivate_dead_lead(UUID, TEXT, TEXT, TEXT, TIMESTAMPTZ) TO authenticated;

-- ----------------------------------------------------------------------------
-- 5. ATOMIC LEAD TRANSFER RPC (`public.transfer_leads_between_executives`)
--    Transfers lead(s) + open tasks + appends immutable IST audit remark + bell notification.
--    Historical remarks/calls/samples/LPIs stay attached and inherit new-owner visibility cleanly.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.transfer_leads_between_executives(
    p_lead_ids UUID[],
    p_to_executive_name TEXT,
    p_to_user_id UUID DEFAULT NULL,
    p_reason TEXT DEFAULT 'Workload / Territory Rebalancing',
    p_handover_note TEXT DEFAULT NULL,
    p_reset_handover_sla BOOLEAN DEFAULT TRUE,
    p_include_dead BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_actor_name TEXT := 'Super Admin';
    v_actor_exec TEXT := '';
    v_can_transfer BOOLEAN := FALSE;
    v_can_team_transfer BOOLEAN := FALSE;
    v_to_exec TEXT := NULLIF(TRIM(COALESCE(p_to_executive_name, '')), '');
    v_to_uid UUID := p_to_user_id;
    v_reason TEXT := COALESCE(NULLIF(TRIM(COALESCE(p_reason, '')), ''), 'Territory / Workload Rebalancing');
    v_handover_note TEXT := NULLIF(TRIM(COALESCE(p_handover_note, '')), '');
    v_ist_str TEXT := TO_CHAR(NOW() AT TIME ZONE 'Asia/Kolkata', 'DD Mon YYYY, HH12:MI AM') || ' IST';
    v_lead RECORD;
    v_prev_owner TEXT;
    v_audit_remark TEXT;
    v_transferred_count INT := 0;
    v_skipped_converted INT := 0;
    v_skipped_dead INT := 0;
    v_skipped_forbidden INT := 0;
    v_first_lead_id UUID;
    v_transferred_ids UUID[] := ARRAY[]::UUID[];
BEGIN
    IF v_uid IS NULL OR NOT public.is_active_crm_user() THEN
        RAISE EXCEPTION 'Forbidden: Active authenticated user required' USING ERRCODE = '42501';
    END IF;

    v_can_transfer := public.can_user_transfer_leads();
    IF NOT v_can_transfer THEN
        RAISE EXCEPTION 'Forbidden: You do not have authority to transfer leads. Ask the Owner to enable "Can Reassign Leads".' USING ERRCODE = '42501';
    END IF;

    v_can_team_transfer := public.can_user_transfer_any_team_lead();

    IF v_to_exec IS NULL THEN
        RAISE EXCEPTION 'Target executive name is required for lead transfer';
    END IF;

    IF COALESCE(ARRAY_LENGTH(p_lead_ids, 1), 0) = 0 THEN
        RETURN jsonb_build_object(
            'success', TRUE,
            'transferred_count', 0,
            'skipped_converted', 0,
            'skipped_dead', 0,
            'skipped_forbidden', 0,
            'transferred_ids', '[]'::jsonb
        );
    END IF;

    SELECT COALESCE(
               NULLIF(TRIM(to_jsonb(ur)->>'display_name'), ''),
               NULLIF(TRIM(to_jsonb(ur)->>'name'), ''),
               NULLIF(TRIM(ur.email), ''),
               'Team'
           )
      INTO v_actor_name
      FROM public.user_roles ur
     WHERE ur.user_id = v_uid
     LIMIT 1;
    v_actor_name := COALESCE(v_actor_name, 'Super Admin');
    v_actor_exec := LOWER(TRIM(COALESCE(public.current_exec_name(), v_actor_name)));

    -- Resolve target user UUID if omitted
    IF v_to_uid IS NULL THEN
        SELECT ur.user_id
          INTO v_to_uid
          FROM public.user_roles ur
         WHERE COALESCE((to_jsonb(ur)->>'is_active')::BOOLEAN, TRUE) = TRUE
           AND (
               LOWER(TRIM(COALESCE(to_jsonb(ur)->>'display_name', ''))) = LOWER(v_to_exec)
               OR LOWER(TRIM(COALESCE(to_jsonb(ur)->>'name', ''))) = LOWER(v_to_exec)
               OR LOWER(TRIM(COALESCE(ur.email, ''))) = LOWER(v_to_exec)
               OR LOWER(SPLIT_PART(COALESCE(ur.email, ''), '@', 1)) = LOWER(v_to_exec)
           )
         LIMIT 1;
    END IF;

    FOR v_lead IN
        SELECT *
          FROM public.leads
         WHERE id = ANY(p_lead_ids)
         ORDER BY created_at DESC
         FOR UPDATE
    LOOP
        IF v_lead.stage = 'Converted' THEN
            v_skipped_converted := v_skipped_converted + 1;
            CONTINUE;
        END IF;

        IF v_lead.stage = 'Lost' AND NOT COALESCE(p_include_dead, FALSE) THEN
            v_skipped_dead := v_skipped_dead + 1;
            CONTINUE;
        END IF;

        v_prev_owner := COALESCE(NULLIF(TRIM(v_lead.assigned_to), ''), 'Unassigned');

        IF NOT v_can_team_transfer
           AND LOWER(v_prev_owner) <> v_actor_exec
           AND v_prev_owner <> 'Unassigned' THEN
            v_skipped_forbidden := v_skipped_forbidden + 1;
            CONTINUE;
        END IF;

        IF LOWER(v_prev_owner) = LOWER(v_to_exec) THEN
            CONTINUE;
        END IF;

        -- Update ownership cleanly without ever reactivating a Dead lead
        UPDATE public.leads
           SET assigned_to = v_to_exec,
               assigned_at = CASE
                   WHEN COALESCE(p_reset_handover_sla, TRUE) AND v_lead.stage <> 'Lost' THEN NOW()
                   ELSE assigned_at
               END,
               sla_breached = CASE
                   WHEN COALESCE(p_reset_handover_sla, TRUE) AND v_lead.stage <> 'Lost' THEN FALSE
                   ELSE sla_breached
               END,
               next_followup_owner_id = CASE
                   WHEN v_to_uid IS NOT NULL AND next_followup_at IS NOT NULL THEN v_to_uid
                   ELSE next_followup_owner_id
               END,
               transferred_at = NOW(),
               transferred_from = v_prev_owner,
               transferred_by = v_actor_name,
               transfer_reason = v_reason,
               updated_at = NOW()
         WHERE id = v_lead.id;

        -- Transfer all open Smart Tasks & Acquisition Tasks to the receiving executive
        IF to_regclass('public.tasks') IS NOT NULL THEN
            UPDATE public.tasks
               SET assigned_to_name = v_to_exec,
                   assigned_to_user_id = COALESCE(v_to_uid, assigned_to_user_id)
             WHERE lead_id = v_lead.id
               AND COALESCE(completed, FALSE) = FALSE;
        END IF;

        IF to_regclass('public.acquisition_tasks') IS NOT NULL THEN
            UPDATE public.acquisition_tasks
               SET assigned_to = v_to_exec,
                   updated_at = NOW()
             WHERE entity_type = 'LEAD'
               AND entity_id = v_lead.id
               AND status <> 'Completed';
        END IF;

        -- Automatically append immutable audit remark preserving previous & transferring owners + timestamp
        v_audit_remark := FORMAT(
            'Lead transferred: %s → %s | Transferred by: %s | Time: %s | Reason: %s%s',
            v_prev_owner,
            v_to_exec,
            v_actor_name,
            v_ist_str,
            v_reason,
            CASE WHEN v_handover_note IS NOT NULL THEN ' | Handover Note: ' || v_handover_note ELSE '' END
        );

        INSERT INTO public.lead_activities (
            lead_id, activity_type, outcome, notes, performed_by, is_demo
        ) VALUES (
            v_lead.id,
            'Note',
            'Lead Transferred',
            v_audit_remark,
            v_actor_name,
            COALESCE(v_lead.is_demo, FALSE)
        );

        v_transferred_count := v_transferred_count + 1;
        IF v_first_lead_id IS NULL THEN
            v_first_lead_id := v_lead.id;
        END IF;
        v_transferred_ids := ARRAY_APPEND(v_transferred_ids, v_lead.id);
    END LOOP;

    -- Notify the receiving executive cleanly via bell notification
    IF v_transferred_count > 0
       AND v_to_uid IS NOT NULL
       AND v_to_uid <> v_uid
       AND to_regclass('public.crm_notifications') IS NOT NULL THEN
        INSERT INTO public.crm_notifications (
            recipient_user_id,
            sender_user_id,
            sender_name,
            type,
            priority,
            title,
            message,
            workspace,
            entity_type,
            entity_id,
            action_url
        ) VALUES (
            v_to_uid,
            v_uid,
            v_actor_name,
            'task_assigned',
            'High',
            FORMAT('%s Lead(s) Transferred to You', v_transferred_count),
            FORMAT(
                '%s transferred %s lead(s) to %s · Reason: %s%s',
                v_actor_name,
                v_transferred_count,
                v_to_exec,
                v_reason,
                CASE WHEN v_handover_note IS NOT NULL THEN ' · "' || LEFT(v_handover_note, 90) || '"' ELSE '' END
            ),
            'leads_acquisition',
            'lead',
            CASE WHEN v_transferred_count = 1 AND v_first_lead_id IS NOT NULL THEN v_first_lead_id::TEXT ELSE NULL END,
            CASE
                WHEN v_transferred_count = 1 AND v_first_lead_id IS NOT NULL
                THEN '/leads/call-mode?leadId=' || v_first_lead_id::TEXT
                ELSE '/leads/call-mode?queue=all_my_leads'
            END
        );
    END IF;

    RETURN jsonb_build_object(
        'success', TRUE,
        'transferred_count', v_transferred_count,
        'skipped_converted', v_skipped_converted,
        'skipped_dead', v_skipped_dead,
        'skipped_forbidden', v_skipped_forbidden,
        'to_executive', v_to_exec,
        'transferred_ids', TO_JSONB(v_transferred_ids)
    );
END;
$$;

REVOKE ALL ON FUNCTION public.transfer_leads_between_executives(UUID[], TEXT, UUID, TEXT, TEXT, BOOLEAN, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.transfer_leads_between_executives(UUID[], TEXT, UUID, TEXT, TEXT, BOOLEAN, BOOLEAN) TO authenticated;

-- ----------------------------------------------------------------------------
-- 6. UPGRADE merge_duplicate_lead SO DEAD LEADS NEVER SILENTLY WAKE INTO CALL LOOPS
-- ----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.merge_duplicate_lead(UUID, TEXT[], TEXT, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.merge_duplicate_lead(UUID, TEXT[], TEXT, TEXT, TEXT, BOOLEAN);

CREATE OR REPLACE FUNCTION public.merge_duplicate_lead(
    p_existing_lead_id UUID,
    p_new_molecules TEXT[] DEFAULT '{}',
    p_new_source TEXT DEFAULT NULL,
    p_new_notes TEXT DEFAULT NULL,
    p_performed_by TEXT DEFAULT NULL,
    p_reactivate_dead BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_lead public.leads%ROWTYPE;
    v_merged_mols TEXT[];
    v_merged_notes TEXT;
    v_actor TEXT;
    v_next_score INTEGER;
    v_is_dead BOOLEAN;
    v_should_wake BOOLEAN;
    v_next_followup TIMESTAMPTZ := NOW() + INTERVAL '15 minutes';
    v_ist_str TEXT := TO_CHAR(NOW() AT TIME ZONE 'Asia/Kolkata', 'DD Mon YYYY, HH12:MI AM') || ' IST';
BEGIN
    SELECT * INTO v_lead
      FROM public.leads
     WHERE id = p_existing_lead_id
     FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Lead % not found for merge', p_existing_lead_id;
    END IF;

    IF v_lead.stage = 'Converted' THEN
        RAISE EXCEPTION 'Lead % is already converted to a Partner CRM client', v_lead.lead_code;
    END IF;

    v_is_dead := (v_lead.stage = 'Lost');
    v_should_wake := (v_is_dead AND COALESCE(p_reactivate_dead, FALSE));

    SELECT COALESCE(ARRAY_AGG(DISTINCT TRIM(m)), '{}'::TEXT[])
      INTO v_merged_mols
      FROM UNNEST(COALESCE(v_lead.demanded_molecules, '{}') || COALESCE(p_new_molecules, '{}')) AS m
     WHERE TRIM(COALESCE(m, '')) <> '';

    v_merged_notes := CASE
        WHEN NULLIF(TRIM(COALESCE(p_new_notes, '')), '') IS NULL THEN v_lead.demand_notes
        WHEN NULLIF(TRIM(COALESCE(v_lead.demand_notes, '')), '') IS NULL THEN TRIM(p_new_notes)
        ELSE v_lead.demand_notes || E'\n[Re-Inquiry] ' || TRIM(p_new_notes)
    END;

    v_actor := COALESCE(NULLIF(TRIM(p_performed_by), ''), public.current_exec_name(), v_lead.assigned_to);
    v_next_score := LEAST(100, COALESCE(v_lead.readiness_score, 50) + 10);

    UPDATE public.leads
       SET stage = CASE WHEN v_should_wake THEN 'Qualified' ELSE stage END,
           lost_reason = CASE WHEN v_should_wake THEN NULL ELSE lost_reason END,
           dead_reason_category = CASE WHEN v_should_wake THEN NULL ELSE dead_reason_category END,
           dead_reason_code = CASE WHEN v_should_wake THEN NULL ELSE dead_reason_code END,
           dead_note = CASE WHEN v_should_wake THEN NULL ELSE dead_note END,
           marked_dead_at = CASE WHEN v_should_wake THEN NULL ELSE marked_dead_at END,
           reactivated_at = CASE WHEN v_should_wake THEN NOW() ELSE reactivated_at END,
           reactivated_by = CASE WHEN v_should_wake THEN v_actor ELSE reactivated_by END,
           pending_reinquiry_alert = CASE
               WHEN v_is_dead AND NOT v_should_wake THEN TRUE
               ELSE FALSE
           END,
           pending_reinquiry_note = CASE
               WHEN v_is_dead AND NOT v_should_wake
               THEN FORMAT('Re-inquiry from %s on %s (kept Dead in Vault until reviewed)', COALESCE(NULLIF(TRIM(p_new_source), ''), 'Duplicate'), v_ist_str)
               ELSE NULL
           END,
           demanded_molecules = v_merged_mols,
           demand_notes = v_merged_notes,
           readiness_score = v_next_score,
           next_followup_at = CASE
               WHEN v_is_dead AND NOT v_should_wake THEN NULL
               ELSE v_next_followup
           END,
           sla_breached = CASE WHEN v_is_dead AND NOT v_should_wake THEN sla_breached ELSE FALSE END,
           next_best_action = CASE
               WHEN v_is_dead AND NOT v_should_wake
               THEN 'DEAD LEAD RE-INQUIRY ALERT: Review in Dead Vault before calling'
               ELSE FORMAT('HOT RE-INQUIRY (%s): Call within 15m SLA', COALESCE(NULLIF(TRIM(p_new_source), ''), v_lead.source))
           END,
           updated_at = NOW()
     WHERE id = p_existing_lead_id
     RETURNING * INTO v_lead;

    INSERT INTO public.lead_activities (
        lead_id, activity_type, outcome, notes, performed_by, is_demo
    ) VALUES (
        p_existing_lead_id,
        'Re-Inquiry Merged',
        COALESCE(NULLIF(TRIM(p_new_source), ''), 'Duplicate Inquiry'),
        CASE
            WHEN v_is_dead AND NOT v_should_wake THEN
                FORMAT('Dead-Lead Re-Inquiry logged (%s) on %s. Kept Dead in Vault to protect Call Loop; Reactivate explicitly to dial.', COALESCE(NULLIF(TRIM(p_new_source), ''), v_lead.source), v_ist_str)
            WHEN v_should_wake THEN
                FORMAT('Merged repeat inquiry (%s) & explicitly Reactivated from Dead Vault by %s on %s.', COALESCE(NULLIF(TRIM(p_new_source), ''), v_lead.source), v_actor, v_ist_str)
            ELSE
                FORMAT('Merged repeat inquiry (%s). Added molecules: %s. Readiness bumped to %s/100; 15m SLA reset.', COALESCE(NULLIF(TRIM(p_new_source), ''), v_lead.source), COALESCE(NULLIF(ARRAY_TO_STRING(p_new_molecules, ', '), ''), 'None new'), v_next_score)
        END,
        v_actor,
        COALESCE(v_lead.is_demo, FALSE)
    );

    RETURN TO_JSONB(v_lead);
END;
$$;

-- Keep single unified signature cleanly callable with 5 or 6 args
GRANT EXECUTE ON FUNCTION public.merge_duplicate_lead(UUID, TEXT[], TEXT, TEXT, TEXT, BOOLEAN) TO authenticated;

-- ----------------------------------------------------------------------------
-- 7. UPGRADE bulk_update_leads_super_admin TO USE TRANSFER AUDIT + REACTIVATION LOGS
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.bulk_update_leads_super_admin(
    p_lead_ids UUID[],
    p_action TEXT,
    p_assigned_to TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_updated INT := 0;
    v_assign TEXT := NULLIF(TRIM(COALESCE(p_assigned_to, '')), '');
    v_res JSONB;
    v_lid UUID;
    v_lead RECORD;
BEGIN
    PERFORM public.assert_super_admin_intelligence_access();

    IF COALESCE(ARRAY_LENGTH(p_lead_ids, 1), 0) = 0 THEN
        RETURN jsonb_build_object('updated_count', 0);
    END IF;

    IF p_action = 'reassign' THEN
        v_res := public.transfer_leads_between_executives(
            p_lead_ids,
            v_assign,
            NULL,
            'Super Admin Intelligence Bulk Transfer',
            NULL,
            TRUE,
            FALSE
        );
        RETURN jsonb_build_object(
            'success', TRUE,
            'updated_count', COALESCE((v_res->>'transferred_count')::INT, 0),
            'action', p_action,
            'details', v_res
        );

    ELSIF p_action = 'move_to_retry_pool' THEN
        FOREACH v_lid IN ARRAY p_lead_ids
        LOOP
            SELECT id, stage INTO v_lead FROM public.leads WHERE id = v_lid;
            IF FOUND AND v_lead.stage = 'Lost' THEN
                PERFORM public.reactivate_dead_lead(
                    v_lid,
                    'Qualified',
                    'Moved to Retry Pool by Super Admin',
                    NULL,
                    NOW() + INTERVAL '2 hours'
                );
                v_updated := v_updated + 1;
            ELSIF FOUND AND v_lead.stage <> 'Converted' THEN
                UPDATE public.leads
                   SET next_followup_at = NOW() + INTERVAL '2 hours',
                       updated_at = NOW()
                 WHERE id = v_lid;
                v_updated := v_updated + 1;
            END IF;
        END LOOP;
        RETURN jsonb_build_object('success', TRUE, 'updated_count', v_updated, 'action', p_action);
    ELSE
        RAISE EXCEPTION 'Unsupported bulk action: %', p_action;
    END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.bulk_update_leads_super_admin(UUID[], TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bulk_update_leads_super_admin(UUID[], TEXT, TEXT) TO authenticated;

COMMIT;
