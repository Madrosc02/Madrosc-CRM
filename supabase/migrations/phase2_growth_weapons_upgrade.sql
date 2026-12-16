-- ============================================================================
-- MADROSC CRM — PHASE 2C: MNC REVENUE WEAPONS & HIGH-VELOCITY UI/UX UPGRADE
-- Target Supabase project: uxstrrdgyqdrcrpqtkwq
-- Strictly additive & idempotent. Zero regression on Phase 1 / Phase 2A / 2B.
-- ============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================================================
-- 1. DPDP CONSENT & OPT-OUT GOVERNANCE FIELDS ON `public.leads`
-- ============================================================================

ALTER TABLE IF EXISTS public.leads
    ADD COLUMN IF NOT EXISTS whatsapp_opt_in BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS consent_source TEXT NOT NULL DEFAULT 'Manual Entry',
    ADD COLUMN IF NOT EXISTS consent_captured_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ADD COLUMN IF NOT EXISTS do_not_disturb BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS opt_out_reason TEXT;

-- Expand lead_activities activity_type CHECK constraint safely to include
-- 'Re-Inquiry Merged' and 'Collateral Shared'
DO $$
DECLARE
    v_con_name TEXT;
BEGIN
    SELECT conname INTO v_con_name
      FROM pg_constraint
     WHERE conrelid = 'public.lead_activities'::regclass
       AND contype = 'c'
       AND pg_get_constraintdef(oid) ILIKE '%activity_type%'
     LIMIT 1;

    IF v_con_name IS NOT NULL THEN
        EXECUTE FORMAT('ALTER TABLE public.lead_activities DROP CONSTRAINT %I', v_con_name);
    END IF;

    ALTER TABLE public.lead_activities
        ADD CONSTRAINT lead_activities_activity_type_check
        CHECK (activity_type IN (
            'Call',
            'WhatsApp Pitch',
            'Price List Shared',
            'Sample Kit Dispatched',
            'Monopoly Reserved',
            'Stage Change',
            'Note',
            'Re-Inquiry Merged',
            'Collateral Shared'
        ));
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

-- ============================================================================
-- 2. ADMIN-MANAGED COMPETITOR & OBJECTION BATTLECARDS (`public.acquisition_battlecards`)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.acquisition_battlecards (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    category TEXT NOT NULL CHECK (category IN (
        'Price / Rate Comparison',
        'Credit Terms Demand',
        'Competitor Brand Switch',
        'Drug License / GST Delay',
        'Monopoly Territory Query'
    )),
    objection_trigger TEXT NOT NULL,
    counter_talking_points TEXT[] NOT NULL DEFAULT '{}',
    commercial_proof TEXT NOT NULL DEFAULT '',
    whatsapp_proof_snippet TEXT NOT NULL DEFAULT '',
    sort_order INTEGER NOT NULL DEFAULT 0,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    is_demo BOOLEAN NOT NULL DEFAULT FALSE,
    updated_by TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_acquisition_battlecards_lookup
    ON public.acquisition_battlecards (is_demo, is_active, category, sort_order);

ALTER TABLE public.acquisition_battlecards ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "acquisition_battlecards_select" ON public.acquisition_battlecards;
CREATE POLICY "acquisition_battlecards_select"
    ON public.acquisition_battlecards FOR SELECT
    TO authenticated
    USING (
        public.is_approved_user()
        AND (
            is_active = TRUE
            OR public.current_pharma_role() IN ('super_admin', 'sales_manager')
        )
    );

DROP POLICY IF EXISTS "acquisition_battlecards_insert" ON public.acquisition_battlecards;
CREATE POLICY "acquisition_battlecards_insert"
    ON public.acquisition_battlecards FOR INSERT
    TO authenticated
    WITH CHECK (
        public.is_approved_user()
        AND public.current_pharma_role() IN ('super_admin', 'sales_manager')
    );

DROP POLICY IF EXISTS "acquisition_battlecards_update" ON public.acquisition_battlecards;
CREATE POLICY "acquisition_battlecards_update"
    ON public.acquisition_battlecards FOR UPDATE
    TO authenticated
    USING (
        public.is_approved_user()
        AND public.current_pharma_role() IN ('super_admin', 'sales_manager')
    )
    WITH CHECK (
        public.is_approved_user()
        AND public.current_pharma_role() IN ('super_admin', 'sales_manager')
    );

DROP POLICY IF EXISTS "acquisition_battlecards_delete" ON public.acquisition_battlecards;
CREATE POLICY "acquisition_battlecards_delete"
    ON public.acquisition_battlecards FOR DELETE
    TO authenticated
    USING (
        public.is_approved_user()
        AND public.current_pharma_role() IN ('super_admin', 'sales_manager')
    );

-- ============================================================================
-- 3. BRAND & COLLATERAL VAULT + ENGAGEMENT TRACKING
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.acquisition_collaterals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    title TEXT NOT NULL,
    collateral_type TEXT NOT NULL CHECK (collateral_type IN (
        'Segment Visual Aid',
        'Product Price List',
        'WHO-GMP / ISO Certificate',
        'Sample Box Showcase',
        'Company Profile Deck'
    )),
    segment TEXT NOT NULL DEFAULT 'All',
    file_url TEXT NOT NULL,
    summary_note TEXT NOT NULL DEFAULT '',
    whatsapp_caption TEXT NOT NULL DEFAULT '',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    is_demo BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.collateral_share_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    collateral_id UUID NOT NULL REFERENCES public.acquisition_collaterals(id) ON DELETE CASCADE,
    lead_id UUID NOT NULL REFERENCES public.leads(id) ON DELETE CASCADE,
    shared_by TEXT NOT NULL,
    shared_via TEXT NOT NULL CHECK (shared_via IN ('WhatsApp', 'Email', 'Link Copy')),
    share_token TEXT UNIQUE NOT NULL,
    opened_at TIMESTAMPTZ,
    open_count INTEGER NOT NULL DEFAULT 0,
    is_demo BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_acquisition_collaterals_lookup
    ON public.acquisition_collaterals (is_demo, is_active, collateral_type);
CREATE INDEX IF NOT EXISTS idx_collateral_share_events_lead
    ON public.collateral_share_events (is_demo, lead_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_collateral_share_events_token
    ON public.collateral_share_events (share_token);

ALTER TABLE public.acquisition_collaterals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.collateral_share_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "acquisition_collaterals_select" ON public.acquisition_collaterals;
CREATE POLICY "acquisition_collaterals_select"
    ON public.acquisition_collaterals FOR SELECT
    TO authenticated
    USING (
        public.is_approved_user()
        AND (
            is_active = TRUE
            OR public.current_pharma_role() IN ('super_admin', 'sales_manager')
        )
    );

DROP POLICY IF EXISTS "acquisition_collaterals_manage" ON public.acquisition_collaterals;
CREATE POLICY "acquisition_collaterals_manage"
    ON public.acquisition_collaterals FOR ALL
    TO authenticated
    USING (
        public.is_approved_user()
        AND public.current_pharma_role() IN ('super_admin', 'sales_manager')
    )
    WITH CHECK (
        public.is_approved_user()
        AND public.current_pharma_role() IN ('super_admin', 'sales_manager')
    );

DROP POLICY IF EXISTS "collateral_share_events_select" ON public.collateral_share_events;
CREATE POLICY "collateral_share_events_select"
    ON public.collateral_share_events FOR SELECT
    TO authenticated
    USING (
        public.is_approved_user()
        AND (is_demo = TRUE OR public.has_leads_workspace_access())
    );

DROP POLICY IF EXISTS "collateral_share_events_insert" ON public.collateral_share_events;
CREATE POLICY "collateral_share_events_insert"
    ON public.collateral_share_events FOR INSERT
    TO authenticated
    WITH CHECK (
        public.is_approved_user()
        AND (is_demo = TRUE OR public.has_leads_workspace_access())
    );

DROP POLICY IF EXISTS "collateral_share_events_update" ON public.collateral_share_events;
CREATE POLICY "collateral_share_events_update"
    ON public.collateral_share_events FOR UPDATE
    TO authenticated
    USING (
        public.is_approved_user()
        AND (is_demo = TRUE OR public.has_leads_workspace_access())
    )
    WITH CHECK (
        public.is_approved_user()
        AND (is_demo = TRUE OR public.has_leads_workspace_access())
    );

-- Public/Authenticated Tracked Viewer RPCs for `/share/collateral/:token`
CREATE OR REPLACE FUNCTION public.get_collateral_by_token(p_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_ev RECORD;
BEGIN
    SELECT
        e.id AS event_id,
        e.share_token,
        e.shared_by,
        e.shared_via,
        e.opened_at,
        e.open_count,
        e.created_at AS shared_at,
        c.id AS collateral_id,
        c.title,
        c.collateral_type,
        c.segment,
        c.file_url,
        c.summary_note,
        c.whatsapp_caption,
        l.firm_name AS prospect_firm,
        l.district,
        l.state
      INTO v_ev
      FROM public.collateral_share_events e
      JOIN public.acquisition_collaterals c ON c.id = e.collateral_id
      JOIN public.leads l ON l.id = e.lead_id
     WHERE e.share_token = TRIM(COALESCE(p_token, ''))
     LIMIT 1;

    IF NOT FOUND THEN
        RETURN NULL;
    END IF;

    RETURN jsonb_build_object(
        'event_id', v_ev.event_id,
        'share_token', v_ev.share_token,
        'shared_by', v_ev.shared_by,
        'shared_via', v_ev.shared_via,
        'opened_at', v_ev.opened_at,
        'open_count', v_ev.open_count,
        'shared_at', v_ev.shared_at,
        'collateral_id', v_ev.collateral_id,
        'title', v_ev.title,
        'collateral_type', v_ev.collateral_type,
        'segment', v_ev.segment,
        'file_url', v_ev.file_url,
        'summary_note', v_ev.summary_note,
        'whatsapp_caption', v_ev.whatsapp_caption,
        'prospect_firm', v_ev.prospect_firm,
        'district', v_ev.district,
        'state', v_ev.state
    );
END;
$$;

CREATE OR REPLACE FUNCTION public.record_collateral_view(p_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_event public.collateral_share_events%ROWTYPE;
BEGIN
    UPDATE public.collateral_share_events
       SET opened_at = COALESCE(opened_at, NOW()),
           open_count = COALESCE(open_count, 0) + 1
     WHERE share_token = TRIM(COALESCE(p_token, ''))
     RETURNING * INTO v_event;

    IF NOT FOUND THEN
        RETURN jsonb_build_object('found', FALSE);
    END IF;

    RETURN jsonb_build_object(
        'found', TRUE,
        'event_id', v_event.id,
        'opened_at', v_event.opened_at,
        'open_count', v_event.open_count
    );
END;
$$;

-- ============================================================================
-- 4. SMART DUPLICATE MERGE RPC (`merge_duplicate_lead`)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.merge_duplicate_lead(
    p_existing_lead_id UUID,
    p_new_molecules TEXT[] DEFAULT '{}',
    p_new_source TEXT DEFAULT NULL,
    p_new_notes TEXT DEFAULT NULL,
    p_performed_by TEXT DEFAULT NULL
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
    v_next_followup TIMESTAMPTZ := NOW() + INTERVAL '15 minutes';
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
       SET demanded_molecules = v_merged_mols,
           demand_notes = v_merged_notes,
           readiness_score = v_next_score,
           next_followup_at = v_next_followup,
           sla_breached = FALSE,
           next_best_action = FORMAT('HOT RE-INQUIRY (%s): Call within 15m SLA', COALESCE(NULLIF(TRIM(p_new_source), ''), v_lead.source)),
           updated_at = NOW()
     WHERE id = p_existing_lead_id
     RETURNING * INTO v_lead;

    INSERT INTO public.lead_activities (
        lead_id, activity_type, outcome, notes, performed_by, is_demo
    ) VALUES (
        p_existing_lead_id,
        'Re-Inquiry Merged',
        COALESCE(NULLIF(TRIM(p_new_source), ''), 'Duplicate Inquiry'),
        FORMAT(
            'Merged repeat inquiry (%s). Added molecules: %s. Readiness bumped to %s/100; 15m SLA reset.',
            COALESCE(NULLIF(TRIM(p_new_source), ''), v_lead.source),
            COALESCE(NULLIF(ARRAY_TO_STRING(p_new_molecules, ', '), ''), 'None new'),
            v_next_score
        ),
        v_actor,
        v_lead.is_demo
    );

    RETURN TO_JSONB(v_lead);
END;
$$;

-- ============================================================================
-- 5. TERRITORY WHITESPACE INTELLIGENCE VIEW (`v_territory_whitespace`)
-- ============================================================================

CREATE OR REPLACE VIEW public.v_territory_whitespace AS
WITH lead_demand_30d AS (
    SELECT
        LOWER(TRIM(l.state)) AS state_key,
        public.normalize_district_key(l.district) AS district_key,
        COUNT(*)::INTEGER AS inquiry_count_30d,
        COALESCE(SUM(l.expected_first_order_value), 0)::NUMERIC(14,2) AS pipeline_value_30d
    FROM public.leads l
    WHERE l.is_demo = FALSE
      AND l.created_at >= NOW() - INTERVAL '30 days'
    GROUP BY LOWER(TRIM(l.state)), public.normalize_district_key(l.district)
),
state_commercial AS (
    SELECT
        LOWER(TRIM(c.state)) AS state_key,
        COUNT(*) FILTER (WHERE COALESCE(c.tier, 'Bronze') <> 'Dead')::INTEGER AS state_partner_count,
        COALESCE(SUM(c.sales_this_month) FILTER (WHERE COALESCE(c.tier, 'Bronze') <> 'Dead'), 0)::NUMERIC(14,2) AS state_sales_mtd
    FROM public.customers c
    WHERE COALESCE(TRIM(c.state), '') <> ''
    GROUP BY LOWER(TRIM(c.state))
),
scored AS (
    SELECT
        v.state,
        v.district,
        v.is_ut,
        v.availability_status,
        v.locked_by_name,
        v.entity_type,
        v.assigned_to,
        v.reserved_until,
        v.non_monopoly_count,
        COALESCE(ld.inquiry_count_30d, 0) AS inquiry_count_30d,
        COALESCE(ld.pipeline_value_30d, 0) AS pipeline_value_30d,
        COALESCE(sc.state_partner_count, 0) AS state_partner_count,
        COALESCE(sc.state_sales_mtd, 0) AS state_sales_mtd,
        CASE
            WHEN v.availability_status = 'Locked' THEN 12
            ELSE LEAST(
                100,
                GREATEST(
                    15,
                    (CASE
                        WHEN v.availability_status = 'Vacant - Monopoly Available' THEN 55
                        WHEN v.availability_status = 'Non-Monopoly Open' THEN 38
                        WHEN v.availability_status = 'Monopoly Reserved' THEN 32
                        ELSE 12
                    END)
                    + LEAST(30, COALESCE(ld.inquiry_count_30d, 0) * 12)
                    + LEAST(15, COALESCE(sc.state_partner_count, 0) * 3)
                )
            )::INTEGER
        END AS whitespace_score
    FROM public.v_district_availability v
    LEFT JOIN lead_demand_30d ld
        ON ld.state_key = LOWER(TRIM(v.state))
       AND ld.district_key = public.normalize_district_key(v.district)
    LEFT JOIN state_commercial sc
        ON sc.state_key = LOWER(TRIM(v.state))
)
SELECT
    s.*,
    CASE
        WHEN s.availability_status = 'Locked' THEN 'Saturated / Locked'
        WHEN s.availability_status = 'Vacant - Monopoly Available' AND s.whitespace_score >= 65 THEN 'High-Priority Expansion'
        WHEN s.inquiry_count_30d > 0 OR s.availability_status = 'Monopoly Reserved' THEN 'Active Demand'
        ELSE 'Monitor'
    END AS opportunity_tier
FROM scored s;

-- ============================================================================
-- 6. SEED REALISTIC DEMO DATA (`is_demo = true`) + LIVE DEFAULTS
-- ============================================================================

DO $$
DECLARE
    v_col_ortho UUID;
    v_col_gmp UUID;
    v_col_sample UUID;
    v_lead_doaba UUID;
    v_lead_balaji UUID;
    v_lead_sahyadri UUID;
BEGIN
    -- 6A. Seed 6 PCD Pharma Objection Battlecards (Demo)
    IF NOT EXISTS (SELECT 1 FROM public.acquisition_battlecards WHERE is_demo = TRUE) THEN
        INSERT INTO public.acquisition_battlecards (
            category, objection_trigger, counter_talking_points, commercial_proof, whatsapp_proof_snippet, sort_order, is_active, is_demo, updated_by
        ) VALUES
        (
            'Price / Rate Comparison',
            'Competitor is quoting ₹4–₹6 lower PTS rate on Gastro / Antibiotics',
            ARRAY[
                'Compare effective net landing rate after Madrosc 10+2 / 20+3 free-goods schemes — net box cost drops 16.7% below bare rate.',
                'Point out WHO-GMP alu-alu blister quality & DCGI batch COA that avoids chemist returns and doctor complaints.',
                'Include free Visual Aid, MR Bag, LBLs & Reminder Cards worth ₹8,500+ which bare-rate suppliers bill separately.'
            ],
            '10+2 scheme reduces effective net PTS by 16.7% + zero hidden promo kit charges.',
            '📊 *Net Landing Cost Proof:* On our 10+2 slab, your effective per-strip cost drops by *16.7%* — plus free Visual Aid & MR Bag included with zero hidden billing.',
            1, TRUE, TRUE, 'Super Admin'
        ),
        (
            'Credit Terms Demand',
            'Prospect demands 30–45 days open credit on the very first order',
            ARRAY[
                'Explain that Phase 1 opening order is NEFT/RTGS advance to unlock exclusive written Monopoly rights & priority dispatch.',
                'Offer the ₹50,000 Starter Slab with 5% extra bonus stock so their working capital turns faster on cash-and-carry.',
                'Reassure that post 3 regular billing cycles & verified GST/DL history, partner becomes eligible for 30-day credit review.'
            ],
            'Opening cash indent earns 5% introductory bonus stock + instant district lock; 30-day credit unlocks after 3 clean cycles.',
            '💡 *Working Capital Advantage:* Opening NEFT/RTGS orders qualify for *5% Bonus Stock + Immediate Written District Lock*. Post 3 billing cycles, structured credit limits open automatically.',
            2, TRUE, TRUE, 'Super Admin'
        ),
        (
            'Competitor Brand Switch',
            'Already working with another PCD company in the same district',
            ARRAY[
                'Position Madrosc as a High-Margin Specialty Division (Ortho, Gastro, Cardio-Diabetic) without cannibalizing existing lines.',
                'Highlight Same-Day Dispatch from Chandigarh Hub vs. 5–7 day stockout delays from legacy suppliers.',
                'Emphasize zero rigid monthly target pressure for the first 90 days while doctors shift prescriptions.'
            ],
            'Zero 90-day quota pressure + same-day 4 PM dispatch eliminates lost chemist sales.',
            '🚀 *Zero-Risk Add-On Division:* Keep your existing range while adding Madrosc WHO-GMP Specialty SKUs with *Same-Day Chandigarh Dispatch* and *Zero Target Pressure for 90 Days*.',
            3, TRUE, TRUE, 'Super Admin'
        ),
        (
            'Drug License / GST Delay',
            'Drug License 20B/21B is still under renewal or applied with Drug Inspector',
            ARRAY[
                'Reserve their district via a 72-hour Monopoly Soft-Lock immediately so no rival distributor takes the territory.',
                'Review Third-Party / Sister-Concern compliant wholesale billing options if legally permissible until Form 20B/21B arrives.',
                'Courier the Visual Aid & Product Catalogue right now so they can start doctor detailing while awaiting certificate.'
            ],
            '48-Hr Fast-Track onboarding + 72h Soft-Lock protects district during DL issuance.',
            '⚡ *Protect Your District Today:* Share your DL application receipt to activate a *72-Hour Monopoly Soft-Lock* while we courier your Visual Aid Kit so you lose zero field days.',
            4, TRUE, TRUE, 'Super Admin'
        ),
        (
            'Monopoly Territory Query',
            'Prospect worries company might appoint another distributor in adjacent tehsil',
            ARRAY[
                'Confirm Madrosc issues a written, stamped District Monopoly Agreement listing exact covered divisions & PIN codes.',
                'Show that our CRM enforces a database-level Monopoly Conflict Guard blocking duplicate billing in locked districts.',
                'Clarify Non-Monopoly vs. Monopoly upgrade path clearly before invoice generation.'
            ],
            'Written District Monopoly Agreement backed by system-enforced CRM territory lock.',
            '🛡️ *Written Monopoly Guarantee:* Every Monopoly partner receives a signed Territory Allocation Agreement + CRM-locked district protection against intra-district overlap.',
            5, TRUE, TRUE, 'Super Admin'
        ),
        (
            'Price / Rate Comparison',
            'Chemist asks for higher retail margin to push new brand over established MNCs',
            ARRAY[
                'Walk through the PTR-to-MRP spread (28%+ standard chemist margin) plus 10+1 / 10+2 retailer pull schemes.',
                'Highlight attractive alu-alu / softgel packaging that earns repeat prescriptions from orthopedic & physician clinics.',
                'Offer custom sample strips inside the starter kit for top 10 prescribing doctors in their district.'
            ],
            '28%+ retailer margin + doctor sample support accelerates first-month secondary rotation.',
            '💊 *Chemist & Doctor Pull:* Madrosc brands deliver *28%+ chemist margin* with premium Alu-Alu packs and complimentary doctor sample strips for rapid prescription pull.',
            6, TRUE, TRUE, 'Super Admin'
        );
    END IF;

    IF NOT EXISTS (SELECT 1 FROM public.acquisition_battlecards WHERE is_demo = FALSE) THEN
        INSERT INTO public.acquisition_battlecards (
            category, objection_trigger, counter_talking_points, commercial_proof, whatsapp_proof_snippet, sort_order, is_active, is_demo, updated_by
        )
        SELECT
            category, objection_trigger, counter_talking_points, commercial_proof, whatsapp_proof_snippet, sort_order, is_active, FALSE, updated_by
        FROM public.acquisition_battlecards
        WHERE is_demo = TRUE;
    END IF;

    -- 6B. Seed 6 Brand & Collateral Vault Items (Demo)
    IF NOT EXISTS (SELECT 1 FROM public.acquisition_collaterals WHERE is_demo = TRUE) THEN
        INSERT INTO public.acquisition_collaterals (
            title, collateral_type, segment, file_url, summary_note, whatsapp_caption, is_active, is_demo
        ) VALUES
        (
            'Madrosc Ortho & Pain Management Visual Aid (2026 Edition)',
            'Segment Visual Aid',
            'Ortho',
            'https://madroscpharma.in/vault/ortho-visual-aid-2026.pdf',
            '24-page luxury detailing deck covering Aceclofenac-SP, Diclofenac Gel, Calcium-D3 & Neuropathic combinations.',
            '📘 *Madrosc Ortho & Pain Visual Aid:* Explore our high-margin orthopedic detailing deck & doctor clinical highlights:',
            TRUE, TRUE
        )
        RETURNING id INTO v_col_ortho;

        INSERT INTO public.acquisition_collaterals (
            title, collateral_type, segment, file_url, summary_note, whatsapp_caption, is_active, is_demo
        ) VALUES
        (
            'WHO-GMP & ISO 9001:2015 Quality Assurance Dossier',
            'WHO-GMP / ISO Certificate',
            'All',
            'https://madroscpharma.in/vault/who-gmp-iso-certificates.pdf',
            'Verified plant compliance certificates, DCGI approval overview & batch COA quality standards.',
            '🛡️ *WHO-GMP & ISO 9001:2015 Credentials:* Verified manufacturing quality dossier for your hospital & chemist pitch:',
            TRUE, TRUE
        )
        RETURNING id INTO v_col_gmp;

        INSERT INTO public.acquisition_collaterals (
            title, collateral_type, segment, file_url, summary_note, whatsapp_caption, is_active, is_demo
        ) VALUES
        (
            'Complete PCD Starter Kit & Sample Box Showcase',
            'Sample Box Showcase',
            'All',
            'https://madroscpharma.in/vault/pcd-starter-sample-kit.pdf',
            'Photos of Visual Aid binder, MR detailing bag, LBL cards, Rx pads & physical sample box contents.',
            '🎁 *Madrosc Free Promotional & Sample Kit:* Preview the Visual Aid, MR Bag & Sample Box shipped with your opening order:',
            TRUE, TRUE
        )
        RETURNING id INTO v_col_sample;

        INSERT INTO public.acquisition_collaterals (
            title, collateral_type, segment, file_url, summary_note, whatsapp_caption, is_active, is_demo
        ) VALUES
        (
            'Gastro & PPI Core Range Price List (MRP / PTR / PTS)',
            'Product Price List',
            'Gastro',
            'https://madroscpharma.in/vault/gastro-rate-card-q4.pdf',
            'Updated Q4 rate card for PANMAD-DSR, Rabeprazole DSR, Enzymatic syrups & probiotics with 10+1 / 10+2 slabs.',
            '📋 *Gastro & PPI Rate Card:* Check MRP, PTR, PTS & active 10+2 scheme slabs here:',
            TRUE, TRUE
        ),
        (
            'Cardiac-Diabetic Chronic Care Portfolio Deck',
            'Segment Visual Aid',
            'Cardiac-Diabetic',
            'https://madroscpharma.in/vault/cardio-diabetic-portfolio.pdf',
            'Chronic refill portfolio featuring CARDIOMAD-AM, GLUCOMAD-M1, Telmisartan & Rosuvastatin SKUs.',
            '❤️ *Cardio-Diabetic Chronic Care Deck:* Build steady 30-day repeat chemist billing with our chronic range:',
            TRUE, TRUE
        ),
        (
            'Madrosc Pharma Corporate Franchise Profile 2026',
            'Company Profile Deck',
            'All',
            'https://madroscpharma.in/vault/madrosc-corporate-profile.pdf',
            'Chandigarh dispatch hub overview, 350+ SKU portfolio, monopoly policy & partner onboarding roadmap.',
            '🏢 *Madrosc Pharma Corporate Profile:* Overview of our Chandigarh hub, monopoly policy & 350+ WHO-GMP formulations:',
            TRUE, TRUE
        );
    ELSE
        SELECT id INTO v_col_ortho FROM public.acquisition_collaterals WHERE is_demo = TRUE ORDER BY created_at ASC LIMIT 1;
        SELECT id INTO v_col_gmp FROM public.acquisition_collaterals WHERE is_demo = TRUE ORDER BY created_at ASC OFFSET 1 LIMIT 1;
        SELECT id INTO v_col_sample FROM public.acquisition_collaterals WHERE is_demo = TRUE ORDER BY created_at ASC OFFSET 2 LIMIT 1;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM public.acquisition_collaterals WHERE is_demo = FALSE) THEN
        INSERT INTO public.acquisition_collaterals (
            title, collateral_type, segment, file_url, summary_note, whatsapp_caption, is_active, is_demo
        )
        SELECT
            title, collateral_type, segment, file_url, summary_note, whatsapp_caption, is_active, FALSE
        FROM public.acquisition_collaterals
        WHERE is_demo = TRUE;
    END IF;

    -- 6C. Seed 3 simulated prospect view alerts in collateral_share_events (Demo)
    IF NOT EXISTS (SELECT 1 FROM public.collateral_share_events WHERE is_demo = TRUE) THEN
        SELECT id INTO v_lead_doaba FROM public.leads WHERE is_demo = TRUE AND firm_name ILIKE '%Doaba Healthcare%' LIMIT 1;
        SELECT id INTO v_lead_balaji FROM public.leads WHERE is_demo = TRUE AND firm_name ILIKE '%Shree Balaji%' LIMIT 1;
        SELECT id INTO v_lead_sahyadri FROM public.leads WHERE is_demo = TRUE AND firm_name ILIKE '%Sahyadri%' LIMIT 1;

        IF v_col_ortho IS NOT NULL AND v_lead_doaba IS NOT NULL THEN
            INSERT INTO public.collateral_share_events (
                collateral_id, lead_id, shared_by, shared_via, share_token, opened_at, open_count, is_demo
            ) VALUES (
                v_col_ortho, v_lead_doaba, 'Arjun V.', 'WhatsApp', 'demo-tok-doaba-ortho', NOW() - INTERVAL '18 minutes', 3, TRUE
            ) ON CONFLICT (share_token) DO NOTHING;
        END IF;

        IF v_col_gmp IS NOT NULL AND v_lead_balaji IS NOT NULL THEN
            INSERT INTO public.collateral_share_events (
                collateral_id, lead_id, shared_by, shared_via, share_token, opened_at, open_count, is_demo
            ) VALUES (
                v_col_gmp, v_lead_balaji, 'Sneha M.', 'WhatsApp', 'demo-tok-balaji-gmp', NOW() - INTERVAL '42 minutes', 2, TRUE
            ) ON CONFLICT (share_token) DO NOTHING;
        END IF;

        IF v_col_sample IS NOT NULL AND v_lead_sahyadri IS NOT NULL THEN
            INSERT INTO public.collateral_share_events (
                collateral_id, lead_id, shared_by, shared_via, share_token, opened_at, open_count, is_demo
            ) VALUES (
                v_col_sample, v_lead_sahyadri, 'Arjun V.', 'Link Copy', 'demo-tok-sahyadri-kit', NOW() - INTERVAL '12 minutes', 4, TRUE
            ) ON CONFLICT (share_token) DO NOTHING;
        END IF;
    END IF;

    -- 6D. Ensure DPDP consent fields populated cleanly on existing demo leads
    UPDATE public.leads
       SET whatsapp_opt_in = COALESCE(whatsapp_opt_in, TRUE),
           consent_source = CASE
               WHEN source = 'Meta Ads' THEN 'Meta Lead Form'
               WHEN source = 'IndiaMART' THEN 'IndiaMART Inquiry'
               WHEN source = 'Website' THEN 'Website Form'
               ELSE 'Inbound Phone Call'
           END,
           consent_captured_at = COALESCE(consent_captured_at, created_at),
           do_not_disturb = COALESCE(do_not_disturb, FALSE)
     WHERE is_demo = TRUE;
END $$;

GRANT SELECT ON public.v_territory_whitespace TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.acquisition_battlecards TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.acquisition_collaterals TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.collateral_share_events TO authenticated;
GRANT EXECUTE ON FUNCTION public.merge_duplicate_lead(UUID, TEXT[], TEXT, TEXT, TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_collateral_by_token(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_collateral_view(TEXT) TO anon, authenticated;

COMMIT;
