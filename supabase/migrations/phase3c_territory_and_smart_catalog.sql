-- ============================================================================
-- PHASE 3C: MULTI-DISTRICT ALLOCATION, RICH MONOPOLY CONFLICT CHECKER,
--           MANUFACTURER METADATA & SMART PHARMA CATALOG COLUMNS
-- Target Supabase project: uxstrrdgyqdrcrpqtkwq
-- STRICTLY SCHEMA-ONLY, ADDITIVE & IDEMPOTENT.
-- ZERO INSERT / UPDATE / DELETE statements on live production tables.
-- Does NOT overwrite existing live products or customers rows.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. MULTI-DISTRICT SUPPORT ON public.customer_territories
-- ----------------------------------------------------------------------------
ALTER TABLE IF EXISTS public.customer_territories
    ADD COLUMN IF NOT EXISTS lock_type TEXT NOT NULL DEFAULT 'Non-Monopoly',
    ADD COLUMN IF NOT EXISTS is_primary BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS allocated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'customer_territories_lock_type_check'
          AND conrelid = 'public.customer_territories'::regclass
    ) THEN
        ALTER TABLE public.customer_territories
            ADD CONSTRAINT customer_territories_lock_type_check
            CHECK (lock_type IN ('Monopoly', 'Non-Monopoly'));
    END IF;
EXCEPTION
    WHEN undefined_table THEN NULL;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_customer_territories_unique_pair
    ON public.customer_territories (customer_id, LOWER(TRIM(state)), LOWER(TRIM(district)));

CREATE INDEX IF NOT EXISTS idx_customer_territories_state_district_lock
    ON public.customer_territories (LOWER(TRIM(state)), LOWER(TRIM(district)), COALESCE(NULLIF(monopoly_status, ''), lock_type));

-- ----------------------------------------------------------------------------
-- 2. MULTI-DISTRICT AVAILABILITY VIEW (v_district_availability)
--    Reflects all primary & secondary district allocations across CRM & Radar
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.v_district_availability AS
WITH combined AS (
    SELECT
        ct.customer_id,
        TRIM(ct.state) AS state,
        TRIM(ct.district) AS district,
        CASE
            WHEN LOWER(COALESCE(ct.monopoly_status, ct.lock_type, 'Non-Monopoly')) = 'monopoly' THEN 'Monopoly'
            ELSE 'Non-Monopoly'
        END AS lock_type
    FROM public.customer_territories ct
    INNER JOIN public.customers c ON c.id = ct.customer_id
    WHERE COALESCE(c.tier, 'Bronze') <> 'Dead'
    UNION
    SELECT
        c.id AS customer_id,
        TRIM(c.state) AS state,
        TRIM(c.district) AS district,
        CASE
            WHEN LOWER(COALESCE(c.monopoly_status, 'Non-Monopoly')) = 'monopoly' THEN 'Monopoly'
            ELSE 'Non-Monopoly'
        END AS lock_type
    FROM public.customers c
    WHERE COALESCE(c.tier, 'Bronze') <> 'Dead'
      AND NULLIF(TRIM(c.state), '') IS NOT NULL
      AND NULLIF(TRIM(c.district), '') IS NOT NULL
)
SELECT
    LOWER(state) || '::' || LOWER(district) AS district_key,
    MIN(state) AS state,
    MIN(district) AS district,
    BOOL_OR(lock_type = 'Monopoly') AS is_monopoly_locked,
    COUNT(DISTINCT customer_id) FILTER (WHERE lock_type = 'Monopoly') AS monopoly_holder_count,
    COUNT(DISTINCT customer_id) FILTER (WHERE lock_type = 'Non-Monopoly') AS non_monopoly_holder_count,
    COUNT(DISTINCT customer_id) AS total_partner_count
FROM combined
GROUP BY LOWER(state), LOWER(district);

GRANT SELECT ON public.v_district_availability TO authenticated;

-- ----------------------------------------------------------------------------
-- 3. RPC: RICH MONOPOLY CONFLICT CHECKER WITH 6-MONTH AVG SALE BENCHMARK
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.check_district_monopoly_conflict(
    p_state TEXT,
    p_district TEXT,
    p_exclude_customer_id UUID DEFAULT NULL,
    p_is_demo BOOLEAN DEFAULT FALSE
)
RETURNS TABLE (
    has_conflict BOOLEAN,
    existing_client_id UUID,
    existing_client_name TEXT,
    assigned_executive TEXT,
    avg_6m_monthly_sale NUMERIC,
    total_6m_sales NUMERIC,
    last_order_date DATE
)
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
AS $$
DECLARE
    v_holder_id UUID;
    v_holder_name TEXT;
    v_holder_tags TEXT[];
    v_fallback_avg NUMERIC := 0;
    v_exec TEXT := 'Unassigned';
    v_total_6m NUMERIC := 0;
    v_last_date DATE;
    v_tag TEXT;
BEGIN
    IF NULLIF(TRIM(COALESCE(p_state, '')), '') IS NULL
       OR NULLIF(TRIM(COALESCE(p_district, '')), '') IS NULL THEN
        RETURN QUERY SELECT FALSE, NULL::UUID, NULL::TEXT, NULL::TEXT, 0::NUMERIC, 0::NUMERIC, NULL::DATE;
        RETURN;
    END IF;

    -- Search multi-district customer_territories first
    SELECT c.id, COALESCE(NULLIF(TRIM(c.firm_name), ''), c.name), c.tags, COALESCE(c.avg_6_mo_sales, 0)
      INTO v_holder_id, v_holder_name, v_holder_tags, v_fallback_avg
      FROM public.customer_territories ct
      INNER JOIN public.customers c ON c.id = ct.customer_id
     WHERE LOWER(TRIM(ct.state)) = LOWER(TRIM(p_state))
       AND LOWER(TRIM(ct.district)) = LOWER(TRIM(p_district))
       AND LOWER(COALESCE(NULLIF(ct.monopoly_status, ''), ct.lock_type, 'Non-Monopoly')) = 'monopoly'
       AND (p_exclude_customer_id IS NULL OR ct.customer_id <> p_exclude_customer_id)
       AND COALESCE(c.tier, 'Bronze') <> 'Dead'
     LIMIT 1;

    -- Fallback to primary district columns on public.customers
    IF v_holder_id IS NULL THEN
        SELECT c.id, COALESCE(NULLIF(TRIM(c.firm_name), ''), c.name), c.tags, COALESCE(c.avg_6_mo_sales, 0)
          INTO v_holder_id, v_holder_name, v_holder_tags, v_fallback_avg
          FROM public.customers c
         WHERE LOWER(TRIM(c.state)) = LOWER(TRIM(p_state))
           AND LOWER(TRIM(c.district)) = LOWER(TRIM(p_district))
           AND LOWER(COALESCE(c.monopoly_status, 'Non-Monopoly')) = 'monopoly'
           AND (p_exclude_customer_id IS NULL OR c.id <> p_exclude_customer_id)
           AND COALESCE(c.tier, 'Bronze') <> 'Dead'
         LIMIT 1;
    END IF;

    IF v_holder_id IS NULL THEN
        RETURN QUERY SELECT FALSE, NULL::UUID, NULL::TEXT, NULL::TEXT, 0::NUMERIC, 0::NUMERIC, NULL::DATE;
        RETURN;
    END IF;

    -- Extract executive owner from tags (e.g. 'Owner:Sneha M.')
    IF v_holder_tags IS NOT NULL THEN
        FOREACH v_tag IN ARRAY v_holder_tags LOOP
            IF v_tag ILIKE 'Owner:%' OR v_tag ILIKE 'Exec:%' THEN
                v_exec := TRIM(SPLIT_PART(v_tag, ':', 2));
                EXIT;
            END IF;
        END LOOP;
    END IF;

    -- Compute 6-month sales & last order date from non-superseded invoices
    SELECT
        COALESCE(SUM(i.total_amount) FILTER (WHERE i.date >= (CURRENT_DATE - INTERVAL '180 days')::date), 0),
        MAX(i.date)
      INTO v_total_6m, v_last_date
      FROM public.invoices i
     WHERE i.customer_id = v_holder_id
       AND COALESCE(i.reconciliation_source, 'CRM') <> 'SUPERSEDED_BY_MARG'
       AND COALESCE(i.is_demo, FALSE) = COALESCE(p_is_demo, FALSE);

    RETURN QUERY SELECT
        TRUE,
        v_holder_id,
        v_holder_name,
        COALESCE(NULLIF(v_exec, ''), 'Unassigned'),
        CASE
            WHEN v_total_6m > 0 THEN ROUND(v_total_6m / 6.0, 2)
            ELSE ROUND(COALESCE(v_fallback_avg, 0), 2)
        END,
        ROUND(COALESCE(v_total_6m, 0), 2),
        v_last_date;
END;
$$;

GRANT EXECUTE ON FUNCTION public.check_district_monopoly_conflict(TEXT, TEXT, UUID, BOOLEAN) TO authenticated;

-- ----------------------------------------------------------------------------
-- 4. ADDITIVE SMART CATALOG COLUMNS ON public.products (NO DATA OVERWRITES)
-- ----------------------------------------------------------------------------
ALTER TABLE IF EXISTS public.products
    ADD COLUMN IF NOT EXISTS manufacturer_name TEXT,
    ADD COLUMN IF NOT EXISTS indication_summary TEXT,
    ADD COLUMN IF NOT EXISTS search_keywords TEXT[] NOT NULL DEFAULT '{}';

COMMIT;
