-- ============================================================================
-- PHASE 5A: CANONICAL SINGLE-SOURCE-OF-TRUTH PRODUCT CATALOG & PRICING RPCs
-- Target Supabase project: uxstrrdgyqdrcrpqtkwq
-- STRICTLY SCHEMA / FUNCTION-ONLY (ADDITIVE & IDEMPOTENT).
-- ZERO INSERT / UPDATE / DELETE statements on live production tables.
--
-- FIXES:
-- 1. Eliminates derived 0.714 / 0.90 client/RPC price formulas — returns exact
--    saved MRP, PTR, PTS (or selling_rate/rate) from public.products.
-- 2. Removes arbitrary row limits and stock=0 / null-segment exclusions so
--    100% of active products entered in Products master appear everywhere.
-- 3. Strictly masks landing_cost, purchase_rate, vendor_name, manufacturer,
--    and manufacturer_name from Acquisition / Leads RPCs.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. CANONICAL COST-MASKED PITCH & PROFORMA CATALOG RPC
-- ----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.fetch_pitch_catalog_products();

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
            p.brand_name,
            COALESCE(p.composition, '') AS composition,
            COALESCE(NULLIF(TRIM(p.segment), ''), 'General') AS segment,
            COALESCE(p.packing, '') AS packing,
            COALESCE(NULLIF(TRIM(p.hsn_code), ''), '30049099') AS hsn_code,
            COALESCE(
                NULLIF((to_jsonb(p)->>'gst_percentage')::NUMERIC, 0),
                NULLIF((to_jsonb(p)->>'gst_pct')::NUMERIC, 0),
                12
            ) AS gst_percentage,
            COALESCE((to_jsonb(p)->>'mrp')::NUMERIC, 0) AS mrp,
            COALESCE(
                (to_jsonb(p)->>'ptr')::NUMERIC,
                (to_jsonb(p)->>'selling_rate')::NUMERIC,
                0
            ) AS ptr,
            COALESCE(
                (to_jsonb(p)->>'pts')::NUMERIC,
                (to_jsonb(p)->>'rate')::NUMERIC,
                (to_jsonb(p)->>'ptr')::NUMERIC,
                0
            ) AS pts,
            COALESCE(NULLIF(TRIM(to_jsonb(p)->>'scheme_text'), ''), 'Net') AS scheme_text,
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
        WHERE COALESCE(NULLIF(TRIM(p.status), ''), 'Active') <> 'Inactive'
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
-- 2. TOP DEMANDING PRODUCTS RPC (EXACT LIVE PRICES, ZERO STOCK EXCLUSION)
-- ----------------------------------------------------------------------------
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
    stock_qty NUMERIC,
    stock_status TEXT,
    is_new_launch BOOLEAN,
    is_slow_moving_offer BOOLEAN,
    medical_uses TEXT[],
    indication_summary TEXT,
    search_keywords TEXT[],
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
            f.id,
            f.brand_name,
            f.composition,
            f.segment,
            f.packing,
            f.hsn_code,
            f.gst_percentage AS gst_pct,
            f.mrp,
            f.ptr,
            f.pts,
            f.scheme_text,
            f.stock_qty,
            f.stock_status,
            (f.lifecycle_tag = 'New Launch') AS is_new_launch,
            (f.scheme_text ~ '(10\+2|5\+1|20\+3)') AS is_slow_moving_offer,
            f.clinical_uses AS medical_uses,
            f.indication_summary,
            f.search_keywords,
            COALESCE(s.units_90d, 0) AS units_sold_90d,
            ROW_NUMBER() OVER (
                ORDER BY
                    COALESCE(s.units_90d, 0) DESC,
                    (f.lifecycle_tag = 'New Launch') DESC,
                    f.brand_name ASC
            )::INTEGER AS demand_rank
        FROM public.fetch_pitch_catalog_products() f
        LEFT JOIN sales_90d s ON s.brand_key = LOWER(TRIM(f.brand_name))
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
        r.stock_qty,
        r.stock_status,
        r.is_new_launch,
        r.is_slow_moving_offer,
        r.medical_uses,
        r.indication_summary,
        r.search_keywords,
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

-- ----------------------------------------------------------------------------
-- 3. LIVE SALT/BRAND SEARCH RPC (NO ARBITRARY SMALL LIMIT, ZERO COST LEAKS)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.search_pitch_products_live(
    p_query TEXT DEFAULT ''
)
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
    stock_qty NUMERIC,
    stock_status TEXT,
    indication_summary TEXT,
    search_keywords TEXT[]
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT
        f.id,
        f.brand_name,
        f.composition,
        f.segment,
        f.packing,
        f.mrp,
        f.ptr,
        f.pts,
        f.scheme_text,
        f.stock_qty,
        f.stock_status,
        f.indication_summary,
        f.search_keywords
    FROM public.fetch_pitch_catalog_products() f
    WHERE NULLIF(TRIM(COALESCE(p_query, '')), '') IS NULL
       OR LOWER(f.brand_name) LIKE '%' || LOWER(TRIM(p_query)) || '%'
       OR LOWER(f.composition) LIKE '%' || LOWER(TRIM(p_query)) || '%'
       OR LOWER(COALESCE(f.segment, '')) LIKE '%' || LOWER(TRIM(p_query)) || '%'
       OR LOWER(COALESCE(f.indication_summary, '')) LIKE '%' || LOWER(TRIM(p_query)) || '%'
       OR EXISTS (
           SELECT 1
           FROM unnest(COALESCE(f.search_keywords, '{}'::TEXT[])) kw
           WHERE LOWER(kw) LIKE '%' || LOWER(TRIM(p_query)) || '%'
       )
    ORDER BY
        CASE
            WHEN LOWER(f.composition) LIKE LOWER(TRIM(COALESCE(p_query, ''))) || '%' THEN 0
            WHEN LOWER(f.brand_name) LIKE LOWER(TRIM(COALESCE(p_query, ''))) || '%' THEN 1
            ELSE 2
        END,
        f.brand_name ASC
    LIMIT 200;
$$;

GRANT EXECUTE ON FUNCTION public.search_pitch_products_live(TEXT) TO authenticated;

COMMIT;
