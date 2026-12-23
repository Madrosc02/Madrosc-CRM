-- ============================================================================
-- PHASE 7E: QUICK MANUAL PO ENTRY & HISTORICAL PO EXCEL REGISTER IMPORTER
-- Target Supabase project: uxstrrdgyqdrcrpqtkwq
-- STRICTLY ADDITIVE, IDEMPOTENT & SCHEMA-ONLY.
-- ZERO DROP TABLE / TRUNCATE / DELETE / INSERT statements on live data.
-- Does NOT alter NOT NULL constraints on public.purchase_order_items.
-- ============================================================================

BEGIN;

ALTER TABLE public.purchase_orders
    ADD COLUMN IF NOT EXISTS entry_source TEXT NOT NULL DEFAULT 'CRM Builder';

ALTER TABLE public.purchase_orders
    ADD COLUMN IF NOT EXISTS cylinder_inventory_note TEXT;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'purchase_orders_entry_source_check'
          AND conrelid = 'public.purchase_orders'::regclass
    ) THEN
        ALTER TABLE public.purchase_orders
            ADD CONSTRAINT purchase_orders_entry_source_check
            CHECK (entry_source IN ('CRM Builder', 'Manual Entry', 'Excel Import'));
    END IF;
EXCEPTION
    WHEN undefined_table THEN NULL;
END $$;

CREATE INDEX IF NOT EXISTS idx_purchase_orders_entry_source
    ON public.purchase_orders (entry_source);

COMMIT;
