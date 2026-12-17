-- ============================================================================
-- MADROSC CRM — PHASE 2E: 4-TAB ACQUISITION CALL MODE, YEARLY INCENTIVE SLABS,
-- PROFORMA INVOICE GENERATOR & SCHEME / SPECIAL RATE APPROVAL WORKFLOW
-- Target Supabase project: uxstrrdgyqdrcrpqtkwq
-- Strictly additive & idempotent. Zero regression on Phase 1 / Phase 2A-2D.
-- ============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- Expand lead_activities activity_type CHECK constraint safely to include
-- 'Proforma Generated' and 'Rate Approval'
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
            'Collateral Shared',
            'Proforma Generated',
            'Rate Approval'
        ));
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

-- ============================================================================
-- 1. YEARLY INCENTIVE SLABS (`public.yearly_incentive_slabs`)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.yearly_incentive_slabs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    financial_year TEXT NOT NULL DEFAULT 'FY 2026-27',
    slab_name TEXT NOT NULL,
    min_annual_turnover NUMERIC(14,2) NOT NULL DEFAULT 0,
    max_annual_turnover NUMERIC(14,2),
    incentive_percent NUMERIC(5,2) NOT NULL DEFAULT 0,
    bonus_reward TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    sort_order INTEGER NOT NULL DEFAULT 0,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    is_demo BOOLEAN NOT NULL DEFAULT FALSE,
    updated_by TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_yearly_incentive_slabs_lookup
    ON public.yearly_incentive_slabs (is_demo, is_active, financial_year, sort_order);

ALTER TABLE public.yearly_incentive_slabs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "yearly_incentive_slabs_select" ON public.yearly_incentive_slabs;
CREATE POLICY "yearly_incentive_slabs_select"
    ON public.yearly_incentive_slabs FOR SELECT
    TO authenticated
    USING (
        public.is_approved_user()
        AND (
            is_active = TRUE
            OR public.current_pharma_role() IN ('super_admin', 'sales_manager')
        )
    );

DROP POLICY IF EXISTS "yearly_incentive_slabs_manage" ON public.yearly_incentive_slabs;
CREATE POLICY "yearly_incentive_slabs_manage"
    ON public.yearly_incentive_slabs FOR ALL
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
-- 2. PROFORMA INVOICES (`public.lead_proformas`)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.lead_proformas (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    proforma_number TEXT UNIQUE NOT NULL,
    lead_id UUID NOT NULL REFERENCES public.leads(id) ON DELETE CASCADE,
    bill_to_firm TEXT NOT NULL,
    bill_to_contact TEXT NOT NULL DEFAULT '',
    bill_to_phone TEXT NOT NULL DEFAULT '',
    bill_to_address TEXT NOT NULL DEFAULT '',
    bill_to_district TEXT NOT NULL DEFAULT '',
    bill_to_state TEXT NOT NULL DEFAULT '',
    bill_to_gstin TEXT,
    bill_to_dl_20b TEXT,
    bill_to_dl_21b TEXT,
    rate_basis TEXT NOT NULL DEFAULT 'PTS' CHECK (rate_basis IN ('PTS', 'PTR')),
    items_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    subtotal_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
    free_goods_value NUMERIC(14,2) NOT NULL DEFAULT 0,
    taxable_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
    tax_type TEXT NOT NULL DEFAULT 'IGST' CHECK (tax_type IN ('CGST_SGST', 'IGST')),
    cgst_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
    sgst_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
    igst_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
    round_off NUMERIC(10,2) NOT NULL DEFAULT 0,
    grand_total NUMERIC(14,2) NOT NULL DEFAULT 0,
    validity_days INTEGER NOT NULL DEFAULT 7,
    payment_terms TEXT NOT NULL DEFAULT '100% Advance NEFT / RTGS prior to dispatch',
    notes TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'Draft' CHECK (status IN ('Draft', 'Pending Approval', 'Approved', 'Shared', 'Converted')),
    approval_id UUID,
    created_by TEXT NOT NULL DEFAULT 'Inside Sales',
    is_demo BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_lead_proformas_lookup
    ON public.lead_proformas (is_demo, lead_id, created_at DESC);

ALTER TABLE public.lead_proformas ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "lead_proformas_select" ON public.lead_proformas;
CREATE POLICY "lead_proformas_select"
    ON public.lead_proformas FOR SELECT
    TO authenticated
    USING (
        public.is_approved_user()
        AND (
            is_demo = TRUE
            OR public.current_pharma_role() IN ('super_admin', 'sales_manager', 'accounts_compliance')
            OR LOWER(TRIM(created_by)) = LOWER(TRIM(public.current_exec_name()))
            OR EXISTS (
                SELECT 1 FROM public.leads l
                 WHERE l.id = lead_proformas.lead_id
                   AND LOWER(TRIM(l.assigned_to)) = LOWER(TRIM(public.current_exec_name()))
            )
        )
    );

DROP POLICY IF EXISTS "lead_proformas_insert" ON public.lead_proformas;
CREATE POLICY "lead_proformas_insert"
    ON public.lead_proformas FOR INSERT
    TO authenticated
    WITH CHECK (
        public.is_approved_user()
        AND (is_demo = TRUE OR public.has_leads_workspace_access())
    );

DROP POLICY IF EXISTS "lead_proformas_update" ON public.lead_proformas;
CREATE POLICY "lead_proformas_update"
    ON public.lead_proformas FOR UPDATE
    TO authenticated
    USING (
        public.is_approved_user()
        AND (
            is_demo = TRUE
            OR public.current_pharma_role() IN ('super_admin', 'sales_manager', 'accounts_compliance')
            OR LOWER(TRIM(created_by)) = LOWER(TRIM(public.current_exec_name()))
            OR EXISTS (
                SELECT 1 FROM public.leads l
                 WHERE l.id = lead_proformas.lead_id
                   AND LOWER(TRIM(l.assigned_to)) = LOWER(TRIM(public.current_exec_name()))
            )
        )
    )
    WITH CHECK (
        public.is_approved_user()
        AND (is_demo = TRUE OR public.has_leads_workspace_access())
    );

-- ============================================================================
-- 3. SPECIAL RATE & SCHEME APPROVAL REQUESTS (`public.acquisition_rate_approvals`)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.acquisition_rate_approvals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    request_code TEXT UNIQUE NOT NULL,
    lead_id UUID NOT NULL REFERENCES public.leads(id) ON DELETE CASCADE,
    proforma_id UUID REFERENCES public.lead_proformas(id) ON DELETE SET NULL,
    request_type TEXT NOT NULL CHECK (request_type IN (
        'Special SKU Rate',
        'Extra Scheme Slab',
        'Additional Cash Discount',
        'Credit Exception',
        'Bonus Promo Kit'
    )),
    product_summary TEXT NOT NULL DEFAULT '',
    standard_offer TEXT NOT NULL DEFAULT '',
    requested_offer TEXT NOT NULL DEFAULT '',
    expected_order_value NUMERIC(14,2) NOT NULL DEFAULT 0,
    justification TEXT NOT NULL DEFAULT '',
    requested_by TEXT NOT NULL,
    routed_to TEXT NOT NULL DEFAULT 'Team Lead' CHECK (routed_to IN ('Team Lead', 'Management')),
    status TEXT NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending', 'Approved', 'Counter-Offered', 'Rejected')),
    decision_note TEXT,
    decided_by TEXT,
    decided_at TIMESTAMPTZ,
    valid_until TIMESTAMPTZ,
    is_demo BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_acquisition_rate_approvals_lookup
    ON public.acquisition_rate_approvals (is_demo, status, lead_id, created_at DESC);

ALTER TABLE public.acquisition_rate_approvals ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "acquisition_rate_approvals_select" ON public.acquisition_rate_approvals;
CREATE POLICY "acquisition_rate_approvals_select"
    ON public.acquisition_rate_approvals FOR SELECT
    TO authenticated
    USING (
        public.is_approved_user()
        AND (
            is_demo = TRUE
            OR public.current_pharma_role() IN ('super_admin', 'sales_manager', 'accounts_compliance')
            OR LOWER(TRIM(requested_by)) = LOWER(TRIM(public.current_exec_name()))
            OR EXISTS (
                SELECT 1 FROM public.leads l
                 WHERE l.id = acquisition_rate_approvals.lead_id
                   AND LOWER(TRIM(l.assigned_to)) = LOWER(TRIM(public.current_exec_name()))
            )
        )
    );

DROP POLICY IF EXISTS "acquisition_rate_approvals_insert" ON public.acquisition_rate_approvals;
CREATE POLICY "acquisition_rate_approvals_insert"
    ON public.acquisition_rate_approvals FOR INSERT
    TO authenticated
    WITH CHECK (
        public.is_approved_user()
        AND (is_demo = TRUE OR public.has_leads_workspace_access())
    );

DROP POLICY IF EXISTS "acquisition_rate_approvals_update" ON public.acquisition_rate_approvals;
CREATE POLICY "acquisition_rate_approvals_update"
    ON public.acquisition_rate_approvals FOR UPDATE
    TO authenticated
    USING (
        public.is_approved_user()
        AND (
            is_demo = TRUE
            OR public.current_pharma_role() IN ('super_admin', 'sales_manager')
        )
    )
    WITH CHECK (
        public.is_approved_user()
        AND (
            is_demo = TRUE
            OR public.current_pharma_role() IN ('super_admin', 'sales_manager')
        )
    );

-- Sync proforma status cleanly when an approval decision is recorded
CREATE OR REPLACE FUNCTION public.sync_proforma_on_rate_approval()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF NEW.proforma_id IS NOT NULL AND NEW.status IS DISTINCT FROM OLD.status THEN
        UPDATE public.lead_proformas
           SET status = CASE
                            WHEN NEW.status = 'Approved' THEN 'Approved'
                            WHEN NEW.status IN ('Counter-Offered', 'Rejected') THEN 'Draft'
                            ELSE 'Pending Approval'
                        END,
               approval_id = NEW.id,
               updated_at = NOW()
         WHERE id = NEW.proforma_id;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_proforma_on_rate_approval ON public.acquisition_rate_approvals;
CREATE TRIGGER trg_sync_proforma_on_rate_approval
    AFTER UPDATE ON public.acquisition_rate_approvals
    FOR EACH ROW
    EXECUTE FUNCTION public.sync_proforma_on_rate_approval();

-- ============================================================================
-- 4. TOP DEMANDING COMPANY PRODUCTS RPC (`fetch_top_demanding_products`)
-- Strictly cost-masked: NEVER returns purchase_rate, landing_cost, vendor_name, manufacturer
-- ============================================================================

DROP FUNCTION IF EXISTS public.fetch_top_demanding_products();

CREATE OR REPLACE FUNCTION public.fetch_top_demanding_products()
RETURNS TABLE (
    id UUID,
    brand_name TEXT,
    composition TEXT,
    segment TEXT,
    packing TEXT,
    hsn_code TEXT,
    gst_pct NUMERIC,
    mrp NUMERIC,
    ptr NUMERIC,
    pts NUMERIC,
    scheme_text TEXT,
    is_new_launch BOOLEAN,
    is_slow_moving_offer BOOLEAN,
    medical_uses TEXT[],
    demand_rank INTEGER,
    units_sold_90d NUMERIC,
    demand_tier TEXT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    WITH sales_90d AS (
        SELECT
            LOWER(TRIM(ii.product_name)) AS brand_key,
            SUM(COALESCE(ii.quantity, 0)) AS units_90d
        FROM public.invoice_items ii
        JOIN public.invoices inv ON inv.id = ii.invoice_id
        WHERE inv.date >= (CURRENT_DATE - INTERVAL '90 days')
        GROUP BY LOWER(TRIM(ii.product_name))
    ),
    ranked AS (
        SELECT
            p.id,
            p.brand_name,
            p.composition,
            COALESCE(NULLIF(TRIM(p.segment), ''), 'General') AS segment,
            p.packing,
            COALESCE(NULLIF(TRIM(p.hsn_code), ''), '30049099') AS hsn_code,
            COALESCE(p.gst_percentage, 12) AS gst_pct,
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
            COALESCE(s.units_90d, 0) AS units_sold_90d,
            ROW_NUMBER() OVER (
                ORDER BY
                    COALESCE(s.units_90d, 0) DESC,
                    (COALESCE(p.is_new_launch, FALSE) OR COALESCE(p.lifecycle_tag, '') = 'New Launch') DESC,
                    p.brand_name ASC
            )::INTEGER AS demand_rank
        FROM public.products p
        LEFT JOIN sales_90d s ON s.brand_key = LOWER(TRIM(p.brand_name))
        WHERE COALESCE(p.status, 'Active') = 'Active'
    )
    SELECT
        r.id,
        r.brand_name,
        r.composition,
        r.segment,
        r.packing,
        r.hsn_code,
        r.gst_pct,
        r.mrp,
        r.ptr,
        r.pts,
        r.scheme_text,
        r.is_new_launch,
        r.is_slow_moving_offer,
        r.medical_uses,
        r.demand_rank,
        r.units_sold_90d,
        CASE
            WHEN r.units_sold_90d > 0 AND r.demand_rank <= 5 THEN 'Top Mover'
            WHEN r.units_sold_90d > 0 AND r.demand_rank <= 12 THEN 'Fast Moving'
            WHEN r.is_new_launch THEN 'Priority Launch'
            ELSE 'Core Demand'
        END AS demand_tier
    FROM ranked r
    ORDER BY r.demand_rank ASC;
$$;

GRANT EXECUTE ON FUNCTION public.fetch_top_demanding_products() TO authenticated;

-- ============================================================================
-- 5. SEED DEMO DATA (`is_demo = TRUE`) + DEFAULT LIVE YEARLY SLABS
-- ============================================================================

DO $$
DECLARE
    v_lead_1 UUID;
    v_lead_13 UUID;
    v_proforma_1 UUID;
    v_proforma_2 UUID;
BEGIN
    -- 5A. Yearly Incentive Slabs (Demo + Live defaults)
    IF NOT EXISTS (SELECT 1 FROM public.yearly_incentive_slabs WHERE is_demo = TRUE) THEN
        INSERT INTO public.yearly_incentive_slabs (
            financial_year, slab_name, min_annual_turnover, max_annual_turnover,
            incentive_percent, bonus_reward, description, sort_order, is_active, is_demo, updated_by
        ) VALUES
        (
            'FY 2026-27', 'Silver Partner', 1000000, 2000000, 1.5,
            '1.5% Annual Credit Note + Free Promo Refills',
            'Achieve ₹10L–₹20L net annual billing for year-end credit note.',
            1, TRUE, TRUE, 'Super Admin'
        ),
        (
            'FY 2026-27', 'Gold Partner', 2000000, 3500000, 2.5,
            '2.5% Credit Note + Annual Goa Conclave',
            'Unlock 2.5% turnover rebate & 2-person invite to Annual Partner Summit.',
            2, TRUE, TRUE, 'Super Admin'
        ),
        (
            'FY 2026-27', 'Platinum Partner', 3500000, 5000000, 4.0,
            '4.0% Credit Note + Priority New Launch Exclusivity',
            'Highest-priority district exclusivity & quarterly doctor-camp support.',
            3, TRUE, TRUE, 'Super Admin'
        ),
        (
            'FY 2026-27', 'Diamond Partner', 5000000, NULL, 6.0,
            '6.0% Turnover Rebate + International Club + Zero Freight',
            'Top institutional club tier with zero freight charges & 6% annual rebate.',
            4, TRUE, TRUE, 'Super Admin'
        );
    END IF;

    IF NOT EXISTS (SELECT 1 FROM public.yearly_incentive_slabs WHERE is_demo = FALSE) THEN
        INSERT INTO public.yearly_incentive_slabs (
            financial_year, slab_name, min_annual_turnover, max_annual_turnover,
            incentive_percent, bonus_reward, description, sort_order, is_active, is_demo, updated_by
        ) VALUES
        ('FY 2026-27', 'Silver Partner', 1000000, 2000000, 1.5, '1.5% Annual Credit Note + Free Promo Refills', 'Annual billing milestone ₹10L–₹20L.', 1, TRUE, FALSE, 'System'),
        ('FY 2026-27', 'Gold Partner', 2000000, 3500000, 2.5, '2.5% Credit Note + Annual Partner Summit', 'Annual billing milestone ₹20L–₹35L.', 2, TRUE, FALSE, 'System'),
        ('FY 2026-27', 'Platinum Partner', 3500000, 5000000, 4.0, '4.0% Credit Note + Priority New Launch Rights', 'Annual billing milestone ₹35L–₹50L.', 3, TRUE, FALSE, 'System'),
        ('FY 2026-27', 'Diamond Partner', 5000000, NULL, 6.0, '6.0% Turnover Rebate + Zero Freight Allowance', 'Annual billing milestone ₹50L+.', 4, TRUE, FALSE, 'System');
    END IF;

    -- 5B. Sample Demo Proformas & Special Rate Approval Requests
    SELECT id INTO v_lead_1 FROM public.leads WHERE is_demo = TRUE AND lead_code = 'LD-2026-0101' LIMIT 1;
    SELECT id INTO v_lead_13 FROM public.leads WHERE is_demo = TRUE AND lead_code = 'LD-2026-0113' LIMIT 1;

    IF v_lead_1 IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.lead_proformas WHERE proforma_number = 'PI-2026-0001') THEN
        INSERT INTO public.lead_proformas (
            proforma_number, lead_id, bill_to_firm, bill_to_contact, bill_to_phone,
            bill_to_address, bill_to_district, bill_to_state, bill_to_gstin,
            bill_to_dl_20b, bill_to_dl_21b, rate_basis, items_json,
            subtotal_amount, free_goods_value, taxable_amount, tax_type,
            cgst_amount, sgst_amount, igst_amount, round_off, grand_total,
            validity_days, payment_terms, notes, status, created_by, is_demo
        ) VALUES (
            'PI-2026-0001', v_lead_1, 'Doaba Healthcare Distributors', 'Vikas Sharma', '9815423019',
            'Shop 14, Railway Road, Karnal', 'Karnal', 'Haryana', '06AAACD1122K1Z8',
            'HR-KNL-20B-4410', 'HR-KNL-21B-4411', 'PTS',
            '[{"product_id":"p1","brand_name":"PANMAD-DSR","composition":"Pantoprazole 40mg + Domperidone 30mg SR","hsn_code":"30049099","packing":"10x10 Alu-Alu","qty":100,"free_qty":20,"scheme_label":"10+2 Approved","standard_rate":410,"applied_rate":395,"discount_pct":0,"gst_pct":12,"taxable_amount":39500,"gst_amount":4740,"line_total":44240,"requires_approval":true}]'::jsonb,
            39500, 7900, 39500, 'IGST', 0, 0, 4740, 0, 44240,
            7, '100% Advance NEFT / RTGS prior to dispatch',
            'Karnal Monopoly Opening Launch Indent with approved 10+2 intro slab.', 'Approved', 'Sneha M.', TRUE
        )
        RETURNING id INTO v_proforma_1;

        IF NOT EXISTS (SELECT 1 FROM public.acquisition_rate_approvals WHERE request_code = 'REQ-2026-0001') THEN
            INSERT INTO public.acquisition_rate_approvals (
                request_code, lead_id, proforma_id, request_type, product_summary,
                standard_offer, requested_offer, expected_order_value, justification,
                requested_by, routed_to, status, decision_note, decided_by, decided_at, is_demo
            ) VALUES (
                'REQ-2026-0001', v_lead_1, v_proforma_1, 'Extra Scheme Slab',
                'PANMAD-DSR & MADRO-CEF 200',
                '10+1 Standard Slab @ ₹410 PTS',
                '10+2 Launch Slab @ ₹395 PTS (100 Boxes)',
                185000,
                'Verified 20B/21B partner locking Karnal Monopoly with 4 field MRs.',
                'Sneha M.', 'Management', 'Approved',
                'Approved for opening Karnal monopoly order only; standard rates apply on repeat.',
                'Super Admin', NOW() - INTERVAL '3 hours', TRUE
            );
        END IF;
    END IF;

    IF v_lead_13 IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.lead_proformas WHERE proforma_number = 'PI-2026-0002') THEN
        INSERT INTO public.lead_proformas (
            proforma_number, lead_id, bill_to_firm, bill_to_contact, bill_to_phone,
            bill_to_address, bill_to_district, bill_to_state, bill_to_gstin,
            rate_basis, items_json,
            subtotal_amount, free_goods_value, taxable_amount, tax_type,
            cgst_amount, sgst_amount, igst_amount, round_off, grand_total,
            validity_days, payment_terms, notes, status, created_by, is_demo
        ) VALUES (
            'PI-2026-0002', v_lead_13, 'Ambala Pharma Syndicate', 'Rohit Bansal', '9896044321',
            'Nicholson Road, Ambala Cantt', 'Ambala', 'Haryana', '06AAACA9123B1Z1',
            'PTS',
            '[{"product_id":"p2","brand_name":"MADRO-CEF 200","composition":"Cefixime 200mg DT","hsn_code":"30049099","packing":"10x10 Alu-Alu","qty":120,"free_qty":24,"scheme_label":"10+2 Requested","standard_rate":520,"applied_rate":495,"discount_pct":0,"gst_pct":12,"taxable_amount":59400,"gst_amount":7128,"line_total":66528,"requires_approval":true}]'::jsonb,
            59400, 11880, 59400, 'IGST', 0, 0, 7128, 0, 66528,
            7, '100% Advance NEFT prior to dispatch',
            'Pending Team Lead sign-off for extra 10+2 pediatric + antibiotic launch slab.', 'Pending Approval', 'Sneha M.', TRUE
        )
        RETURNING id INTO v_proforma_2;

        IF NOT EXISTS (SELECT 1 FROM public.acquisition_rate_approvals WHERE request_code = 'REQ-2026-0002') THEN
            INSERT INTO public.acquisition_rate_approvals (
                request_code, lead_id, proforma_id, request_type, product_summary,
                standard_offer, requested_offer, expected_order_value, justification,
                requested_by, routed_to, status, is_demo
            ) VALUES (
                'REQ-2026-0002', v_lead_13, v_proforma_2, 'Special SKU Rate',
                'MADRO-CEF 200 (120 Boxes)',
                '₹520 PTS · 10+1',
                '₹495 PTS · 10+2 Intro Slab',
                195000,
                'Ambala Cantt pediatric wholesaler switching from competitor brand with ₹1.95L initial indent.',
                'Sneha M.', 'Team Lead', 'Pending', TRUE
            );
        END IF;
    END IF;
END $$;

COMMIT;
