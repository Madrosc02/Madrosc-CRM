-- ============================================================================
-- PHASE 7D: PURCHASE CONTROL TOWER, CASH-FLOW, BATCH TRACEABILITY & GRN SYNC
-- Target Supabase project: uxstrrdgyqdrcrpqtkwq
-- STRICTLY ADDITIVE, IDEMPOTENT & SCHEMA-ONLY.
-- ZERO DROP TABLE / TRUNCATE / DELETE / INSERT statements on live data.
-- All existing public.purchase_orders RLS policies (public.has_purchase_access())
-- automatically protect these columns. Does NOT alter public.products.
-- ============================================================================

BEGIN;

-- 1. Cash-flow payment tracking columns on public.purchase_orders
ALTER TABLE public.purchase_orders
    ADD COLUMN IF NOT EXISTS advance_paid NUMERIC(14,2) NOT NULL DEFAULT 0;

ALTER TABLE public.purchase_orders
    ADD COLUMN IF NOT EXISTS payment_status TEXT NOT NULL DEFAULT 'Unpaid';

ALTER TABLE public.purchase_orders
    ADD COLUMN IF NOT EXISTS payment_reference TEXT;

ALTER TABLE public.purchase_orders
    ADD COLUMN IF NOT EXISTS last_payment_date DATE;

-- 2. Batch traceability, dispatch & vendor tax invoice columns
ALTER TABLE public.purchase_orders
    ADD COLUMN IF NOT EXISTS batch_number TEXT;

ALTER TABLE public.purchase_orders
    ADD COLUMN IF NOT EXISTS mfg_date DATE;

ALTER TABLE public.purchase_orders
    ADD COLUMN IF NOT EXISTS expiry_date DATE;

ALTER TABLE public.purchase_orders
    ADD COLUMN IF NOT EXISTS dispatch_date DATE;

ALTER TABLE public.purchase_orders
    ADD COLUMN IF NOT EXISTS vendor_invoice_no TEXT;

ALTER TABLE public.purchase_orders
    ADD COLUMN IF NOT EXISTS vendor_invoice_date DATE;

-- 3. Purchase Invoice PDF storage reference & Products Catalog Sync audit columns
ALTER TABLE public.purchase_orders
    ADD COLUMN IF NOT EXISTS purchase_invoice_pdf_url TEXT;

ALTER TABLE public.purchase_orders
    ADD COLUMN IF NOT EXISTS products_synced_at TIMESTAMPTZ;

ALTER TABLE public.purchase_orders
    ADD COLUMN IF NOT EXISTS products_sync_summary JSONB DEFAULT '{}'::jsonb;

-- Guard payment_status values safely (idempotent)
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'purchase_orders_payment_status_check'
          AND conrelid = 'public.purchase_orders'::regclass
    ) THEN
        ALTER TABLE public.purchase_orders
            ADD CONSTRAINT purchase_orders_payment_status_check
            CHECK (payment_status IN ('Unpaid', 'Advance Paid', 'Partially Paid', 'Fully Paid'));
    END IF;
EXCEPTION
    WHEN undefined_table THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS idx_purchase_orders_payment_status
    ON public.purchase_orders (payment_status);

CREATE INDEX IF NOT EXISTS idx_purchase_orders_expected_delivery
    ON public.purchase_orders (expected_delivery_date)
    WHERE deleted_at IS NULL;

COMMIT;
