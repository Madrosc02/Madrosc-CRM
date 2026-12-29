-- ============================================================================
-- PHASE 12: WORKING CAPITAL DEFENSE, STOCK RUNWAY, EXPIRY MATCHER,
-- DISPATCH/CLAIMS, PORTAL INGESTION GOVERNANCE & GLOBAL TRGM SEARCH
-- Target Supabase project: uxstrrdgyqdrcrpqtkwq
-- STRICTLY ADDITIVE & IDEMPOTENT (ZERO DROP TABLE, ZERO TRUNCATE, ZERO DELETE).
-- Safe to run multiple times in Supabase SQL Editor.
-- ============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

DO $$
BEGIN
    CREATE EXTENSION IF NOT EXISTS pg_trgm;
EXCEPTION
    WHEN OTHERS THEN NULL;
END $$;

-- ----------------------------------------------------------------------------
-- 1. PROFORMA CREDIT TRAFFIC LIGHT GOVERNANCE & DISTRICT BENCHMARKS
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.customer_credit_governance_settings (
    id TEXT PRIMARY KEY DEFAULT 'default',
    shadow_mode_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    amber_overdue_days INT NOT NULL DEFAULT 30,
    red_overdue_days INT NOT NULL DEFAULT 60,
    amber_broken_promises INT NOT NULL DEFAULT 2,
    marg_freshness_hours INT NOT NULL DEFAULT 48,
    tier1_monthly_benchmark NUMERIC(14, 2) NOT NULL DEFAULT 125000,
    tier2_monthly_benchmark NUMERIC(14, 2) NOT NULL DEFAULT 75000,
    tier3_monthly_benchmark NUMERIC(14, 2) NOT NULL DEFAULT 40000,
    updated_by UUID,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.customer_credit_governance_settings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS credit_gov_settings_select ON public.customer_credit_governance_settings;
CREATE POLICY credit_gov_settings_select
    ON public.customer_credit_governance_settings
    FOR SELECT
    TO authenticated
    USING (public.is_active_crm_user());

DROP POLICY IF EXISTS credit_gov_settings_write ON public.customer_credit_governance_settings;
CREATE POLICY credit_gov_settings_write
    ON public.customer_credit_governance_settings
    FOR ALL
    TO authenticated
    USING (
        public.is_super_admin_user()
        OR LOWER(COALESCE(auth.jwt() ->> 'email', '')) = 'mirmehrajahmad31@gmail.com'
        OR EXISTS (
            SELECT 1
              FROM public.user_roles ur
             WHERE ur.user_id = auth.uid()
               AND COALESCE((to_jsonb(ur)->>'is_active')::BOOLEAN, TRUE) = TRUE
               AND LOWER(COALESCE(to_jsonb(ur)->>'status', 'approved')) = 'approved'
               AND (
                   LOWER(COALESCE(ur.role::text, '')) IN ('admin', 'super_admin')
                   OR LOWER(COALESCE(ur.enterprise_role::text, '')) IN ('super_admin', 'sales_manager')
               )
        )
    )
    WITH CHECK (
        public.is_super_admin_user()
        OR LOWER(COALESCE(auth.jwt() ->> 'email', '')) = 'mirmehrajahmad31@gmail.com'
        OR EXISTS (
            SELECT 1
              FROM public.user_roles ur
             WHERE ur.user_id = auth.uid()
               AND COALESCE((to_jsonb(ur)->>'is_active')::BOOLEAN, TRUE) = TRUE
               AND LOWER(COALESCE(to_jsonb(ur)->>'status', 'approved')) = 'approved'
               AND (
                   LOWER(COALESCE(ur.role::text, '')) IN ('admin', 'super_admin')
                   OR LOWER(COALESCE(ur.enterprise_role::text, '')) IN ('super_admin', 'sales_manager')
               )
        )
    );

-- Additive Credit Traffic-Light snapshot columns on lead_proformas (no breaking constraints)
ALTER TABLE IF EXISTS public.lead_proformas
    ADD COLUMN IF NOT EXISTS credit_light_status TEXT,
    ADD COLUMN IF NOT EXISTS credit_score INT,
    ADD COLUMN IF NOT EXISTS credit_override_reason TEXT,
    ADD COLUMN IF NOT EXISTS credit_override_by TEXT,
    ADD COLUMN IF NOT EXISTS credit_override_at TIMESTAMPTZ;

-- ----------------------------------------------------------------------------
-- 2. STOCKOUT & LOST-ORDER REVENUE ATTRIBUTION TABLE
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.lost_order_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace TEXT NOT NULL DEFAULT 'partner_crm' CHECK (workspace IN ('partner_crm', 'acquisition')),
    customer_id UUID REFERENCES public.customers(id) ON DELETE SET NULL,
    lead_id UUID REFERENCES public.leads(id) ON DELETE SET NULL,
    party_name TEXT NOT NULL,
    product_id UUID REFERENCES public.products(id) ON DELETE SET NULL,
    brand_name TEXT NOT NULL,
    reason_code TEXT NOT NULL CHECK (reason_code IN ('out_of_stock', 'rate_gap', 'short_expiry', 'not_in_catalog', 'other')),
    estimated_boxes NUMERIC(12, 2) NOT NULL DEFAULT 0,
    applied_rate NUMERIC(12, 2) NOT NULL DEFAULT 0,
    estimated_value NUMERIC(14, 2) NOT NULL DEFAULT 0,
    notes TEXT,
    recorded_by TEXT NOT NULL DEFAULT 'Sales Team',
    is_demo BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_lost_order_events_created
    ON public.lost_order_events (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_lost_order_events_product
    ON public.lost_order_events (product_id, created_at DESC)
    WHERE product_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_lost_order_events_customer
    ON public.lost_order_events (customer_id, created_at DESC)
    WHERE customer_id IS NOT NULL;

ALTER TABLE public.lost_order_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS lost_order_events_select ON public.lost_order_events;
CREATE POLICY lost_order_events_select
    ON public.lost_order_events
    FOR SELECT
    TO authenticated
    USING (public.is_active_crm_user());

DROP POLICY IF EXISTS lost_order_events_insert ON public.lost_order_events;
CREATE POLICY lost_order_events_insert
    ON public.lost_order_events
    FOR INSERT
    TO authenticated
    WITH CHECK (public.is_active_crm_user());

DROP POLICY IF EXISTS lost_order_events_delete ON public.lost_order_events;
CREATE POLICY lost_order_events_delete
    ON public.lost_order_events
    FOR DELETE
    TO authenticated
    USING (public.is_super_admin_user());

-- ----------------------------------------------------------------------------
-- 3. POST-MARG INVOICE FULFILLMENT & BREAKAGE / EXPIRY CLAIMS LOG
-- ----------------------------------------------------------------------------
ALTER TABLE IF EXISTS public.invoices
    ADD COLUMN IF NOT EXISTS fulfillment_status TEXT NOT NULL DEFAULT 'Marg Billed',
    ADD COLUMN IF NOT EXISTS delivered_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS fulfillment_updated_by TEXT;

CREATE INDEX IF NOT EXISTS idx_invoices_fulfillment_status
    ON public.invoices (customer_id, fulfillment_status)
    WHERE COALESCE(is_superseded, FALSE) = FALSE;

CREATE TABLE IF NOT EXISTS public.invoice_claims (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    customer_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
    invoice_id UUID REFERENCES public.invoices(id) ON DELETE SET NULL,
    invoice_no TEXT,
    claim_type TEXT NOT NULL CHECK (claim_type IN ('Short Expiry', 'Breakage / Transit Damage', 'Rate Difference', 'Shortage / Missing Box', 'Other')),
    brand_name TEXT,
    batch_no TEXT,
    claim_qty NUMERIC(12, 2) NOT NULL DEFAULT 0,
    claim_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'Open' CHECK (status IN ('Open', 'Under Review', 'Credit Note Issued', 'Rejected')),
    credit_note_no TEXT,
    notes TEXT,
    created_by TEXT NOT NULL DEFAULT 'Sales Team',
    resolved_by TEXT,
    resolved_at TIMESTAMPTZ,
    is_demo BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_invoice_claims_customer
    ON public.invoice_claims (customer_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_invoice_claims_status
    ON public.invoice_claims (status, created_at DESC);

ALTER TABLE public.invoice_claims ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS invoice_claims_select ON public.invoice_claims;
CREATE POLICY invoice_claims_select
    ON public.invoice_claims
    FOR SELECT
    TO authenticated
    USING (public.is_active_crm_user());

DROP POLICY IF EXISTS invoice_claims_write ON public.invoice_claims;
CREATE POLICY invoice_claims_write
    ON public.invoice_claims
    FOR INSERT
    TO authenticated
    WITH CHECK (public.is_active_crm_user());

DROP POLICY IF EXISTS invoice_claims_update ON public.invoice_claims;
CREATE POLICY invoice_claims_update
    ON public.invoice_claims
    FOR UPDATE
    TO authenticated
    USING (public.is_active_crm_user())
    WITH CHECK (public.is_active_crm_user());

DROP POLICY IF EXISTS invoice_claims_delete ON public.invoice_claims;
CREATE POLICY invoice_claims_delete
    ON public.invoice_claims
    FOR DELETE
    TO authenticated
    USING (public.is_super_admin_user());

-- ----------------------------------------------------------------------------
-- 4. MULTI-PORTAL LEAD INGESTION STATUS & TELEMETRY CONFIG (SECRETS STAY IN EDGE ENV)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.portal_lead_sync_configs (
    portal_key TEXT PRIMARY KEY CHECK (portal_key IN ('indiamart', 'tradeindia', 'pharmahopers', 'website')),
    display_name TEXT NOT NULL,
    is_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    last_synced_at TIMESTAMPTZ,
    last_status TEXT,
    last_imported_count INT NOT NULL DEFAULT 0,
    last_duplicate_count INT NOT NULL DEFAULT 0,
    last_error TEXT,
    updated_by UUID,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.portal_lead_sync_configs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS portal_sync_cfg_select ON public.portal_lead_sync_configs;
CREATE POLICY portal_sync_cfg_select
    ON public.portal_lead_sync_configs
    FOR SELECT
    TO authenticated
    USING (
        public.is_super_admin_user()
        OR LOWER(COALESCE(auth.jwt() ->> 'email', '')) = 'mirmehrajahmad31@gmail.com'
        OR EXISTS (
            SELECT 1
              FROM public.user_roles ur
             WHERE ur.user_id = auth.uid()
               AND COALESCE((to_jsonb(ur)->>'is_active')::BOOLEAN, TRUE) = TRUE
               AND LOWER(COALESCE(to_jsonb(ur)->>'status', 'approved')) = 'approved'
               AND LOWER(COALESCE(to_jsonb(ur)->>'workspace_access', to_jsonb(ur)->>'portal_access', 'partner_crm')) IN ('leads_acquisition', 'both')
        )
    );

DROP POLICY IF EXISTS portal_sync_cfg_write ON public.portal_lead_sync_configs;
CREATE POLICY portal_sync_cfg_write
    ON public.portal_lead_sync_configs
    FOR ALL
    TO authenticated
    USING (
        public.is_super_admin_user()
        OR LOWER(COALESCE(auth.jwt() ->> 'email', '')) = 'mirmehrajahmad31@gmail.com'
    )
    WITH CHECK (
        public.is_super_admin_user()
        OR LOWER(COALESCE(auth.jwt() ->> 'email', '')) = 'mirmehrajahmad31@gmail.com'
    );

-- ----------------------------------------------------------------------------
-- 5. TRIGRAM FUZZY INDEXES + WORKSPACE-ISOLATED GLOBAL SEARCH RPC (`pg_trgm`)
-- ----------------------------------------------------------------------------
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_trgm') THEN
        CREATE INDEX IF NOT EXISTS idx_products_brand_trgm
            ON public.products USING gin (brand_name gin_trgm_ops);
        CREATE INDEX IF NOT EXISTS idx_products_comp_trgm
            ON public.products USING gin (composition gin_trgm_ops);
        CREATE INDEX IF NOT EXISTS idx_leads_firm_trgm
            ON public.leads USING gin (firm_name gin_trgm_ops);
        CREATE INDEX IF NOT EXISTS idx_lead_proformas_num_trgm
            ON public.lead_proformas USING gin (proforma_number gin_trgm_ops);
    END IF;
EXCEPTION
    WHEN OTHERS THEN NULL;
END $$;

CREATE OR REPLACE FUNCTION public.global_crm_search(
    p_query TEXT,
    p_workspace TEXT DEFAULT 'partner_crm'
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_q TEXT := TRIM(COALESCE(p_query, ''));
    v_like TEXT;
    v_ws TEXT := CASE WHEN p_workspace IN ('partner_crm', 'leads_acquisition') THEN p_workspace ELSE 'partner_crm' END;
    v_customers JSONB := '[]'::jsonb;
    v_leads JSONB := '[]'::jsonb;
    v_products JSONB := '[]'::jsonb;
    v_proformas JSONB := '[]'::jsonb;
    v_invoices JSONB := '[]'::jsonb;
BEGIN
    IF v_uid IS NULL OR NOT public.is_active_crm_user() THEN
        RETURN jsonb_build_object('customers', '[]'::jsonb, 'leads', '[]'::jsonb, 'products', '[]'::jsonb, 'proformas', '[]'::jsonb, 'invoices', '[]'::jsonb);
    END IF;

    IF LENGTH(v_q) < 2 THEN
        RETURN jsonb_build_object('customers', '[]'::jsonb, 'leads', '[]'::jsonb, 'products', '[]'::jsonb, 'proformas', '[]'::jsonb, 'invoices', '[]'::jsonb);
    END IF;

    v_like := '%' || v_q || '%';

    -- Strictly Rate & MRP only (zero purchase_cost / vendor / manufacturer ever returned)
    SELECT COALESCE(jsonb_agg(t), '[]'::jsonb)
      INTO v_products
      FROM (
          SELECT p.id,
                 p.brand_name,
                 COALESCE(p.composition, '') AS composition,
                 COALESCE(p.packing, '') AS packing,
                 COALESCE(p.mrp, 0) AS mrp,
                 COALESCE(
                     NULLIF((to_jsonb(p)->>'selling_rate')::NUMERIC, 0),
                     NULLIF((to_jsonb(p)->>'ptr')::NUMERIC, 0),
                     NULLIF((to_jsonb(p)->>'pts')::NUMERIC, 0),
                     0
                 ) AS rate,
                 COALESCE(p.segment, 'General') AS segment
            FROM public.products p
           WHERE COALESCE(p.status, 'Active') <> 'Inactive'
             AND (
                 p.brand_name ILIKE v_like
                 OR COALESCE(p.composition, '') ILIKE v_like
                 OR COALESCE(p.segment, '') ILIKE v_like
             )
           ORDER BY p.brand_name ASC
           LIMIT 8
      ) t;

    IF v_ws = 'partner_crm' THEN
        SELECT COALESCE(jsonb_agg(t), '[]'::jsonb)
          INTO v_customers
          FROM (
              SELECT c.id,
                     COALESCE(NULLIF(TRIM(to_jsonb(c)->>'firm_name'), ''), c.name) AS firm_name,
                     COALESCE(c.district, '') AS district,
                     COALESCE(c.state, '') AS state,
                     COALESCE(c.contact, '') AS contact,
                     COALESCE(c.outstanding_balance, 0) AS outstanding_balance
                FROM public.customers c
               WHERE public.customer_visible_to_current_user(c.id, COALESCE(to_jsonb(c)->>'assigned_executive', ''))
                 AND (
                     COALESCE(to_jsonb(c)->>'firm_name', c.name) ILIKE v_like
                     OR COALESCE(c.contact, '') ILIKE v_like
                     OR COALESCE(c.district, '') ILIKE v_like
                     OR COALESCE(c.state, '') ILIKE v_like
                 )
               ORDER BY c.last_updated DESC NULLS LAST
               LIMIT 8
          ) t;

        SELECT COALESCE(jsonb_agg(t), '[]'::jsonb)
          INTO v_proformas
          FROM (
              SELECT pf.id,
                     pf.proforma_number,
                     pf.bill_to_firm,
                     pf.grand_total,
                     pf.status,
                     pf.customer_id
                FROM public.lead_proformas pf
               WHERE COALESCE(pf.is_demo, FALSE) = FALSE
                 AND pf.deleted_at IS NULL
                 AND COALESCE(to_jsonb(pf)->>'workspace', 'partner_crm') = 'partner_crm'
                 AND (pf.proforma_number ILIKE v_like OR pf.bill_to_firm ILIKE v_like)
               ORDER BY pf.created_at DESC
               LIMIT 6
          ) t;

        SELECT COALESCE(jsonb_agg(t), '[]'::jsonb)
          INTO v_invoices
          FROM (
              SELECT i.id,
                     i.invoice_no,
                     i.customer_id,
                     i.date,
                     i.total_amount
                FROM public.invoices i
               WHERE COALESCE(i.is_demo, FALSE) = FALSE
                 AND COALESCE(i.is_superseded, FALSE) = FALSE
                 AND COALESCE(i.invoice_no, '') ILIKE v_like
               ORDER BY i.date DESC
               LIMIT 6
          ) t;
    ELSE
        SELECT COALESCE(jsonb_agg(t), '[]'::jsonb)
          INTO v_leads
          FROM (
              SELECT l.id,
                     l.lead_code,
                     l.firm_name,
                     l.contact_person,
                     l.phone_normalized,
                     COALESCE(l.district, '') AS district,
                     COALESCE(l.state, '') AS state,
                     l.stage
                FROM public.leads l
               WHERE COALESCE(l.is_demo, FALSE) = FALSE
                 AND (
                     public.is_super_admin_user()
                     OR public.can_view_all_leads()
                     OR LOWER(COALESCE(l.assigned_to, '')) = LOWER(COALESCE(public.current_exec_name(), ''))
                 )
                 AND (
                     l.firm_name ILIKE v_like
                     OR l.lead_code ILIKE v_like
                     OR l.phone_normalized ILIKE v_like
                     OR COALESCE(l.district, '') ILIKE v_like
                 )
               ORDER BY l.created_at DESC
               LIMIT 8
          ) t;

        SELECT COALESCE(jsonb_agg(t), '[]'::jsonb)
          INTO v_proformas
          FROM (
              SELECT pf.id,
                     pf.proforma_number,
                     pf.bill_to_firm,
                     pf.grand_total,
                     pf.status,
                     pf.lead_id
                FROM public.lead_proformas pf
               WHERE COALESCE(pf.is_demo, FALSE) = FALSE
                 AND pf.deleted_at IS NULL
                 AND COALESCE(to_jsonb(pf)->>'workspace', 'acquisition') = 'acquisition'
                 AND (pf.proforma_number ILIKE v_like OR pf.bill_to_firm ILIKE v_like)
               ORDER BY pf.created_at DESC
               LIMIT 6
          ) t;
    END IF;

    RETURN jsonb_build_object(
        'customers', v_customers,
        'leads', v_leads,
        'products', v_products,
        'proformas', v_proformas,
        'invoices', v_invoices
    );
END;
$$;

REVOKE ALL ON FUNCTION public.global_crm_search(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.global_crm_search(TEXT, TEXT) TO authenticated;

-- ----------------------------------------------------------------------------
-- 6. SUPER ADMIN ONLY: DAYS-OF-STOCK RUNWAY RPC (PURCHASE VAULT PROTECTED)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_purchase_stock_runway(
    p_threshold_days INT DEFAULT 65
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_rows JSONB := '[]'::jsonb;
BEGIN
    IF auth.uid() IS NULL OR NOT public.has_purchase_access() THEN
        RAISE EXCEPTION 'Forbidden: Purchase Vault access required' USING ERRCODE = '42501';
    END IF;

    WITH sales_60d AS (
        SELECT LOWER(REGEXP_REPLACE(COALESCE(li.brand_name, ''), '[^a-zA-Z0-9]', '', 'g')) AS brand_key,
               li.product_id,
               SUM(COALESCE(li.qty, 0) + COALESCE(li.free_qty, 0)) AS total_units_60d
          FROM public.invoice_line_items li
          JOIN public.invoices inv ON inv.id = li.invoice_id
         WHERE COALESCE(inv.is_superseded, FALSE) = FALSE
           AND COALESCE(inv.is_demo, FALSE) = FALSE
           AND inv.date::DATE >= (CURRENT_DATE - 60)
         GROUP BY 1, 2
    ),
    prod_vel AS (
        SELECT p.id,
               p.brand_name,
               COALESCE(p.composition, '') AS composition,
               COALESCE(p.packing, '') AS packing,
               p.stock_qty,
               COALESCE((to_jsonb(p)->>'lead_time_days')::NUMERIC, 45) AS lead_time_days,
               COALESCE((to_jsonb(p)->>'safety_stock_days')::NUMERIC, 20) AS safety_stock_days,
               COALESCE(
                   NULLIF((SELECT SUM(s.total_units_60d) FROM sales_60d s WHERE s.product_id = p.id), 0),
                   (SELECT SUM(s.total_units_60d) FROM sales_60d s WHERE s.brand_key = LOWER(REGEXP_REPLACE(COALESCE(p.brand_name, ''), '[^a-zA-Z0-9]', '', 'g'))),
                   0
               ) AS units_60d
          FROM public.products p
         WHERE COALESCE(p.status, 'Active') <> 'Inactive'
    )
    SELECT COALESCE(jsonb_agg(row_obj ORDER BY days_of_stock ASC NULLS FIRST, stock_qty ASC NULLS FIRST), '[]'::jsonb)
      INTO v_rows
      FROM (
          SELECT pv.id AS product_id,
                 pv.brand_name,
                 pv.composition,
                 pv.packing,
                 COALESCE(pv.stock_qty, 0) AS stock_qty,
                 ROUND(pv.units_60d, 1) AS units_60d,
                 ROUND(pv.units_60d / 60.0, 2) AS daily_velocity,
                 (pv.lead_time_days + pv.safety_stock_days) AS target_runway_days,
                 CASE
                     WHEN pv.units_60d > 0 THEN ROUND(COALESCE(pv.stock_qty, 0) / (pv.units_60d / 60.0), 1)
                     ELSE NULL
                 END AS days_of_stock,
                 GREATEST(
                     0,
                     CEIL(((pv.units_60d / 60.0) * (pv.lead_time_days + pv.safety_stock_days)) - COALESCE(pv.stock_qty, 0))
                 ) AS recommended_reorder_qty
            FROM prod_vel pv
           WHERE (
               pv.stock_qty IS NOT NULL
               AND (
                   pv.stock_qty <= 50
                   OR (pv.units_60d > 0 AND (pv.stock_qty / (pv.units_60d / 60.0)) <= GREATEST(p_threshold_days, (pv.lead_time_days + pv.safety_stock_days)))
               )
           )
      ) row_obj;

    RETURN v_rows;
END;
$$;

REVOKE ALL ON FUNCTION public.get_purchase_stock_runway(INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_purchase_stock_runway(INT) TO authenticated;

-- ----------------------------------------------------------------------------
-- 7. NEAR-EXPIRY BATCH -> TOP BUYER MATCHER RPC (RATE & MRP ONLY — ZERO COST LEAK)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_near_expiry_buyer_matches(
    p_max_months INT DEFAULT 12
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_cutoff DATE := (CURRENT_DATE + make_interval(months => GREATEST(1, COALESCE(p_max_months, 12))))::DATE;
    v_result JSONB := '[]'::jsonb;
BEGIN
    IF auth.uid() IS NULL OR NOT public.is_active_crm_user() THEN
        RETURN '[]'::jsonb;
    END IF;

    WITH active_batches AS (
        SELECT pb.id AS batch_id,
               pb.product_id,
               p.brand_name,
               COALESCE(p.composition, '') AS composition,
               COALESCE(p.packing, '') AS packing,
               pb.batch_no,
               pb.expiry_date,
               pb.qty_available,
               COALESCE(pb.mrp, p.mrp, 0) AS mrp,
               COALESCE(
                   NULLIF((to_jsonb(p)->>'selling_rate')::NUMERIC, 0),
                   NULLIF((to_jsonb(p)->>'ptr')::NUMERIC, 0),
                   NULLIF(pb.ptr, 0),
                   0
               ) AS rate,
               COALESCE(
                   NULLIF(TRIM(pb.clearance_scheme), ''),
                   CASE
                       WHEN pb.expiry_date <= (CURRENT_DATE + 120) THEN '10+3 Clearance'
                       WHEN pb.expiry_date <= (CURRENT_DATE + 270) THEN '10+2 Near Expiry'
                       ELSE '10+1 Priority Push'
                   END
               ) AS suggested_scheme,
               GREATEST(0, (pb.expiry_date - CURRENT_DATE))::INT AS days_to_expiry
          FROM public.product_batches pb
          JOIN public.products p ON p.id = pb.product_id
         WHERE pb.qty_available > 0
           AND pb.expiry_date <= v_cutoff
    ),
    buyer_hist AS (
        SELECT COALESCE(li.product_id, p2.id) AS product_id,
               li.customer_id,
               COALESCE(NULLIF(TRIM(to_jsonb(c)->>'firm_name'), ''), c.name) AS firm_name,
               COALESCE(c.district, '') AS district,
               COALESCE(c.state, '') AS state,
               COALESCE(to_jsonb(c)->>'assigned_executive', '') AS assigned_executive,
               SUM(COALESCE(li.qty, 0) + COALESCE(li.free_qty, 0)) AS units_180d,
               MAX(inv.date::DATE) AS last_bought_date
          FROM public.invoice_line_items li
          JOIN public.invoices inv ON inv.id = li.invoice_id
          JOIN public.customers c ON c.id = li.customer_id
          LEFT JOIN public.products p2
            ON LOWER(REGEXP_REPLACE(COALESCE(p2.brand_name, ''), '[^a-zA-Z0-9]', '', 'g'))
             = LOWER(REGEXP_REPLACE(COALESCE(li.brand_name, ''), '[^a-zA-Z0-9]', '', 'g'))
         WHERE COALESCE(inv.is_superseded, FALSE) = FALSE
           AND COALESCE(inv.is_demo, FALSE) = FALSE
           AND inv.date::DATE >= (CURRENT_DATE - 180)
           AND public.customer_visible_to_current_user(c.id, COALESCE(to_jsonb(c)->>'assigned_executive', ''))
         GROUP BY 1, 2, 3, 4, 5, 6
    )
    SELECT COALESCE(jsonb_agg(item ORDER BY days_to_expiry ASC, qty_available DESC), '[]'::jsonb)
      INTO v_result
      FROM (
          SELECT ab.batch_id,
                 ab.product_id,
                 ab.brand_name,
                 ab.composition,
                 ab.packing,
                 ab.batch_no,
                 ab.expiry_date,
                 ab.days_to_expiry,
                 ab.qty_available,
                 ab.mrp,
                 ab.rate,
                 ab.suggested_scheme,
                 COALESCE((
                     SELECT jsonb_agg(b_row ORDER BY b_row.units_180d DESC)
                       FROM (
                           SELECT bh.customer_id,
                                  bh.firm_name,
                                  bh.district,
                                  bh.state,
                                  bh.assigned_executive,
                                  ROUND(bh.units_180d, 1) AS units_180d,
                                  bh.last_bought_date
                             FROM buyer_hist bh
                            WHERE bh.product_id = ab.product_id
                            ORDER BY bh.units_180d DESC
                            LIMIT 5
                       ) b_row
                 ), '[]'::jsonb) AS matched_buyers
            FROM active_batches ab
           ORDER BY ab.days_to_expiry ASC
           LIMIT 60
      ) item;

    RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.get_near_expiry_buyer_matches(INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_near_expiry_buyer_matches(INT) TO authenticated;

COMMIT;
