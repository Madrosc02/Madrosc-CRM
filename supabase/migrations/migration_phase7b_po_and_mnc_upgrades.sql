-- ============================================================================
-- PHASE 7B: MNC PROCUREMENT CONTROL TOWER, PROFORMA PO & 60-DAY TRACKER
-- Target Supabase project: uxstrrdgyqdrcrpqtkwq
-- STRICTLY ADDITIVE, IDEMPOTENT & SCHEMA-ONLY.
-- ZERO DROP TABLE / TRUNCATE / DELETE / INSERT statements on live data.
-- Strictly protected by public.has_purchase_access() (Phase 7A gatekeeper).
-- Verified public.products PK type: UUID.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. ADDITIVE MNC COMPLIANCE UPGRADES TO PHASE 7A TABLES
-- ----------------------------------------------------------------------------
ALTER TABLE public.manufacturers
    ADD COLUMN IF NOT EXISTS schedule_m_status TEXT NOT NULL DEFAULT 'Audit Pending';

ALTER TABLE public.manufacturers
    ADD COLUMN IF NOT EXISTS last_audit_date DATE;

ALTER TABLE public.manufacturers
    ADD COLUMN IF NOT EXISTS otif_score NUMERIC(5,2);

ALTER TABLE public.manufacturers
    ADD COLUMN IF NOT EXISTS fssai_license_no TEXT;

ALTER TABLE public.manufacturer_approvals
    ADD COLUMN IF NOT EXISTS hsn_code TEXT DEFAULT '3004';

ALTER TABLE public.manufacturer_approvals
    ALTER COLUMN gst_percent SET DEFAULT 5;

-- ----------------------------------------------------------------------------
-- 2. TABLE 1: public.purchase_orders
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.purchase_orders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    po_number TEXT NOT NULL UNIQUE,
    po_date DATE NOT NULL DEFAULT CURRENT_DATE,
    manufacturer_id UUID NOT NULL REFERENCES public.manufacturers(id) ON DELETE RESTRICT,
    order_type TEXT NOT NULL DEFAULT 'Repeat Order',
    regulatory_scope TEXT NOT NULL DEFAULT 'Drug / Pharma',
    production_stage TEXT NOT NULL DEFAULT 'PO Issued',
    mail_confirmed BOOLEAN NOT NULL DEFAULT false,
    mail_confirmed_at TIMESTAMPTZ,
    artwork_approved_at DATE,
    expected_delivery_date DATE,
    delivered_at DATE,
    coa_received BOOLEAN NOT NULL DEFAULT false,
    bilty_number TEXT,
    transporter_name TEXT,
    gst_mode TEXT NOT NULL DEFAULT 'IGST',
    subtotal NUMERIC(14,2) NOT NULL DEFAULT 0,
    freight_charges NUMERIC(14,2) NOT NULL DEFAULT 0,
    freight_gst_percent NUMERIC(5,2) NOT NULL DEFAULT 5,
    cgst_total NUMERIC(14,2) NOT NULL DEFAULT 0,
    sgst_total NUMERIC(14,2) NOT NULL DEFAULT 0,
    igst_total NUMERIC(14,2) NOT NULL DEFAULT 0,
    round_off NUMERIC(10,2) NOT NULL DEFAULT 0,
    grand_total NUMERIC(14,2) NOT NULL DEFAULT 0,
    payment_terms TEXT,
    delivery_terms TEXT,
    artwork_cylinder_notes TEXT,
    special_instructions TEXT,
    company_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
    manufacturer_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_by UUID REFERENCES auth.users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_purchase_orders_manufacturer_id
    ON public.purchase_orders (manufacturer_id);

CREATE INDEX IF NOT EXISTS idx_purchase_orders_po_date_desc
    ON public.purchase_orders (po_date DESC);

CREATE INDEX IF NOT EXISTS idx_purchase_orders_production_stage
    ON public.purchase_orders (production_stage);

CREATE INDEX IF NOT EXISTS idx_purchase_orders_order_type
    ON public.purchase_orders (order_type);

-- ----------------------------------------------------------------------------
-- 3. TABLE 2: public.purchase_order_items
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.purchase_order_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    purchase_order_id UUID NOT NULL REFERENCES public.purchase_orders(id) ON DELETE CASCADE,
    line_no INTEGER NOT NULL DEFAULT 1,
    approval_id UUID REFERENCES public.manufacturer_approvals(id) ON DELETE SET NULL,
    product_id UUID,
    brand_name TEXT NOT NULL,
    composition TEXT NOT NULL,
    dosage_form TEXT,
    packing TEXT NOT NULL,
    hsn_code TEXT DEFAULT '3004',
    batch_qty NUMERIC(12,2) NOT NULL DEFAULT 0,
    qty_unit TEXT DEFAULT 'Strips / Units',
    unit_rate NUMERIC(12,2) NOT NULL DEFAULT 0,
    gst_percent NUMERIC(5,2) NOT NULL DEFAULT 5,
    taxable_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
    tax_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
    line_total NUMERIC(14,2) NOT NULL DEFAULT 0,
    mrp_printed NUMERIC(12,2),
    packaging_notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_purchase_order_items_po_id
    ON public.purchase_order_items (purchase_order_id);

CREATE INDEX IF NOT EXISTS idx_purchase_order_items_brand_name
    ON public.purchase_order_items (brand_name);

-- ----------------------------------------------------------------------------
-- 4. TABLE 3: public.purchase_order_stage_logs (ALCOA+ Audit Trail)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.purchase_order_stage_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    purchase_order_id UUID NOT NULL REFERENCES public.purchase_orders(id) ON DELETE CASCADE,
    from_stage TEXT,
    to_stage TEXT NOT NULL,
    note TEXT,
    changed_by UUID REFERENCES auth.users(id),
    changed_by_email TEXT,
    changed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_po_stage_logs_po_id_changed_at
    ON public.purchase_order_stage_logs (purchase_order_id, changed_at DESC);

-- ----------------------------------------------------------------------------
-- 5. SAFE SEQUENTIAL INDIAN FY PO NUMBER GENERATOR RPC
--    Returns next number e.g. MDR-PO-2627-0001
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.next_madrosc_po_number()
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_fy_start INTEGER;
    v_fy_end INTEGER;
    v_fy_code TEXT;
    v_prefix TEXT;
    v_last_seq INTEGER;
BEGIN
    IF NOT public.has_purchase_access() THEN
        RAISE EXCEPTION 'Unauthorized: purchase vault access required.';
    END IF;

    IF EXTRACT(MONTH FROM CURRENT_DATE) >= 4 THEN
        v_fy_start := EXTRACT(YEAR FROM CURRENT_DATE)::INTEGER;
        v_fy_end := v_fy_start + 1;
    ELSE
        v_fy_end := EXTRACT(YEAR FROM CURRENT_DATE)::INTEGER;
        v_fy_start := v_fy_end - 1;
    END IF;

    v_fy_code := RIGHT(v_fy_start::TEXT, 2) || RIGHT(v_fy_end::TEXT, 2);
    v_prefix := 'MDR-PO-' || v_fy_code || '-';

    SELECT COALESCE(
        MAX(
            CASE
                WHEN po_number ~ ('^MDR-PO-' || v_fy_code || '-[0-9]+$')
                THEN RIGHT(po_number, 4)::INTEGER
                ELSE 0
            END
        ),
        0
    )
    INTO v_last_seq
    FROM public.purchase_orders
    WHERE po_number LIKE v_prefix || '%';

    RETURN v_prefix || LPAD((v_last_seq + 1)::TEXT, 4, '0');
END;
$$;

REVOKE ALL ON FUNCTION public.next_madrosc_po_number() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.next_madrosc_po_number() FROM anon;
GRANT EXECUTE ON FUNCTION public.next_madrosc_po_number() TO authenticated;

-- ----------------------------------------------------------------------------
-- 6. STRICT ROW LEVEL SECURITY (RLS) ON ALL 3 NEW TABLES
--    Zero access for anon. Full CRUD strictly gated by public.has_purchase_access().
-- ----------------------------------------------------------------------------
ALTER TABLE public.purchase_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_order_stage_logs ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.purchase_orders FROM anon;
REVOKE ALL ON TABLE public.purchase_order_items FROM anon;
REVOKE ALL ON TABLE public.purchase_order_stage_logs FROM anon;

-- purchase_orders policies
DROP POLICY IF EXISTS purchase_orders_select_purchase ON public.purchase_orders;
CREATE POLICY purchase_orders_select_purchase
    ON public.purchase_orders FOR SELECT TO authenticated
    USING (public.has_purchase_access());

DROP POLICY IF EXISTS purchase_orders_insert_purchase ON public.purchase_orders;
CREATE POLICY purchase_orders_insert_purchase
    ON public.purchase_orders FOR INSERT TO authenticated
    WITH CHECK (public.has_purchase_access());

DROP POLICY IF EXISTS purchase_orders_update_purchase ON public.purchase_orders;
CREATE POLICY purchase_orders_update_purchase
    ON public.purchase_orders FOR UPDATE TO authenticated
    USING (public.has_purchase_access())
    WITH CHECK (public.has_purchase_access());

DROP POLICY IF EXISTS purchase_orders_delete_purchase ON public.purchase_orders;
CREATE POLICY purchase_orders_delete_purchase
    ON public.purchase_orders FOR DELETE TO authenticated
    USING (public.has_purchase_access());

-- purchase_order_items policies
DROP POLICY IF EXISTS purchase_order_items_select_purchase ON public.purchase_order_items;
CREATE POLICY purchase_order_items_select_purchase
    ON public.purchase_order_items FOR SELECT TO authenticated
    USING (public.has_purchase_access());

DROP POLICY IF EXISTS purchase_order_items_insert_purchase ON public.purchase_order_items;
CREATE POLICY purchase_order_items_insert_purchase
    ON public.purchase_order_items FOR INSERT TO authenticated
    WITH CHECK (public.has_purchase_access());

DROP POLICY IF EXISTS purchase_order_items_update_purchase ON public.purchase_order_items;
CREATE POLICY purchase_order_items_update_purchase
    ON public.purchase_order_items FOR UPDATE TO authenticated
    USING (public.has_purchase_access())
    WITH CHECK (public.has_purchase_access());

DROP POLICY IF EXISTS purchase_order_items_delete_purchase ON public.purchase_order_items;
CREATE POLICY purchase_order_items_delete_purchase
    ON public.purchase_order_items FOR DELETE TO authenticated
    USING (public.has_purchase_access());

-- purchase_order_stage_logs policies
DROP POLICY IF EXISTS purchase_order_stage_logs_select_purchase ON public.purchase_order_stage_logs;
CREATE POLICY purchase_order_stage_logs_select_purchase
    ON public.purchase_order_stage_logs FOR SELECT TO authenticated
    USING (public.has_purchase_access());

DROP POLICY IF EXISTS purchase_order_stage_logs_insert_purchase ON public.purchase_order_stage_logs;
CREATE POLICY purchase_order_stage_logs_insert_purchase
    ON public.purchase_order_stage_logs FOR INSERT TO authenticated
    WITH CHECK (public.has_purchase_access());

DROP POLICY IF EXISTS purchase_order_stage_logs_update_purchase ON public.purchase_order_stage_logs;
CREATE POLICY purchase_order_stage_logs_update_purchase
    ON public.purchase_order_stage_logs FOR UPDATE TO authenticated
    USING (public.has_purchase_access())
    WITH CHECK (public.has_purchase_access());

DROP POLICY IF EXISTS purchase_order_stage_logs_delete_purchase ON public.purchase_order_stage_logs;
CREATE POLICY purchase_order_stage_logs_delete_purchase
    ON public.purchase_order_stage_logs FOR DELETE TO authenticated
    USING (public.has_purchase_access());

COMMIT;
