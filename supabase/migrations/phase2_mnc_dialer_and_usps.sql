-- ============================================================================
-- MADROSC CRM — PHASE 2B: MNC INSIDE-SALES DIALER, PROSPECT DEMAND,
-- ADMIN USPs & FRANCHISE OFFERS, SMART SEQUENCES & CHANNEL AD SPEND
-- Target Supabase project: uxstrrdgyqdrcrpqtkwq
-- Strictly additive & idempotent. Zero regression on Phase 1 / Phase 2A tables.
-- ============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================================================
-- 1. OUTREACH SEQUENCES TABLE (`public.acquisition_sequences`)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.acquisition_sequences (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    target_profile TEXT NOT NULL DEFAULT 'All Profiles',
    steps_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    is_demo BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_acquisition_sequences_demo_active
    ON public.acquisition_sequences (is_demo, is_active);

-- ============================================================================
-- 2. PROSPECT DEMAND, SCORING & DIALER COLUMNS ON `public.leads`
-- ============================================================================

ALTER TABLE IF EXISTS public.leads
    ADD COLUMN IF NOT EXISTS demanded_molecules TEXT[] NOT NULL DEFAULT '{}',
    ADD COLUMN IF NOT EXISTS demand_notes TEXT,
    ADD COLUMN IF NOT EXISTS readiness_score INTEGER NOT NULL DEFAULT 50,
    ADD COLUMN IF NOT EXISTS call_attempts INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS calls_connected INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS last_call_disposition TEXT,
    ADD COLUMN IF NOT EXISTS sequence_id UUID REFERENCES public.acquisition_sequences(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS sequence_step INTEGER NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS next_best_action TEXT;

DO $$ BEGIN
    ALTER TABLE public.leads
        ADD CONSTRAINT leads_readiness_score_range CHECK (readiness_score >= 0 AND readiness_score <= 100);
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS idx_leads_readiness_score ON public.leads (readiness_score DESC);
CREATE INDEX IF NOT EXISTS idx_leads_sequence_id ON public.leads (sequence_id) WHERE sequence_id IS NOT NULL;

-- ============================================================================
-- 3. ADMIN-CONTROLLED COMPANY USPs & FRANCHISE OFFERS (`public.company_pitch_assets`)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.company_pitch_assets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    asset_type TEXT NOT NULL CHECK (asset_type IN ('USP', 'FRANCHISE_OFFER')),
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    badge_tag TEXT NOT NULL DEFAULT '',
    whatsapp_snippet TEXT NOT NULL DEFAULT '',
    sort_order INTEGER NOT NULL DEFAULT 0,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    is_demo BOOLEAN NOT NULL DEFAULT FALSE,
    updated_by TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_company_pitch_assets_lookup
    ON public.company_pitch_assets (is_demo, asset_type, is_active, sort_order);

-- ============================================================================
-- 4. CHANNEL AD SPEND TABLE (`public.acquisition_channel_spend`)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.acquisition_channel_spend (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    month_key TEXT NOT NULL,
    source TEXT NOT NULL,
    spend_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
    is_demo BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (month_key, source, is_demo)
);

CREATE INDEX IF NOT EXISTS idx_acquisition_channel_spend_month
    ON public.acquisition_channel_spend (is_demo, month_key DESC);

-- ============================================================================
-- 5. OPTIONAL NON-COST COMMERCIAL COLUMNS ON `public.products` + UPDATED RPC
-- ============================================================================

ALTER TABLE IF EXISTS public.products
    ADD COLUMN IF NOT EXISTS ptr NUMERIC(10,2),
    ADD COLUMN IF NOT EXISTS pts NUMERIC(10,2),
    ADD COLUMN IF NOT EXISTS scheme_text TEXT,
    ADD COLUMN IF NOT EXISTS is_new_launch BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS is_slow_moving_offer BOOLEAN NOT NULL DEFAULT FALSE;

-- Drop old function signature before recreating with enriched return columns
DROP FUNCTION IF EXISTS public.fetch_pitch_catalog_products();

CREATE OR REPLACE FUNCTION public.fetch_pitch_catalog_products()
RETURNS TABLE (
    id UUID,
    brand_name TEXT,
    composition TEXT,
    segment TEXT,
    packing TEXT,
    mrp NUMERIC,
    ptr NUMERIC,
    pts NUMERIC,
    scheme_text TEXT,
    is_new_launch BOOLEAN,
    is_slow_moving_offer BOOLEAN,
    medical_uses TEXT[],
    hsn_code TEXT,
    gst_percentage NUMERIC,
    lifecycle_tag TEXT,
    peak_season_months TEXT[],
    status TEXT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    -- Strictly cost-masked: NEVER returns purchase_rate, landing_cost, vendor_name, or manufacturer
    SELECT
        p.id,
        p.brand_name,
        p.composition,
        COALESCE(NULLIF(TRIM(p.segment), ''), 'General') AS segment,
        p.packing,
        p.mrp,
        COALESCE(p.ptr, ROUND((p.mrp * 0.714)::numeric, 2)) AS ptr,
        COALESCE(p.pts, ROUND((COALESCE(p.ptr, p.mrp * 0.714) * 0.90)::numeric, 2)) AS pts,
        COALESCE(
            NULLIF(TRIM(p.scheme_text), ''),
            CASE
                WHEN LOWER(COALESCE(p.packing, '') || ' ' || COALESCE(p.segment, '')) ~ '(cream|gel|ointment|tube)'
                THEN '10+2'
                ELSE '10+1'
            END
        ) AS scheme_text,
        (COALESCE(p.is_new_launch, FALSE) OR COALESCE(p.lifecycle_tag, '') = 'New Launch') AS is_new_launch,
        (
            COALESCE(p.is_slow_moving_offer, FALSE)
            OR COALESCE(p.scheme_text, '') ~ '(10\+2|5\+1|20\+3)'
        ) AS is_slow_moving_offer,
        COALESCE(p.clinical_uses, '{}'::TEXT[]) AS medical_uses,
        p.hsn_code,
        p.gst_percentage,
        COALESCE(NULLIF(TRIM(p.lifecycle_tag), ''), 'Standard') AS lifecycle_tag,
        COALESCE(p.peak_season_months, '{}'::TEXT[]) AS peak_season_months,
        COALESCE(p.status, 'Active') AS status
    FROM public.products p
    WHERE COALESCE(p.status, 'Active') = 'Active'
    ORDER BY p.brand_name ASC;
$$;

-- ============================================================================
-- 6. ROW LEVEL SECURITY POLICIES
-- ============================================================================

ALTER TABLE public.company_pitch_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.acquisition_sequences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.acquisition_channel_spend ENABLE ROW LEVEL SECURITY;

-- company_pitch_assets: all authenticated approved users can SELECT active rows;
-- Super Admin & Sales Manager can SELECT all (including inactive) and INSERT/UPDATE/DELETE
DROP POLICY IF EXISTS "company_pitch_assets_select" ON public.company_pitch_assets;
CREATE POLICY "company_pitch_assets_select"
    ON public.company_pitch_assets FOR SELECT
    TO authenticated
    USING (
        public.is_approved_user()
        AND (
            is_active = TRUE
            OR public.current_pharma_role() IN ('super_admin', 'sales_manager')
        )
    );

DROP POLICY IF EXISTS "company_pitch_assets_insert" ON public.company_pitch_assets;
CREATE POLICY "company_pitch_assets_insert"
    ON public.company_pitch_assets FOR INSERT
    TO authenticated
    WITH CHECK (
        public.is_approved_user()
        AND public.current_pharma_role() IN ('super_admin', 'sales_manager')
    );

DROP POLICY IF EXISTS "company_pitch_assets_update" ON public.company_pitch_assets;
CREATE POLICY "company_pitch_assets_update"
    ON public.company_pitch_assets FOR UPDATE
    TO authenticated
    USING (
        public.is_approved_user()
        AND public.current_pharma_role() IN ('super_admin', 'sales_manager')
    )
    WITH CHECK (
        public.is_approved_user()
        AND public.current_pharma_role() IN ('super_admin', 'sales_manager')
    );

DROP POLICY IF EXISTS "company_pitch_assets_delete" ON public.company_pitch_assets;
CREATE POLICY "company_pitch_assets_delete"
    ON public.company_pitch_assets FOR DELETE
    TO authenticated
    USING (
        public.is_approved_user()
        AND public.current_pharma_role() IN ('super_admin', 'sales_manager')
    );

-- acquisition_sequences: approved Leads workspace users can SELECT; Super Admin / Sales Manager manage
DROP POLICY IF EXISTS "acquisition_sequences_select" ON public.acquisition_sequences;
CREATE POLICY "acquisition_sequences_select"
    ON public.acquisition_sequences FOR SELECT
    TO authenticated
    USING (
        public.is_approved_user()
        AND (is_demo = TRUE OR public.has_leads_workspace_access())
    );

DROP POLICY IF EXISTS "acquisition_sequences_manage" ON public.acquisition_sequences;
CREATE POLICY "acquisition_sequences_manage"
    ON public.acquisition_sequences FOR ALL
    TO authenticated
    USING (
        public.is_approved_user()
        AND public.current_pharma_role() IN ('super_admin', 'sales_manager')
    )
    WITH CHECK (
        public.is_approved_user()
        AND public.current_pharma_role() IN ('super_admin', 'sales_manager')
    );

-- acquisition_channel_spend: approved Leads workspace users can SELECT; Super Admin / Sales Manager manage
DROP POLICY IF EXISTS "acquisition_channel_spend_select" ON public.acquisition_channel_spend;
CREATE POLICY "acquisition_channel_spend_select"
    ON public.acquisition_channel_spend FOR SELECT
    TO authenticated
    USING (
        public.is_approved_user()
        AND (is_demo = TRUE OR public.has_leads_workspace_access())
    );

DROP POLICY IF EXISTS "acquisition_channel_spend_manage" ON public.acquisition_channel_spend;
CREATE POLICY "acquisition_channel_spend_manage"
    ON public.acquisition_channel_spend FOR ALL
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
-- 7. SEED REALISTIC INDIAN PCD DEMO DATA (`is_demo = true`) + DEFAULT LIVE ASSETS
-- ============================================================================

DO $$
DECLARE
    v_seq_fast UUID;
    v_seq_nurture UUID;
    v_seq_mr UUID;
BEGIN
    -- 7A. Seed 6 Madrosc Pharma USPs & 3 Active Franchise Offers (is_demo = true)
    IF NOT EXISTS (SELECT 1 FROM public.company_pitch_assets WHERE is_demo = TRUE) THEN
        INSERT INTO public.company_pitch_assets (
            asset_type, title, description, badge_tag, whatsapp_snippet, sort_order, is_active, is_demo, updated_by
        ) VALUES
        (
            'USP',
            '100% Written District Monopoly Guarantee',
            'Legally documented district-level exclusivity on stamped franchise agreement with zero intra-district channel conflict.',
            '100% Monopoly',
            '• *100% Written District Monopoly Guarantee* — Exclusive territory protection on signed franchise agreement.',
            1, TRUE, TRUE, 'Super Admin'
        ),
        (
            'USP',
            'WHO-GMP & ISO 9001:2015 Certified Manufacturing',
            '100% DCGI-approved formulations manufactured in state-of-the-art WHO-GMP & ISO 9001:2015 compliant plants with batch COA.',
            'WHO-GMP',
            '• *WHO-GMP & ISO 9001:2015 Certified Range* — DCGI-approved molecules with assured batch quality & COA.',
            2, TRUE, TRUE, 'Super Admin'
        ),
        (
            'USP',
            'Same-Day Dispatch from Chandigarh Hub',
            'Orders confirmed before 4:00 PM IST ship the same day via Trackon, Blue Dart, DTDC, or VRL with instant LR tracking.',
            'Same-Day Dispatch',
            '• *Same-Day Dispatch (Chandigarh Hub)* — Orders confirmed by 4 PM ship same day with live courier LR tracking.',
            3, TRUE, TRUE, 'Super Admin'
        ),
        (
            'USP',
            'Free Promotional Kit: Visual Aid, MR Bag, LBLs & Reminder Cards',
            'Zero-cost launch kit including luxury visual aid binder, MR detailing bag, LBLs, doctor reminder cards, and prescription pads.',
            'Free Promo Kit',
            '• *Free Complete Promotional Kit* — Visual Aid, MR Bag, LBLs, Reminder Cards & Rx Pads included at zero extra cost.',
            4, TRUE, TRUE, 'Super Admin'
        ),
        (
            'USP',
            'Zero Rigid Monthly Target Pressure for First 90 Days',
            'Ramp up your doctor calls & chemist coverage without punitive monthly quota pressure during your first 90-day territory build.',
            'Zero 90-Day Target',
            '• *Zero Monthly Target Pressure (First 90 Days)* — Focus on prescription generation while building your district base.',
            5, TRUE, TRUE, 'Super Admin'
        ),
        (
            'USP',
            'Transparent High-Margin PTR/PTS Pricing',
            'Net-rate transparency with 28%+ retailer margin structure, clean GST billing, and zero hidden freight or packing surcharges.',
            'High-Margin PTR/PTS',
            '• *Transparent High-Margin PTR/PTS Pricing* — Clean GST billing with strong chemist & stockist margins across 350+ SKUs.',
            6, TRUE, TRUE, 'Super Admin'
        ),
        (
            'FRANCHISE_OFFER',
            'First Order ₹50,000+: Free Full Visual Aid + MR Bag + 5% Introductory Bonus Stock',
            'Ideal starter slab for newly verified 20B/21B partners locking their district monopoly.',
            'Intro Offer',
            '🎁 *Starter Slab (₹50,000+ 1st Order):* Free Full Visual Aid + MR Bag + 5% Introductory Bonus Stock.',
            1, TRUE, TRUE, 'Super Admin'
        ),
        (
            'FRANCHISE_OFFER',
            'First Order ₹1,00,000+: Extra 10+2 Scheme Across Core Ortho & Gastro Range',
            'Boost opening gross margin on high-velocity Aceclofenac, Pantoprazole DSR, and Cefixime lines.',
            '10+2 Slab',
            '🔥 *Growth Slab (₹1,00,000+ 1st Order):* Extra 10+2 Scheme across Core Ortho & Gastro formulations.',
            2, TRUE, TRUE, 'Super Admin'
        ),
        (
            'FRANCHISE_OFFER',
            'Fast-Track 48-Hr License Onboarding: Priority District Lock + Custom Sample Box',
            'Submit GSTIN + Form 20B/21B within 48 hours to get instant district lock & air-shipped sample box.',
            '48-Hr Fast-Track',
            '⚡ *48-Hr Fast-Track Onboarding:* Priority district lock + air-dispatched Sample Box on 20B/21B verification.',
            3, TRUE, TRUE, 'Super Admin'
        );
    END IF;

    -- Also ensure default Live USPs & Offers exist if live table is completely empty
    IF NOT EXISTS (SELECT 1 FROM public.company_pitch_assets WHERE is_demo = FALSE) THEN
        INSERT INTO public.company_pitch_assets (
            asset_type, title, description, badge_tag, whatsapp_snippet, sort_order, is_active, is_demo, updated_by
        )
        SELECT
            asset_type, title, description, badge_tag, whatsapp_snippet, sort_order, is_active, FALSE, updated_by
        FROM public.company_pitch_assets
        WHERE is_demo = TRUE;
    END IF;

    -- 7B. Seed 3 Outreach Sequences (is_demo = true)
    IF NOT EXISTS (SELECT 1 FROM public.acquisition_sequences WHERE is_demo = TRUE) THEN
        INSERT INTO public.acquisition_sequences (name, target_profile, steps_json, is_active, is_demo)
        VALUES
        (
            'Verified Distributor Fast-Track (5-Day Close)',
            'Existing Pharma Distributor',
            '[
              {"step":1,"day":0,"channel":"Call","title":"Speed-to-Lead Discovery & Territory Check","goal":"Verify district vacancy, current billing volume & demanded molecules"},
              {"step":2,"day":0,"channel":"WhatsApp","title":"Segment PTR/PTS Rate Card + USPs","goal":"Share matched SKUs with 10+1 / 10+2 schemes & monopoly assurance"},
              {"step":3,"day":1,"channel":"Sample Kit","title":"Dispatch Visual Aid + Core Sample Box","goal":"Ship physical kit via Blue Dart/DTDC with AWB tracking"},
              {"step":4,"day":3,"channel":"Call","title":"Sample Review & 72-Hr Monopoly Soft-Lock","goal":"Lock district exclusively and finalize opening ₹1L+ indent"},
              {"step":5,"day":5,"channel":"Call","title":"GSTIN + 20B/21B Verification & Conversion","goal":"Complete atomic handover to Partner CRM"}
            ]'::jsonb,
            TRUE,
            TRUE
        )
        RETURNING id INTO v_seq_fast;

        INSERT INTO public.acquisition_sequences (name, target_profile, steps_json, is_active, is_demo)
        VALUES
        (
            'Sample-to-Order 14-Day Cadence',
            'Retail Chemist Upgrading',
            '[
              {"step":1,"day":0,"channel":"Call","title":"Qualification & Chemist Footprint Audit","goal":"Assess Rx pull and high-velocity molecules"},
              {"step":2,"day":1,"channel":"WhatsApp","title":"Introductory ₹50k Starter Slab Offer","goal":"Pitch 5% bonus stock + free promo kit"},
              {"step":3,"day":3,"channel":"Sample Kit","title":"Product Catalogue & Sample Dispatch","goal":"Courier physical visual aid & samples"},
              {"step":4,"day":7,"channel":"Call","title":"Post-Delivery Sample Quality Check","goal":"Confirm delivery & review doctor feedback"},
              {"step":5,"day":10,"channel":"WhatsApp","title":"District Scarcity & 10+2 Scheme Reminder","goal":"Create urgency before territory lock"},
              {"step":6,"day":14,"channel":"Call","title":"Closing Call & First Indent Sign-off","goal":"Confirm NEFT/RTGS opening order"}
            ]'::jsonb,
            TRUE,
            TRUE
        )
        RETURNING id INTO v_seq_nurture;

        INSERT INTO public.acquisition_sequences (name, target_profile, steps_json, is_active, is_demo)
        VALUES
        (
            'MR-to-Entrepreneur DL Assistance Cadence',
            'Experienced MR Starting PCD',
            '[
              {"step":1,"day":0,"channel":"Call","title":"MR Experience & Doctor Coverage Discovery","goal":"Map existing prescriber relationships & target molecules"},
              {"step":2,"day":2,"channel":"WhatsApp","title":"Third-Party Billing & DL Readiness Guide","goal":"Explain fast-track onboarding while DL 20B/21B is under process"},
              {"step":3,"day":5,"channel":"Call","title":"Starter Molecule Basket Finalization","goal":"Curate 12-15 high-margin core SKUs"},
              {"step":4,"day":9,"channel":"WhatsApp","title":"90-Day Zero Target Assurance + Promo Kit","goal":"De-risk launch transition"}
            ]'::jsonb,
            TRUE,
            TRUE
        )
        RETURNING id INTO v_seq_mr;
    ELSE
        SELECT id INTO v_seq_fast FROM public.acquisition_sequences WHERE is_demo = TRUE ORDER BY created_at ASC LIMIT 1;
        SELECT id INTO v_seq_nurture FROM public.acquisition_sequences WHERE is_demo = TRUE ORDER BY created_at ASC OFFSET 1 LIMIT 1;
        SELECT id INTO v_seq_mr FROM public.acquisition_sequences WHERE is_demo = TRUE ORDER BY created_at ASC OFFSET 2 LIMIT 1;
    END IF;

    -- 7C. Seed Monthly Channel Ad Spend (is_demo = true)
    INSERT INTO public.acquisition_channel_spend (month_key, source, spend_amount, is_demo)
    VALUES
        (TO_CHAR(NOW(), 'YYYY-MM'), 'Meta Ads', 48000, TRUE),
        (TO_CHAR(NOW(), 'YYYY-MM'), 'IndiaMART', 32000, TRUE),
        (TO_CHAR(NOW(), 'YYYY-MM'), 'PharmaHopers', 24000, TRUE),
        (TO_CHAR(NOW(), 'YYYY-MM'), 'TradeIndia', 18000, TRUE),
        (TO_CHAR(NOW(), 'YYYY-MM'), 'Website', 6000, TRUE),
        (TO_CHAR(NOW(), 'YYYY-MM'), 'Referral', 5000, TRUE),
        (TO_CHAR(NOW(), 'YYYY-MM'), 'Walk-In / Direct', 0, TRUE),
        (TO_CHAR(NOW(), 'YYYY-MM'), 'Bulk CSV', 4000, TRUE)
    ON CONFLICT (month_key, source, is_demo) DO NOTHING;

    -- 7D. Update existing demo leads (if present in DB) with realistic demanded molecules, scoring & dialer telemetry
    UPDATE public.leads
       SET demanded_molecules = ARRAY['Aceclofenac + Paracetamol + Serratiopeptidase', 'Cefixime 200mg', 'Pantoprazole 40mg + Domperidone SR'],
           demand_notes = 'High orthopedic & GP prescription base in Jalandhar belt; wants 10+2 scheme on Gastro & Ortho.',
           readiness_score = 92,
           call_attempts = 4,
           calls_connected = 3,
           last_call_disposition = 'Connected — High Interest',
           sequence_id = COALESCE(sequence_id, v_seq_fast),
           sequence_step = GREATEST(sequence_step, 4),
           next_best_action = 'Confirm ₹2.2L opening indent before 72h Jalandhar hold expires'
     WHERE is_demo = TRUE AND firm_name ILIKE '%Doaba Healthcare%';

    UPDATE public.leads
       SET demanded_molecules = ARRAY['Glimepiride 1mg + Metformin 500mg SR', 'Telmisartan 40mg + Amlodipine 5mg', 'Rabeprazole + Domperidone SR'],
           demand_notes = 'Upgrading retail medical store in Aminabad to wholesale PCD; needs DL 20B/21B checklist.',
           readiness_score = 74,
           call_attempts = 0,
           calls_connected = 0,
           sequence_id = COALESCE(sequence_id, v_seq_nurture),
           sequence_step = GREATEST(sequence_step, 1),
           next_best_action = 'URGENT: Breach SLA dial immediately & pitch 48-hr fast-track onboarding'
     WHERE is_demo = TRUE AND firm_name ILIKE '%Awadh Medicos%';

    UPDATE public.leads
       SET demanded_molecules = ARRAY['Aceclofenac + Paracetamol + Serratiopeptidase', 'Telmisartan 40mg + Amlodipine 5mg', 'Pantoprazole 40mg + Domperidone SR'],
           demand_notes = 'Covering 120+ Pune orthopedic & physician clinics; wants monopoly visual aid + sample kit.',
           readiness_score = 86,
           call_attempts = 2,
           calls_connected = 2,
           last_call_disposition = 'Connected — Sample Requested',
           sequence_id = COALESCE(sequence_id, v_seq_fast),
           sequence_step = GREATEST(sequence_step, 2),
           next_best_action = 'Dispatch Visual Aid + Ortho/Cardio Sample Kit & offer 72h Pune hold'
     WHERE is_demo = TRUE AND firm_name ILIKE '%Sahyadri Curewell%';

    UPDATE public.leads
       SET demanded_molecules = ARRAY['Telmisartan 40mg + Amlodipine 5mg', 'Pantoprazole 40mg + Domperidone SR', 'Diclofenac Gel'],
           demand_notes = '4 field MRs in Karnal-Panipat; hold expiring within 8 hours — ready for final closing call.',
           readiness_score = 95,
           call_attempts = 5,
           calls_connected = 4,
           last_call_disposition = 'Connected — DL Under Process',
           sequence_id = COALESCE(sequence_id, v_seq_fast),
           sequence_step = GREATEST(sequence_step, 5),
           next_best_action = 'PRIORITY CLOSE: Hold expires <12h — convert Karnal partner today'
     WHERE is_demo = TRUE AND firm_name ILIKE '%Shree Balaji Pharma%';
END $$;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.company_pitch_assets TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.acquisition_sequences TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.acquisition_channel_spend TO authenticated;
GRANT EXECUTE ON FUNCTION public.fetch_pitch_catalog_products() TO authenticated;

COMMIT;
