-- ============================================================================
-- PHASE 15: PRODUCT SHEET SELLING RATE, MRP & ADMIN PURCHASE COST ISOLATION
-- Target Supabase project: uxstrrdgyqdrcrpqtkwq
-- STRICTLY ADDITIVE, IDEMPOTENT & SCHEMA/FUNCTION-ONLY.
-- ZERO DROP TABLE / DROP COLUMN / TRUNCATE / DELETE / demo INSERT statements.
--
-- PURPOSE:
--   1. Store Selling Rate (selling_rate), Trade Scheme (scheme_text), Stock Qty
--      (stock_qty), and Admin-only Purchase Cost (purchase_cost) directly on
--      public.products (the CRM & Call Mode Product Sheet).
--   2. Strictly isolate CRM Proforma & Call Mode from the Purchase Orders
--      section (purchase_orders / purchase_order_items NEVER populate Proforma
--      rates, quantities, MRPs, or costs).
--   3. Keep purchase_cost strictly hidden from non-Super-Admin users at DB level.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. ADDITIVE COLUMNS ON public.products
-- ----------------------------------------------------------------------------
ALTER TABLE IF EXISTS public.products
    ADD COLUMN IF NOT EXISTS selling_rate NUMERIC(12,2),
    ADD COLUMN IF NOT EXISTS purchase_cost NUMERIC(12,2),
    ADD COLUMN IF NOT EXISTS cost_updated_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS scheme_text TEXT,
    ADD COLUMN IF NOT EXISTS stock_qty NUMERIC(12,2);

-- ----------------------------------------------------------------------------
-- 2. DECOUPLE PO TRIGGER SO PURCHASE ORDERS NEVER WRITE INTO public.products
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.sync_product_po_cost_history()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    -- Intentionally no-op: Purchase Order section is isolated from CRM Product Sheet.
    RETURN NEW;
END;
$$;

-- ----------------------------------------------------------------------------
-- 3. CANONICAL COST-MASKED PRODUCT SHEET RPC FOR PROFORMA & CALL MODE
--    Same RETURNS TABLE signature as Phase 5A; reads ONLY public.products.
--    NEVER returns purchase_cost, last_po_unit_rate, or manufacturer fields.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fetch_pitch_catalog_products()
RETURNS TABLE (
    id UUID,
    brand_name TEXT,
    composition TEXT,
    segment TEXT,
    packing TEXT,
    hsn_code TEXT,
    gst_percentage NUMERIC,
    mrp NUMERIC,
    ptr NUMERIC,
    pts NUMERIC,
    scheme_text TEXT,
    stock_qty NUMERIC,
    stock_status TEXT,
    clinical_uses TEXT[],
    lifecycle_tag TEXT,
    peak_season_months TEXT[],
    indication_summary TEXT,
    search_keywords TEXT[],
    status TEXT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    WITH base AS (
        SELECT
            p.id,
            TRIM(p.brand_name) AS brand_name,
            COALESCE(p.composition, '') AS composition,
            COALESCE(NULLIF(TRIM(p.segment), ''), 'General') AS segment,
            COALESCE(p.packing, '') AS packing,
            COALESCE(NULLIF(TRIM(p.hsn_code), ''), '30049099') AS hsn_code,
            COALESCE(
                NULLIF((to_jsonb(p)->>'gst_percentage')::NUMERIC, 0),
                NULLIF((to_jsonb(p)->>'gst_pct')::NUMERIC, 0),
                5
            ) AS gst_percentage,
            COALESCE((to_jsonb(p)->>'mrp')::NUMERIC, 0) AS mrp,
            COALESCE(
                NULLIF((to_jsonb(p)->>'selling_rate')::NUMERIC, 0),
                NULLIF((to_jsonb(p)->>'ptr')::NUMERIC, 0),
                NULLIF((to_jsonb(p)->>'purchase_rate')::NUMERIC, 0),
                0
            ) AS ptr,
            COALESCE(
                NULLIF((to_jsonb(p)->>'selling_rate')::NUMERIC, 0),
                NULLIF((to_jsonb(p)->>'pts')::NUMERIC, 0),
                NULLIF((to_jsonb(p)->>'rate')::NUMERIC, 0),
                NULLIF((to_jsonb(p)->>'ptr')::NUMERIC, 0),
                NULLIF((to_jsonb(p)->>'purchase_rate')::NUMERIC, 0),
                0
            ) AS pts,
            COALESCE(NULLIF(TRIM(to_jsonb(p)->>'scheme_text'), ''), 'Net Rate') AS scheme_text,
            COALESCE(
                (to_jsonb(p)->>'stock_qty')::NUMERIC,
                (to_jsonb(p)->>'current_stock')::NUMERIC,
                (to_jsonb(p)->>'closing_stock')::NUMERIC,
                (to_jsonb(p)->>'stock_quantity')::NUMERIC,
                (to_jsonb(p)->>'available_qty')::NUMERIC,
                (to_jsonb(p)->>'stock')::NUMERIC
            ) AS stock_qty,
            COALESCE(p.clinical_uses, '{}'::TEXT[]) AS clinical_uses,
            COALESCE(NULLIF(TRIM(p.lifecycle_tag), ''), 'Standard') AS lifecycle_tag,
            COALESCE(p.peak_season_months, '{}'::TEXT[]) AS peak_season_months,
            NULLIF(TRIM(to_jsonb(p)->>'indication_summary'), '') AS indication_summary,
            COALESCE(
                CASE
                    WHEN jsonb_typeof(to_jsonb(p)->'search_keywords') = 'array'
                    THEN ARRAY(SELECT jsonb_array_elements_text(to_jsonb(p)->'search_keywords'))
                    ELSE '{}'::TEXT[]
                END,
                '{}'::TEXT[]
            ) AS search_keywords,
            COALESCE(NULLIF(TRIM(p.status), ''), 'Active') AS status
        FROM public.products p
        WHERE TRIM(COALESCE(p.brand_name, '')) <> ''
          AND COALESCE(NULLIF(TRIM(p.status), ''), 'Active') <> 'Inactive'
          AND COALESCE((to_jsonb(p)->>'is_active')::BOOLEAN, TRUE) = TRUE
    )
    SELECT
        b.id,
        b.brand_name,
        b.composition,
        b.segment,
        b.packing,
        b.hsn_code,
        b.gst_percentage,
        b.mrp,
        b.ptr,
        b.pts,
        b.scheme_text,
        b.stock_qty,
        CASE
            WHEN b.stock_qty IS NULL THEN 'In Stock'
            WHEN b.stock_qty <= 0 THEN 'Out of Stock'
            WHEN b.stock_qty <= 50 THEN 'Low Stock'
            ELSE 'In Stock'
        END AS stock_status,
        b.clinical_uses,
        b.lifecycle_tag,
        b.peak_season_months,
        b.indication_summary,
        b.search_keywords,
        b.status
    FROM base b
    ORDER BY b.brand_name ASC;
$$;

GRANT EXECUTE ON FUNCTION public.fetch_pitch_catalog_products() TO authenticated;

-- ----------------------------------------------------------------------------
-- 4. REWIRE PROFORMA COST SIGNALS TO PRODUCT SHEET ONLY (ZERO PO TABLE READS)
--    Returns numeric purchase_cost EXCLUSIVELY to Super Admin.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_proforma_cost_signals()
RETURNS TABLE (
    product_id UUID,
    brand_name TEXT,
    has_cost_data BOOLEAN,
    cost_increased BOOLEAN,
    cost_decreased BOOLEAN,
    cost_updated_at DATE,
    current_cost NUMERIC(12,2),
    previous_cost NUMERIC(12,2),
    cost_change_pct NUMERIC(8,2),
    cost_source TEXT
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_is_admin BOOLEAN := public.is_proforma_cost_admin();
BEGIN
    IF auth.uid() IS NULL THEN
        RETURN;
    END IF;

    RETURN QUERY
    SELECT
        p.id AS product_id,
        p.brand_name,
        (p.purchase_cost IS NOT NULL AND p.purchase_cost > 0) AS has_cost_data,
        FALSE AS cost_increased,
        FALSE AS cost_decreased,
        p.cost_updated_at::DATE AS cost_updated_at,
        CASE WHEN v_is_admin THEN p.purchase_cost ELSE NULL::NUMERIC(12,2) END AS current_cost,
        NULL::NUMERIC(12,2) AS previous_cost,
        NULL::NUMERIC(8,2) AS cost_change_pct,
        CASE WHEN v_is_admin AND p.purchase_cost IS NOT NULL AND p.purchase_cost > 0 THEN 'Product Sheet' ELSE NULL END AS cost_source
    FROM public.products p
    WHERE TRIM(COALESCE(p.brand_name, '')) <> ''
      AND p.purchase_cost IS NOT NULL
      AND p.purchase_cost > 0
      AND COALESCE(NULLIF(TRIM(p.status), ''), 'Active') <> 'Inactive';
END;
$$;

REVOKE ALL ON FUNCTION public.get_proforma_cost_signals() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_proforma_cost_signals() TO authenticated;

-- ----------------------------------------------------------------------------
-- 5. REWIRE PROFORMA MARGIN GUARDRAILS TO PRODUCT SHEET ONLY (ZERO PO TABLE READS)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.evaluate_proforma_rate_guardrails(p_lines JSONB)
RETURNS TABLE (
    row_id TEXT,
    product_id TEXT,
    status TEXT,
    has_cost_data BOOLEAN,
    cost_increased BOOLEAN,
    cost_updated_at DATE,
    current_cost NUMERIC(12,2),
    previous_cost NUMERIC(12,2),
    cost_change_pct NUMERIC(8,2),
    margin_pct NUMERIC(8,2)
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_is_admin BOOLEAN := public.is_proforma_cost_admin();
BEGIN
    IF auth.uid() IS NULL OR p_lines IS NULL OR jsonb_typeof(p_lines) <> 'array' THEN
        RETURN;
    END IF;

    RETURN QUERY
    WITH inp AS (
        SELECT
            COALESCE(elem->>'row_id', '') AS row_id,
            COALESCE(elem->>'product_id', '') AS product_id,
            COALESCE(elem->>'brand_name', '') AS brand_name,
            GREATEST(0, COALESCE((elem->>'applied_rate')::NUMERIC, 0)) AS applied_rate,
            LEAST(99, GREATEST(0, COALESCE((elem->>'discount_pct')::NUMERIC, 0))) AS discount_pct
        FROM jsonb_array_elements(p_lines) AS elem
    ),
    joined AS (
        SELECT
            i.row_id,
            i.product_id,
            ROUND(i.applied_rate * (1 - i.discount_pct / 100.0), 4) AS eff_rate,
            (
                SELECT p.purchase_cost
                FROM public.products p
                WHERE (i.product_id <> '' AND p.id::TEXT = i.product_id)
                   OR (
                       LOWER(REGEXP_REPLACE(COALESCE(i.brand_name, ''), '[^a-zA-Z0-9]', '', 'g')) <> ''
                       AND LOWER(REGEXP_REPLACE(COALESCE(p.brand_name, ''), '[^a-zA-Z0-9]', '', 'g'))
                         = LOWER(REGEXP_REPLACE(i.brand_name, '[^a-zA-Z0-9]', '', 'g'))
                   )
                LIMIT 1
            ) AS raw_cost,
            (
                SELECT p.cost_updated_at::DATE
                FROM public.products p
                WHERE (i.product_id <> '' AND p.id::TEXT = i.product_id)
                   OR (
                       LOWER(REGEXP_REPLACE(COALESCE(i.brand_name, ''), '[^a-zA-Z0-9]', '', 'g')) <> ''
                       AND LOWER(REGEXP_REPLACE(COALESCE(p.brand_name, ''), '[^a-zA-Z0-9]', '', 'g'))
                         = LOWER(REGEXP_REPLACE(i.brand_name, '[^a-zA-Z0-9]', '', 'g'))
                   )
                LIMIT 1
            ) AS cost_dt
        FROM inp i
    )
    SELECT
        j.row_id,
        j.product_id,
        CASE
            WHEN j.raw_cost IS NULL OR j.raw_cost <= 0 THEN 'no_cost_data'
            WHEN j.eff_rate < j.raw_cost - 0.005 THEN 'loss'
            WHEN j.eff_rate > 0 AND (((j.eff_rate - j.raw_cost) / j.eff_rate) * 100.0) < 25.0 THEN 'low_margin'
            ELSE 'ok'
        END AS status,
        (j.raw_cost IS NOT NULL AND j.raw_cost > 0) AS has_cost_data,
        FALSE AS cost_increased,
        j.cost_dt AS cost_updated_at,
        CASE WHEN v_is_admin THEN j.raw_cost ELSE NULL::NUMERIC(12,2) END AS current_cost,
        NULL::NUMERIC(12,2) AS previous_cost,
        NULL::NUMERIC(8,2) AS cost_change_pct,
        CASE
            WHEN v_is_admin AND j.raw_cost IS NOT NULL AND j.raw_cost > 0 AND j.eff_rate > 0
                THEN ROUND((((j.eff_rate - j.raw_cost) / j.eff_rate) * 100.0), 2)::NUMERIC(8,2)
            WHEN v_is_admin AND j.raw_cost IS NOT NULL AND j.raw_cost > 0 AND j.eff_rate <= 0
                THEN -100.00::NUMERIC(8,2)
            ELSE NULL::NUMERIC(8,2)
        END AS margin_pct
    FROM joined j;
END;
$$;

REVOKE ALL ON FUNCTION public.evaluate_proforma_rate_guardrails(JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.evaluate_proforma_rate_guardrails(JSONB) TO authenticated;

COMMIT;
