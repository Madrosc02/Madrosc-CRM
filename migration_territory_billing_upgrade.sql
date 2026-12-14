-- Migration: Monopoly vs. Non-Monopoly Territory Guard, Manual CRM Billing Metadata & Task Types
-- Safe / idempotent migration for Supabase project uxstrrdgyqdrcrpqtkwq

-- 1. Enforce explicit Territory Type ('Monopoly' | 'Non-Monopoly') on customer_territories
ALTER TABLE IF EXISTS public.customer_territories
    ADD COLUMN IF NOT EXISTS monopoly_status TEXT NOT NULL DEFAULT 'Non-Monopoly';

-- Prevent assigning a second active Monopoly partner to the same State + District
CREATE OR REPLACE FUNCTION public.enforce_monopoly_district_guard()
RETURNS TRIGGER AS $$
DECLARE
    v_conflict_name TEXT;
BEGIN
    IF NEW.monopoly_status = 'Monopoly' THEN
        SELECT COALESCE(c.firm_name, c.name, 'Existing Partner')
          INTO v_conflict_name
          FROM public.customer_territories ct
          JOIN public.customers c ON c.id = ct.customer_id
         WHERE lower(trim(ct.state)) = lower(trim(NEW.state))
           AND lower(trim(ct.district)) = lower(trim(NEW.district))
           AND ct.monopoly_status = 'Monopoly'
           AND ct.customer_id <> NEW.customer_id
           AND COALESCE(c.tier, 'Bronze') <> 'Dead'
         LIMIT 1;

        IF v_conflict_name IS NOT NULL THEN
            RAISE EXCEPTION 'Monopoly district conflict: % already holds Monopoly rights in %, %',
                v_conflict_name, NEW.district, NEW.state;
        END IF;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_enforce_monopoly_district_guard ON public.customer_territories;
CREATE TRIGGER trg_enforce_monopoly_district_guard
    BEFORE INSERT OR UPDATE ON public.customer_territories
    FOR EACH ROW
    EXECUTE FUNCTION public.enforce_monopoly_district_guard();

-- 2. Extend invoices table for Manual CRM Entry billing metadata & Marg ERP deduplication
ALTER TABLE IF EXISTS public.invoices
    ADD COLUMN IF NOT EXISTS taxable_amount NUMERIC(14,2),
    ADD COLUMN IF NOT EXISTS gst_amount NUMERIC(14,2),
    ADD COLUMN IF NOT EXISTS credit_days INTEGER DEFAULT 30,
    ADD COLUMN IF NOT EXISTS due_date DATE,
    ADD COLUMN IF NOT EXISTS division TEXT,
    ADD COLUMN IF NOT EXISTS transport_lr TEXT,
    ADD COLUMN IF NOT EXISTS source_tag TEXT DEFAULT 'Marg ERP Import';

CREATE UNIQUE INDEX IF NOT EXISTS idx_invoices_customer_invoice_no_unique
    ON public.invoices (customer_id, lower(trim(invoice_no)))
    WHERE invoice_no IS NOT NULL AND trim(invoice_no) <> '';

-- 3. Extend tasks table for typed inside-sales action queue metadata
ALTER TABLE IF EXISTS public.tasks
    ADD COLUMN IF NOT EXISTS task_type TEXT,
    ADD COLUMN IF NOT EXISTS priority TEXT DEFAULT 'Medium',
    ADD COLUMN IF NOT EXISTS assigned_executive TEXT;
