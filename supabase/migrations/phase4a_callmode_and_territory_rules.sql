-- ============================================================================
-- PHASE 4A: CALL MODE LIVE SALT/STOCK LOOKUP & POST-ONBOARDING-ONLY
--           TERRITORY LOCKING
-- Target Supabase project: uxstrrdgyqdrcrpqtkwq
-- STRICTLY SCHEMA / VIEW / FUNCTION-ONLY (ADDITIVE & IDEMPOTENT).
-- ZERO INSERT / UPDATE / DELETE statements on live production tables.
-- Does NOT overwrite or remove existing live client, lead, or product rows.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. REMOVE PRE-ONBOARDING DISTRICT LOCKING ON public.leads
--    Multiple unconverted prospects may freely inquire for the same
--    (state, district). Only an active onboarded Partner CRM client holding
--    lock_type/monopoly_status = 'Monopoly' locks a district.
-- ----------------------------------------------------------------------------
DROP INDEX IF EXISTS public.idx_leads_active_monopoly_reservation;

-- Update leads_before_write trigger function so it no longer blocks two
-- prospects from targeting the same (state, district) or sharing a stage.
CREATE OR REPLACE FUNCTION public.leads_before_write()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    v_seq BIGINT;
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.lead_code IS NULL OR TRIM(NEW.lead_code) = '' THEN
            v_seq := NEXTVAL('public.lead_code_seq');
            NEW.lead_code := FORMAT('LD-%s-%s', TO_CHAR(NOW(), 'YYYY'), LPAD(v_seq::TEXT, 4, '0'));
        END IF;
        IF NEW.next_followup_at IS NULL AND NEW.stage = 'New' THEN
            NEW.next_followup_at := COALESCE(NEW.created_at, NOW()) + INTERVAL '15 minutes';
        END IF;
    END IF;

    NEW.phone_normalized := public.normalize_indian_phone(NEW.phone_normalized);
    IF NEW.alternate_phone IS NOT NULL AND TRIM(NEW.alternate_phone) <> '' THEN
        NEW.alternate_phone := public.normalize_indian_phone(NEW.alternate_phone);
    END IF;
    IF NEW.whatsapp_number IS NOT NULL AND TRIM(NEW.whatsapp_number) <> '' THEN
        NEW.whatsapp_number := public.normalize_indian_phone(NEW.whatsapp_number);
    END IF;
    IF NEW.gstin IS NOT NULL THEN
        NEW.gstin := NULLIF(UPPER(TRIM(NEW.gstin)), '');
    END IF;

    NEW.updated_at := NOW();
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_leads_before_write ON public.leads;
CREATE TRIGGER trg_leads_before_write
    BEFORE INSERT OR UPDATE ON public.leads
    FOR EACH ROW
    EXECUTE FUNCTION public.leads_before_write();

-- ----------------------------------------------------------------------------
-- 2. UPDATE public.v_district_availability
--    - District is marked 'Locked' ONLY when an active onboarded Partner CRM
--      client holds Monopoly in public.customer_territories or public.customers.
--    - Leads NEVER lock or reserve a district.
--    - Exposes non-blocking `active_lead_count` so reps see concurrent demand.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.v_district_availability AS
WITH client_allocs AS (
    SELECT
        LOWER(TRIM(c.state)) AS state_key,
        public.normalize_district_key(c.district) AS district_key,
        c.id AS client_id,
        COALESCE(NULLIF(TRIM(c.firm_name), ''), c.name) AS client_name,
        COALESCE(NULLIF(TRIM(c.monopoly_status), ''), 'Non-Monopoly') AS monopoly_status
    FROM public.customers c
    WHERE COALESCE(c.tier, 'Bronze') <> 'Dead'
      AND COALESCE(TRIM(c.state), '') <> ''
      AND COALESCE(TRIM(c.district), '') <> ''
    UNION
    SELECT
        LOWER(TRIM(ct.state)) AS state_key,
        public.normalize_district_key(ct.district) AS district_key,
        c.id AS client_id,
        COALESCE(NULLIF(TRIM(c.firm_name), ''), c.name) AS client_name,
        COALESCE(
            NULLIF(TRIM(ct.lock_type), ''),
            NULLIF(TRIM(ct.monopoly_status), ''),
            'Non-Monopoly'
        ) AS monopoly_status
    FROM public.customer_territories ct
    JOIN public.customers c ON c.id = ct.customer_id
    WHERE COALESCE(c.tier, 'Bronze') <> 'Dead'
      AND COALESCE(TRIM(ct.state), '') <> ''
      AND COALESCE(TRIM(ct.district), '') <> ''
),
client_monopoly AS (
    SELECT DISTINCT ON (state_key, district_key)
        state_key,
        district_key,
        client_name
    FROM client_allocs
    WHERE LOWER(monopoly_status) = 'monopoly'
    ORDER BY state_key, district_key, client_name
),
client_non_monopoly AS (
    SELECT
        state_key,
        district_key,
        COUNT(DISTINCT client_id)::INTEGER AS non_monopoly_count
    FROM client_allocs
    WHERE LOWER(monopoly_status) <> 'monopoly'
    GROUP BY state_key, district_key
),
active_leads AS (
    SELECT
        LOWER(TRIM(l.state)) AS state_key,
        public.normalize_district_key(l.district) AS district_key,
        COUNT(*)::INTEGER AS active_lead_count
    FROM public.leads l
    WHERE l.is_demo = FALSE
      AND l.stage NOT IN ('Converted', 'Lost')
      AND COALESCE(TRIM(l.state), '') <> ''
      AND COALESCE(TRIM(l.district), '') <> ''
    GROUP BY LOWER(TRIM(l.state)), public.normalize_district_key(l.district)
)
SELECT
    md.state,
    md.district,
    md.is_ut,
    CASE
        WHEN cm.client_name IS NOT NULL THEN 'Locked'
        WHEN COALESCE(cnm.non_monopoly_count, 0) > 0 THEN 'Non-Monopoly Open'
        ELSE 'Vacant - Monopoly Available'
    END AS availability_status,
    cm.client_name AS locked_by_name,
    CASE
        WHEN cm.client_name IS NOT NULL THEN 'Client'
        ELSE NULL
    END AS entity_type,
    NULL::TEXT AS assigned_to,
    NULL::TIMESTAMPTZ AS reserved_until,
    COALESCE(cnm.non_monopoly_count, 0) AS non_monopoly_count,
    COALESCE(al.active_lead_count, 0) AS active_lead_count
FROM public.master_districts md
LEFT JOIN client_monopoly cm
    ON cm.state_key = LOWER(TRIM(md.state))
   AND cm.district_key = public.normalize_district_key(md.district)
LEFT JOIN client_non_monopoly cnm
    ON cnm.state_key = LOWER(TRIM(md.state))
   AND cnm.district_key = public.normalize_district_key(md.district)
LEFT JOIN active_leads al
    ON al.state_key = LOWER(TRIM(md.state))
   AND al.district_key = public.normalize_district_key(md.district);

GRANT SELECT ON public.v_district_availability TO authenticated;

-- ----------------------------------------------------------------------------
-- 3. UPDATE public.v_territory_whitespace
--    - Aligns with post-onboarding-only locking from v_district_availability.
--    - Exposes non-blocking `active_lead_count`.
-- ----------------------------------------------------------------------------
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
                        ELSE 12
                    END)
                    + LEAST(30, COALESCE(ld.inquiry_count_30d, 0) * 12)
                    + LEAST(15, COALESCE(sc.state_partner_count, 0) * 3)
                )
            )::INTEGER
        END AS whitespace_score,
        v.active_lead_count
    FROM public.v_district_availability v
    LEFT JOIN lead_demand_30d ld
        ON ld.state_key = LOWER(TRIM(v.state))
       AND ld.district_key = public.normalize_district_key(v.district)
    LEFT JOIN state_commercial sc
        ON sc.state_key = LOWER(TRIM(v.state))
)
SELECT
    s.state,
    s.district,
    s.is_ut,
    s.availability_status,
    s.locked_by_name,
    s.entity_type,
    s.assigned_to,
    s.reserved_until,
    s.non_monopoly_count,
    s.inquiry_count_30d,
    s.pipeline_value_30d,
    s.state_partner_count,
    s.state_sales_mtd,
    s.whitespace_score,
    CASE
        WHEN s.availability_status = 'Locked' THEN 'Saturated / Locked'
        WHEN s.availability_status = 'Vacant - Monopoly Available' AND s.whitespace_score >= 65 THEN 'High-Priority Expansion'
        WHEN s.inquiry_count_30d > 0 OR s.active_lead_count > 0 THEN 'Active Demand'
        ELSE 'Monitor'
    END AS opportunity_tier,
    s.active_lead_count
FROM scored s;

GRANT SELECT ON public.v_territory_whitespace TO authenticated;

-- ----------------------------------------------------------------------------
-- 4. UPDATE public.get_district_availability() RPC
--    Never reports pre-onboarding lead holds as locked/reserved.
--    Includes non-blocking `active_lead_count`.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_district_availability(
    p_state TEXT,
    p_district TEXT,
    p_is_demo BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_state_key TEXT := LOWER(TRIM(COALESCE(p_state, '')));
    v_dist_key TEXT := public.normalize_district_key(p_district);
    v_client_name TEXT;
    v_non_mono_count INTEGER := 0;
    v_active_lead_count INTEGER := 0;
BEGIN
    IF v_state_key = '' OR v_dist_key = '' THEN
        RETURN jsonb_build_object(
            'state', p_state,
            'district', p_district,
            'availability_status', 'Vacant - Monopoly Available',
            'locked_by_name', NULL,
            'entity_type', NULL,
            'assigned_to', NULL,
            'reserved_until', NULL,
            'non_monopoly_count', 0,
            'active_lead_count', 0
        );
    END IF;

    SELECT COUNT(*)::INTEGER
      INTO v_active_lead_count
      FROM public.leads l
     WHERE l.is_demo = COALESCE(p_is_demo, FALSE)
       AND l.stage NOT IN ('Converted', 'Lost')
       AND LOWER(TRIM(l.state)) = v_state_key
       AND public.normalize_district_key(l.district) = v_dist_key;

    IF NOT COALESCE(p_is_demo, FALSE) THEN
        SELECT COALESCE(NULLIF(TRIM(c.firm_name), ''), c.name)
          INTO v_client_name
          FROM public.customers c
         WHERE COALESCE(c.tier, 'Bronze') <> 'Dead'
           AND LOWER(COALESCE(c.monopoly_status, 'Non-Monopoly')) = 'monopoly'
           AND LOWER(TRIM(c.state)) = v_state_key
           AND public.normalize_district_key(c.district) = v_dist_key
         LIMIT 1;

        IF v_client_name IS NULL THEN
            SELECT COALESCE(NULLIF(TRIM(c.firm_name), ''), c.name)
              INTO v_client_name
              FROM public.customer_territories ct
              JOIN public.customers c ON c.id = ct.customer_id
             WHERE COALESCE(c.tier, 'Bronze') <> 'Dead'
               AND LOWER(COALESCE(NULLIF(TRIM(ct.lock_type), ''), ct.monopoly_status, 'Non-Monopoly')) = 'monopoly'
               AND LOWER(TRIM(ct.state)) = v_state_key
               AND public.normalize_district_key(ct.district) = v_dist_key
             LIMIT 1;
        END IF;

        IF v_client_name IS NOT NULL THEN
            RETURN jsonb_build_object(
                'state', p_state,
                'district', p_district,
                'availability_status', 'Locked',
                'locked_by_name', v_client_name,
                'entity_type', 'Client',
                'assigned_to', NULL,
                'reserved_until', NULL,
                'non_monopoly_count', 0,
                'active_lead_count', v_active_lead_count
            );
        END IF;

        SELECT COUNT(DISTINCT cid)::INTEGER
          INTO v_non_mono_count
          FROM (
              SELECT c.id AS cid
              FROM public.customers c
              WHERE COALESCE(c.tier, 'Bronze') <> 'Dead'
                AND LOWER(COALESCE(c.monopoly_status, 'Non-Monopoly')) <> 'monopoly'
                AND LOWER(TRIM(c.state)) = v_state_key
                AND public.normalize_district_key(c.district) = v_dist_key
              UNION
              SELECT c.id AS cid
              FROM public.customer_territories ct
              JOIN public.customers c ON c.id = ct.customer_id
              WHERE COALESCE(c.tier, 'Bronze') <> 'Dead'
                AND LOWER(COALESCE(NULLIF(TRIM(ct.lock_type), ''), ct.monopoly_status, 'Non-Monopoly')) <> 'monopoly'
                AND LOWER(TRIM(ct.state)) = v_state_key
                AND public.normalize_district_key(ct.district) = v_dist_key
          ) t;
    END IF;

    RETURN jsonb_build_object(
        'state', p_state,
        'district', p_district,
        'availability_status',
            CASE
                WHEN COALESCE(v_non_mono_count, 0) > 0 THEN 'Non-Monopoly Open'
                ELSE 'Vacant - Monopoly Available'
            END,
        'locked_by_name', NULL,
        'entity_type', NULL,
        'assigned_to', NULL,
        'reserved_until', NULL,
        'non_monopoly_count', COALESCE(v_non_mono_count, 0),
        'active_lead_count', COALESCE(v_active_lead_count, 0)
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_district_availability(TEXT, TEXT, BOOLEAN) TO authenticated;

-- ----------------------------------------------------------------------------
-- 5. STRICTLY COST-MASKED LIVE PITCH CATALOG & SALT QUICK-SEARCH RPCs
--    Reads live MRP, PTR, PTS, scheme_text, stock_qty (mapped safely across
--    stock_qty / current_stock / closing_stock / stock_quantity / available_qty),
--    indication_summary, and search_keywords directly from public.products.
--    EXPLICITLY EXCLUDES: landing_cost, purchase_rate, vendor_name,
--    manufacturer, and manufacturer_name.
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
            COALESCE(p.gst_percentage, 12) AS gst_percentage,
            COALESCE(p.mrp, 0) AS mrp,
            COALESCE(
                NULLIF((to_jsonb(p)->>'ptr')::NUMERIC, 0),
                ROUND((COALESCE(p.mrp, 0) * 0.714)::NUMERIC, 2)
            ) AS ptr,
            COALESCE(
                NULLIF((to_jsonb(p)->>'pts')::NUMERIC, 0),
                ROUND((COALESCE(NULLIF((to_jsonb(p)->>'ptr')::NUMERIC, 0), COALESCE(p.mrp, 0) * 0.714) * 0.90)::NUMERIC, 2)
            ) AS pts,
            COALESCE(NULLIF(TRIM(to_jsonb(p)->>'scheme_text'), ''), 'Net') AS scheme_text,
            COALESCE(
                (to_jsonb(p)->>'stock_qty')::NUMERIC,
                (to_jsonb(p)->>'current_stock')::NUMERIC,
                (to_jsonb(p)->>'closing_stock')::NUMERIC,
                (to_jsonb(p)->>'stock_quantity')::NUMERIC,
                (to_jsonb(p)->>'available_qty')::NUMERIC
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
            COALESCE(p.status, 'Active') AS status
        FROM public.products p
        WHERE COALESCE(p.status, 'Active') = 'Active'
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
    LIMIT 40;
$$;

GRANT EXECUTE ON FUNCTION public.search_pitch_products_live(TEXT) TO authenticated;

COMMIT;
