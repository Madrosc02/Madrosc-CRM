-- ============================================================================
-- PHASE 3B: CALL MODE INTELLIGENCE, PRODUCT BILLING HISTORY, FY GIFT SLABS
--           & UNIFIED PARTNER PROFORMA SUPPORT
-- Target Supabase project: uxstrrdgyqdrcrpqtkwq
-- STRICTLY SCHEMA-ONLY, ADDITIVE & IDEMPOTENT.
-- ZERO INSERT / UPDATE / DELETE statements on live production tables.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. EXTEND public.yearly_incentive_slabs FOR FY GIFT ARTICLES
-- ----------------------------------------------------------------------------
ALTER TABLE IF EXISTS public.yearly_incentive_slabs
    ADD COLUMN IF NOT EXISTS gift_article_name TEXT,
    ADD COLUMN IF NOT EXISTS gift_category TEXT,
    ADD COLUMN IF NOT EXISTS gift_image_url TEXT,
    ADD COLUMN IF NOT EXISTS applies_to TEXT NOT NULL DEFAULT 'BOTH';

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'yearly_incentive_slabs_applies_to_check'
          AND conrelid = 'public.yearly_incentive_slabs'::regclass
    ) THEN
        ALTER TABLE public.yearly_incentive_slabs
            ADD CONSTRAINT yearly_incentive_slabs_applies_to_check
            CHECK (applies_to IN ('BOTH', 'LEAD', 'CLIENT'));
    END IF;
EXCEPTION
    WHEN undefined_table THEN NULL;
END $$;

-- ----------------------------------------------------------------------------
-- 2. EXTEND public.lead_proformas TO SUPPORT PARTNER CRM CLIENTS
--    Allows both Acquisition Leads & Partner CRM Clients to share one PDF engine
-- ----------------------------------------------------------------------------
ALTER TABLE IF EXISTS public.lead_proformas
    ADD COLUMN IF NOT EXISTS customer_id UUID REFERENCES public.customers(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS entity_context TEXT NOT NULL DEFAULT 'LEAD';

DO $$
BEGIN
    ALTER TABLE public.lead_proformas
        ALTER COLUMN lead_id DROP NOT NULL;
EXCEPTION
    WHEN undefined_table THEN NULL;
    WHEN undefined_column THEN NULL;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'lead_proformas_entity_context_check'
          AND conrelid = 'public.lead_proformas'::regclass
    ) THEN
        ALTER TABLE public.lead_proformas
            ADD CONSTRAINT lead_proformas_entity_context_check
            CHECK (entity_context IN ('LEAD', 'CLIENT'));
    END IF;
EXCEPTION
    WHEN undefined_table THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS idx_lead_proformas_customer_lookup
    ON public.lead_proformas (is_demo, customer_id, created_at DESC)
    WHERE customer_id IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 3. RPC: CLIENT PRODUCT BILLING SUMMARY & 3-MONTH DECLINE RADAR
--    Aggregates public.invoice_line_items joined with public.invoices & products
--    Excludes invoices marked reconciliation_source = 'SUPERSEDED_BY_MARG'
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fetch_client_product_billing_summary(
    p_customer_id UUID,
    p_is_demo BOOLEAN DEFAULT FALSE
)
RETURNS TABLE (
    product_id UUID,
    brand_name TEXT,
    composition TEXT,
    segment TEXT,
    total_bills BIGINT,
    total_qty NUMERIC,
    total_billed_value NUMERIC,
    avg_selling_rate NUMERIC,
    avg_margin_pct NUMERIC,
    last_billed_date DATE,
    last_3m_avg_value NUMERIC,
    prior_3m_avg_value NUMERIC,
    is_declining_3m BOOLEAN
)
LANGUAGE sql
STABLE
SECURITY INVOKER
AS $$
    WITH active_lines AS (
        SELECT
            ili.product_id,
            COALESCE(NULLIF(TRIM(p.brand_name), ''), TRIM(ili.brand_name)) AS brand_name,
            COALESCE(p.composition, '') AS composition,
            COALESCE(p.segment, 'General') AS segment,
            ili.invoice_id,
            i.date AS invoice_date,
            COALESCE(ili.qty, 0) AS qty,
            COALESCE(ili.free_qty, 0) AS free_qty,
            COALESCE(ili.rate, 0) AS rate,
            COALESCE(ili.line_total, 0) AS line_total,
            COALESCE(ili.unit_landing_cost_snapshot, p.purchase_rate * 0.58) AS unit_cost
        FROM public.invoice_line_items ili
        INNER JOIN public.invoices i
            ON i.id = ili.invoice_id
        LEFT JOIN public.products p
            ON p.id = ili.product_id
        WHERE ili.customer_id = p_customer_id
          AND COALESCE(ili.is_demo, FALSE) = COALESCE(p_is_demo, FALSE)
          AND COALESCE(i.reconciliation_source, 'CRM') <> 'SUPERSEDED_BY_MARG'
    ),
    grouped AS (
        SELECT
            (ARRAY_AGG(al.product_id ORDER BY al.invoice_date DESC) FILTER (WHERE al.product_id IS NOT NULL))[1] AS product_id,
            MAX(al.brand_name) AS brand_name,
            MAX(al.composition) AS composition,
            MAX(al.segment) AS segment,
            COUNT(DISTINCT al.invoice_id) AS total_bills,
            ROUND(SUM(al.qty), 2) AS total_qty,
            ROUND(SUM(al.line_total), 2) AS total_billed_value,
            ROUND(
                CASE WHEN SUM(al.qty) > 0 THEN SUM(al.qty * al.rate) / SUM(al.qty) ELSE AVG(al.rate) END,
                2
            ) AS avg_selling_rate,
            ROUND(
                AVG(
                    CASE
                        WHEN al.rate > 0 AND al.unit_cost IS NOT NULL AND al.unit_cost > 0
                        THEN ((al.rate - al.unit_cost) / al.rate) * 100
                        ELSE NULL
                    END
                ),
                2
            ) AS avg_margin_pct,
            MAX(al.invoice_date) AS last_billed_date,
            ROUND(
                COALESCE(SUM(al.line_total) FILTER (WHERE al.invoice_date >= (CURRENT_DATE - INTERVAL '90 days')::date), 0) / 3.0,
                2
            ) AS last_3m_avg_value,
            ROUND(
                COALESCE(
                    SUM(al.line_total) FILTER (
                        WHERE al.invoice_date >= (CURRENT_DATE - INTERVAL '180 days')::date
                          AND al.invoice_date < (CURRENT_DATE - INTERVAL '90 days')::date
                    ),
                    0
                ) / 3.0,
                2
            ) AS prior_3m_avg_value
        FROM active_lines al
        GROUP BY LOWER(TRIM(al.brand_name))
    )
    SELECT
        g.product_id,
        g.brand_name,
        g.composition,
        g.segment,
        g.total_bills,
        g.total_qty,
        g.total_billed_value,
        g.avg_selling_rate,
        g.avg_margin_pct,
        g.last_billed_date,
        g.last_3m_avg_value,
        g.prior_3m_avg_value,
        (g.prior_3m_avg_value > 0 AND g.last_3m_avg_value < g.prior_3m_avg_value) AS is_declining_3m
    FROM grouped g
    ORDER BY g.total_billed_value DESC;
$$;

GRANT EXECUTE ON FUNCTION public.fetch_client_product_billing_summary(UUID, BOOLEAN) TO authenticated;

-- ----------------------------------------------------------------------------
-- 4. RPC: BILL-BY-BILL PRODUCT HISTORY FOR A SPECIFIC CLIENT & PRODUCT
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fetch_client_product_bill_history(
    p_customer_id UUID,
    p_product_id UUID DEFAULT NULL,
    p_brand_name TEXT DEFAULT NULL,
    p_is_demo BOOLEAN DEFAULT FALSE
)
RETURNS TABLE (
    invoice_number TEXT,
    invoice_date DATE,
    batch_no TEXT,
    expiry_date TEXT,
    qty NUMERIC,
    free_qty NUMERIC,
    rate NUMERIC,
    line_total NUMERIC,
    margin_pct NUMERIC
)
LANGUAGE sql
STABLE
SECURITY INVOKER
AS $$
    SELECT
        COALESCE(i.invoice_no, '—') AS invoice_number,
        i.date AS invoice_date,
        COALESCE(ili.batch_no, '—') AS batch_no,
        COALESCE(ili.expiry_date, '—') AS expiry_date,
        COALESCE(ili.qty, 0) AS qty,
        COALESCE(ili.free_qty, 0) AS free_qty,
        COALESCE(ili.rate, 0) AS rate,
        COALESCE(ili.line_total, 0) AS line_total,
        ROUND(
            CASE
                WHEN ili.rate > 0
                 AND COALESCE(ili.unit_landing_cost_snapshot, p.purchase_rate * 0.58) IS NOT NULL
                 AND COALESCE(ili.unit_landing_cost_snapshot, p.purchase_rate * 0.58) > 0
                THEN ((ili.rate - COALESCE(ili.unit_landing_cost_snapshot, p.purchase_rate * 0.58)) / ili.rate) * 100
                ELSE NULL
            END,
            2
        ) AS margin_pct
    FROM public.invoice_line_items ili
    INNER JOIN public.invoices i
        ON i.id = ili.invoice_id
    LEFT JOIN public.products p
        ON p.id = ili.product_id
    WHERE ili.customer_id = p_customer_id
      AND COALESCE(ili.is_demo, FALSE) = COALESCE(p_is_demo, FALSE)
      AND COALESCE(i.reconciliation_source, 'CRM') <> 'SUPERSEDED_BY_MARG'
      AND (
          (p_product_id IS NOT NULL AND ili.product_id = p_product_id)
          OR (p_brand_name IS NOT NULL AND LOWER(TRIM(ili.brand_name)) = LOWER(TRIM(p_brand_name)))
      )
    ORDER BY i.date DESC, ili.created_at DESC;
$$;

GRANT EXECUTE ON FUNCTION public.fetch_client_product_bill_history(UUID, UUID, TEXT, BOOLEAN) TO authenticated;

COMMIT;
