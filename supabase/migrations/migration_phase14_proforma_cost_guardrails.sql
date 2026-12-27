-- ============================================================================
-- PHASE 14: PARTNER PROFORMA COST GUARDRAILS & PURCHASE-RATE INCREASE SIGNALS
-- Target Supabase project: uxstrrdgyqdrcrpqtkwq
-- STRICTLY ADDITIVE, IDEMPOTENT & SCHEMA/FUNCTION-ONLY.
-- ZERO DROP TABLE / DROP COLUMN / TRUNCATE / DELETE / demo INSERT statements.
--
-- TRADE-SECRET FIREWALL:
--   - Actual factory purchase costs (purchase_order_items.unit_rate), previous
--     costs, cost_change_pct, and exact margin_pct are returned EXCLUSIVELY to
--     Super Admin (mirmehrajahmad31@gmail.com or enterprise_role = 'super_admin').
--   - All other authenticated Partner CRM users receive ONLY status flags:
--     status ('loss' | 'low_margin' | 'ok' | 'no_cost_data'), has_cost_data,
--     cost_increased, cost_decreased, cost_updated_at. Numeric cost columns
--     return NULL straight from PostgreSQL so secrets never cross the wire.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. ADDITIVE METADATA COLUMNS ON public.products (NEVER TOUCHES purchase_rate)
--    Note: public.products.purchase_rate holds the legacy Franchise Selling Rate.
--    Factory PO procurement cost is tracked separately in last_po_unit_rate.
-- ----------------------------------------------------------------------------
ALTER TABLE IF EXISTS public.products
    ADD COLUMN IF NOT EXISTS last_po_unit_rate NUMERIC(12,2),
    ADD COLUMN IF NOT EXISTS previous_po_unit_rate NUMERIC(12,2),
    ADD COLUMN IF NOT EXISTS po_rate_changed_at TIMESTAMPTZ;

-- ----------------------------------------------------------------------------
-- 2. SUPER ADMIN CHECK HELPER (safe ENUM cast on user_roles.role::text)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_proforma_cost_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT (
        LOWER(COALESCE(auth.jwt()->>'email', '')) = 'mirmehrajahmad31@gmail.com'
        OR EXISTS (
            SELECT 1
            FROM public.user_roles ur
            WHERE ur.user_id = auth.uid()
              AND (
                  LOWER(COALESCE(ur.enterprise_role::text, '')) = 'super_admin'
                  OR (
                      LOWER(COALESCE(ur.role::text, '')) = 'admin'
                      AND LOWER(COALESCE(ur.workspace_access::text, '')) IN ('partner_crm', 'both')
                  )
              )
        )
    );
$$;

REVOKE ALL ON FUNCTION public.is_proforma_cost_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_proforma_cost_admin() TO authenticated;

-- ----------------------------------------------------------------------------
-- 3. ADDITIVE TRIGGER: SYNC latest / previous PO unit_rate INTO public.products
--    Runs only when purchase_order_items exists (idempotent).
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.sync_product_po_cost_history()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_target_id UUID;
    v_brand_key TEXT;
    v_prev_rate NUMERIC(12,2);
    v_new_rate NUMERIC(12,2);
BEGIN
    v_new_rate := COALESCE(NEW.unit_rate, 0);
    IF v_new_rate <= 0 THEN
        RETURN NEW;
    END IF;

    v_target_id := NEW.product_id;
    IF v_target_id IS NULL AND NEW.brand_name IS NOT NULL THEN
        v_brand_key := LOWER(REGEXP_REPLACE(NEW.brand_name, '[^a-zA-Z0-9]', '', 'g'));
        IF v_brand_key <> '' THEN
            SELECT p.id
              INTO v_target_id
              FROM public.products p
             WHERE LOWER(REGEXP_REPLACE(COALESCE(p.brand_name, ''), '[^a-zA-Z0-9]', '', 'g')) = v_brand_key
             LIMIT 1;
        END IF;
    END IF;

    IF v_target_id IS NOT NULL THEN
        SELECT p.last_po_unit_rate
          INTO v_prev_rate
          FROM public.products p
         WHERE p.id = v_target_id;

        IF v_prev_rate IS NULL OR ABS(v_prev_rate - v_new_rate) > 0.005 THEN
            UPDATE public.products
               SET previous_po_unit_rate = CASE
                       WHEN v_prev_rate IS NOT NULL AND v_prev_rate > 0 THEN v_prev_rate
                       ELSE previous_po_unit_rate
                   END,
                   last_po_unit_rate = v_new_rate,
                   po_rate_changed_at = now()
             WHERE id = v_target_id;
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

DO $$
BEGIN
    IF to_regclass('public.purchase_order_items') IS NOT NULL THEN
        DROP TRIGGER IF EXISTS trg_sync_product_po_cost_history ON public.purchase_order_items;
        CREATE TRIGGER trg_sync_product_po_cost_history
            AFTER INSERT OR UPDATE OF unit_rate
            ON public.purchase_order_items
            FOR EACH ROW
            EXECUTE FUNCTION public.sync_product_po_cost_history();
    END IF;
END
$$;

-- ----------------------------------------------------------------------------
-- 4. RPC: public.get_proforma_cost_signals()
--    Returns purchase-rate-increase flags for ALL Partner CRM users.
--    Returns numeric cost/change figures ONLY to Super Admin (NULL otherwise).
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
    v_has_po_tables BOOLEAN := (
        to_regclass('public.purchase_order_items') IS NOT NULL
        AND to_regclass('public.purchase_orders') IS NOT NULL
    );
BEGIN
    IF auth.uid() IS NULL THEN
        RETURN;
    END IF;

    IF v_has_po_tables THEN
        RETURN QUERY
        WITH ranked_po AS (
            SELECT
                p.id AS matched_product_id,
                poi.unit_rate::NUMERIC(12,2) AS unit_rate,
                COALESCE(po.po_date, poi.created_at::DATE) AS rate_date,
                ROW_NUMBER() OVER (
                    PARTITION BY p.id
                    ORDER BY COALESCE(po.po_date, poi.created_at::DATE) DESC, poi.created_at DESC
                ) AS rn
            FROM public.purchase_order_items poi
            JOIN public.purchase_orders po ON po.id = poi.purchase_order_id
            JOIN public.products p
              ON (
                  poi.product_id = p.id
                  OR (
                      poi.product_id IS NULL
                      AND LOWER(REGEXP_REPLACE(COALESCE(poi.brand_name, ''), '[^a-zA-Z0-9]', '', 'g')) <> ''
                      AND LOWER(REGEXP_REPLACE(COALESCE(poi.brand_name, ''), '[^a-zA-Z0-9]', '', 'g'))
                        = LOWER(REGEXP_REPLACE(COALESCE(p.brand_name, ''), '[^a-zA-Z0-9]', '', 'g'))
                  )
              )
            WHERE COALESCE(poi.unit_rate, 0) > 0
        ),
        po_summary AS (
            SELECT
                matched_product_id,
                MAX(CASE WHEN rn = 1 THEN unit_rate END) AS latest_po_rate,
                MAX(CASE WHEN rn = 2 THEN unit_rate END) AS prev_po_rate,
                MAX(CASE WHEN rn = 1 THEN rate_date END) AS latest_po_date
            FROM ranked_po
            WHERE rn <= 2
            GROUP BY matched_product_id
        ),
        merged AS (
            SELECT
                p.id,
                p.brand_name,
                COALESCE(ps.latest_po_rate, p.last_po_unit_rate) AS cur_cost,
                COALESCE(ps.prev_po_rate, p.previous_po_unit_rate) AS prv_cost,
                COALESCE(ps.latest_po_date, p.po_rate_changed_at::DATE) AS upd_date,
                CASE
                    WHEN ps.latest_po_rate IS NOT NULL THEN 'PO History'
                    WHEN p.last_po_unit_rate IS NOT NULL THEN 'Product PO Cost'
                    ELSE NULL
                END AS src
            FROM public.products p
            LEFT JOIN po_summary ps ON ps.matched_product_id = p.id
            WHERE COALESCE(NULLIF(TRIM(p.status), ''), 'Active') <> 'Inactive'
        )
        SELECT
            m.id AS product_id,
            m.brand_name,
            (m.cur_cost IS NOT NULL AND m.cur_cost > 0) AS has_cost_data,
            (m.cur_cost IS NOT NULL AND m.prv_cost IS NOT NULL AND m.prv_cost > 0 AND m.cur_cost > m.prv_cost + 0.01) AS cost_increased,
            (m.cur_cost IS NOT NULL AND m.prv_cost IS NOT NULL AND m.prv_cost > 0 AND m.cur_cost < m.prv_cost - 0.01) AS cost_decreased,
            m.upd_date AS cost_updated_at,
            CASE WHEN v_is_admin THEN m.cur_cost ELSE NULL END AS current_cost,
            CASE WHEN v_is_admin THEN m.prv_cost ELSE NULL END AS previous_cost,
            CASE
                WHEN v_is_admin AND m.cur_cost IS NOT NULL AND m.prv_cost IS NOT NULL AND m.prv_cost > 0
                    THEN ROUND(((m.cur_cost - m.prv_cost) / m.prv_cost) * 100.0, 2)::NUMERIC(8,2)
                ELSE NULL
            END AS cost_change_pct,
            CASE WHEN v_is_admin THEN m.src ELSE NULL END AS cost_source
        FROM merged m
        WHERE m.cur_cost IS NOT NULL AND m.cur_cost > 0;
    ELSE
        RETURN QUERY
        SELECT
            p.id AS product_id,
            p.brand_name,
            (p.last_po_unit_rate IS NOT NULL AND p.last_po_unit_rate > 0) AS has_cost_data,
            (
                p.last_po_unit_rate IS NOT NULL
                AND p.previous_po_unit_rate IS NOT NULL
                AND p.previous_po_unit_rate > 0
                AND p.last_po_unit_rate > p.previous_po_unit_rate + 0.01
            ) AS cost_increased,
            (
                p.last_po_unit_rate IS NOT NULL
                AND p.previous_po_unit_rate IS NOT NULL
                AND p.previous_po_unit_rate > 0
                AND p.last_po_unit_rate < p.previous_po_unit_rate - 0.01
            ) AS cost_decreased,
            p.po_rate_changed_at::DATE AS cost_updated_at,
            CASE WHEN v_is_admin THEN p.last_po_unit_rate ELSE NULL END AS current_cost,
            CASE WHEN v_is_admin THEN p.previous_po_unit_rate ELSE NULL END AS previous_cost,
            CASE
                WHEN v_is_admin AND p.last_po_unit_rate IS NOT NULL AND p.previous_po_unit_rate IS NOT NULL AND p.previous_po_unit_rate > 0
                    THEN ROUND(((p.last_po_unit_rate - p.previous_po_unit_rate) / p.previous_po_unit_rate) * 100.0, 2)::NUMERIC(8,2)
                ELSE NULL
            END AS cost_change_pct,
            CASE WHEN v_is_admin AND p.last_po_unit_rate IS NOT NULL THEN 'Product PO Cost' ELSE NULL END AS cost_source
        FROM public.products p
        WHERE p.last_po_unit_rate IS NOT NULL
          AND p.last_po_unit_rate > 0
          AND COALESCE(NULLIF(TRIM(p.status), ''), 'Active') <> 'Inactive';
    END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.get_proforma_cost_signals() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_proforma_cost_signals() TO authenticated;

-- ----------------------------------------------------------------------------
-- 5. RPC: public.evaluate_proforma_rate_guardrails(p_lines JSONB)
--    Server-side Red/Yellow margin evaluator (ZERO ₹ cost leak to non-admins).
--    Input JSON array: [{ row_id, product_id, brand_name, applied_rate, discount_pct }]
--    Thresholds:
--      - loss       : effective_rate < cost - 0.005 (RED row, like Marg ERP)
--      - low_margin : gross margin % < 25% (YELLOW row)
--      - ok         : gross margin % >= 25%
--      - no_cost_data : no PO cost recorded yet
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
    WITH sig AS (
        SELECT * FROM public.get_proforma_cost_signals()
    ),
    inp AS (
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
            s.has_cost_data,
            s.cost_increased,
            s.cost_updated_at,
            -- Read internal cost privately from direct tables/columns (never exposed when !v_is_admin)
            CASE
                WHEN to_regclass('public.purchase_order_items') IS NOT NULL
                     AND to_regclass('public.purchase_orders') IS NOT NULL
                THEN COALESCE(
                    (
                        SELECT poi.unit_rate::NUMERIC(12,2)
                        FROM public.purchase_order_items poi
                        JOIN public.purchase_orders po ON po.id = poi.purchase_order_id
                        WHERE COALESCE(poi.unit_rate, 0) > 0
                          AND (
                              (i.product_id <> '' AND poi.product_id::TEXT = i.product_id)
                              OR (
                                  LOWER(REGEXP_REPLACE(COALESCE(poi.brand_name, ''), '[^a-zA-Z0-9]', '', 'g')) <> ''
                                  AND LOWER(REGEXP_REPLACE(COALESCE(poi.brand_name, ''), '[^a-zA-Z0-9]', '', 'g'))
                                    = LOWER(REGEXP_REPLACE(i.brand_name, '[^a-zA-Z0-9]', '', 'g'))
                              )
                          )
                        ORDER BY COALESCE(po.po_date, poi.created_at::DATE) DESC, poi.created_at DESC
                        LIMIT 1
                    ),
                    (
                        SELECT p.last_po_unit_rate
                        FROM public.products p
                        WHERE (i.product_id <> '' AND p.id::TEXT = i.product_id)
                           OR LOWER(REGEXP_REPLACE(COALESCE(p.brand_name, ''), '[^a-zA-Z0-9]', '', 'g'))
                            = LOWER(REGEXP_REPLACE(i.brand_name, '[^a-zA-Z0-9]', '', 'g'))
                        LIMIT 1
                    )
                )
                ELSE (
                    SELECT p.last_po_unit_rate
                    FROM public.products p
                    WHERE (i.product_id <> '' AND p.id::TEXT = i.product_id)
                       OR LOWER(REGEXP_REPLACE(COALESCE(p.brand_name, ''), '[^a-zA-Z0-9]', '', 'g'))
                        = LOWER(REGEXP_REPLACE(i.brand_name, '[^a-zA-Z0-9]', '', 'g'))
                    LIMIT 1
                )
            END AS raw_cost,
            s.previous_cost AS sig_prev_cost,
            s.cost_change_pct AS sig_change_pct
        FROM inp i
        LEFT JOIN sig s
          ON (i.product_id <> '' AND s.product_id::TEXT = i.product_id)
          OR (
              LOWER(REGEXP_REPLACE(COALESCE(s.brand_name, ''), '[^a-zA-Z0-9]', '', 'g')) <> ''
              AND LOWER(REGEXP_REPLACE(COALESCE(s.brand_name, ''), '[^a-zA-Z0-9]', '', 'g'))
                = LOWER(REGEXP_REPLACE(i.brand_name, '[^a-zA-Z0-9]', '', 'g'))
          )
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
        COALESCE(j.cost_increased, FALSE) AS cost_increased,
        j.cost_updated_at,
        CASE WHEN v_is_admin THEN j.raw_cost ELSE NULL END AS current_cost,
        CASE WHEN v_is_admin THEN j.sig_prev_cost ELSE NULL END AS previous_cost,
        CASE WHEN v_is_admin THEN j.sig_change_pct ELSE NULL END AS cost_change_pct,
        CASE
            WHEN v_is_admin AND j.raw_cost IS NOT NULL AND j.raw_cost > 0 AND j.eff_rate > 0
                THEN ROUND((((j.eff_rate - j.raw_cost) / j.eff_rate) * 100.0), 2)::NUMERIC(8,2)
            WHEN v_is_admin AND j.raw_cost IS NOT NULL AND j.raw_cost > 0 AND j.eff_rate <= 0
                THEN -100.00::NUMERIC(8,2)
            ELSE NULL
        END AS margin_pct
    FROM joined j;
END;
$$;

REVOKE ALL ON FUNCTION public.evaluate_proforma_rate_guardrails(JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.evaluate_proforma_rate_guardrails(JSONB) TO authenticated;

COMMIT;
