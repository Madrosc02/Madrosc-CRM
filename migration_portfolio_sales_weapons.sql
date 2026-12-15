-- Migration: Portfolio Lifecycle Metadata & Special Molecule Demands Table
-- Safe / idempotent migration for Supabase project uxstrrdgyqdrcrpqtkwq

-- 1. Extend products table with Clinical Uses, Lifecycle Tag & Peak Season Months
ALTER TABLE IF EXISTS public.products
    ADD COLUMN IF NOT EXISTS clinical_uses TEXT[] DEFAULT '{}',
    ADD COLUMN IF NOT EXISTS lifecycle_tag TEXT DEFAULT 'Standard',
    ADD COLUMN IF NOT EXISTS peak_season_months TEXT[] DEFAULT '{}';

-- 2. Create special_molecule_demands table for In-Call Demand Capture -> New Launch Board
CREATE TABLE IF NOT EXISTS public.special_molecule_demands (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    partner_id UUID REFERENCES public.customers(id) ON DELETE CASCADE,
    executive_name TEXT NOT NULL,
    salt_composition TEXT NOT NULL,
    strength TEXT NOT NULL,
    dosage_form TEXT NOT NULL DEFAULT 'Tablets',
    packing_type TEXT NOT NULL DEFAULT '10x10 Alu-Alu',
    est_monthly_boxes INTEGER NOT NULL DEFAULT 100,
    remark TEXT,
    launch_status TEXT NOT NULL DEFAULT 'Logged'
        CHECK (launch_status IN ('Logged', 'Vendor Sourcing', 'Approved for Launch', 'Launched')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_special_molecule_demands_partner
    ON public.special_molecule_demands (partner_id);
CREATE INDEX IF NOT EXISTS idx_special_molecule_demands_status
    ON public.special_molecule_demands (launch_status);

ALTER TABLE public.special_molecule_demands ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Allow authenticated access" ON public.special_molecule_demands;
CREATE POLICY "Allow authenticated access"
    ON public.special_molecule_demands
    FOR ALL
    USING (auth.role() = 'authenticated')
    WITH CHECK (auth.role() = 'authenticated');
