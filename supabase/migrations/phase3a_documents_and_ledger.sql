-- ============================================================================
-- PHASE 3A: FINANCIAL DOCUMENTS, LINE ITEMS, BILTY, & MARG ERP RECONCILIATION
-- Target Supabase project: uxstrrdgyqdrcrpqtkwq
-- Strictly SCHEMA-ONLY, additive, and completely idempotent — safe to re-run
-- against live production data. Does NOT insert, modify, or delete any rows
-- in public.customers, public.invoices, or public.payments.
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

-- Ensure is_demo strictly defaults to FALSE and backfill any legacy NULLs cleanly
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'invoices' AND column_name = 'is_demo'
    ) THEN
        ALTER TABLE public.invoices ALTER COLUMN is_demo SET DEFAULT FALSE;
        IF EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'invoices' AND column_name = 'is_demo' AND is_nullable = 'YES'
        ) THEN
            UPDATE public.invoices SET is_demo = FALSE WHERE is_demo IS NULL;
            ALTER TABLE public.invoices ALTER COLUMN is_demo SET NOT NULL;
        END IF;
    END IF;

    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'payments' AND column_name = 'is_demo'
    ) THEN
        ALTER TABLE public.payments ALTER COLUMN is_demo SET DEFAULT FALSE;
        IF EXISTS (
            SELECT 1 FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'payments' AND column_name = 'is_demo' AND is_nullable = 'YES'
        ) THEN
            UPDATE public.payments SET is_demo = FALSE WHERE is_demo IS NULL;
            ALTER TABLE public.payments ALTER COLUMN is_demo SET NOT NULL;
        END IF;
    END IF;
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

COMMIT;
