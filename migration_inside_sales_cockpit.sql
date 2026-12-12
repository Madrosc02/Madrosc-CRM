-- ============================================================================
-- INSIDE-SALES COCKPIT BACKEND MIGRATION (4 CAPABILITIES)
-- 1. Unified Risk & Health Calculation (compute_customer_health_and_risk + customer_health_summary view)
-- 2. Pre-Built WhatsApp & Email Message Templates + Automated Activity Trigger
-- 3. Relational Quote-to-Order Schema (quotes + quote_items)
-- 4. Payment Commitments Table (for AI Remark Parser Edge Function)
-- Safe to run multiple times (idempotent).
-- ============================================================================

BEGIN;

-- ============================================================================
-- 1. UNIFIED RISK & HEALTH CALCULATION VIEW & FUNCTION
-- ============================================================================

CREATE OR REPLACE FUNCTION public.compute_customer_health_and_risk(p_customer_id UUID)
RETURNS TABLE (
    customer_id UUID,
    firm_name TEXT,
    outstanding_balance NUMERIC,
    bucket_0_30 NUMERIC,
    bucket_31_60 NUMERIC,
    bucket_60_plus NUMERIC,
    overdue_amount NUMERIC,
    oldest_overdue_invoice_no TEXT,
    oldest_overdue_days INTEGER,
    avg_payment_delay_days INTEGER,
    order_count_90d INTEGER,
    days_since_last_order INTEGER,
    days_since_last_remark INTEGER,
    has_credit_hold BOOLEAN,
    dl_renewal_due BOOLEAN,
    payment_score INTEGER,
    order_score INTEGER,
    engagement_score INTEGER,
    health_score INTEGER,
    health_status TEXT,
    next_best_action_priority TEXT,
    next_best_action_title TEXT,
    next_best_action_desc TEXT,
    next_best_action_script TEXT
)
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
    v_cust RECORD;
    v_inv RECORD;
    v_remaining NUMERIC := 0;
    v_alloc NUMERIC := 0;
    v_age_days INTEGER := 0;
    v_0_30 NUMERIC := 0;
    v_31_60 NUMERIC := 0;
    v_60_plus NUMERIC := 0;
    v_oldest_inv_no TEXT := NULL;
    v_oldest_inv_days INTEGER := NULL;
    v_avg_pay_delay INTEGER := NULL;
    v_order_cnt_90d INTEGER := 0;
    v_days_since_remark INTEGER := 999;
    v_credit_hold BOOLEAN := FALSE;
    v_dl_due BOOLEAN := FALSE;
    v_pay_score INTEGER := 100;
    v_ord_score INTEGER := 100;
    v_eng_score INTEGER := 25;
    v_total_score INTEGER := 50;
    v_status TEXT := 'Watch';
    v_nba_prio TEXT := 'MEDIUM PRIORITY';
    v_nba_title TEXT := 'Routine Check-in';
    v_nba_desc TEXT := '';
    v_nba_script TEXT := '';
BEGIN
    SELECT
        c.id,
        COALESCE(c.name, '') AS firm_name,
        COALESCE(c.outstanding_balance, 0) AS outstanding_balance,
        COALESCE(c.days_since_last_order, 999)::INTEGER AS days_since_last_order,
        COALESCE(c.flag, 'Green') AS flag,
        COALESCE(c.tags, '{}') AS tags
    INTO v_cust
    FROM public.customers c
    WHERE c.id = p_customer_id;

    IF NOT FOUND THEN
        RETURN;
    END IF;

    v_remaining := GREATEST(0, v_cust.outstanding_balance);

    IF v_remaining > 0 THEN
        FOR v_inv IN
            SELECT i.invoice_no, i.date, COALESCE(i.total_amount, 0) AS total_amount
            FROM public.invoices i
            WHERE i.customer_id = p_customer_id
            ORDER BY i.date ASC
        LOOP
            EXIT WHEN v_remaining <= 0;
            CONTINUE WHEN v_inv.total_amount <= 0;

            v_age_days := GREATEST(0, (CURRENT_DATE - v_inv.date));
            v_alloc := LEAST(v_remaining, v_inv.total_amount);

            IF v_age_days > 60 THEN
                v_60_plus := v_60_plus + v_alloc;
            ELSIF v_age_days > 30 THEN
                v_31_60 := v_31_60 + v_alloc;
            ELSE
                v_0_30 := v_0_30 + v_alloc;
            END IF;

            IF v_age_days > 30 AND v_oldest_inv_no IS NULL THEN
                v_oldest_inv_no := v_inv.invoice_no;
                v_oldest_inv_days := v_age_days;
            END IF;

            v_remaining := v_remaining - v_alloc;
        END LOOP;

        IF v_remaining > 0 THEN
            IF v_cust.days_since_last_order > 60 THEN
                v_60_plus := v_60_plus + v_remaining;
            ELSIF v_cust.days_since_last_order > 30 THEN
                v_31_60 := v_31_60 + v_remaining;
            ELSE
                v_0_30 := v_0_30 + v_remaining;
            END IF;
        END IF;
    END IF;

    -- Average payment delay days against earliest invoice date
    SELECT
        ROUND(AVG(GREATEST(0, p.date - COALESCE(
            (SELECT MIN(i2.date) FROM public.invoices i2 WHERE i2.customer_id = p_customer_id AND i2.date <= p.date),
            p.date
        ))))::INTEGER
    INTO v_avg_pay_delay
    FROM public.payments p
    WHERE p.customer_id = p_customer_id;

    -- 90-day order count
    SELECT COUNT(*)::INTEGER
    INTO v_order_cnt_90d
    FROM public.sales s
    WHERE s.customer_id = p_customer_id
      AND s.date >= (NOW() - INTERVAL '90 days');

    -- Recency of last interaction remark
    SELECT COALESCE(
        FLOOR(EXTRACT(EPOCH FROM (NOW() - MAX(r.timestamp))) / 86400)::INTEGER,
        999
    )
    INTO v_days_since_remark
    FROM public.remarks r
    WHERE r.customer_id = p_customer_id;

    v_credit_hold := (v_cust.flag = 'Red') OR EXISTS (
        SELECT 1 FROM unnest(v_cust.tags) t WHERE LOWER(t) LIKE '%credit hold%'
    );

    v_dl_due := EXISTS (
        SELECT 1 FROM unnest(v_cust.tags) t WHERE LOWER(t) ~ '(dl|drug license|20b|21b|expiry|kyc)'
    ) OR EXISTS (
        SELECT 1 FROM public.tasks tk
        WHERE tk.customer_id = p_customer_id
          AND tk.completed = FALSE
          AND LOWER(tk.task) ~ '(dl|drug license|20b|21b|expiry)'
    );

    -- Scoring components
    IF v_credit_hold OR v_60_plus > 0 THEN
        v_pay_score := 15;
    ELSIF v_31_60 > 0 THEN
        v_pay_score := 40;
    ELSIF v_cust.outstanding_balance > 0 THEN
        v_pay_score := 78;
    ELSE
        v_pay_score := 100;
    END IF;

    IF v_cust.days_since_last_order > 45 THEN
        v_ord_score := 20;
    ELSIF v_cust.days_since_last_order > 25 THEN
        v_ord_score := 60;
    ELSE
        v_ord_score := 100;
    END IF;

    IF v_days_since_remark <= 14 THEN
        v_eng_score := 100;
    ELSIF v_days_since_remark <= 45 THEN
        v_eng_score := 65;
    ELSE
        v_eng_score := 25;
    END IF;

    v_total_score := ROUND(v_pay_score * 0.45 + v_ord_score * 0.35 + v_eng_score * 0.20)::INTEGER;

    IF v_total_score >= 80 THEN
        v_status := 'Healthy';
    ELSIF v_total_score >= 55 THEN
        v_status := 'Watch';
    ELSE
        v_status := 'At Risk';
    END IF;

    -- Single unified Next Best Action rule aligned with health score
    IF v_credit_hold OR (v_31_60 + v_60_plus) > 0 THEN
        v_nba_prio := 'URGENT';
        v_nba_title := 'Collect Overdue Payment Before Dispatch';
        v_nba_desc := FORMAT(
            '₹%s past 30d due%s. Lock partial NEFT/RTGS settlement before releasing fresh indent.',
            TO_CHAR(ROUND(v_31_60 + v_60_plus), 'FM99,99,99,990'),
            CASE WHEN v_oldest_inv_no IS NOT NULL THEN FORMAT(' (Oldest: %s, %sd)', v_oldest_inv_no, v_oldest_inv_days) ELSE '' END
        );
        v_nba_script := FORMAT(
            'Namaste, touching base on the overdue ₹%s for %s. Please confirm UTR/NEFT schedule today so we can prioritize your next dispatch.',
            TO_CHAR(ROUND(v_31_60 + v_60_plus), 'FM99,99,99,990'),
            v_cust.firm_name
        );
    ELSIF v_dl_due THEN
        v_nba_prio := 'HIGH PRIORITY';
        v_nba_title := 'Collect DL 20B/21B Renewal Copy';
        v_nba_desc := 'Drug License / KYC renewal is flagged. Collect updated PDF before billing cycle.';
        v_nba_script := FORMAT(
            'Hi, please share the renewed DL 20B/21B copy for %s on WhatsApp today so billing stays uninterrupted.',
            v_cust.firm_name
        );
    ELSIF v_cust.days_since_last_order > 30 THEN
        v_nba_prio := 'HIGH PRIORITY';
        v_nba_title := 'Reactivation & Reorder Pitch';
        v_nba_desc := FORMAT('No indent in %s days. Pitch 10+1 replenishment slab on fast-moving SKUs.', v_cust.days_since_last_order);
        v_nba_script := FORMAT(
            'Namaste, it has been %s days since your last indent for %s. We have 10+1 Q4 scheme slabs live on Antibiotics and Gastro.',
            v_cust.days_since_last_order,
            v_cust.firm_name
        );
    ELSE
        v_nba_prio := 'GROWTH OPPORTUNITY';
        v_nba_title := 'Upsell Priority Push SKUs';
        v_nba_desc := 'Account is healthy and current. Pitch Cardio-Diabetic / Gastro cross-sell SKUs.';
        v_nba_script := FORMAT(
            'Your %s account is in great shape — let us add our fast-moving Cardio & Gastro SKUs with Q4 scheme benefits.',
            v_cust.firm_name
        );
    END IF;

    RETURN QUERY SELECT
        v_cust.id,
        v_cust.firm_name,
        v_cust.outstanding_balance,
        v_0_30,
        v_31_60,
        v_60_plus,
        (v_31_60 + v_60_plus),
        v_oldest_inv_no,
        v_oldest_inv_days,
        v_avg_pay_delay,
        v_order_cnt_90d,
        v_cust.days_since_last_order,
        v_days_since_remark,
        v_credit_hold,
        v_dl_due,
        v_pay_score,
        v_ord_score,
        v_eng_score,
        v_total_score,
        v_status,
        v_nba_prio,
        v_nba_title,
        v_nba_desc,
        v_nba_script;
END;
$$;

CREATE OR REPLACE VIEW public.customer_health_summary
WITH (security_invoker = true) AS
SELECT h.*
FROM public.customers c
CROSS JOIN LATERAL public.compute_customer_health_and_risk(c.id) h;

GRANT SELECT ON public.customer_health_summary TO authenticated;
GRANT EXECUTE ON FUNCTION public.compute_customer_health_and_risk(UUID) TO authenticated;


-- ============================================================================
-- 2. PRE-BUILT WHATSAPP & EMAIL MESSAGE TEMPLATES + AUTO-ACTIVITY TRIGGER
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.message_templates (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    slug TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    channel TEXT NOT NULL CHECK (channel IN ('WhatsApp', 'Email', 'Both')),
    category TEXT NOT NULL CHECK (category IN ('Overdue Reminder', 'Scheme Offer', 'Rate Card', 'DL Renewal', 'General')),
    subject_template TEXT,
    body_template TEXT NOT NULL,
    outcome_tag TEXT NOT NULL DEFAULT 'Sent',
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

ALTER TABLE public.message_templates ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Enable read access for authenticated users" ON public.message_templates;
CREATE POLICY "Enable read access for authenticated users"
    ON public.message_templates FOR SELECT
    USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "Enable write access for authenticated users" ON public.message_templates;
CREATE POLICY "Enable write access for authenticated users"
    ON public.message_templates FOR ALL
    USING (auth.uid() IS NOT NULL)
    WITH CHECK (auth.uid() IS NOT NULL);

INSERT INTO public.message_templates (slug, name, channel, category, subject_template, body_template, outcome_tag)
VALUES
    (
        'overdue-reminder',
        'Overdue Payment Reminder',
        'Both',
        'Overdue Reminder',
        'Payment Reminder: {{partner_name}} ({{invoice_no}})',
        'Namaste {{contact_person}}, this is {{owner_name}} from Madrosc Pharma. A gentle reminder that {{overdue_amount}} against {{invoice_no}} for {{partner_name}} is past due. Please share NEFT/RTGS UTR details today so we can keep your priority dispatches active.',
        'Sent'
    ),
    (
        'scheme-offer',
        'Q4 Monopoly Scheme Offer',
        'Both',
        'Scheme Offer',
        'Exclusive Q4 Scheme Slab for {{partner_name}}',
        'Namaste {{contact_person}}, our Q4 {{scheme_offer}} scheme slab is now live for {{territory}} partners! Confirm your monthly indent for {{partner_name}} today to lock extra free-goods margin on MADRO-CEF 200, CARDIOMAD-AM, and PANMAD-DSR.',
        'QuoteSent'
    ),
    (
        'rate-card',
        'Updated PCD Rate Card',
        'Both',
        'Rate Card',
        'Updated Madrosc Pharma Rate Card — {{partner_name}}',
        'Hi {{contact_person}}, sharing the updated Madrosc Pharma PTR & MRP Rate Card for {{partner_name}} ({{territory}}). Reply with SKU quantities and we will dispatch same-day from our central depot.',
        'QuoteSent'
    ),
    (
        'dl-renewal',
        'DL 20B/21B Compliance Renewal',
        'Both',
        'DL Renewal',
        'Action Needed: DL 20B/21B Renewal for {{partner_name}}',
        'Namaste {{contact_person}}, for uninterrupted GST & regulatory billing of {{partner_name}}, please share a clear copy of your renewed Drug License (Form 20B/21B) here. Thank you — {{owner_name}}, Madrosc Pharma.',
        'Sent'
    )
ON CONFLICT (slug) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.message_dispatch_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    customer_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
    template_id UUID REFERENCES public.message_templates(id) ON DELETE SET NULL,
    template_slug TEXT,
    channel TEXT NOT NULL CHECK (channel IN ('WhatsApp', 'Email')),
    recipient TEXT,
    rendered_subject TEXT,
    rendered_body TEXT NOT NULL,
    outcome_tag TEXT NOT NULL DEFAULT 'Sent',
    executed_by TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_message_dispatch_logs_customer_id
    ON public.message_dispatch_logs(customer_id, created_at DESC);

ALTER TABLE public.message_dispatch_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Enable read access for authenticated users" ON public.message_dispatch_logs;
CREATE POLICY "Enable read access for authenticated users"
    ON public.message_dispatch_logs FOR SELECT
    USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "Enable insert access for authenticated users" ON public.message_dispatch_logs;
CREATE POLICY "Enable insert access for authenticated users"
    ON public.message_dispatch_logs FOR INSERT
    WITH CHECK (auth.uid() IS NOT NULL);

-- Automated Activity Trigger: auto-creates structured remark on every template send
CREATE OR REPLACE FUNCTION public.log_template_dispatch_to_remark()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_exec TEXT;
    v_outcome TEXT;
    v_prefix TEXT;
BEGIN
    v_exec := COALESCE(NULLIF(TRIM(NEW.executed_by), ''), 'Sales Team');
    v_outcome := COALESCE(NULLIF(TRIM(NEW.outcome_tag), ''), 'Sent');
    v_prefix := FORMAT('[Channel:%s | Outcome:%s | Exec:%s] ', NEW.channel, v_outcome, v_exec);

    INSERT INTO public.remarks (customer_id, remark, timestamp, "user", sentiment)
    VALUES (
        NEW.customer_id,
        v_prefix || LEFT(NEW.rendered_body, 500),
        COALESCE(NEW.created_at, NOW()),
        v_exec,
        'Neutral'
    );

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_log_template_dispatch_to_remark ON public.message_dispatch_logs;
CREATE TRIGGER trg_log_template_dispatch_to_remark
    AFTER INSERT ON public.message_dispatch_logs
    FOR EACH ROW
    EXECUTE FUNCTION public.log_template_dispatch_to_remark();


-- ============================================================================
-- 3. RELATIONAL QUOTE-TO-ORDER SCHEMA (QUOTES + QUOTE ITEMS)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.quotes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    quote_no TEXT NOT NULL UNIQUE,
    customer_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
    created_by_exec TEXT,
    status TEXT NOT NULL DEFAULT 'Draft'
        CHECK (status IN ('Draft', 'Sent', 'Pending Approval', 'Approved', 'Exported', 'Cancelled')),
    subtotal_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
    gst_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
    total_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
    notes TEXT,
    marg_erp_ref TEXT,
    approved_by TEXT,
    approved_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE TABLE IF NOT EXISTS public.quote_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    quote_id UUID NOT NULL REFERENCES public.quotes(id) ON DELETE CASCADE,
    product_id UUID REFERENCES public.products(id) ON DELETE SET NULL,
    brand_name TEXT NOT NULL,
    packing TEXT,
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    free_scheme_units INTEGER NOT NULL DEFAULT 0 CHECK (free_scheme_units >= 0),
    ptr_rate NUMERIC(10,2) NOT NULL CHECK (ptr_rate >= 0),
    gst_percentage NUMERIC(5,2) NOT NULL DEFAULT 12,
    gst_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
    line_total NUMERIC(12,2) NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_quotes_customer_id ON public.quotes(customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_quotes_status ON public.quotes(status);
CREATE INDEX IF NOT EXISTS idx_quote_items_quote_id ON public.quote_items(quote_id);

ALTER TABLE public.quotes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quote_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Enable all access for authenticated users" ON public.quotes;
CREATE POLICY "Enable all access for authenticated users"
    ON public.quotes FOR ALL
    USING (auth.uid() IS NOT NULL)
    WITH CHECK (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "Enable all access for authenticated users" ON public.quote_items;
CREATE POLICY "Enable all access for authenticated users"
    ON public.quote_items FOR ALL
    USING (auth.uid() IS NOT NULL)
    WITH CHECK (auth.uid() IS NOT NULL);


-- ============================================================================
-- 4. PAYMENT COMMITMENTS TABLE (FOR AI REMARK PARSER WORKER)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.payment_commitments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    customer_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
    remark_id UUID REFERENCES public.remarks(id) ON DELETE SET NULL,
    promised_amount NUMERIC(12,2),
    promised_date DATE NOT NULL,
    payment_mode TEXT,
    status TEXT NOT NULL DEFAULT 'Promised'
        CHECK (status IN ('Promised', 'Received', 'Missed', 'Cancelled')),
    extracted_by TEXT NOT NULL DEFAULT 'ai' CHECK (extracted_by IN ('ai', 'manual')),
    confidence_note TEXT,
    created_by_exec TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_payment_commitments_customer_id
    ON public.payment_commitments(customer_id, promised_date ASC);

ALTER TABLE public.payment_commitments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Enable all access for authenticated users" ON public.payment_commitments;
CREATE POLICY "Enable all access for authenticated users"
    ON public.payment_commitments FOR ALL
    USING (auth.uid() IS NOT NULL)
    WITH CHECK (auth.uid() IS NOT NULL);

COMMIT;
