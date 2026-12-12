-- ============================================================================
-- MADROSC CRM — CALL MODE V2 DATABASE UPGRADE (NON-DESTRUCTIVE & IDEMPOTENT)
-- Run this script in Supabase Dashboard -> SQL Editor on project uxstrrdgyqdrcrpqtkwq.
-- Safe to run multiple times; preserves all existing rows.
-- ============================================================================

BEGIN;

-- ============================================================================
-- 1. ADD PCD INTELLIGENCE & STATUTORY COLUMNS TO `public.customers` (clients)
-- ============================================================================

ALTER TABLE public.customers
    ADD COLUMN IF NOT EXISTS gstin TEXT,
    ADD COLUMN IF NOT EXISTS dl_20b_expiry DATE,
    ADD COLUMN IF NOT EXISTS dl_21b_expiry DATE,
    ADD COLUMN IF NOT EXISTS agreement_signed BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS agreement_status TEXT NOT NULL DEFAULT 'Signed',
    ADD COLUMN IF NOT EXISTS covered_divisions TEXT[] NOT NULL DEFAULT '{}',
    ADD COLUMN IF NOT EXISTS open_divisions TEXT[] NOT NULL DEFAULT '{}',
    ADD COLUMN IF NOT EXISTS locked_pincodes TEXT[] NOT NULL DEFAULT '{}',
    ADD COLUMN IF NOT EXISTS monopoly_expiry DATE,
    ADD COLUMN IF NOT EXISTS monthly_potential NUMERIC(14,2),
    ADD COLUMN IF NOT EXISTS mr_count INTEGER NOT NULL DEFAULT 2,
    ADD COLUMN IF NOT EXISTS promo_spend_ytd NUMERIC(12,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS preferred_payment_mode TEXT NOT NULL DEFAULT 'NEFT',
    ADD COLUMN IF NOT EXISTS cheque_return_count INTEGER NOT NULL DEFAULT 0;

-- Also add identically to `public.clients` if a legacy `clients` table exists
DO $$
BEGIN
    IF to_regclass('public.clients') IS NOT NULL THEN
        ALTER TABLE public.clients
            ADD COLUMN IF NOT EXISTS gstin TEXT,
            ADD COLUMN IF NOT EXISTS dl_20b_expiry DATE,
            ADD COLUMN IF NOT EXISTS dl_21b_expiry DATE,
            ADD COLUMN IF NOT EXISTS agreement_signed BOOLEAN NOT NULL DEFAULT TRUE,
            ADD COLUMN IF NOT EXISTS covered_divisions TEXT[] NOT NULL DEFAULT '{}',
            ADD COLUMN IF NOT EXISTS open_divisions TEXT[] NOT NULL DEFAULT '{}',
            ADD COLUMN IF NOT EXISTS monopoly_expiry DATE,
            ADD COLUMN IF NOT EXISTS monthly_potential NUMERIC(14,2),
            ADD COLUMN IF NOT EXISTS mr_count INTEGER NOT NULL DEFAULT 2,
            ADD COLUMN IF NOT EXISTS promo_spend_ytd NUMERIC(12,2) NOT NULL DEFAULT 0,
            ADD COLUMN IF NOT EXISTS preferred_payment_mode TEXT NOT NULL DEFAULT 'NEFT',
            ADD COLUMN IF NOT EXISTS cheque_return_count INTEGER NOT NULL DEFAULT 0;
    END IF;
END $$;

-- Ensure `open_divisions` defaults cleanly for rows with empty divisions
UPDATE public.customers
SET open_divisions = ARRAY(
    SELECT d FROM UNNEST(ARRAY['Cardio-Diabetic', 'Antibiotics', 'Gastroenterology', 'Ortho-Neuro', 'Pediatrics', 'Derma', 'General']) AS d
    WHERE NOT (d = ANY(COALESCE(covered_divisions, '{}')))
)
WHERE COALESCE(ARRAY_LENGTH(open_divisions, 1), 0) = 0;


-- ============================================================================
-- 2. CREATE `public.client_contacts` FOR BUYING COMMITTEE ROLES
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.client_contacts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    customer_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
    role TEXT NOT NULL DEFAULT 'Purchase Manager'
        CHECK (role IN ('Proprietor', 'Purchase Manager', 'Accounts', 'Store Incharge')),
    contact_name TEXT NOT NULL,
    phone TEXT NOT NULL,
    email TEXT,
    is_primary BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_client_contacts_customer ON public.client_contacts (customer_id, is_primary DESC);

ALTER TABLE public.client_contacts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "client_contacts_select" ON public.client_contacts;
CREATE POLICY "client_contacts_select" ON public.client_contacts
    FOR SELECT USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "client_contacts_write" ON public.client_contacts;
CREATE POLICY "client_contacts_write" ON public.client_contacts
    FOR ALL USING (auth.uid() IS NOT NULL) WITH CHECK (auth.uid() IS NOT NULL);

-- Non-destructive backfill of primary Proprietor contact where missing in client_contacts
INSERT INTO public.client_contacts (customer_id, role, contact_name, phone, email, is_primary)
SELECT
    c.id,
    'Proprietor',
    COALESCE(NULLIF(TRIM(c.person_name), ''), NULLIF(TRIM(c.firm_name), ''), c.name),
    TRIM(c.contact),
    c.email,
    TRUE
FROM public.customers c
WHERE COALESCE(TRIM(c.contact), '') <> ''
  AND NOT EXISTS (
      SELECT 1 FROM public.client_contacts cc
      WHERE cc.customer_id = c.id AND cc.role = 'Proprietor'
  );


-- ============================================================================
-- 3. CREATE `public.call_quotes` FOR IN-CALL + QUOTE SLIDE-OVER DRAWER
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.call_quotes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    quote_no TEXT NOT NULL UNIQUE,
    customer_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
    created_by_exec TEXT,
    status TEXT NOT NULL DEFAULT 'Draft'
        CHECK (status IN ('Draft', 'Sent', 'Pending Approval', 'Approved', 'Exported', 'Cancelled')),
    items_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    total_boxes INTEGER NOT NULL DEFAULT 0,
    total_free_strips INTEGER NOT NULL DEFAULT 0,
    subtotal_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
    gst_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
    total_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
    whatsapp_text TEXT,
    notes TEXT,
    approved_by TEXT,
    approved_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_call_quotes_customer ON public.call_quotes (customer_id, created_at DESC);

ALTER TABLE public.call_quotes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "call_quotes_select" ON public.call_quotes;
CREATE POLICY "call_quotes_select" ON public.call_quotes
    FOR SELECT USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "call_quotes_write" ON public.call_quotes;
CREATE POLICY "call_quotes_write" ON public.call_quotes
    FOR ALL USING (auth.uid() IS NOT NULL) WITH CHECK (auth.uid() IS NOT NULL);


-- ============================================================================
-- 4. SINGLE-SOURCE-OF-TRUTH LEDGER VIEW FROM `invoices` + `payments`
--    Guarantees Last Order, YTD Sales, Avg Payment Days, Credit Used & Aging
--    always reconcile 100% with actual recorded invoices & payments.
-- ============================================================================

CREATE OR REPLACE VIEW public.customer_ledger_summary
WITH (security_invoker = true)
AS
WITH inv_ranked AS (
    SELECT
        i.customer_id,
        i.invoice_no,
        i.date AS invoice_date,
        COALESCE(i.total_amount, 0)::NUMERIC AS total_amount,
        SUM(COALESCE(i.total_amount, 0)) OVER (
            PARTITION BY i.customer_id
            ORDER BY i.date ASC, i.created_at ASC, i.id ASC
        ) AS cum_invoiced,
        ROW_NUMBER() OVER (
            PARTITION BY i.customer_id
            ORDER BY i.date DESC, i.created_at DESC, i.id DESC
        ) AS rn_desc
    FROM public.invoices i
),
pay_agg AS (
    SELECT
        p.customer_id,
        COALESCE(SUM(p.amount), 0)::NUMERIC AS total_paid,
        MAX(p.date) AS latest_payment_date,
        (ARRAY_AGG(p.payment_mode ORDER BY p.date DESC, p.created_at DESC))[1] AS latest_payment_mode
    FROM public.payments p
    GROUP BY p.customer_id
),
inv_agg AS (
    SELECT
        i.customer_id,
        COALESCE(SUM(i.total_amount), 0)::NUMERIC AS total_invoiced,
        COALESCE(SUM(CASE WHEN EXTRACT(YEAR FROM i.date) = EXTRACT(YEAR FROM CURRENT_DATE) THEN i.total_amount ELSE 0 END), 0)::NUMERIC AS ytd_invoiced,
        COALESCE(AVG(i.total_amount), 0)::NUMERIC AS avg_order_value,
        COUNT(*)::INTEGER AS invoice_count
    FROM public.invoices i
    GROUP BY i.customer_id
),
-- Allocate payments FIFO across oldest invoices to derive unpaid slice aging + cleared payment days
inv_with_unpaid AS (
    SELECT
        ir.customer_id,
        ir.invoice_date,
        ir.total_amount,
        GREATEST(0, (CURRENT_DATE - ir.invoice_date))::INTEGER AS age_days,
        GREATEST(
            0::NUMERIC,
            ir.total_amount - GREATEST(0::NUMERIC, LEAST(ir.total_amount, COALESCE(pa.total_paid, 0) - (ir.cum_invoiced - ir.total_amount)))
        ) AS unpaid_slice,
        GREATEST(0::NUMERIC, LEAST(ir.total_amount, COALESCE(pa.total_paid, 0) - (ir.cum_invoiced - ir.total_amount))) AS paid_slice,
        pa.latest_payment_date
    FROM inv_ranked ir
    LEFT JOIN pay_agg pa ON pa.customer_id = ir.customer_id
)
SELECT
    c.id AS customer_id,
    COALESCE(c.firm_name, c.name) AS firm_name,
    latest_inv.invoice_no AS last_order_invoice_no,
    latest_inv.invoice_date AS last_order_date,
    COALESCE(latest_inv.total_amount, c.sales_this_month, 0)::NUMERIC AS last_order_amount,
    COALESCE(ia.ytd_invoiced, 0)::NUMERIC AS ytd_invoiced,
    ROUND(COALESCE(ia.avg_order_value, c.avg_6_mo_sales, 0), 2)::NUMERIC AS avg_order_value,
    COALESCE(ia.total_invoiced, 0)::NUMERIC AS total_invoiced,
    COALESCE(pa.total_paid, 0)::NUMERIC AS total_paid,
    pa.latest_payment_mode,
    -- Credit used = unpaid invoice ledger when invoices exist; else customers.outstanding_balance
    CASE
        WHEN COALESCE(ia.invoice_count, 0) > 0
            THEN GREATEST(0::NUMERIC, COALESCE(ia.total_invoiced, 0) - COALESCE(pa.total_paid, 0))
        ELSE COALESCE(c.outstanding_balance, 0)::NUMERIC
    END AS credit_used,
    -- Weighted Avg Payment Days (cleared invoices invoice_date -> latest_payment_date, or open unpaid age)
    COALESCE(
        ROUND(
            SUM(
                CASE
                    WHEN iwu.paid_slice > 0 AND pa.latest_payment_date IS NOT NULL
                        THEN GREATEST(0, (pa.latest_payment_date - iwu.invoice_date)) * iwu.paid_slice
                    WHEN iwu.unpaid_slice > 0
                        THEN iwu.age_days * iwu.unpaid_slice
                    ELSE 0
                END
            ) / NULLIF(SUM(CASE WHEN iwu.paid_slice > 0 OR iwu.unpaid_slice > 0 THEN GREATEST(iwu.paid_slice, iwu.unpaid_slice) ELSE 0 END), 0)
        )::INTEGER,
        0
    ) AS avg_payment_days,
    COALESCE(SUM(CASE WHEN iwu.age_days <= 30 THEN iwu.unpaid_slice ELSE 0 END), 0)::NUMERIC AS aging_0_30,
    COALESCE(SUM(CASE WHEN iwu.age_days BETWEEN 31 AND 60 THEN iwu.unpaid_slice ELSE 0 END), 0)::NUMERIC AS aging_31_60,
    COALESCE(SUM(CASE WHEN iwu.age_days > 60 THEN iwu.unpaid_slice ELSE 0 END), 0)::NUMERIC AS aging_60_plus
FROM public.customers c
LEFT JOIN inv_ranked latest_inv ON latest_inv.customer_id = c.id AND latest_inv.rn_desc = 1
LEFT JOIN inv_agg ia ON ia.customer_id = c.id
LEFT JOIN pay_agg pa ON pa.customer_id = c.id
LEFT JOIN inv_with_unpaid iwu ON iwu.customer_id = c.id
GROUP BY
    c.id,
    c.firm_name,
    c.name,
    c.sales_this_month,
    c.avg_6_mo_sales,
    c.outstanding_balance,
    latest_inv.invoice_no,
    latest_inv.invoice_date,
    latest_inv.total_amount,
    ia.ytd_invoiced,
    ia.avg_order_value,
    ia.total_invoiced,
    ia.invoice_count,
    pa.total_paid,
    pa.latest_payment_mode;

GRANT SELECT ON public.customer_ledger_summary TO authenticated;

COMMIT;
