-- ============================================================================
-- PHASE 7F: MNC DASHBOARD COLUMNS, FOLLOW-UP TRACKER, E-WAY BILL,
--           VENDOR CREDIT ADJUSTMENT & GRN YIELD VARIANCE (received_qty)
-- Target Supabase project: uxstrrdgyqdrcrpqtkwq
-- STRICTLY ADDITIVE, IDEMPOTENT & SCHEMA-ONLY.
-- ZERO DROP TABLE / TRUNCATE / DELETE / INSERT statements on live data.
-- ============================================================================

BEGIN;

-- 1. Follow-up tracker, E-Way Bill & Vendor Credit Adjustment on public.purchase_orders
ALTER TABLE public.purchase_orders
    ADD COLUMN IF NOT EXISTS next_follow_up_date DATE;

ALTER TABLE public.purchase_orders
    ADD COLUMN IF NOT EXISTS last_follow_up_at TIMESTAMPTZ;

ALTER TABLE public.purchase_orders
    ADD COLUMN IF NOT EXISTS eway_bill_no TEXT;

ALTER TABLE public.purchase_orders
    ADD COLUMN IF NOT EXISTS credit_adjustment_note TEXT;

ALTER TABLE public.purchase_orders
    ADD COLUMN IF NOT EXISTS credit_adjustment_amount NUMERIC(14,2) NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_purchase_orders_next_follow_up
    ON public.purchase_orders (next_follow_up_date)
    WHERE deleted_at IS NULL;

-- 2. Actual supplied qty vs ordered batch_qty for pharma yield variance reconciliation
ALTER TABLE public.purchase_order_items
    ADD COLUMN IF NOT EXISTS received_qty NUMERIC(12,2);

COMMIT;
