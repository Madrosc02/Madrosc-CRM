-- ============================================================================
-- PHASE 11F: SUPER ADMIN ACQUISITION INTELLIGENCE HUB
-- (All-Company Funnel, Executive Scorecard, Source First-Bill ROI/ROAS,
--  Strict 7x Unanswered Streak Engine, Controlled Dead-Lead Taxonomy & RLS)
-- Target Supabase project: uxstrrdgyqdrcrpqtkwq
-- STRICTLY ADDITIVE & IDEMPOTENT (ZERO DROP TABLE, ZERO TRUNCATE, ZERO DELETE).
-- Safe to run multiple times in Supabase SQL Editor.
-- ============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. CONTROLLED DEAD-LEAD TAXONOMY & CAMPAIGN METADATA ON public.leads
-- ----------------------------------------------------------------------------
ALTER TABLE IF EXISTS public.leads
    ADD COLUMN IF NOT EXISTS dead_reason_category TEXT,
    ADD COLUMN IF NOT EXISTS dead_reason_code TEXT,
    ADD COLUMN IF NOT EXISTS dead_note TEXT,
    ADD COLUMN IF NOT EXISTS marked_dead_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS duplicate_of_lead_id UUID REFERENCES public.leads(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS meta_campaign_name TEXT,
    ADD COLUMN IF NOT EXISTS meta_ad_name TEXT;

-- Safely widen leads.lost_reason CHECK constraint without dropping data
DO $$
DECLARE
    v_con_name TEXT;
BEGIN
    SELECT c.conname INTO v_con_name
      FROM pg_constraint c
     WHERE c.conrelid = 'public.leads'::regclass
       AND c.contype = 'c'
       AND pg_get_constraintdef(c.oid) ILIKE '%lost_reason%'
     LIMIT 1;

    IF v_con_name IS NOT NULL THEN
        EXECUTE FORMAT('ALTER TABLE public.leads DROP CONSTRAINT IF EXISTS %I', v_con_name);
    END IF;

    ALTER TABLE public.leads
        ADD CONSTRAINT leads_lost_reason_check
        CHECK (
            lost_reason IS NULL OR lost_reason IN (
                'Wrong Number / Invalid Lead',
                'Not Interested / Refused',
                'District Locked',
                'Price / Margin Mismatch',
                'No Drug License',
                'Already Existing Partner',
                'Competitor Chosen',
                'Unresponsive (3+ Attempts)',
                'Unresponsive',
                'Unresponsive (7+ Attempts)',
                'Non-Pharma / Spam',
                'Duplicate Inquiry',
                'Low Investment',
                'Credit Terms',
                'MOQ Issue',
                'Product Range Gap',
                'Deferred Plan',
                'Legacy / Uncategorized',
                'Other'
            )
        );
EXCEPTION
    WHEN OTHERS THEN NULL;
END $$;

-- Idempotent CHECK constraints on dead_reason_category and dead_reason_code
DO $$
BEGIN
    IF to_regclass('public.leads') IS NOT NULL THEN
        IF NOT EXISTS (
            SELECT 1 FROM pg_constraint
             WHERE conname = 'leads_dead_reason_category_check'
               AND conrelid = 'public.leads'::regclass
        ) THEN
            ALTER TABLE public.leads
                ADD CONSTRAINT leads_dead_reason_category_check
                CHECK (
                    dead_reason_category IS NULL
                    OR dead_reason_category IN ('contact_junk', 'eligibility', 'commercial_loss', 'legacy_uncategorized')
                );
        END IF;

        IF NOT EXISTS (
            SELECT 1 FROM pg_constraint
             WHERE conname = 'leads_dead_reason_code_check'
               AND conrelid = 'public.leads'::regclass
        ) THEN
            ALTER TABLE public.leads
                ADD CONSTRAINT leads_dead_reason_code_check
                CHECK (
                    dead_reason_code IS NULL
                    OR dead_reason_code IN (
                        'invalid_wrong_number',
                        'non_pharma_spam',
                        'duplicate_inquiry',
                        'unresponsive_7x',
                        'no_drug_license',
                        'district_already_booked',
                        'low_investment',
                        'price_rate_high',
                        'credit_terms',
                        'moq_issue',
                        'product_range_gap',
                        'joined_competitor',
                        'deferred_plan',
                        'legacy_uncategorized'
                    )
                );
        END IF;
    END IF;
EXCEPTION
    WHEN OTHERS THEN NULL;
END $$;

-- Non-destructive metadata backfill ONLY for existing Lost leads missing dead_reason_code.
-- Ambiguous / free-text / "Other" / "Not Interested" reasons stay explicitly in legacy_uncategorized.
UPDATE public.leads
   SET dead_reason_category = CASE
           WHEN LOWER(COALESCE(lost_reason, '')) IN ('wrong number / invalid lead') THEN 'contact_junk'
           WHEN LOWER(COALESCE(lost_reason, '')) IN ('non-pharma / spam') THEN 'contact_junk'
           WHEN LOWER(COALESCE(lost_reason, '')) IN ('duplicate inquiry', 'already existing partner') THEN 'contact_junk'
           WHEN LOWER(COALESCE(lost_reason, '')) IN ('unresponsive', 'unresponsive (3+ attempts)', 'unresponsive (7+ attempts)') THEN 'contact_junk'
           WHEN LOWER(COALESCE(lost_reason, '')) IN ('no drug license') THEN 'eligibility'
           WHEN LOWER(COALESCE(lost_reason, '')) IN ('district locked') THEN 'eligibility'
           WHEN LOWER(COALESCE(lost_reason, '')) IN ('low investment') THEN 'eligibility'
           WHEN LOWER(COALESCE(lost_reason, '')) IN ('price / margin mismatch') THEN 'commercial_loss'
           WHEN LOWER(COALESCE(lost_reason, '')) IN ('credit terms') THEN 'commercial_loss'
           WHEN LOWER(COALESCE(lost_reason, '')) IN ('moq issue') THEN 'commercial_loss'
           WHEN LOWER(COALESCE(lost_reason, '')) IN ('product range gap') THEN 'commercial_loss'
           WHEN LOWER(COALESCE(lost_reason, '')) IN ('competitor chosen') THEN 'commercial_loss'
           WHEN LOWER(COALESCE(lost_reason, '')) IN ('deferred plan') THEN 'commercial_loss'
           ELSE 'legacy_uncategorized'
       END,
       dead_reason_code = CASE
           WHEN LOWER(COALESCE(lost_reason, '')) IN ('wrong number / invalid lead') THEN 'invalid_wrong_number'
           WHEN LOWER(COALESCE(lost_reason, '')) IN ('non-pharma / spam') THEN 'non_pharma_spam'
           WHEN LOWER(COALESCE(lost_reason, '')) IN ('duplicate inquiry', 'already existing partner') THEN 'duplicate_inquiry'
           WHEN LOWER(COALESCE(lost_reason, '')) IN ('unresponsive', 'unresponsive (3+ attempts)', 'unresponsive (7+ attempts)') THEN 'unresponsive_7x'
           WHEN LOWER(COALESCE(lost_reason, '')) IN ('no drug license') THEN 'no_drug_license'
           WHEN LOWER(COALESCE(lost_reason, '')) IN ('district locked') THEN 'district_already_booked'
           WHEN LOWER(COALESCE(lost_reason, '')) IN ('low investment') THEN 'low_investment'
           WHEN LOWER(COALESCE(lost_reason, '')) IN ('price / margin mismatch') THEN 'price_rate_high'
           WHEN LOWER(COALESCE(lost_reason, '')) IN ('credit terms') THEN 'credit_terms'
           WHEN LOWER(COALESCE(lost_reason, '')) IN ('moq issue') THEN 'moq_issue'
           WHEN LOWER(COALESCE(lost_reason, '')) IN ('product range gap') THEN 'product_range_gap'
           WHEN LOWER(COALESCE(lost_reason, '')) IN ('competitor chosen') THEN 'joined_competitor'
           WHEN LOWER(COALESCE(lost_reason, '')) IN ('deferred plan') THEN 'deferred_plan'
           ELSE 'legacy_uncategorized'
       END,
       marked_dead_at = COALESCE(marked_dead_at, updated_at, created_at)
 WHERE stage = 'Lost'
   AND (dead_reason_code IS NULL OR dead_reason_category IS NULL);

-- Helpful analytics & streak indexes
CREATE INDEX IF NOT EXISTS idx_leads_intel_source_created
    ON public.leads (is_demo, source, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_leads_intel_assigned_stage
    ON public.leads (is_demo, assigned_to, stage, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_leads_intel_state_district
    ON public.leads (is_demo, state, district);

CREATE INDEX IF NOT EXISTS idx_leads_intel_dead_code
    ON public.leads (dead_reason_category, dead_reason_code)
    WHERE dead_reason_code IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_lead_activities_intel_call_streak
    ON public.lead_activities (lead_id, created_at DESC)
    WHERE activity_type = 'Call';

-- ----------------------------------------------------------------------------
-- 2. SUPER ADMIN RULES & MONTHLY AD SPEND TABLES (STRICT OWNER RLS)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.acquisition_intelligence_settings (
    id TEXT PRIMARY KEY DEFAULT 'default',
    unresponsive_streak_threshold INT NOT NULL DEFAULT 7,
    negotiation_stall_days INT NOT NULL DEFAULT 7,
    speed_to_lead_warn_mins INT NOT NULL DEFAULT 15,
    speed_to_lead_crit_mins INT NOT NULL DEFAULT 60,
    lpi_expiry_warn_hours INT NOT NULL DEFAULT 48,
    updated_by UUID,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.acquisition_ad_spend (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    month_start DATE NOT NULL,
    source TEXT NOT NULL,
    spend_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
    notes TEXT,
    updated_by UUID,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (month_start, source)
);

CREATE INDEX IF NOT EXISTS idx_acquisition_ad_spend_month_source
    ON public.acquisition_ad_spend (month_start DESC, source);

ALTER TABLE public.acquisition_intelligence_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.acquisition_ad_spend ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS acq_intel_settings_super_admin_all ON public.acquisition_intelligence_settings;
CREATE POLICY acq_intel_settings_super_admin_all
    ON public.acquisition_intelligence_settings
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

DROP POLICY IF EXISTS acq_ad_spend_super_admin_all ON public.acquisition_ad_spend;
CREATE POLICY acq_ad_spend_super_admin_all
    ON public.acquisition_ad_spend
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
-- 3. INTERNAL SUPER ADMIN OWNER GUARD HELPER (ENUM::TEXT SAFE)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.assert_super_admin_intelligence_access()
RETURNS VOID
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_email TEXT := LOWER(COALESCE(auth.jwt() ->> 'email', ''));
    v_allowed BOOLEAN := FALSE;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Forbidden: Super Admin only' USING ERRCODE = '42501';
    END IF;

    IF v_email = 'mirmehrajahmad31@gmail.com' OR public.is_super_admin_user() THEN
        RETURN;
    END IF;

    SELECT EXISTS (
        SELECT 1
          FROM public.user_roles ur
         WHERE ur.user_id = v_uid
           AND COALESCE((to_jsonb(ur)->>'is_active')::BOOLEAN, TRUE) = TRUE
           AND LOWER(COALESCE(to_jsonb(ur)->>'status', 'approved')) = 'approved'
           AND (
               LOWER(COALESCE(ur.email, '')) = 'mirmehrajahmad31@gmail.com'
               OR LOWER(COALESCE(ur.enterprise_role::text, '')) = 'super_admin'
           )
    )
    INTO v_allowed;

    IF NOT COALESCE(v_allowed, FALSE) THEN
        RAISE EXCEPTION 'Forbidden: Super Admin only' USING ERRCODE = '42501';
    END IF;
END;
$$;

-- ----------------------------------------------------------------------------
-- 4. SERVER-SIDE AGGREGATION RPC: public.get_super_admin_lead_intelligence
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_super_admin_lead_intelligence(
    p_date_from TIMESTAMPTZ DEFAULT NULL,
    p_date_to TIMESTAMPTZ DEFAULT NULL,
    p_executive_id TEXT DEFAULT NULL,
    p_source TEXT DEFAULT NULL,
    p_state TEXT DEFAULT NULL,
    p_streak_threshold INT DEFAULT NULL,
    p_is_demo BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_streak_threshold INT := 7;
    v_stall_days INT := 7;
    v_speed_warn INT := 15;
    v_speed_crit INT := 60;
    v_lpi_expiry_hours INT := 48;
    v_cfg public.acquisition_intelligence_settings%ROWTYPE;
    v_spend_from DATE;
    v_spend_to DATE;
    v_res JSONB;
BEGIN
    PERFORM public.assert_super_admin_intelligence_access();

    SELECT * INTO v_cfg
      FROM public.acquisition_intelligence_settings
     WHERE id = 'default'
     LIMIT 1;

    IF FOUND THEN
        v_streak_threshold := COALESCE(p_streak_threshold, v_cfg.unresponsive_streak_threshold, 7);
        v_stall_days := COALESCE(v_cfg.negotiation_stall_days, 7);
        v_speed_warn := COALESCE(v_cfg.speed_to_lead_warn_mins, 15);
        v_speed_crit := COALESCE(v_cfg.speed_to_lead_crit_mins, 60);
        v_lpi_expiry_hours := COALESCE(v_cfg.lpi_expiry_warn_hours, 48);
    ELSE
        v_streak_threshold := GREATEST(1, COALESCE(p_streak_threshold, 7));
    END IF;

    v_spend_from := CASE WHEN p_date_from IS NOT NULL THEN DATE_TRUNC('month', p_date_from AT TIME ZONE 'Asia/Kolkata')::DATE ELSE NULL END;
    v_spend_to := CASE WHEN p_date_to IS NOT NULL THEN DATE_TRUNC('month', p_date_to AT TIME ZONE 'Asia/Kolkata')::DATE ELSE NULL END;

    WITH booked_districts AS (
        SELECT DISTINCT
               LOWER(TRIM(d.state)) AS state_key,
               public.normalize_district_key(d.district) AS dist_key
          FROM (
              SELECT c.state, c.district
                FROM public.customers c
               WHERE COALESCE(c.tier, 'Bronze') <> 'Dead'
                 AND c.monopoly_status = 'Monopoly'
              UNION ALL
              SELECT ct.state, ct.district
                FROM public.customer_territories ct
                JOIN public.customers c ON c.id = ct.customer_id
               WHERE COALESCE(c.tier, 'Bronze') <> 'Dead'
                 AND ct.monopoly_status = 'Monopoly'
          ) d
         WHERE TRIM(COALESCE(d.state, '')) <> ''
           AND TRIM(COALESCE(d.district, '')) <> ''
    ),
    scoped_leads AS (
        SELECT
            l.*,
            COALESCE(NULLIF(TRIM(l.assigned_to), ''), 'Unassigned') AS exec_name,
            COALESCE(NULLIF(TRIM(l.source), ''), 'Website') AS source_name,
            COALESCE(l.converted_customer_id, l.converted_client_id) AS eff_customer_id,
            EXISTS (
                SELECT 1
                  FROM booked_districts bd
                 WHERE bd.state_key = LOWER(TRIM(COALESCE(l.state, '')))
                   AND bd.dist_key = public.normalize_district_key(l.district)
            ) AS is_booked_district
        FROM public.leads l
       WHERE COALESCE(l.is_demo, FALSE) = COALESCE(p_is_demo, FALSE)
         AND (p_date_from IS NULL OR l.created_at >= p_date_from)
         AND (p_date_to IS NULL OR l.created_at <= p_date_to)
         AND (
             NULLIF(TRIM(COALESCE(p_executive_id, '')), '') IS NULL
             OR LOWER(COALESCE(NULLIF(TRIM(l.assigned_to), ''), 'Unassigned')) = LOWER(TRIM(p_executive_id))
         )
         AND (
             NULLIF(TRIM(COALESCE(p_source, '')), '') IS NULL
             OR LOWER(COALESCE(NULLIF(TRIM(l.source), ''), 'Website')) = LOWER(TRIM(p_source))
         )
         AND (
             NULLIF(TRIM(COALESCE(p_state, '')), '') IS NULL
             OR LOWER(TRIM(COALESCE(l.state, ''))) = LOWER(TRIM(p_state))
         )
    ),
    call_rollups AS (
        SELECT
            cc.lead_id,
            COUNT(*) AS total_calls_logged,
            COUNT(*) FILTER (WHERE cc.is_answered_reset) AS connected_calls_logged,
            MIN(cc.created_at) AS first_call_at,
            MAX(cc.created_at) AS last_call_at,
            MAX(cc.created_at) FILTER (WHERE cc.is_answered_reset) AS last_connected_at,
            COUNT(*) FILTER (
                WHERE cc.is_unanswered_attempt
                  AND (cc.first_reset_rn IS NULL OR cc.rn < cc.first_reset_rn)
            )::INT AS streak_unanswered
        FROM (
            SELECT
                c.*,
                MIN(c.rn) FILTER (WHERE c.is_answered_reset) OVER (PARTITION BY c.lead_id) AS first_reset_rn
            FROM (
                SELECT
                    la.lead_id,
                    la.created_at,
                    ROW_NUMBER() OVER (PARTITION BY la.lead_id ORDER BY la.created_at DESC, la.id DESC) AS rn,
                    (
                        LOWER(COALESCE(la.outcome, '')) ~ '(wrong\s*(no|number)|invalid\s*(no|number)|not\s*in\s*service|wrong number / invalid lead)'
                    ) AS is_invalid_num,
                    (
                        LOWER(COALESCE(la.outcome, '')) !~ '(wrong\s*(no|number)|invalid\s*(no|number)|not\s*in\s*service|wrong number / invalid lead|not interested|lost|not in pharma|spam)'
                        AND (
                            COALESCE(la.is_connected, FALSE) = TRUE
                            OR LOWER(COALESCE(la.outcome, '')) ~ '(connected|interested|price list|proforma|sample|dl verified|dl under process|ready to close|callback requested|quoted|negotiat|order|onboard)'
                        )
                    ) AS is_answered_reset,
                    (
                        LOWER(COALESCE(la.outcome, '')) ~ '(no answer|busy|ringing|switched off|not answering|not reachable|unresponsive)'
                        AND LOWER(COALESCE(la.outcome, '')) !~ '(wrong\s*(no|number)|invalid\s*(no|number)|not\s*in\s*service|wrong number / invalid lead|not interested|lost|not in pharma|spam)'
                        AND COALESCE(la.is_connected, FALSE) = FALSE
                    ) AS is_unanswered_attempt
                FROM public.lead_activities la
                INNER JOIN scoped_leads sl ON sl.id = la.lead_id
                WHERE la.activity_type = 'Call'
            ) c
        ) cc
        GROUP BY cc.lead_id
    ),
    lpi_rollups AS (
        SELECT
            lp.lead_id,
            COUNT(*) AS lpi_count,
            (ARRAY_AGG(lp.grand_total ORDER BY lp.created_at DESC))[1]::NUMERIC(14, 2) AS latest_lpi_total,
            (ARRAY_AGG(lp.proforma_number ORDER BY lp.created_at DESC))[1] AS latest_lpi_number,
            (ARRAY_AGG(lp.created_at ORDER BY lp.created_at DESC))[1] AS latest_lpi_at,
            (ARRAY_AGG(COALESCE(lp.validity_days, 7) ORDER BY lp.created_at DESC))[1] AS latest_validity_days,
            BOOL_OR(lp.status = 'Converted') AS any_lpi_converted
        FROM public.lead_proformas lp
        INNER JOIN scoped_leads sl ON sl.id = lp.lead_id
       WHERE lp.deleted_at IS NULL
         AND COALESCE(lp.status, 'Draft') <> 'Cancelled'
         AND (
             COALESCE(lp.workspace, '') = 'acquisition'
             OR UPPER(COALESCE(lp.proforma_number, '')) LIKE 'LPI-%'
         )
       GROUP BY lp.lead_id
    ),
    first_bills AS (
        SELECT
            sl.id AS lead_id,
            COALESCE(inv_best.first_bill_amount, sale_best.first_bill_amount) AS first_bill_amount,
            COALESCE(inv_best.first_bill_date, sale_best.first_bill_date) AS first_bill_date,
            COALESCE(inv_best.first_bill_source, sale_best.first_bill_source) AS first_bill_source,
            COALESCE(inv_best.order_count_90d, sale_best.order_count_90d, 0) AS order_count_90d
        FROM scoped_leads sl
        LEFT JOIN LATERAL (
            SELECT
                inv.total_amount::NUMERIC(14, 2) AS first_bill_amount,
                inv.date AS first_bill_date,
                COALESCE(inv.data_source, CASE WHEN COALESCE(inv.is_provisional, inv.is_provisional_crm_sale, FALSE) THEN 'proforma_conversion' ELSE 'marg_erp' END) AS first_bill_source,
                (
                    SELECT COUNT(DISTINCT inv2.id)::INT
                      FROM public.invoices inv2
                     WHERE inv2.customer_id = sl.eff_customer_id
                       AND COALESCE(inv2.is_superseded, FALSE) = FALSE
                       AND COALESCE(inv2.is_demo, FALSE) = COALESCE(p_is_demo, FALSE)
                       AND inv2.date <= (inv.date + INTERVAL '90 days')::DATE
                ) AS order_count_90d
            FROM public.invoices inv
           WHERE inv.customer_id = sl.eff_customer_id
             AND COALESCE(inv.is_superseded, FALSE) = FALSE
             AND COALESCE(inv.is_demo, FALSE) = COALESCE(p_is_demo, FALSE)
           ORDER BY
               CASE WHEN COALESCE(inv.data_source, 'marg_erp') = 'marg_erp' AND COALESCE(inv.is_provisional, FALSE) = FALSE THEN 0 ELSE 1 END ASC,
               inv.date ASC,
               inv.created_at ASC
           LIMIT 1
        ) inv_best ON sl.eff_customer_id IS NOT NULL
        LEFT JOIN LATERAL (
            SELECT
                s2.amount::NUMERIC(14, 2) AS first_bill_amount,
                s2.date AS first_bill_date,
                COALESCE(s2.data_source, CASE WHEN COALESCE(s2.is_provisional, s2.is_provisional_crm_sale, FALSE) THEN 'proforma_conversion' ELSE 'marg_erp' END) AS first_bill_source,
                1 AS order_count_90d
            FROM public.sales s2
           WHERE s2.customer_id = sl.eff_customer_id
             AND COALESCE(s2.is_superseded, FALSE) = FALSE
           ORDER BY
               CASE WHEN COALESCE(s2.data_source, 'marg_erp') = 'marg_erp' AND COALESCE(s2.is_provisional, FALSE) = FALSE THEN 0 ELSE 1 END ASC,
               s2.date ASC,
               s2.created_at ASC
           LIMIT 1
        ) sale_best ON sl.eff_customer_id IS NOT NULL AND inv_best.first_bill_amount IS NULL
    ),
    enriched_leads AS (
        SELECT
            sl.id,
            sl.lead_code,
            sl.firm_name,
            sl.contact_person,
            sl.phone_normalized,
            sl.state,
            sl.district,
            sl.city_town,
            sl.source_name,
            sl.campaign_name,
            sl.meta_campaign_name,
            sl.meta_ad_name,
            sl.exec_name,
            sl.license_readiness,
            sl.stage,
            sl.lost_reason,
            sl.expected_first_order_value,
            sl.first_contacted_at,
            sl.created_at,
            sl.updated_at,
            sl.eff_customer_id,
            sl.is_booked_district,
            sl.duplicate_of_lead_id,
            COALESCE(cr.total_calls_logged, 0)::INT AS total_calls_logged,
            COALESCE(cr.connected_calls_logged, 0)::INT AS connected_calls_logged,
            CASE
                WHEN cr.first_call_at IS NOT NULL AND cr.first_call_at >= sl.created_at
                THEN ROUND((EXTRACT(EPOCH FROM (cr.first_call_at - sl.created_at)) / 60.0)::NUMERIC, 1)
                ELSE NULL
            END AS speed_to_lead_mins,
            cr.last_connected_at,
            COALESCE(cr.streak_unanswered, 0)::INT AS consecutive_unanswered_streak,
            COALESCE(lr.lpi_count, 0)::INT AS lpi_count,
            COALESCE(lr.latest_lpi_total, 0)::NUMERIC(14, 2) AS lpi_total,
            lr.latest_lpi_number,
            lr.latest_lpi_at,
            (
                COALESCE(lr.lpi_count, 0) > 0
                AND sl.stage NOT IN ('Converted', 'Lost')
                AND (lr.latest_lpi_at + MAKE_INTERVAL(days => GREATEST(1, COALESCE(lr.latest_validity_days, 7))))
                    BETWEEN NOW() AND (NOW() + MAKE_INTERVAL(hours => v_lpi_expiry_hours))
            ) AS is_lpi_expiring,
            COALESCE(fb.first_bill_amount, 0)::NUMERIC(14, 2) AS first_bill_amount,
            fb.first_bill_date,
            COALESCE(fb.first_bill_source, CASE WHEN sl.eff_customer_id IS NOT NULL THEN 'none' ELSE NULL END) AS first_bill_source,
            (COALESCE(fb.order_count_90d, 0) >= 2) AS has_repeat_order_90d,
            (
                sl.duplicate_of_lead_id IS NOT NULL
                OR sl.dead_reason_code IN ('invalid_wrong_number', 'non_pharma_spam', 'duplicate_inquiry')
                OR (sl.stage = 'Lost' AND LOWER(COALESCE(sl.lost_reason, '')) IN ('wrong number / invalid lead', 'duplicate inquiry', 'non-pharma / spam'))
            ) AS is_junk_or_dup,
            (
                sl.license_readiness = 'Verified 20B/21B + GST'
                OR COALESCE(NULLIF(TRIM(sl.dl_20b_number), ''), NULL) IS NOT NULL
                OR COALESCE(NULLIF(TRIM(sl.dl_21b_number), ''), NULL) IS NOT NULL
            ) AS is_dl_qualified,
            (sl.stage IN ('Pitching & Negotiation', 'Monopoly Reserved')) AS is_negotiating,
            (COALESCE(lr.lpi_count, 0) > 0) AS is_lpi_shared,
            (
                sl.stage NOT IN ('Converted', 'Lost')
                AND COALESCE(cr.streak_unanswered, 0) >= v_streak_threshold
            ) AS is_unresponsive_streak,
            (sl.stage = 'Lost') AS is_dead,
            (sl.stage = 'Converted' OR sl.eff_customer_id IS NOT NULL) AS is_onboarded,
            GREATEST(0, ROUND((EXTRACT(EPOCH FROM (NOW() - COALESCE(sl.updated_at, sl.created_at))) / 86400.0)::NUMERIC, 1)) AS days_in_stage,
            (
                sl.stage IN ('Pitching & Negotiation', 'Monopoly Reserved')
                AND (EXTRACT(EPOCH FROM (NOW() - COALESCE(cr.last_call_at, sl.updated_at, sl.first_contacted_at, sl.created_at))) / 86400.0) >= v_stall_days
            ) AS is_stalled,
            COALESCE(
                sl.dead_reason_category,
                CASE
                    WHEN sl.stage <> 'Lost' THEN NULL
                    WHEN LOWER(COALESCE(sl.lost_reason, '')) IN ('wrong number / invalid lead') THEN 'contact_junk'
                    WHEN LOWER(COALESCE(sl.lost_reason, '')) IN ('no drug license', 'district locked') THEN 'eligibility'
                    WHEN LOWER(COALESCE(sl.lost_reason, '')) IN ('price / margin mismatch', 'competitor chosen') THEN 'commercial_loss'
                    WHEN LOWER(COALESCE(sl.lost_reason, '')) IN ('unresponsive', 'unresponsive (3+ attempts)', 'unresponsive (7+ attempts)') THEN 'contact_junk'
                    ELSE 'legacy_uncategorized'
                END
            ) AS eff_dead_category,
            COALESCE(
                sl.dead_reason_code,
                CASE
                    WHEN sl.stage <> 'Lost' THEN NULL
                    WHEN LOWER(COALESCE(sl.lost_reason, '')) IN ('wrong number / invalid lead') THEN 'invalid_wrong_number'
                    WHEN LOWER(COALESCE(sl.lost_reason, '')) IN ('no drug license') THEN 'no_drug_license'
                    WHEN LOWER(COALESCE(sl.lost_reason, '')) IN ('district locked') THEN 'district_already_booked'
                    WHEN LOWER(COALESCE(sl.lost_reason, '')) IN ('price / margin mismatch') THEN 'price_rate_high'
                    WHEN LOWER(COALESCE(sl.lost_reason, '')) IN ('competitor chosen') THEN 'joined_competitor'
                    WHEN LOWER(COALESCE(sl.lost_reason, '')) IN ('unresponsive', 'unresponsive (3+ attempts)', 'unresponsive (7+ attempts)') THEN 'unresponsive_7x'
                    ELSE 'legacy_uncategorized'
                END
            ) AS eff_dead_code
        FROM scoped_leads sl
        LEFT JOIN call_rollups cr ON cr.lead_id = sl.id
        LEFT JOIN lpi_rollups lr ON lr.lead_id = sl.id
        LEFT JOIN first_bills fb ON fb.lead_id = sl.id
    ),
    source_spend_rollup AS (
        SELECT
            src,
            ROUND(SUM(spend_val)::NUMERIC, 2) AS spend_amount
        FROM (
            SELECT
                LOWER(TRIM(s.source)) AS src,
                COALESCE(s.spend_amount, 0) AS spend_val
            FROM public.acquisition_ad_spend s
           WHERE (v_spend_from IS NULL OR s.month_start >= v_spend_from)
             AND (v_spend_to IS NULL OR s.month_start <= v_spend_to)
            UNION ALL
            -- Include legacy acquisition_channel_spend ONLY for months not already in acquisition_ad_spend
            SELECT
                LOWER(TRIM(cs.source)) AS src,
                COALESCE(cs.spend_amount, 0) AS spend_val
            FROM public.acquisition_channel_spend cs
           WHERE COALESCE(cs.is_demo, FALSE) = COALESCE(p_is_demo, FALSE)
             AND (v_spend_from IS NULL OR TO_DATE(cs.month_key || '-01', 'YYYY-MM-DD') >= v_spend_from)
             AND (v_spend_to IS NULL OR TO_DATE(cs.month_key || '-01', 'YYYY-MM-DD') <= v_spend_to)
             AND NOT EXISTS (
                 SELECT 1
                   FROM public.acquisition_ad_spend s2
                  WHERE LOWER(TRIM(s2.source)) = LOWER(TRIM(cs.source))
                    AND TO_CHAR(s2.month_start, 'YYYY-MM') = cs.month_key
             )
        ) u
        GROUP BY src
    ),
    exec_stats AS (
        SELECT
            el.exec_name AS executive,
            COUNT(*)::INT AS assigned,
            COUNT(*) FILTER (WHERE el.connected_calls_logged > 0)::INT AS leads_connected,
            ROUND(
                CASE WHEN COUNT(*) > 0 THEN (COUNT(*) FILTER (WHERE el.connected_calls_logged > 0) * 100.0 / COUNT(*)) ELSE 0 END,
                1
            ) AS connected_pct,
            ROUND(PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY el.speed_to_lead_mins) FILTER (WHERE el.speed_to_lead_mins IS NOT NULL)::NUMERIC, 1) AS median_speed_to_lead_mins,
            COUNT(*) FILTER (WHERE el.is_negotiating)::INT AS negotiating,
            COUNT(*) FILTER (WHERE el.is_lpi_shared)::INT AS lpi_shared_count,
            COALESCE(SUM(el.lpi_total) FILTER (WHERE el.is_lpi_shared), 0)::NUMERIC(14, 2) AS lpi_quoted_value,
            COUNT(*) FILTER (WHERE el.is_unresponsive_streak)::INT AS unresponsive_7x,
            COUNT(*) FILTER (WHERE el.is_dead)::INT AS dead_count,
            ROUND(
                CASE WHEN COUNT(*) > 0 THEN (COUNT(*) FILTER (WHERE el.is_dead) * 100.0 / COUNT(*)) ELSE 0 END,
                1
            ) AS dead_pct,
            COUNT(*) FILTER (WHERE el.is_onboarded)::INT AS onboarded_count,
            COALESCE(SUM(el.first_bill_amount) FILTER (WHERE el.is_onboarded), 0)::NUMERIC(14, 2) AS first_bill_value,
            ROUND(
                CASE WHEN COUNT(*) > 0 THEN (COUNT(*) FILTER (WHERE el.is_onboarded) * 100.0 / COUNT(*)) ELSE 0 END,
                2
            ) AS raw_conv_pct,
            ROUND(
                CASE
                    WHEN COUNT(*) FILTER (WHERE NOT el.is_junk_or_dup AND NOT el.is_booked_district) > 0
                    THEN (COUNT(*) FILTER (WHERE el.is_onboarded) * 100.0 / COUNT(*) FILTER (WHERE NOT el.is_junk_or_dup AND NOT el.is_booked_district))
                    ELSE 0
                END,
                2
            ) AS qual_conv_pct,
            ROUND(
                CASE
                    WHEN COUNT(*) FILTER (WHERE el.is_onboarded AND el.first_bill_date IS NOT NULL) > 0
                    THEN (COUNT(*) FILTER (WHERE el.has_repeat_order_90d) * 100.0 / COUNT(*) FILTER (WHERE el.is_onboarded AND el.first_bill_date IS NOT NULL))
                    ELSE 0
                END,
                1
            ) AS repeat_90d_pct,
            COUNT(*) FILTER (WHERE el.is_stalled)::INT AS stall_alerts
        FROM enriched_leads el
        GROUP BY el.exec_name
    ),
    source_stats_raw AS (
        SELECT
            el.source_name AS source,
            COUNT(*)::INT AS raw_leads,
            COUNT(*) FILTER (WHERE el.is_junk_or_dup)::INT AS junk_invalid_count,
            ROUND(
                CASE WHEN COUNT(*) > 0 THEN (COUNT(*) FILTER (WHERE el.is_junk_or_dup) * 100.0 / COUNT(*)) ELSE 0 END,
                1
            ) AS junk_pct,
            COUNT(*) FILTER (WHERE el.is_booked_district)::INT AS booked_district_count,
            COUNT(*) FILTER (WHERE NOT el.is_junk_or_dup AND NOT el.is_booked_district)::INT AS qualified_pool_count,
            ROUND(
                CASE WHEN COUNT(*) > 0 THEN (COUNT(*) FILTER (WHERE el.is_dl_qualified) * 100.0 / COUNT(*)) ELSE 0 END,
                1
            ) AS dl_qualified_pct,
            COUNT(*) FILTER (WHERE el.is_negotiating)::INT AS negotiating,
            COUNT(*) FILTER (WHERE el.is_lpi_shared)::INT AS lpi_shared,
            COALESCE(SUM(el.lpi_total) FILTER (WHERE el.is_lpi_shared), 0)::NUMERIC(14, 2) AS lpi_quoted_value,
            COUNT(*) FILTER (WHERE el.is_unresponsive_streak)::INT AS unresponsive_7x,
            COUNT(*) FILTER (WHERE el.is_dead)::INT AS dead_count,
            ROUND(
                CASE WHEN COUNT(*) > 0 THEN (COUNT(*) FILTER (WHERE el.is_dead) * 100.0 / COUNT(*)) ELSE 0 END,
                1
            ) AS dead_pct,
            COUNT(*) FILTER (WHERE el.is_onboarded)::INT AS onboarded_count,
            ROUND(
                CASE WHEN COUNT(*) > 0 THEN (COUNT(*) FILTER (WHERE el.is_onboarded) * 100.0 / COUNT(*)) ELSE 0 END,
                2
            ) AS raw_conv_pct,
            ROUND(
                CASE
                    WHEN COUNT(*) FILTER (WHERE NOT el.is_junk_or_dup AND NOT el.is_booked_district) > 0
                    THEN (COUNT(*) FILTER (WHERE el.is_onboarded) * 100.0 / COUNT(*) FILTER (WHERE NOT el.is_junk_or_dup AND NOT el.is_booked_district))
                    ELSE 0
                END,
                2
            ) AS qual_conv_pct,
            COALESCE(SUM(el.first_bill_amount) FILTER (WHERE el.is_onboarded), 0)::NUMERIC(14, 2) AS first_bill_value,
            ROUND(
                CASE WHEN COUNT(*) FILTER (WHERE el.is_onboarded AND el.first_bill_amount > 0) > 0
                     THEN (SUM(el.first_bill_amount) FILTER (WHERE el.is_onboarded AND el.first_bill_amount > 0) / COUNT(*) FILTER (WHERE el.is_onboarded AND el.first_bill_amount > 0))
                     ELSE 0
                END,
                2
            ) AS avg_first_bill,
            ROUND(
                CASE WHEN COUNT(*) > 0
                     THEN (COALESCE(SUM(el.first_bill_amount) FILTER (WHERE el.is_onboarded), 0) * 100.0 / COUNT(*))
                     ELSE 0
                END,
                2
            ) AS rev_per_100_leads,
            ROUND(PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY el.speed_to_lead_mins) FILTER (WHERE el.speed_to_lead_mins IS NOT NULL)::NUMERIC, 1) AS median_speed_to_lead_mins,
            COALESCE((SELECT ssr.spend_amount FROM source_spend_rollup ssr WHERE ssr.src = LOWER(TRIM(el.source_name)) LIMIT 1), 0)::NUMERIC(14, 2) AS ad_spend
        FROM enriched_leads el
        GROUP BY el.source_name
    ),
    source_stats AS (
        SELECT
            sr.*,
            ROUND(CASE WHEN sr.raw_leads > 0 THEN (sr.ad_spend / sr.raw_leads) ELSE 0 END, 2) AS cost_per_lead,
            ROUND(CASE WHEN sr.qualified_pool_count > 0 THEN (sr.ad_spend / sr.qualified_pool_count) ELSE 0 END, 2) AS cost_per_qualified,
            ROUND(CASE WHEN sr.onboarded_count > 0 THEN (sr.ad_spend / sr.onboarded_count) ELSE 0 END, 2) AS cost_per_partner,
            ROUND(CASE WHEN sr.ad_spend > 0 THEN (sr.first_bill_value / sr.ad_spend) ELSE 0 END, 2) AS first_bill_roas
        FROM source_stats_raw sr
    ),
    dead_grouped AS (
        SELECT
            el.eff_dead_category AS category,
            el.eff_dead_code AS reason_code,
            COUNT(*)::INT AS count,
            COALESCE(SUM(el.lpi_total), 0)::NUMERIC(14, 2) AS lost_lpi_value
        FROM enriched_leads el
       WHERE el.is_dead
       GROUP BY el.eff_dead_category, el.eff_dead_code
    ),
    dead_totals AS (
        SELECT
            COALESCE(SUM(count), 0)::INT AS total_dead,
            COALESCE(SUM(count) FILTER (WHERE category = 'commercial_loss'), 0)::INT AS total_commercial,
            COALESCE(SUM(count) FILTER (WHERE reason_code = 'price_rate_high'), 0)::INT AS price_count
        FROM dead_grouped
    ),
    exec_dead_median AS (
        SELECT COALESCE(PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY dead_pct) FILTER (WHERE assigned >= 3), 0)::NUMERIC AS med_dead_pct
        FROM exec_stats
    ),
    overall_summary AS (
        SELECT
            COUNT(*)::INT AS raw_leads,
            COUNT(*) FILTER (WHERE duplicate_of_lead_id IS NULL)::INT AS unique_leads,
            COUNT(*) FILTER (WHERE is_junk_or_dup)::INT AS duplicate_junk_count,
            COUNT(*) FILTER (WHERE is_dl_qualified)::INT AS dl_qualified_count,
            ROUND(CASE WHEN COUNT(*) > 0 THEN (COUNT(*) FILTER (WHERE is_dl_qualified) * 100.0 / COUNT(*)) ELSE 0 END, 1) AS dl_qualified_pct,
            COUNT(*) FILTER (WHERE is_booked_district)::INT AS booked_district_count,
            COUNT(*) FILTER (WHERE NOT is_junk_or_dup AND NOT is_booked_district)::INT AS qualified_base_count,
            COUNT(*) FILTER (WHERE exec_name = 'Unassigned' AND stage NOT IN ('Converted', 'Lost'))::INT AS unassigned_count,
            COUNT(*) FILTER (WHERE is_negotiating)::INT AS negotiating_count,
            COALESCE(SUM(CASE WHEN lpi_total > 0 THEN lpi_total ELSE expected_first_order_value END) FILTER (WHERE is_negotiating), 0)::NUMERIC(14, 2) AS negotiating_value,
            ROUND(COALESCE(AVG(days_in_stage) FILTER (WHERE is_negotiating), 0)::NUMERIC, 1) AS negotiating_avg_days,
            COUNT(*) FILTER (WHERE is_stalled)::INT AS negotiating_stalled_count,
            COUNT(*) FILTER (WHERE is_lpi_shared)::INT AS lpi_shared_count,
            COALESCE(SUM(lpi_total) FILTER (WHERE is_lpi_shared), 0)::NUMERIC(14, 2) AS lpi_quoted_value,
            COUNT(*) FILTER (WHERE is_lpi_expiring)::INT AS lpi_expiring_count,
            ROUND(
                CASE
                    WHEN COUNT(*) FILTER (WHERE is_lpi_shared) > 0
                    THEN (COUNT(*) FILTER (WHERE is_lpi_shared AND is_onboarded) * 100.0 / COUNT(*) FILTER (WHERE is_lpi_shared))
                    ELSE 0
                END,
                1
            ) AS lpi_to_order_pct,
            COUNT(*) FILTER (WHERE is_unresponsive_streak)::INT AS unresponsive_count,
            COUNT(*) FILTER (WHERE is_dead)::INT AS dead_count,
            ROUND(
                CASE
                    WHEN COUNT(*) FILTER (WHERE is_dead OR is_onboarded) > 0
                    THEN (COUNT(*) FILTER (WHERE is_dead) * 100.0 / COUNT(*) FILTER (WHERE is_dead OR is_onboarded))
                    ELSE 0
                END,
                1
            ) AS dead_pct_of_closed,
            COALESCE(SUM(lpi_total) FILTER (WHERE is_dead), 0)::NUMERIC(14, 2) AS dead_lost_lpi_value,
            COUNT(*) FILTER (WHERE is_onboarded)::INT AS onboarded_count,
            COALESCE(SUM(first_bill_amount) FILTER (WHERE is_onboarded), 0)::NUMERIC(14, 2) AS total_first_bill_value,
            ROUND(
                CASE
                    WHEN COUNT(*) FILTER (WHERE is_onboarded AND first_bill_amount > 0) > 0
                    THEN (SUM(first_bill_amount) FILTER (WHERE is_onboarded AND first_bill_amount > 0) / COUNT(*) FILTER (WHERE is_onboarded AND first_bill_amount > 0))
                    ELSE 0
                END,
                2
            ) AS avg_first_bill,
            ROUND(CASE WHEN COUNT(*) > 0 THEN (COUNT(*) FILTER (WHERE is_onboarded) * 100.0 / COUNT(*)) ELSE 0 END, 2) AS raw_conversion_pct,
            ROUND(
                CASE
                    WHEN COUNT(*) FILTER (WHERE NOT is_junk_or_dup AND NOT is_booked_district) > 0
                    THEN (COUNT(*) FILTER (WHERE is_onboarded) * 100.0 / COUNT(*) FILTER (WHERE NOT is_junk_or_dup AND NOT is_booked_district))
                    ELSE 0
                END,
                2
            ) AS qualified_conversion_pct,
            ROUND(PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY speed_to_lead_mins) FILTER (WHERE speed_to_lead_mins IS NOT NULL)::NUMERIC, 1) AS median_speed_to_lead_mins,
            ROUND(COALESCE(SUM(
                CASE stage
                    WHEN 'Qualified' THEN (CASE WHEN lpi_total > 0 THEN lpi_total ELSE expected_first_order_value END) * 0.15
                    WHEN 'Price List / Sample Kit Sent' THEN (CASE WHEN lpi_total > 0 THEN lpi_total ELSE expected_first_order_value END) * 0.30
                    WHEN 'Pitching & Negotiation' THEN (CASE WHEN lpi_total > 0 THEN lpi_total ELSE expected_first_order_value END) * 0.55
                    WHEN 'Monopoly Reserved' THEN (CASE WHEN lpi_total > 0 THEN lpi_total ELSE expected_first_order_value END) * 0.80
                    ELSE 0
                END
            ) FILTER (WHERE stage NOT IN ('Converted', 'Lost')), 0)::NUMERIC, 2) AS weighted_pipeline_forecast,
            COALESCE((SELECT SUM(ad_spend) FROM source_stats), 0)::NUMERIC(14, 2) AS total_ad_spend
        FROM enriched_leads
    )
    SELECT jsonb_build_object(
        'settings', jsonb_build_object(
            'unresponsive_streak_threshold', v_streak_threshold,
            'negotiation_stall_days', v_stall_days,
            'speed_to_lead_warn_mins', v_speed_warn,
            'speed_to_lead_crit_mins', v_speed_crit,
            'lpi_expiry_warn_hours', v_lpi_expiry_hours
        ),
        'summary', (
            SELECT jsonb_build_object(
                'raw_leads', os.raw_leads,
                'unique_leads', os.unique_leads,
                'duplicate_junk_count', os.duplicate_junk_count,
                'dl_qualified_count', os.dl_qualified_count,
                'dl_qualified_pct', os.dl_qualified_pct,
                'booked_district_count', os.booked_district_count,
                'qualified_base_count', os.qualified_base_count,
                'unassigned_count', os.unassigned_count,
                'negotiating_count', os.negotiating_count,
                'negotiating_value', os.negotiating_value,
                'negotiating_avg_days', os.negotiating_avg_days,
                'negotiating_stalled_count', os.negotiating_stalled_count,
                'lpi_shared_count', os.lpi_shared_count,
                'lpi_quoted_value', os.lpi_quoted_value,
                'lpi_expiring_count', os.lpi_expiring_count,
                'lpi_to_order_pct', os.lpi_to_order_pct,
                'unresponsive_count', os.unresponsive_count,
                'dead_count', os.dead_count,
                'dead_pct_of_closed', os.dead_pct_of_closed,
                'dead_lost_lpi_value', os.dead_lost_lpi_value,
                'onboarded_count', os.onboarded_count,
                'total_first_bill_value', os.total_first_bill_value,
                'avg_first_bill', os.avg_first_bill,
                'raw_conversion_pct', os.raw_conversion_pct,
                'qualified_conversion_pct', os.qualified_conversion_pct,
                'median_speed_to_lead_mins', os.median_speed_to_lead_mins,
                'weighted_pipeline_forecast', os.weighted_pipeline_forecast,
                'total_ad_spend', os.total_ad_spend,
                'overall_roas', CASE WHEN os.total_ad_spend > 0 THEN ROUND((os.total_first_bill_value / os.total_ad_spend)::NUMERIC, 2) ELSE 0 END,
                'cost_per_partner', CASE WHEN os.onboarded_count > 0 THEN ROUND((os.total_ad_spend / os.onboarded_count)::NUMERIC, 2) ELSE 0 END,
                'top_dead_reason_code', COALESCE((SELECT dg.reason_code FROM dead_grouped dg ORDER BY dg.count DESC LIMIT 1), NULL),
                'price_skew_flag', (
                    SELECT (dt.total_commercial > 0 AND (dt.price_count * 100.0 / dt.total_commercial) > 50.0)
                      FROM dead_totals dt
                )
            )
            FROM overall_summary os
        ),
        'by_executive', COALESCE((
            SELECT jsonb_agg(
                jsonb_build_object(
                    'executive', es.executive,
                    'assigned', es.assigned,
                    'connected_pct', es.connected_pct,
                    'median_speed_to_lead_mins', es.median_speed_to_lead_mins,
                    'negotiating', es.negotiating,
                    'lpi_shared_count', es.lpi_shared_count,
                    'lpi_quoted_value', es.lpi_quoted_value,
                    'unresponsive_7x', es.unresponsive_7x,
                    'dead_count', es.dead_count,
                    'dead_pct', es.dead_pct,
                    'is_dead_outlier', (es.assigned >= 3 AND (SELECT med_dead_pct FROM exec_dead_median) > 0 AND es.dead_pct > ((SELECT med_dead_pct FROM exec_dead_median) * 1.75)),
                    'onboarded_count', es.onboarded_count,
                    'first_bill_value', es.first_bill_value,
                    'raw_conv_pct', es.raw_conv_pct,
                    'qual_conv_pct', es.qual_conv_pct,
                    'repeat_90d_pct', es.repeat_90d_pct,
                    'stall_alerts', es.stall_alerts
                )
                ORDER BY es.first_bill_value DESC, es.onboarded_count DESC, es.assigned DESC
            )
            FROM exec_stats es
        ), '[]'::jsonb),
        'by_source', COALESCE((
            SELECT jsonb_agg(
                jsonb_build_object(
                    'source', ss.source,
                    'raw_leads', ss.raw_leads,
                    'junk_invalid_count', ss.junk_invalid_count,
                    'junk_pct', ss.junk_pct,
                    'booked_district_count', ss.booked_district_count,
                    'qualified_pool_count', ss.qualified_pool_count,
                    'dl_qualified_pct', ss.dl_qualified_pct,
                    'negotiating', ss.negotiating,
                    'lpi_shared', ss.lpi_shared,
                    'lpi_quoted_value', ss.lpi_quoted_value,
                    'unresponsive_7x', ss.unresponsive_7x,
                    'dead_count', ss.dead_count,
                    'dead_pct', ss.dead_pct,
                    'onboarded_count', ss.onboarded_count,
                    'raw_conv_pct', ss.raw_conv_pct,
                    'qual_conv_pct', ss.qual_conv_pct,
                    'first_bill_value', ss.first_bill_value,
                    'avg_first_bill', ss.avg_first_bill,
                    'rev_per_100_leads', ss.rev_per_100_leads,
                    'median_speed_to_lead_mins', ss.median_speed_to_lead_mins,
                    'ad_spend', ss.ad_spend,
                    'cost_per_lead', ss.cost_per_lead,
                    'cost_per_qualified', ss.cost_per_qualified,
                    'cost_per_partner', ss.cost_per_partner,
                    'first_bill_roas', ss.first_bill_roas
                )
                ORDER BY ss.first_bill_value DESC, ss.raw_leads DESC
            )
            FROM source_stats ss
        ), '[]'::jsonb),
        'funnel_stages', COALESCE((
            SELECT jsonb_agg(
                jsonb_build_object(
                    'stage', st.stage_name,
                    'count', COALESCE(agg.cnt, 0),
                    'median_days', COALESCE(agg.med_days, 0),
                    'pipeline_value', COALESCE(agg.val, 0)
                )
                ORDER BY st.sort_order
            )
            FROM (
                VALUES
                    ('New', 1),
                    ('Qualified', 2),
                    ('Price List / Sample Kit Sent', 3),
                    ('Pitching & Negotiation', 4),
                    ('Monopoly Reserved', 5),
                    ('Converted', 6)
            ) AS st(stage_name, sort_order)
            LEFT JOIN (
                SELECT
                    el.stage,
                    COUNT(*)::INT AS cnt,
                    ROUND(PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY el.days_in_stage)::NUMERIC, 1) AS med_days,
                    COALESCE(SUM(CASE WHEN el.first_bill_amount > 0 THEN el.first_bill_amount WHEN el.lpi_total > 0 THEN el.lpi_total ELSE el.expected_first_order_value END), 0)::NUMERIC(14, 2) AS val
                FROM enriched_leads el
               GROUP BY el.stage
            ) agg ON agg.stage = st.stage_name
        ), '[]'::jsonb),
        'dead_autopsy', jsonb_build_object(
            'total_dead', (SELECT total_dead FROM dead_totals),
            'price_skew_flag', (SELECT (total_commercial > 0 AND (price_count * 100.0 / total_commercial) > 50.0) FROM dead_totals),
            'price_pct_of_commercial', (SELECT CASE WHEN total_commercial > 0 THEN ROUND((price_count * 100.0 / total_commercial)::NUMERIC, 1) ELSE 0 END FROM dead_totals),
            'reasons', COALESCE((
                SELECT jsonb_agg(
                    jsonb_build_object(
                        'category', dg.category,
                        'reason_code', dg.reason_code,
                        'count', dg.count,
                        'pct', CASE WHEN (SELECT total_dead FROM dead_totals) > 0 THEN ROUND((dg.count * 100.0 / (SELECT total_dead FROM dead_totals))::NUMERIC, 1) ELSE 0 END,
                        'lost_lpi_value', dg.lost_lpi_value
                    )
                    ORDER BY dg.count DESC
                )
                FROM dead_grouped dg
            ), '[]'::jsonb)
        ),
        'district_demand', jsonb_build_object(
            'booked_inquiries', (SELECT COUNT(*)::INT FROM enriched_leads WHERE is_booked_district),
            'vacant_inquiries', (SELECT COUNT(*)::INT FROM enriched_leads WHERE NOT is_booked_district AND NULLIF(TRIM(COALESCE(district, '')), '') IS NOT NULL),
            'vacant_hotspots', COALESCE((
                SELECT jsonb_agg(t)
                  FROM (
                      SELECT
                          el.state,
                          el.district,
                          COUNT(*)::INT AS inquiry_count,
                          COUNT(DISTINCT el.phone_normalized)::INT AS unique_firms,
                          (ARRAY_AGG(el.source_name ORDER BY el.created_at DESC))[1] AS top_source,
                          COALESCE(SUM(CASE WHEN el.lpi_total > 0 THEN el.lpi_total ELSE el.expected_first_order_value END), 0)::NUMERIC(14, 2) AS pipeline_value
                      FROM enriched_leads el
                     WHERE NOT el.is_booked_district
                       AND NULLIF(TRIM(COALESCE(el.district, '')), '') IS NOT NULL
                       AND NULLIF(TRIM(COALESCE(el.state, '')), '') IS NOT NULL
                     GROUP BY el.state, el.district
                    HAVING COUNT(*) >= 3
                     ORDER BY COUNT(*) DESC
                     LIMIT 25
                  ) t
            ), '[]'::jsonb)
        ),
        'critical_alerts', jsonb_build_object(
            'unresponsive_7x', COALESCE((
                SELECT jsonb_agg(t)
                  FROM (
                      SELECT id, lead_code, firm_name, state, district, exec_name AS executive, phone_normalized, consecutive_unanswered_streak, lpi_total, last_connected_at
                        FROM enriched_leads
                       WHERE is_unresponsive_streak
                       ORDER BY consecutive_unanswered_streak DESC, lpi_total DESC
                       LIMIT 15
                  ) t
            ), '[]'::jsonb),
            'stalled_negotiations', COALESCE((
                SELECT jsonb_agg(t)
                  FROM (
                      SELECT id, lead_code, firm_name, state, district, exec_name AS executive, phone_normalized, days_in_stage, lpi_total, expected_first_order_value
                        FROM enriched_leads
                       WHERE is_stalled
                       ORDER BY days_in_stage DESC, lpi_total DESC
                       LIMIT 15
                  ) t
            ), '[]'::jsonb),
            'expiring_lpis', COALESCE((
                SELECT jsonb_agg(t)
                  FROM (
                      SELECT id, lead_code, firm_name, state, district, exec_name AS executive, phone_normalized, latest_lpi_number, lpi_total, latest_lpi_at
                        FROM enriched_leads
                       WHERE is_lpi_expiring
                       ORDER BY latest_lpi_at ASC
                       LIMIT 15
                  ) t
            ), '[]'::jsonb)
        ),
        'filter_options', jsonb_build_object(
            'executives', COALESCE((SELECT jsonb_agg(DISTINCT exec_name ORDER BY exec_name) FROM enriched_leads), '[]'::jsonb),
            'sources', COALESCE((SELECT jsonb_agg(DISTINCT source_name ORDER BY source_name) FROM enriched_leads), '[]'::jsonb),
            'states', COALESCE((SELECT jsonb_agg(DISTINCT state ORDER BY state) FROM enriched_leads WHERE NULLIF(TRIM(COALESCE(state, '')), '') IS NOT NULL), '[]'::jsonb)
        )
    )
    INTO v_res;

    RETURN v_res;
END;
$$;

REVOKE ALL ON FUNCTION public.get_super_admin_lead_intelligence(TIMESTAMPTZ, TIMESTAMPTZ, TEXT, TEXT, TEXT, INT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_super_admin_lead_intelligence(TIMESTAMPTZ, TIMESTAMPTZ, TEXT, TEXT, TEXT, INT, BOOLEAN) TO authenticated;

-- ----------------------------------------------------------------------------
-- 5. SERVER-SIDE PAGINATED LEAD EXPLORER RPC (NO 1,000-ROW TRUNCATION)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_super_admin_lead_explorer(
    p_date_from TIMESTAMPTZ DEFAULT NULL,
    p_date_to TIMESTAMPTZ DEFAULT NULL,
    p_executive_id TEXT DEFAULT NULL,
    p_source TEXT DEFAULT NULL,
    p_state TEXT DEFAULT NULL,
    p_bucket TEXT DEFAULT 'all',
    p_search TEXT DEFAULT NULL,
    p_streak_threshold INT DEFAULT 7,
    p_limit INT DEFAULT 50,
    p_offset INT DEFAULT 0,
    p_is_demo BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_limit INT := LEAST(200, GREATEST(1, COALESCE(p_limit, 50)));
    v_offset INT := GREATEST(0, COALESCE(p_offset, 0));
    v_threshold INT := GREATEST(1, COALESCE(p_streak_threshold, 7));
    v_search TEXT := LOWER(TRIM(COALESCE(p_search, '')));
    v_res JSONB;
BEGIN
    PERFORM public.assert_super_admin_intelligence_access();

    WITH booked_districts AS (
        SELECT DISTINCT
               LOWER(TRIM(d.state)) AS state_key,
               public.normalize_district_key(d.district) AS dist_key
          FROM (
              SELECT c.state, c.district
                FROM public.customers c
               WHERE COALESCE(c.tier, 'Bronze') <> 'Dead'
                 AND c.monopoly_status = 'Monopoly'
              UNION ALL
              SELECT ct.state, ct.district
                FROM public.customer_territories ct
                JOIN public.customers c ON c.id = ct.customer_id
               WHERE COALESCE(c.tier, 'Bronze') <> 'Dead'
                 AND ct.monopoly_status = 'Monopoly'
          ) d
         WHERE TRIM(COALESCE(d.state, '')) <> ''
           AND TRIM(COALESCE(d.district, '')) <> ''
    ),
    scoped AS (
        SELECT
            l.*,
            COALESCE(NULLIF(TRIM(l.assigned_to), ''), 'Unassigned') AS exec_name,
            COALESCE(NULLIF(TRIM(l.source), ''), 'Website') AS source_name,
            COALESCE(l.converted_customer_id, l.converted_client_id) AS eff_customer_id,
            EXISTS (
                SELECT 1
                  FROM booked_districts bd
                 WHERE bd.state_key = LOWER(TRIM(COALESCE(l.state, '')))
                   AND bd.dist_key = public.normalize_district_key(l.district)
            ) AS is_booked_district
        FROM public.leads l
       WHERE COALESCE(l.is_demo, FALSE) = COALESCE(p_is_demo, FALSE)
         AND (p_date_from IS NULL OR l.created_at >= p_date_from)
         AND (p_date_to IS NULL OR l.created_at <= p_date_to)
         AND (
             NULLIF(TRIM(COALESCE(p_executive_id, '')), '') IS NULL
             OR LOWER(COALESCE(NULLIF(TRIM(l.assigned_to), ''), 'Unassigned')) = LOWER(TRIM(p_executive_id))
         )
         AND (
             NULLIF(TRIM(COALESCE(p_source, '')), '') IS NULL
             OR LOWER(COALESCE(NULLIF(TRIM(l.source), ''), 'Website')) = LOWER(TRIM(p_source))
         )
         AND (
             NULLIF(TRIM(COALESCE(p_state, '')), '') IS NULL
             OR LOWER(TRIM(COALESCE(l.state, ''))) = LOWER(TRIM(p_state))
         )
         AND (
             v_search = ''
             OR LOWER(COALESCE(l.firm_name, '')) LIKE '%' || v_search || '%'
             OR LOWER(COALESCE(l.contact_person, '')) LIKE '%' || v_search || '%'
             OR LOWER(COALESCE(l.lead_code, '')) LIKE '%' || v_search || '%'
             OR LOWER(COALESCE(l.phone_normalized, '')) LIKE '%' || v_search || '%'
             OR LOWER(COALESCE(l.district, '')) LIKE '%' || v_search || '%'
             OR LOWER(COALESCE(l.state, '')) LIKE '%' || v_search || '%'
         )
    ),
    calls_joined AS (
        SELECT
            cc.lead_id,
            MIN(cc.created_at) AS first_call_at,
            MAX(cc.created_at) AS last_call_at,
            MAX(cc.created_at) FILTER (WHERE cc.is_answered_reset) AS last_connected_at,
            COUNT(*) FILTER (
                WHERE cc.is_unanswered_attempt
                  AND (cc.first_reset_rn IS NULL OR cc.rn < cc.first_reset_rn)
            )::INT AS streak_unanswered
        FROM (
            SELECT
                c.*,
                MIN(c.rn) FILTER (WHERE c.is_answered_reset) OVER (PARTITION BY c.lead_id) AS first_reset_rn
            FROM (
                SELECT
                    la.lead_id,
                    la.created_at,
                    ROW_NUMBER() OVER (PARTITION BY la.lead_id ORDER BY la.created_at DESC, la.id DESC) AS rn,
                    (
                        LOWER(COALESCE(la.outcome, '')) !~ '(wrong\s*(no|number)|invalid\s*(no|number)|not\s*in\s*service|wrong number / invalid lead|not interested|lost|not in pharma|spam)'
                        AND (
                            COALESCE(la.is_connected, FALSE) = TRUE
                            OR LOWER(COALESCE(la.outcome, '')) ~ '(connected|interested|price list|proforma|sample|dl verified|dl under process|ready to close|callback requested|quoted|negotiat|order|onboard)'
                        )
                    ) AS is_answered_reset,
                    (
                        LOWER(COALESCE(la.outcome, '')) ~ '(no answer|busy|ringing|switched off|not answering|not reachable|unresponsive)'
                        AND LOWER(COALESCE(la.outcome, '')) !~ '(wrong\s*(no|number)|invalid\s*(no|number)|not\s*in\s*service|wrong number / invalid lead|not interested|lost)'
                        AND COALESCE(la.is_connected, FALSE) = FALSE
                    ) AS is_unanswered_attempt
                FROM public.lead_activities la
                INNER JOIN scoped s ON s.id = la.lead_id
                WHERE la.activity_type = 'Call'
            ) c
        ) cc
        GROUP BY cc.lead_id
    ),
    lpi_latest AS (
        SELECT DISTINCT ON (lp.lead_id)
            lp.lead_id,
            lp.proforma_number,
            lp.grand_total
        FROM public.lead_proformas lp
        INNER JOIN scoped s ON s.id = lp.lead_id
       WHERE lp.deleted_at IS NULL
         AND COALESCE(lp.status, 'Draft') <> 'Cancelled'
         AND (COALESCE(lp.workspace, '') = 'acquisition' OR UPPER(COALESCE(lp.proforma_number, '')) LIKE 'LPI-%')
       ORDER BY lp.lead_id, lp.created_at DESC
    ),
    first_inv AS (
        SELECT DISTINCT ON (inv.customer_id)
            inv.customer_id,
            inv.total_amount::NUMERIC(14, 2) AS first_bill_amount,
            COALESCE(inv.data_source, CASE WHEN COALESCE(inv.is_provisional, inv.is_provisional_crm_sale, FALSE) THEN 'proforma_conversion' ELSE 'marg_erp' END) AS first_bill_source
        FROM public.invoices inv
        INNER JOIN scoped s ON s.eff_customer_id = inv.customer_id
       WHERE COALESCE(inv.is_superseded, FALSE) = FALSE
         AND COALESCE(inv.is_demo, FALSE) = COALESCE(p_is_demo, FALSE)
       ORDER BY inv.customer_id,
                CASE WHEN COALESCE(inv.data_source, 'marg_erp') = 'marg_erp' AND COALESCE(inv.is_provisional, FALSE) = FALSE THEN 0 ELSE 1 END ASC,
                inv.date ASC,
                inv.created_at ASC
    ),
    enriched AS (
        SELECT
            s.id,
            s.lead_code,
            s.firm_name,
            s.contact_person,
            s.phone_normalized,
            s.state,
            s.district,
            s.city_town,
            s.source_name AS source,
            s.campaign_name,
            s.meta_campaign_name,
            s.meta_ad_name,
            s.exec_name AS executive,
            s.license_readiness,
            s.is_booked_district,
            s.stage,
            GREATEST(0, EXTRACT(DAY FROM (NOW() - s.created_at))::INT) AS days_old,
            GREATEST(0, ROUND((EXTRACT(EPOCH FROM (NOW() - COALESCE(s.updated_at, s.created_at))) / 86400.0)::NUMERIC, 1)) AS days_in_stage,
            COALESCE(cj.streak_unanswered, 0)::INT AS consecutive_unanswered_streak,
            cj.last_connected_at,
            s.last_call_disposition,
            CASE
                WHEN cj.first_call_at IS NOT NULL AND cj.first_call_at >= s.created_at
                THEN ROUND((EXTRACT(EPOCH FROM (cj.first_call_at - s.created_at)) / 60.0)::NUMERIC, 1)
                ELSE NULL
            END AS speed_to_lead_mins,
            ll.proforma_number AS lpi_number,
            COALESCE(ll.grand_total, 0)::NUMERIC(14, 2) AS lpi_total,
            COALESCE(fi.first_bill_amount, 0)::NUMERIC(14, 2) AS first_bill_amount,
            fi.first_bill_source,
            s.dead_reason_category,
            s.dead_reason_code,
            s.dead_note,
            s.lost_reason,
            s.demand_notes,
            s.duplicate_of_lead_id,
            s.expected_first_order_value,
            s.created_at,
            (
                s.duplicate_of_lead_id IS NOT NULL
                OR s.dead_reason_code IN ('invalid_wrong_number', 'non_pharma_spam', 'duplicate_inquiry')
                OR (s.stage = 'Lost' AND LOWER(COALESCE(s.lost_reason, '')) IN ('wrong number / invalid lead', 'duplicate inquiry', 'non-pharma / spam'))
            ) AS is_junk_or_dup
        FROM scoped s
        LEFT JOIN calls_joined cj ON cj.lead_id = s.id
        LEFT JOIN lpi_latest ll ON ll.lead_id = s.id
        LEFT JOIN first_inv fi ON fi.customer_id = s.eff_customer_id
    ),
    filtered_bucket AS (
        SELECT *
          FROM enriched e
         WHERE CASE COALESCE(p_bucket, 'all')
             WHEN 'negotiating' THEN e.stage IN ('Pitching & Negotiation', 'Monopoly Reserved')
             WHEN 'lpi_shared' THEN e.lpi_number IS NOT NULL
             WHEN 'unresponsive_7x' THEN (e.stage NOT IN ('Converted', 'Lost') AND e.consecutive_unanswered_streak >= v_threshold)
             WHEN 'dead' THEN e.stage = 'Lost'
             WHEN 'onboarded' THEN e.stage = 'Converted' OR e.first_bill_source IS NOT NULL
             WHEN 'unassigned' THEN (e.executive = 'Unassigned' AND e.stage NOT IN ('Converted', 'Lost'))
             WHEN 'junk_duplicates' THEN e.is_junk_or_dup
             ELSE TRUE
         END
    ),
    paged AS (
        SELECT *
          FROM filtered_bucket
         ORDER BY created_at DESC, lead_code DESC
         LIMIT v_limit
        OFFSET v_offset
    )
    SELECT jsonb_build_object(
        'total_count', (SELECT COUNT(*)::INT FROM filtered_bucket),
        'rows', COALESCE((SELECT jsonb_agg(row_to_json(paged)) FROM paged), '[]'::jsonb)
    )
    INTO v_res;

    RETURN v_res;
END;
$$;

REVOKE ALL ON FUNCTION public.get_super_admin_lead_explorer(TIMESTAMPTZ, TIMESTAMPTZ, TEXT, TEXT, TEXT, TEXT, TEXT, INT, INT, INT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_super_admin_lead_explorer(TIMESTAMPTZ, TIMESTAMPTZ, TEXT, TEXT, TEXT, TEXT, TEXT, INT, INT, INT, BOOLEAN) TO authenticated;

-- ----------------------------------------------------------------------------
-- 6. SUPER ADMIN CONFIG, AD SPEND & BULK ACTIONS RPCS
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.upsert_acquisition_intelligence_settings(
    p_unresponsive_streak_threshold INT,
    p_negotiation_stall_days INT,
    p_speed_to_lead_warn_mins INT,
    p_speed_to_lead_crit_mins INT,
    p_lpi_expiry_warn_hours INT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_row public.acquisition_intelligence_settings%ROWTYPE;
BEGIN
    PERFORM public.assert_super_admin_intelligence_access();

    INSERT INTO public.acquisition_intelligence_settings (
        id,
        unresponsive_streak_threshold,
        negotiation_stall_days,
        speed_to_lead_warn_mins,
        speed_to_lead_crit_mins,
        lpi_expiry_warn_hours,
        updated_by,
        updated_at
    ) VALUES (
        'default',
        GREATEST(2, LEAST(25, COALESCE(p_unresponsive_streak_threshold, 7))),
        GREATEST(1, LEAST(60, COALESCE(p_negotiation_stall_days, 7))),
        GREATEST(1, LEAST(240, COALESCE(p_speed_to_lead_warn_mins, 15))),
        GREATEST(5, LEAST(1440, COALESCE(p_speed_to_lead_crit_mins, 60))),
        GREATEST(4, LEAST(240, COALESCE(p_lpi_expiry_warn_hours, 48))),
        auth.uid(),
        NOW()
    )
    ON CONFLICT (id) DO UPDATE SET
        unresponsive_streak_threshold = EXCLUDED.unresponsive_streak_threshold,
        negotiation_stall_days = EXCLUDED.negotiation_stall_days,
        speed_to_lead_warn_mins = EXCLUDED.speed_to_lead_warn_mins,
        speed_to_lead_crit_mins = EXCLUDED.speed_to_lead_crit_mins,
        lpi_expiry_warn_hours = EXCLUDED.lpi_expiry_warn_hours,
        updated_by = auth.uid(),
        updated_at = NOW()
    RETURNING * INTO v_row;

    RETURN row_to_json(v_row)::JSONB;
END;
$$;

REVOKE ALL ON FUNCTION public.upsert_acquisition_intelligence_settings(INT, INT, INT, INT, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.upsert_acquisition_intelligence_settings(INT, INT, INT, INT, INT) TO authenticated;

CREATE OR REPLACE FUNCTION public.upsert_acquisition_ad_spend_batch(
    p_month_start DATE,
    p_entries JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_month DATE := DATE_TRUNC('month', COALESCE(p_month_start, CURRENT_DATE))::DATE;
    v_item JSONB;
    v_src TEXT;
    v_amt NUMERIC(12, 2);
    v_notes TEXT;
    v_count INT := 0;
BEGIN
    PERFORM public.assert_super_admin_intelligence_access();

    FOR v_item IN SELECT elem FROM jsonb_array_elements(COALESCE(p_entries, '[]'::jsonb)) AS elem
    LOOP
        v_src := NULLIF(TRIM(COALESCE(v_item->>'source', '')), '');
        IF v_src IS NOT NULL THEN
            v_amt := GREATEST(0, COALESCE((v_item->>'spend_amount')::NUMERIC, 0));
            v_notes := NULLIF(TRIM(COALESCE(v_item->>'notes', '')), '');

            INSERT INTO public.acquisition_ad_spend (month_start, source, spend_amount, notes, updated_by, updated_at)
            VALUES (v_month, v_src, v_amt, v_notes, auth.uid(), NOW())
            ON CONFLICT (month_start, source) DO UPDATE SET
                spend_amount = EXCLUDED.spend_amount,
                notes = EXCLUDED.notes,
                updated_by = auth.uid(),
                updated_at = NOW();

            v_count := v_count + 1;
        END IF;
    END LOOP;

    RETURN jsonb_build_object('success', TRUE, 'month_start', v_month, 'updated_count', v_count);
END;
$$;

REVOKE ALL ON FUNCTION public.upsert_acquisition_ad_spend_batch(DATE, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.upsert_acquisition_ad_spend_batch(DATE, JSONB) TO authenticated;

CREATE OR REPLACE FUNCTION public.bulk_update_leads_super_admin(
    p_lead_ids UUID[],
    p_action TEXT,
    p_assigned_to TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_updated INT := 0;
    v_assign TEXT := NULLIF(TRIM(COALESCE(p_assigned_to, '')), '');
BEGIN
    PERFORM public.assert_super_admin_intelligence_access();

    IF COALESCE(ARRAY_LENGTH(p_lead_ids, 1), 0) = 0 THEN
        RETURN jsonb_build_object('updated_count', 0);
    END IF;

    IF p_action = 'reassign' THEN
        IF v_assign IS NULL THEN
            RAISE EXCEPTION 'Target executive name is required for bulk reassign';
        END IF;
        WITH upd AS (
            UPDATE public.leads
               SET assigned_to = v_assign,
                   updated_at = NOW()
             WHERE id = ANY(p_lead_ids)
               AND stage NOT IN ('Converted')
            RETURNING id
        )
        SELECT COUNT(*)::INT INTO v_updated FROM upd;

    ELSIF p_action = 'move_to_retry_pool' THEN
        WITH upd AS (
            UPDATE public.leads
               SET stage = CASE WHEN stage = 'Lost' THEN 'Qualified' ELSE stage END,
                   lost_reason = NULL,
                   dead_reason_category = NULL,
                   dead_reason_code = NULL,
                   dead_note = NULL,
                   marked_dead_at = NULL,
                   next_followup_at = NOW() + INTERVAL '2 hours',
                   updated_at = NOW()
             WHERE id = ANY(p_lead_ids)
               AND stage <> 'Converted'
            RETURNING id
        )
        SELECT COUNT(*)::INT INTO v_updated FROM upd;
    ELSE
        RAISE EXCEPTION 'Unsupported bulk action: %', p_action;
    END IF;

    RETURN jsonb_build_object('success', TRUE, 'updated_count', v_updated, 'action', p_action);
END;
$$;

REVOKE ALL ON FUNCTION public.bulk_update_leads_super_admin(UUID[], TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bulk_update_leads_super_admin(UUID[], TEXT, TEXT) TO authenticated;

COMMIT;
