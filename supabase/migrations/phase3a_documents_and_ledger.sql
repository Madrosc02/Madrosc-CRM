-- ============================================================================
-- PHASE 3A: FINANCIAL DOCUMENTS, LINE ITEMS, BILTY, & MARG ERP RECONCILIATION
-- Target Supabase project: uxstrrdgyqdrcrpqtkwq
-- Additive and completely idempotent — safe to re-run.
-- Does NOT modify or break any Phase 1 or Phase 2 tables/policies.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. ADDITIVE COLUMNS ON EXISTING public.invoices & public.payments
-- ----------------------------------------------------------------------------
ALTER TABLE IF EXISTS public.invoices
    ADD COLUMN IF NOT EXISTS gst_invoice_file_url TEXT,
    ADD COLUMN IF NOT EXISTS bilty_file_url TEXT,
    ADD COLUMN IF NOT EXISTS bilty_lr_number TEXT,
    ADD COLUMN IF NOT EXISTS transporter_name TEXT,
    ADD COLUMN IF NOT EXISTS dispatch_date DATE,
    ADD COLUMN IF NOT EXISTS cases_count INTEGER,
    ADD COLUMN IF NOT EXISTS reconciliation_source TEXT NOT NULL DEFAULT 'CRM',
    ADD COLUMN IF NOT EXISTS marg_voucher_ref TEXT,
    ADD COLUMN IF NOT EXISTS is_demo BOOLEAN NOT NULL DEFAULT FALSE;

-- Guard reconciliation_source enum values without breaking pre-existing rows
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'invoices_reconciliation_source_check'
          AND conrelid = 'public.invoices'::regclass
    ) THEN
        ALTER TABLE public.invoices
            ADD CONSTRAINT invoices_reconciliation_source_check
            CHECK (reconciliation_source IN ('CRM', 'MARG_RECONCILED', 'MARG_IMPORTED', 'SUPERSEDED_BY_MARG'));
    END IF;
EXCEPTION
    WHEN undefined_table THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS idx_invoices_customer_date
    ON public.invoices (customer_id, date DESC);

CREATE INDEX IF NOT EXISTS idx_invoices_reconciliation_source
    ON public.invoices (reconciliation_source);

ALTER TABLE IF EXISTS public.payments
    ADD COLUMN IF NOT EXISTS proof_file_url TEXT,
    ADD COLUMN IF NOT EXISTS source_message_text TEXT,
    ADD COLUMN IF NOT EXISTS utr_reference TEXT,
    ADD COLUMN IF NOT EXISTS bank_name TEXT,
    ADD COLUMN IF NOT EXISTS reconciliation_source TEXT NOT NULL DEFAULT 'CRM',
    ADD COLUMN IF NOT EXISTS marg_voucher_ref TEXT,
    ADD COLUMN IF NOT EXISTS is_demo BOOLEAN NOT NULL DEFAULT FALSE;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'payments_reconciliation_source_check'
          AND conrelid = 'public.payments'::regclass
    ) THEN
        ALTER TABLE public.payments
            ADD CONSTRAINT payments_reconciliation_source_check
            CHECK (reconciliation_source IN ('CRM', 'MARG_RECONCILED', 'MARG_IMPORTED', 'SUPERSEDED_BY_MARG'));
    END IF;
EXCEPTION
    WHEN undefined_table THEN NULL;
END $$;

-- Indexed UTR reference for fast duplicate detection
CREATE INDEX IF NOT EXISTS idx_payments_utr_reference
    ON public.payments (LOWER(TRIM(utr_reference)))
    WHERE utr_reference IS NOT NULL AND TRIM(utr_reference) <> '';

CREATE INDEX IF NOT EXISTS idx_payments_customer_date
    ON public.payments (customer_id, date DESC);

-- ----------------------------------------------------------------------------
-- 2. INVOICE LINE ITEMS TABLE (public.invoice_line_items)
-- Tracks batch-wise product billing history & landing cost snapshot for margins
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.invoice_line_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    invoice_id UUID NOT NULL REFERENCES public.invoices(id) ON DELETE CASCADE,
    customer_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
    product_id UUID REFERENCES public.products(id) ON DELETE SET NULL,
    brand_name TEXT NOT NULL,
    batch_no TEXT,
    expiry_date TEXT,
    qty NUMERIC(12, 2) NOT NULL DEFAULT 0,
    free_qty NUMERIC(12, 2) NOT NULL DEFAULT 0,
    rate NUMERIC(12, 2) NOT NULL DEFAULT 0,
    discount_pct NUMERIC(6, 2) NOT NULL DEFAULT 0,
    gst_pct NUMERIC(6, 2) NOT NULL DEFAULT 12,
    line_total NUMERIC(14, 2) NOT NULL DEFAULT 0,
    unit_landing_cost_snapshot NUMERIC(12, 2),
    is_demo BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_invoice_line_items_invoice_id
    ON public.invoice_line_items (invoice_id);

CREATE INDEX IF NOT EXISTS idx_invoice_line_items_customer_id
    ON public.invoice_line_items (customer_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_invoice_line_items_product_id
    ON public.invoice_line_items (product_id)
    WHERE product_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_invoice_line_items_brand_batch
    ON public.invoice_line_items (LOWER(TRIM(brand_name)), batch_no);

ALTER TABLE public.invoice_line_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "invoice_line_items_select_auth" ON public.invoice_line_items;
CREATE POLICY "invoice_line_items_select_auth"
    ON public.invoice_line_items FOR SELECT
    TO authenticated
    USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "invoice_line_items_insert_auth" ON public.invoice_line_items;
CREATE POLICY "invoice_line_items_insert_auth"
    ON public.invoice_line_items FOR INSERT
    TO authenticated
    WITH CHECK (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "invoice_line_items_update_auth" ON public.invoice_line_items;
CREATE POLICY "invoice_line_items_update_auth"
    ON public.invoice_line_items FOR UPDATE
    TO authenticated
    USING (auth.uid() IS NOT NULL)
    WITH CHECK (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "invoice_line_items_delete_auth" ON public.invoice_line_items;
CREATE POLICY "invoice_line_items_delete_auth"
    ON public.invoice_line_items FOR DELETE
    TO authenticated
    USING (auth.uid() IS NOT NULL);

-- ----------------------------------------------------------------------------
-- 3. MARG ERP LEDGER RECONCILIATION LOG (public.marg_ledger_reconciliations)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.marg_ledger_reconciliations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    customer_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
    file_name TEXT NOT NULL,
    period_from DATE,
    period_to DATE,
    marg_opening_balance NUMERIC(14, 2) NOT NULL DEFAULT 0,
    marg_closing_balance NUMERIC(14, 2) NOT NULL DEFAULT 0,
    crm_previous_balance NUMERIC(14, 2) NOT NULL DEFAULT 0,
    matched_count INTEGER NOT NULL DEFAULT 0,
    corrected_count INTEGER NOT NULL DEFAULT 0,
    imported_from_marg_count INTEGER NOT NULL DEFAULT 0,
    superseded_crm_count INTEGER NOT NULL DEFAULT 0,
    reconciled_by TEXT NOT NULL,
    is_demo BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_marg_reconciliations_customer
    ON public.marg_ledger_reconciliations (customer_id, created_at DESC);

ALTER TABLE public.marg_ledger_reconciliations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "marg_reconciliations_select_auth" ON public.marg_ledger_reconciliations;
CREATE POLICY "marg_reconciliations_select_auth"
    ON public.marg_ledger_reconciliations FOR SELECT
    TO authenticated
    USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "marg_reconciliations_insert_auth" ON public.marg_ledger_reconciliations;
CREATE POLICY "marg_reconciliations_insert_auth"
    ON public.marg_ledger_reconciliations FOR INSERT
    TO authenticated
    WITH CHECK (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "marg_reconciliations_update_auth" ON public.marg_ledger_reconciliations;
CREATE POLICY "marg_reconciliations_update_auth"
    ON public.marg_ledger_reconciliations FOR UPDATE
    TO authenticated
    USING (auth.uid() IS NOT NULL)
    WITH CHECK (auth.uid() IS NOT NULL);

-- ----------------------------------------------------------------------------
-- 4. SUPABASE STORAGE BUCKET: crm-financial-docs
-- Stores GST Invoices (PDF/PNG/JPG), Payment Proofs, Bilty Copies, Marg Ledgers
-- ----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
    'crm-financial-docs',
    'crm-financial-docs',
    FALSE,
    15728640, -- 15 MB
    ARRAY[
        'application/pdf',
        'image/png',
        'image/jpeg',
        'image/webp',
        'text/csv',
        'application/vnd.ms-excel',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'text/plain'
    ]
)
ON CONFLICT (id) DO UPDATE SET
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "crm_financial_docs_select" ON storage.objects;
CREATE POLICY "crm_financial_docs_select"
    ON storage.objects FOR SELECT
    TO authenticated
    USING (bucket_id = 'crm-financial-docs' AND auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "crm_financial_docs_insert" ON storage.objects;
CREATE POLICY "crm_financial_docs_insert"
    ON storage.objects FOR INSERT
    TO authenticated
    WITH CHECK (bucket_id = 'crm-financial-docs' AND auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "crm_financial_docs_update" ON storage.objects;
CREATE POLICY "crm_financial_docs_update"
    ON storage.objects FOR UPDATE
    TO authenticated
    USING (bucket_id = 'crm-financial-docs' AND auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "crm_financial_docs_delete" ON storage.objects;
CREATE POLICY "crm_financial_docs_delete"
    ON storage.objects FOR DELETE
    TO authenticated
    USING (bucket_id = 'crm-financial-docs' AND auth.uid() IS NOT NULL);

-- ----------------------------------------------------------------------------
-- 5. SEED DEMO DATA (is_demo = TRUE) — IDEMPOTENT
-- Seeds batch-wise invoice_line_items across the past 6-12 months for demo
-- clients (or MedPlus Pharma Distributors if present) so Ledger & Phase 3B
-- Product Billing History have immediate rich data.
-- ----------------------------------------------------------------------------
DO $$
DECLARE
    v_medplus_id UUID;
    v_secondary_id UUID;
    v_inv_id UUID;
    v_p1_id UUID;
    v_p2_id UUID;
    v_p3_id UUID;
    v_p1_cost NUMERIC(12,2);
    v_p2_cost NUMERIC(12,2);
    v_p3_cost NUMERIC(12,2);
    v_seed_months INT[] := ARRAY[1, 2, 3, 5, 7, 9, 11];
    v_m INT;
    v_inv_no TEXT;
    v_inv_date DATE;
    v_qty1 NUMERIC;
    v_qty2 NUMERIC;
BEGIN
    -- Only seed if no demo line items exist yet
    IF EXISTS (SELECT 1 FROM public.invoice_line_items WHERE is_demo = TRUE LIMIT 1) THEN
        RETURN;
    END IF;

    -- Try to find MedPlus Pharma Distributors first, else fall back to any first customer
    SELECT id INTO v_medplus_id
    FROM public.customers
    WHERE LOWER(COALESCE(firm_name, name, '')) LIKE '%medplus%'
    ORDER BY created_at ASC
    LIMIT 1;

    IF v_medplus_id IS NULL THEN
        SELECT id INTO v_medplus_id
        FROM public.customers
        ORDER BY created_at ASC
        LIMIT 1;
    END IF;

    -- If the workspace has zero customers yet, skip gracefully (app demo sandbox supplies in-memory rows)
    IF v_medplus_id IS NULL THEN
        RETURN;
    END IF;

    SELECT id INTO v_secondary_id
    FROM public.customers
    WHERE id <> v_medplus_id
    ORDER BY created_at ASC
    LIMIT 1;

    -- Pick up to 3 existing products for real FK links + landing cost snapshots
    SELECT id, COALESCE(purchase_rate, 60) INTO v_p1_id, v_p1_cost FROM public.products ORDER BY created_at ASC LIMIT 1 OFFSET 0;
    SELECT id, COALESCE(purchase_rate, 48) INTO v_p2_id, v_p2_cost FROM public.products ORDER BY created_at ASC LIMIT 1 OFFSET 1;
    SELECT id, COALESCE(purchase_rate, 40) INTO v_p3_id, v_p3_cost FROM public.products ORDER BY created_at ASC LIMIT 1 OFFSET 2;

    -- Backfill invoice_line_items for any existing invoices that don't have them yet (demo flag = true)
    FOREACH v_m IN ARRAY v_seed_months LOOP
        v_inv_date := (CURRENT_DATE - make_interval(months => v_m))::date;
        v_inv_no := 'DEMO-GST-' || to_char(v_inv_date, 'YYYYMM') || '-' || LPAD(v_m::text, 2, '0');
        v_qty1 := 800 + (v_m * 60);
        v_qty2 := 650 + (v_m * 45);

        SELECT id INTO v_inv_id
        FROM public.invoices
        WHERE customer_id = v_medplus_id
          AND LOWER(TRIM(invoice_no)) = LOWER(TRIM(v_inv_no))
        LIMIT 1;

        IF v_inv_id IS NULL THEN
            INSERT INTO public.invoices (
                customer_id, invoice_no, date, total_amount, taxable_amount, gst_amount,
                credit_days, due_date, division, transport_lr, bilty_lr_number,
                transporter_name, dispatch_date, cases_count, source_tag,
                reconciliation_source, is_demo
            ) VALUES (
                v_medplus_id,
                v_inv_no,
                v_inv_date,
                ROUND(((v_qty1 * 92) + (v_qty2 * 76)) * 1.12, 2),
                ROUND((v_qty1 * 92) + (v_qty2 * 76), 2),
                ROUND(((v_qty1 * 92) + (v_qty2 * 76)) * 0.12, 2),
                30,
                v_inv_date + 30,
                'Cardio-Diabetic',
                'VRL-' || to_char(v_inv_date, 'YYMM') || LPAD((v_m * 17)::text, 3, '0'),
                'VRL-' || to_char(v_inv_date, 'YYMM') || LPAD((v_m * 17)::text, 3, '0'),
                CASE WHEN v_m % 2 = 0 THEN 'VRL Logistics' ELSE 'TCI Express' END,
                v_inv_date + 1,
                GREATEST(4, (v_m % 9) + 4),
                'Marg ERP Import',
                CASE WHEN v_m >= 3 THEN 'MARG_RECONCILED' ELSE 'CRM' END,
                TRUE
            )
            RETURNING id INTO v_inv_id;
        END IF;

        INSERT INTO public.invoice_line_items (
            invoice_id, customer_id, product_id, brand_name, batch_no, expiry_date,
            qty, free_qty, rate, discount_pct, gst_pct, line_total,
            unit_landing_cost_snapshot, is_demo
        ) VALUES
        (
            v_inv_id, v_medplus_id, v_p1_id, 'MADRO-CEF 200',
            'MCF' || to_char(v_inv_date, 'YYMM') || 'A',
            to_char((v_inv_date + interval '22 months')::date, 'MM/YYYY'),
            v_qty1, FLOOR(v_qty1 / 10), 92, 0, 12,
            ROUND(v_qty1 * 92 * 1.12, 2),
            COALESCE(v_p1_cost * 0.58, 54.00),
            TRUE
        ),
        (
            v_inv_id, v_medplus_id, v_p2_id, 'CARDIOMAD-AM',
            'CAM' || to_char(v_inv_date, 'YYMM') || 'B',
            to_char((v_inv_date + interval '20 months')::date, 'MM/YYYY'),
            v_qty2, FLOOR(v_qty2 / 10), 76, 0, 12,
            ROUND(v_qty2 * 76 * 1.12, 2),
            COALESCE(v_p2_cost * 0.56, 42.50),
            TRUE
        );

        -- Matching demo payment for older months so ledger balance stays realistic
        IF v_m >= 2 AND NOT EXISTS (
            SELECT 1 FROM public.payments
            WHERE customer_id = v_medplus_id
              AND utr_reference = 'DEMO-UTR-' || to_char(v_inv_date, 'YYYYMM') || LPAD(v_m::text, 2, '0')
        ) THEN
            INSERT INTO public.payments (
                customer_id, amount, date, payment_mode, reference_no,
                utr_reference, bank_name, source_message_text,
                reconciliation_source, is_demo
            ) VALUES (
                v_medplus_id,
                ROUND(((v_qty1 * 92) + (v_qty2 * 76)) * 1.12, 2),
                v_inv_date + 19,
                CASE WHEN v_m % 2 = 0 THEN 'NEFT' ELSE 'RTGS' END,
                'DEMO-UTR-' || to_char(v_inv_date, 'YYYYMM') || LPAD(v_m::text, 2, '0'),
                'DEMO-UTR-' || to_char(v_inv_date, 'YYYYMM') || LPAD(v_m::text, 2, '0'),
                CASE WHEN v_m % 2 = 0 THEN 'HDFC Bank' ELSE 'ICICI Bank' END,
                'Demo NEFT settlement confirmed by party via WhatsApp',
                'MARG_RECONCILED',
                TRUE
            );
        END IF;
    END LOOP;

    -- Seed one extra product history bill for second customer if present
    IF v_secondary_id IS NOT NULL THEN
        v_inv_date := (CURRENT_DATE - interval '45 days')::date;
        v_inv_no := 'DEMO-GST-SEC-' || to_char(v_inv_date, 'YYYYMM');
        IF NOT EXISTS (
            SELECT 1 FROM public.invoices
            WHERE customer_id = v_secondary_id
              AND LOWER(TRIM(invoice_no)) = LOWER(TRIM(v_inv_no))
        ) THEN
            INSERT INTO public.invoices (
                customer_id, invoice_no, date, total_amount, taxable_amount, gst_amount,
                credit_days, due_date, division, bilty_lr_number, transporter_name,
                dispatch_date, cases_count, source_tag, reconciliation_source, is_demo
            ) VALUES (
                v_secondary_id, v_inv_no, v_inv_date, 134400, 120000, 14400,
                30, v_inv_date + 30, 'Gastroenterology', 'SAFE-882910', 'Safexpress',
                v_inv_date + 1, 6, 'PDF Scan', 'CRM', TRUE
            )
            RETURNING id INTO v_inv_id;

            INSERT INTO public.invoice_line_items (
                invoice_id, customer_id, product_id, brand_name, batch_no, expiry_date,
                qty, free_qty, rate, discount_pct, gst_pct, line_total,
                unit_landing_cost_snapshot, is_demo
            ) VALUES (
                v_inv_id, v_secondary_id, v_p3_id, 'PANMAD-DSR',
                'PMD' || to_char(v_inv_date, 'YYMM') || 'C',
                to_char((v_inv_date + interval '24 months')::date, 'MM/YYYY'),
                1875, 180, 64, 0, 12, 134400,
                COALESCE(v_p3_cost * 0.54, 34.50), TRUE
            );
        END IF;
    END IF;
END $$;

COMMIT;
