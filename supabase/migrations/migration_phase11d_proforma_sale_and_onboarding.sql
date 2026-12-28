-- ============================================================================
-- PHASE 11D: PROFORMA-TO-SALE LEDGER & SKU ENGINE + LEAD-TO-PARTNER ONBOARDING
-- Target Supabase project: uxstrrdgyqdrcrpqtkwq
-- STRICTLY ADDITIVE & IDEMPOTENT (ZERO DROP TABLE, ZERO TRUNCATE, ZERO DELETE).
-- Safe to run multiple times in Supabase SQL Editor.
--
-- What this migration guarantees:
--   1. Adds conversion traceability & idempotency columns on public.lead_proformas,
--      public.invoices, public.sales, public.leads, and public.customers.
--   2. Enforces DB-level UNIQUE partial indexes on source_proforma_id so a
--      PI/LPI can NEVER be double-converted into duplicate sales or invoices.
--   3. Creates transactional SECURITY DEFINER RPCs:
--      - public.convert_partner_proforma_to_sale(...)
--      - public.onboard_lead_and_convert_proforma(...)
--      populating public.invoices, public.sales, public.invoice_items, AND
--      public.invoice_line_items simultaneously so Party Ledger, Product
--      Increasing/Decreasing SKU Velocity, Rate Memory, and Marg Daily Sync
--      anti-double-count reconciliation work seamlessly.
-- ============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. ADDITIVE TRACEABILITY & IDEMPOTENCY COLUMNS
-- ----------------------------------------------------------------------------
ALTER TABLE IF EXISTS public.lead_proformas
    ADD COLUMN IF NOT EXISTS converted_sale_id UUID,
    ADD COLUMN IF NOT EXISTS converted_invoice_id UUID,
    ADD COLUMN IF NOT EXISTS converted_customer_id UUID REFERENCES public.customers(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS conversion_mode TEXT,
    ADD COLUMN IF NOT EXISTS marg_bill_no TEXT,
    ADD COLUMN IF NOT EXISTS converted_at TIMESTAMPTZ;

DO $$
BEGIN
    IF to_regclass('public.lead_proformas') IS NOT NULL
       AND NOT EXISTS (
           SELECT 1 FROM pg_constraint
            WHERE conname = 'lead_proformas_conversion_mode_check'
              AND conrelid = 'public.lead_proformas'::regclass
       ) THEN
        ALTER TABLE public.lead_proformas
            ADD CONSTRAINT lead_proformas_conversion_mode_check
            CHECK (conversion_mode IS NULL OR conversion_mode IN ('partner_sale', 'lead_onboarding'));
    END IF;
EXCEPTION
    WHEN OTHERS THEN NULL;
END $$;

ALTER TABLE IF EXISTS public.invoices
    ADD COLUMN IF NOT EXISTS source_proforma_id UUID REFERENCES public.lead_proformas(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS is_provisional_crm_sale BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS taxable_amount NUMERIC(14, 2),
    ADD COLUMN IF NOT EXISTS gst_amount NUMERIC(14, 2),
    ADD COLUMN IF NOT EXISTS credit_days INTEGER,
    ADD COLUMN IF NOT EXISTS due_date DATE,
    ADD COLUMN IF NOT EXISTS division TEXT,
    ADD COLUMN IF NOT EXISTS transport_lr TEXT,
    ADD COLUMN IF NOT EXISTS source_tag TEXT,
    ADD COLUMN IF NOT EXISTS reconciliation_source TEXT NOT NULL DEFAULT 'CRM',
    ADD COLUMN IF NOT EXISTS marg_voucher_ref TEXT,
    ADD COLUMN IF NOT EXISTS is_demo BOOLEAN NOT NULL DEFAULT FALSE;

CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_invoice_source_proforma
    ON public.invoices (source_proforma_id)
    WHERE source_proforma_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_invoices_customer_provisional
    ON public.invoices (customer_id, is_provisional_crm_sale, date DESC)
    WHERE is_provisional_crm_sale = TRUE;

ALTER TABLE IF EXISTS public.sales
    ADD COLUMN IF NOT EXISTS source_proforma_id UUID REFERENCES public.lead_proformas(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS is_provisional_crm_sale BOOLEAN NOT NULL DEFAULT FALSE;

CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_sale_source_proforma
    ON public.sales (source_proforma_id)
    WHERE source_proforma_id IS NOT NULL;

ALTER TABLE IF EXISTS public.leads
    ADD COLUMN IF NOT EXISTS converted_customer_id UUID REFERENCES public.customers(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS converted_at TIMESTAMPTZ;

-- Safe non-destructive backfill for existing already-converted leads
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'leads' AND column_name = 'converted_client_id'
    ) THEN
        UPDATE public.leads
           SET converted_customer_id = converted_client_id
         WHERE converted_customer_id IS NULL
           AND converted_client_id IS NOT NULL;
    END IF;
END $$;

ALTER TABLE IF EXISTS public.customers
    ADD COLUMN IF NOT EXISTS last_order_date DATE;

-- ----------------------------------------------------------------------------
-- 2. TRANSACTIONAL RPC 1: CONVERT PARTNER PROFORMA (PI) -> SALE, LEDGER & SKUs
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.convert_partner_proforma_to_sale(
    p_proforma_id UUID,
    p_sale_date DATE DEFAULT CURRENT_DATE,
    p_marg_bill_no TEXT DEFAULT NULL,
    p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_caller_email TEXT := LOWER(COALESCE(auth.jwt() ->> 'email', ''));
    v_is_super_admin BOOLEAN := FALSE;
    v_caller_ws TEXT := '';
    v_caller_active BOOLEAN := FALSE;
    v_caller_status TEXT := '';
    v_actor_name TEXT := 'Sales Team';
    v_pi public.lead_proformas%ROWTYPE;
    v_cust public.customers%ROWTYPE;
    v_effective_ws TEXT;
    v_sale_date DATE := COALESCE(p_sale_date, CURRENT_DATE);
    v_marg_bill TEXT := NULLIF(TRIM(COALESCE(p_marg_bill_no, '')), '');
    v_is_provisional BOOLEAN := (NULLIF(TRIM(COALESCE(p_marg_bill_no, '')), '') IS NULL);
    v_invoice_no TEXT;
    v_invoice_id UUID;
    v_sale_id UUID;
    v_grand_total NUMERIC(14, 2) := 0;
    v_taxable NUMERIC(14, 2) := 0;
    v_gst_total NUMERIC(14, 2) := 0;
    v_sku_count INTEGER := 0;
    v_item JSONB;
    v_brand_name TEXT;
    v_packing TEXT;
    v_qty NUMERIC(12, 2);
    v_free_qty NUMERIC(12, 2);
    v_rate NUMERIC(12, 2);
    v_disc_pct NUMERIC(6, 2);
    v_gst_pct NUMERIC(6, 2);
    v_line_total NUMERIC(14, 2);
    v_item_prod_id UUID;
    v_valid_prod_id UUID;
    v_new_last_date DATE;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required to convert a proforma to a sale';
    END IF;

    v_is_super_admin := public.is_super_admin_user() OR v_caller_email = 'mirmehrajahmad31@gmail.com';

    IF NOT v_is_super_admin THEN
        SELECT LOWER(COALESCE(to_jsonb(ur)->>'workspace_access', to_jsonb(ur)->>'portal_access', 'partner_crm')),
               COALESCE((to_jsonb(ur)->>'is_active')::BOOLEAN, TRUE),
               LOWER(COALESCE(to_jsonb(ur)->>'status', 'approved')),
               COALESCE(
                   NULLIF(TRIM(to_jsonb(ur)->>'display_name'), ''),
                   NULLIF(TRIM(to_jsonb(ur)->>'name'), ''),
                   NULLIF(TRIM(ur.email), ''),
                   'Sales Team'
               )
          INTO v_caller_ws, v_caller_active, v_caller_status, v_actor_name
          FROM public.user_roles ur
         WHERE ur.user_id = v_uid
         LIMIT 1;

        IF NOT FOUND OR NOT v_caller_active OR v_caller_status <> 'approved' THEN
            RAISE EXCEPTION 'Active approved CRM role is required';
        END IF;

        IF v_caller_ws NOT IN ('partner_crm', 'both') THEN
            RAISE EXCEPTION 'Partner CRM workspace access is required to convert Partner Proformas';
        END IF;
    ELSE
        SELECT COALESCE(
                   NULLIF(TRIM(to_jsonb(ur)->>'display_name'), ''),
                   NULLIF(TRIM(to_jsonb(ur)->>'name'), ''),
                   'Super Admin'
               )
          INTO v_actor_name
          FROM public.user_roles ur
         WHERE ur.user_id = v_uid
         LIMIT 1;
        v_actor_name := COALESCE(v_actor_name, 'Super Admin');
    END IF;

    SELECT * INTO v_pi
      FROM public.lead_proformas
     WHERE id = p_proforma_id
       AND deleted_at IS NULL
     FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Proforma % not found or archived', p_proforma_id;
    END IF;

    v_effective_ws := CASE
        WHEN COALESCE(v_pi.workspace, '') IN ('partner_crm', 'acquisition') THEN v_pi.workspace
        WHEN v_pi.customer_id IS NOT NULL THEN 'partner_crm'
        WHEN v_pi.lead_id IS NOT NULL OR UPPER(COALESCE(v_pi.proforma_number, '')) LIKE 'LPI-%' OR COALESCE(v_pi.entity_context, '') = 'LEAD' THEN 'acquisition'
        ELSE 'partner_crm'
    END;

    IF v_effective_ws <> 'partner_crm' THEN
        RAISE EXCEPTION 'Proforma % belongs to Growth Acquisition workspace — use Lead Onboarding Conversion instead', v_pi.proforma_number;
    END IF;

    IF v_pi.status = 'Cancelled' THEN
        RAISE EXCEPTION 'Cancelled proforma % cannot be converted to a sale', v_pi.proforma_number;
    END IF;

    IF v_pi.status = 'Converted'
       OR v_pi.converted_sale_id IS NOT NULL
       OR v_pi.converted_invoice_id IS NOT NULL
       OR EXISTS (SELECT 1 FROM public.invoices inv WHERE inv.source_proforma_id = p_proforma_id)
       OR EXISTS (SELECT 1 FROM public.sales sl WHERE sl.source_proforma_id = p_proforma_id) THEN
        RAISE EXCEPTION 'Proforma % has already been converted to a sale', v_pi.proforma_number;
    END IF;

    IF v_pi.customer_id IS NULL THEN
        RAISE EXCEPTION 'Partner Proforma % must be linked to an existing Franchise Partner before converting to a sale', v_pi.proforma_number;
    END IF;

    IF COALESCE(jsonb_array_length(COALESCE(v_pi.items_json, '[]'::jsonb)), 0) = 0 THEN
        RAISE EXCEPTION 'Proforma % has no product rows to bill', v_pi.proforma_number;
    END IF;

    SELECT * INTO v_cust
      FROM public.customers
     WHERE id = v_pi.customer_id
     FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Linked Franchise Partner % not found', v_pi.customer_id;
    END IF;

    v_grand_total := ROUND(COALESCE(v_pi.grand_total, 0), 2);
    v_taxable := ROUND(COALESCE(v_pi.taxable_amount, 0), 2);
    v_gst_total := ROUND(COALESCE(v_pi.cgst_amount, 0) + COALESCE(v_pi.sgst_amount, 0) + COALESCE(v_pi.igst_amount, 0) + COALESCE(v_pi.freight_gst_amount, 0), 2);
    v_invoice_no := COALESCE(v_marg_bill, v_pi.proforma_number);

    INSERT INTO public.invoices (
        customer_id,
        invoice_no,
        date,
        total_amount,
        taxable_amount,
        gst_amount,
        transport_lr,
        source_tag,
        reconciliation_source,
        marg_voucher_ref,
        source_proforma_id,
        is_provisional_crm_sale,
        is_demo,
        created_at
    ) VALUES (
        v_pi.customer_id,
        v_invoice_no,
        v_sale_date,
        v_grand_total,
        v_taxable,
        v_gst_total,
        NULLIF(TRIM(COALESCE(v_pi.freight_note, '')), ''),
        CASE WHEN v_is_provisional THEN 'CRM Proforma Sale' ELSE 'Marg ERP Import' END,
        CASE WHEN v_is_provisional THEN 'CRM' ELSE 'MARG_RECONCILED' END,
        v_marg_bill,
        v_pi.id,
        v_is_provisional,
        COALESCE(v_pi.is_demo, FALSE),
        NOW()
    )
    RETURNING id INTO v_invoice_id;

    INSERT INTO public.sales (
        customer_id,
        amount,
        date,
        source_proforma_id,
        is_provisional_crm_sale
    ) VALUES (
        v_pi.customer_id,
        v_grand_total,
        v_sale_date,
        v_pi.id,
        v_is_provisional
    )
    RETURNING id INTO v_sale_id;

    -- Insert line items into BOTH invoice_items (velocity/analytics) and invoice_line_items (billing history/rate memory)
    FOR v_item IN
        SELECT elem FROM jsonb_array_elements(COALESCE(v_pi.items_json, '[]'::jsonb)) AS elem
    LOOP
        v_qty := COALESCE((v_item->>'qty')::NUMERIC, 0);
        IF v_qty <= 0 THEN
            CONTINUE;
        END IF;

        v_sku_count := v_sku_count + 1;
        v_brand_name := COALESCE(NULLIF(TRIM(v_item->>'brandName'), ''), 'Pharma SKU');
        v_packing := COALESCE(NULLIF(TRIM(v_item->>'packing'), ''), '10x10');
        v_free_qty := GREATEST(0, COALESCE((v_item->>'freeQty')::NUMERIC, 0));
        v_rate := GREATEST(0, COALESCE((v_item->>'appliedRate')::NUMERIC, (v_item->>'standardRate')::NUMERIC, 0));
        v_disc_pct := GREATEST(0, COALESCE((v_item->>'discountPct')::NUMERIC, 0));
        v_gst_pct := GREATEST(0, COALESCE((v_item->>'gstPct')::NUMERIC, 5));
        v_line_total := ROUND(COALESCE((v_item->>'lineTotal')::NUMERIC, (v_item->>'taxableAmount')::NUMERIC, v_qty * v_rate), 2);

        v_valid_prod_id := NULL;
        IF COALESCE(TRIM(v_item->>'productId'), '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
            v_item_prod_id := (v_item->>'productId')::UUID;
            SELECT p.id INTO v_valid_prod_id FROM public.products p WHERE p.id = v_item_prod_id LIMIT 1;
        END IF;
        IF v_valid_prod_id IS NULL THEN
            SELECT p.id INTO v_valid_prod_id
              FROM public.products p
             WHERE LOWER(TRIM(p.brand_name)) = LOWER(TRIM(v_brand_name))
             LIMIT 1;
        END IF;

        INSERT INTO public.invoice_items (
            invoice_id,
            product_name,
            pack,
            quantity,
            rate,
            amount
        ) VALUES (
            v_invoice_id,
            v_brand_name,
            v_packing,
            v_qty,
            ROUND(v_rate * (1 - v_disc_pct / 100.0), 2),
            ROUND(COALESCE((v_item->>'taxableAmount')::NUMERIC, v_qty * v_rate * (1 - v_disc_pct / 100.0)), 2)
        );

        INSERT INTO public.invoice_line_items (
            invoice_id,
            customer_id,
            product_id,
            brand_name,
            qty,
            free_qty,
            rate,
            discount_pct,
            gst_pct,
            line_total,
            is_demo
        ) VALUES (
            v_invoice_id,
            v_pi.customer_id,
            v_valid_prod_id,
            v_brand_name,
            v_qty,
            v_free_qty,
            v_rate,
            v_disc_pct,
            v_gst_pct,
            v_line_total,
            COALESCE(v_pi.is_demo, FALSE)
        );
    END LOOP;

    v_new_last_date := GREATEST(COALESCE(v_cust.last_order_date, v_sale_date), v_sale_date);

    UPDATE public.customers
       SET outstanding_balance = COALESCE(outstanding_balance, 0) + v_grand_total,
           sales_this_month = CASE
               WHEN DATE_TRUNC('month', v_sale_date::timestamp) = DATE_TRUNC('month', CURRENT_DATE::timestamp)
               THEN COALESCE(sales_this_month, 0) + v_grand_total
               ELSE COALESCE(sales_this_month, 0)
           END,
           last_order_date = v_new_last_date,
           days_since_last_order = GREATEST(0, (CURRENT_DATE - v_new_last_date)),
           last_updated = NOW()
     WHERE id = v_pi.customer_id;

    INSERT INTO public.remarks (customer_id, remark, "user", timestamp, sentiment)
    VALUES (
        v_pi.customer_id,
        FORMAT('SALE · Converted Proforma %s → %s for ₹%s (%s SKUs · %s)%s',
            v_pi.proforma_number,
            v_invoice_no,
            TO_CHAR(v_grand_total, 'FM99,99,99,990'),
            v_sku_count,
            CASE WHEN v_is_provisional THEN 'Provisional CRM Sale' ELSE 'Marg Bill Linked' END,
            CASE WHEN NULLIF(TRIM(COALESCE(p_notes, '')), '') IS NOT NULL THEN ' · ' || TRIM(p_notes) ELSE '' END
        ),
        v_actor_name,
        NOW(),
        'Positive'
    );

    UPDATE public.lead_proformas
       SET status = 'Converted',
           converted_sale_id = v_sale_id,
           converted_invoice_id = v_invoice_id,
           converted_customer_id = v_pi.customer_id,
           conversion_mode = 'partner_sale',
           marg_bill_no = v_marg_bill,
           converted_at = NOW(),
           updated_at = NOW()
     WHERE id = v_pi.id;

    RETURN jsonb_build_object(
        'success', TRUE,
        'sale_id', v_sale_id,
        'invoice_id', v_invoice_id,
        'customer_id', v_pi.customer_id,
        'proforma_no', v_pi.proforma_number,
        'invoice_no', v_invoice_no,
        'is_provisional', v_is_provisional,
        'grand_total', v_grand_total,
        'sku_count', v_sku_count
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.convert_partner_proforma_to_sale(UUID, DATE, TEXT, TEXT) TO authenticated;

-- ----------------------------------------------------------------------------
-- 3. TRANSACTIONAL RPC 2: ONBOARD ACQUISITION LEAD + OPTIONAL LPI SALE/LEDGER
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.onboard_lead_and_convert_proforma(
    p_lead_id UUID,
    p_proforma_id UUID DEFAULT NULL,
    p_firm_name TEXT DEFAULT NULL,
    p_contact_name TEXT DEFAULT NULL,
    p_phone TEXT DEFAULT NULL,
    p_email TEXT DEFAULT NULL,
    p_address TEXT DEFAULT NULL,
    p_city TEXT DEFAULT NULL,
    p_state TEXT DEFAULT NULL,
    p_dl_20b TEXT DEFAULT NULL,
    p_dl_21b TEXT DEFAULT NULL,
    p_gstin TEXT DEFAULT NULL,
    p_is_monopoly BOOLEAN DEFAULT FALSE,
    p_monopoly_districts JSONB DEFAULT '[]'::jsonb,
    p_assigned_executive_id UUID DEFAULT NULL,
    p_assigned_executive_name TEXT DEFAULT NULL,
    p_sale_date DATE DEFAULT CURRENT_DATE,
    p_marg_bill_no TEXT DEFAULT NULL,
    p_override_conflict BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_caller_email TEXT := LOWER(COALESCE(auth.jwt() ->> 'email', ''));
    v_is_super_admin BOOLEAN := FALSE;
    v_is_admin BOOLEAN := FALSE;
    v_caller_role TEXT := '';
    v_caller_ent_role TEXT := '';
    v_caller_ws TEXT := '';
    v_caller_active BOOLEAN := FALSE;
    v_caller_status TEXT := '';
    v_actor_name TEXT := 'Acquisition Team';
    v_lead public.leads%ROWTYPE;
    v_pi public.lead_proformas%ROWTYPE;
    v_has_pi BOOLEAN := FALSE;
    v_firm_name TEXT;
    v_contact_name TEXT;
    v_phone TEXT;
    v_email TEXT;
    v_city TEXT;
    v_state TEXT;
    v_primary_district TEXT := '';
    v_gstin TEXT := UPPER(TRIM(COALESCE(p_gstin, '')));
    v_dl20b TEXT;
    v_dl21b TEXT;
    v_lock_type TEXT := CASE WHEN COALESCE(p_is_monopoly, FALSE) THEN 'Monopoly' ELSE 'Non-Monopoly' END;
    v_exec_name TEXT;
    v_districts_list JSONB := '[]'::jsonb;
    v_dist_elem JSONB;
    v_d_state TEXT;
    v_d_name TEXT;
    v_conflict_client TEXT;
    v_new_customer_id UUID;
    v_sale_id UUID;
    v_invoice_id UUID;
    v_sale_date DATE := COALESCE(p_sale_date, CURRENT_DATE);
    v_marg_bill TEXT := NULLIF(TRIM(COALESCE(p_marg_bill_no, '')), '');
    v_is_provisional BOOLEAN := (NULLIF(TRIM(COALESCE(p_marg_bill_no, '')), '') IS NULL);
    v_invoice_no TEXT;
    v_grand_total NUMERIC(14, 2) := 0;
    v_taxable NUMERIC(14, 2) := 0;
    v_gst_total NUMERIC(14, 2) := 0;
    v_sku_count INTEGER := 0;
    v_tags TEXT[];
    v_item JSONB;
    v_brand_name TEXT;
    v_packing TEXT;
    v_qty NUMERIC(12, 2);
    v_free_qty NUMERIC(12, 2);
    v_rate NUMERIC(12, 2);
    v_disc_pct NUMERIC(6, 2);
    v_gst_pct NUMERIC(6, 2);
    v_line_total NUMERIC(14, 2);
    v_item_prod_id UUID;
    v_valid_prod_id UUID;
    v_act RECORD;
    v_district_names TEXT[] := ARRAY[]::TEXT[];
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required to onboard a lead';
    END IF;

    v_is_super_admin := public.is_super_admin_user() OR v_caller_email = 'mirmehrajahmad31@gmail.com';

    SELECT LOWER(COALESCE(ur.role::text, '')),
           LOWER(COALESCE(ur.enterprise_role::text, '')),
           LOWER(COALESCE(to_jsonb(ur)->>'workspace_access', to_jsonb(ur)->>'portal_access', 'partner_crm')),
           COALESCE((to_jsonb(ur)->>'is_active')::BOOLEAN, TRUE),
           LOWER(COALESCE(to_jsonb(ur)->>'status', 'approved')),
           COALESCE(
               NULLIF(TRIM(to_jsonb(ur)->>'display_name'), ''),
               NULLIF(TRIM(to_jsonb(ur)->>'name'), ''),
               NULLIF(TRIM(ur.email), ''),
               'Acquisition Team'
           )
      INTO v_caller_role, v_caller_ent_role, v_caller_ws, v_caller_active, v_caller_status, v_actor_name
      FROM public.user_roles ur
     WHERE ur.user_id = v_uid
     LIMIT 1;

    IF NOT v_is_super_admin THEN
        IF NOT FOUND OR NOT v_caller_active OR v_caller_status <> 'approved' THEN
            RAISE EXCEPTION 'Active approved CRM role is required';
        END IF;
        IF v_caller_ws NOT IN ('leads_acquisition', 'both') THEN
            RAISE EXCEPTION 'Growth & Acquisition workspace access is required to onboard leads';
        END IF;
    ELSE
        v_actor_name := COALESCE(v_actor_name, 'Super Admin');
    END IF;

    v_is_admin := v_is_super_admin OR v_caller_role IN ('admin', 'manager') OR v_caller_ent_role IN ('super_admin', 'sales_manager');

    SELECT * INTO v_lead
      FROM public.leads
     WHERE id = p_lead_id
     FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Lead % not found', p_lead_id;
    END IF;

    IF v_lead.stage = 'Converted'
       OR v_lead.converted_customer_id IS NOT NULL
       OR v_lead.converted_client_id IS NOT NULL THEN
        RAISE EXCEPTION 'Lead % (%) has already been converted to Partner CRM', v_lead.firm_name, v_lead.lead_code;
    END IF;

    IF p_proforma_id IS NOT NULL THEN
        SELECT * INTO v_pi
          FROM public.lead_proformas
         WHERE id = p_proforma_id
           AND deleted_at IS NULL
         FOR UPDATE;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Lead Proforma % not found or archived', p_proforma_id;
        END IF;

        IF COALESCE(v_pi.workspace, 'acquisition') <> 'acquisition'
           AND COALESCE(v_pi.entity_context, 'LEAD') <> 'LEAD'
           AND UPPER(COALESCE(v_pi.proforma_number, '')) NOT LIKE 'LPI-%' THEN
            RAISE EXCEPTION 'Proforma % is not an Acquisition LPI quote', v_pi.proforma_number;
        END IF;

        IF v_pi.status = 'Cancelled' THEN
            RAISE EXCEPTION 'Cancelled quote % cannot be converted', v_pi.proforma_number;
        END IF;

        IF v_pi.status = 'Converted'
           OR v_pi.converted_sale_id IS NOT NULL
           OR v_pi.converted_invoice_id IS NOT NULL
           OR EXISTS (SELECT 1 FROM public.invoices inv WHERE inv.source_proforma_id = p_proforma_id)
           OR EXISTS (SELECT 1 FROM public.sales sl WHERE sl.source_proforma_id = p_proforma_id) THEN
            RAISE EXCEPTION 'Proforma % has already been converted to a sale', v_pi.proforma_number;
        END IF;

        v_has_pi := TRUE;
    END IF;

    v_firm_name := COALESCE(NULLIF(TRIM(p_firm_name), ''), v_lead.firm_name);
    v_contact_name := COALESCE(NULLIF(TRIM(p_contact_name), ''), v_lead.contact_person, 'Proprietor');
    v_phone := COALESCE(NULLIF(TRIM(p_phone), ''), v_lead.phone_normalized, '');
    v_email := COALESCE(NULLIF(TRIM(p_email), ''), v_lead.email);
    v_city := COALESCE(NULLIF(TRIM(p_city), ''), v_lead.city_town, v_lead.district, '');
    v_state := COALESCE(NULLIF(TRIM(p_state), ''), v_lead.state, '');
    v_dl20b := COALESCE(NULLIF(TRIM(p_dl_20b), ''), v_lead.dl_20b_number, '');
    v_dl21b := COALESCE(NULLIF(TRIM(p_dl_21b), ''), v_lead.dl_21b_number, '');

    IF v_gstin = '' THEN
        v_gstin := UPPER(TRIM(COALESCE(v_lead.gstin, '')));
    END IF;

    IF v_gstin <> '' AND v_gstin !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$' THEN
        RAISE EXCEPTION 'Invalid 15-character GSTIN format (%)', v_gstin;
    END IF;

    IF v_firm_name = '' OR v_state = '' THEN
        RAISE EXCEPTION 'Firm Name and State are required to onboard partner';
    END IF;

    -- Resolve assigned executive name cleanly from user_roles (with explicit ::text safety)
    IF p_assigned_executive_id IS NOT NULL THEN
        SELECT COALESCE(
                   NULLIF(TRIM(to_jsonb(ur)->>'display_name'), ''),
                   NULLIF(TRIM(to_jsonb(ur)->>'name'), ''),
                   NULLIF(TRIM(ur.email), '')
               )
          INTO v_exec_name
          FROM public.user_roles ur
         WHERE ur.user_id = p_assigned_executive_id
         LIMIT 1;
    END IF;
    v_exec_name := COALESCE(NULLIF(TRIM(v_exec_name), ''), NULLIF(TRIM(p_assigned_executive_name), ''), v_lead.assigned_to, v_actor_name);

    -- Normalize multi-district payload (accepts JSON array of strings or { state, district } objects)
    IF jsonb_typeof(COALESCE(p_monopoly_districts, '[]'::jsonb)) = 'array'
       AND jsonb_array_length(COALESCE(p_monopoly_districts, '[]'::jsonb)) > 0 THEN
        v_districts_list := p_monopoly_districts;
    ELSIF NULLIF(TRIM(COALESCE(v_lead.district, v_city)), '') IS NOT NULL THEN
        v_districts_list := jsonb_build_array(
            jsonb_build_object('state', v_state, 'district', COALESCE(NULLIF(TRIM(v_lead.district), ''), v_city))
        );
    END IF;

    -- Validate EVERY requested Monopoly District against active partners
    FOR v_dist_elem IN SELECT elem FROM jsonb_array_elements(v_districts_list) AS elem
    LOOP
        IF jsonb_typeof(v_dist_elem) = 'object' THEN
            v_d_state := COALESCE(NULLIF(TRIM(v_dist_elem->>'state'), ''), v_state);
            v_d_name := TRIM(COALESCE(v_dist_elem->>'district', ''));
        ELSE
            v_d_state := v_state;
            v_d_name := TRIM(BOTH '"' FROM v_dist_elem::TEXT);
        END IF;

        IF v_d_name = '' THEN
            CONTINUE;
        END IF;

        IF v_primary_district = '' THEN
            v_primary_district := v_d_name;
        END IF;
        v_district_names := ARRAY_APPEND(v_district_names, v_d_name);

        IF COALESCE(p_is_monopoly, FALSE) THEN
            v_conflict_client := NULL;

            SELECT COALESCE(NULLIF(TRIM(c.firm_name), ''), c.name)
              INTO v_conflict_client
              FROM public.customer_territories ct
              JOIN public.customers c ON c.id = ct.customer_id
             WHERE COALESCE(c.tier, 'Bronze') <> 'Dead'
               AND LOWER(COALESCE(NULLIF(ct.monopoly_status, ''), to_jsonb(ct)->>'lock_type', 'Non-Monopoly')) = 'monopoly'
               AND LOWER(TRIM(ct.state)) = LOWER(TRIM(v_d_state))
               AND public.normalize_district_key(ct.district) = public.normalize_district_key(v_d_name)
             LIMIT 1;

            IF v_conflict_client IS NULL THEN
                SELECT COALESCE(NULLIF(TRIM(c.firm_name), ''), c.name)
                  INTO v_conflict_client
                  FROM public.customers c
                 WHERE COALESCE(c.tier, 'Bronze') <> 'Dead'
                   AND LOWER(COALESCE(c.monopoly_status, 'Non-Monopoly')) = 'monopoly'
                   AND LOWER(TRIM(c.state)) = LOWER(TRIM(v_d_state))
                   AND public.normalize_district_key(c.district) = public.normalize_district_key(v_d_name)
                 LIMIT 1;
            END IF;

            IF v_conflict_client IS NOT NULL AND NOT (COALESCE(p_override_conflict, FALSE) AND v_is_admin) THEN
                RAISE EXCEPTION 'Territory monopoly conflict: % already holds exclusive monopoly on %, %',
                    v_conflict_client, v_d_name, v_d_state;
            END IF;
        END IF;
    END LOOP;

    v_primary_district := COALESCE(NULLIF(v_primary_district, ''), NULLIF(TRIM(v_lead.district), ''), NULLIF(v_city, ''), v_state);

    v_tags := ARRAY[
        FORMAT('Owner:%s', v_exec_name),
        'CreditLimit:300000',
        'CreditDays:30',
        FORMAT('Source:%s', v_lead.source),
        FORMAT('LeadCode:%s', v_lead.lead_code),
        FORMAT('NewPartnerHandover:%s', TO_CHAR(NOW(), 'YYYY-MM-DD'))
    ];
    IF v_dl20b <> '' THEN
        v_tags := ARRAY_APPEND(v_tags, FORMAT('DL20BNo:%s', v_dl20b));
    END IF;
    IF v_dl21b <> '' THEN
        v_tags := ARRAY_APPEND(v_tags, FORMAT('DL21BNo:%s', v_dl21b));
    END IF;
    IF v_gstin <> '' THEN
        v_tags := ARRAY_APPEND(v_tags, FORMAT('GSTIN:%s', v_gstin));
    END IF;
    IF ARRAY_LENGTH(v_district_names, 1) > 0 THEN
        v_tags := ARRAY_APPEND(v_tags, FORMAT('MonopolyDistricts:%s', ARRAY_TO_STRING(v_district_names, ', ')));
    END IF;
    IF COALESCE(ARRAY_LENGTH(v_lead.interested_segments, 1), 0) > 0 THEN
        v_tags := v_tags || v_lead.interested_segments;
    END IF;

    IF v_has_pi THEN
        v_grand_total := ROUND(COALESCE(v_pi.grand_total, 0), 2);
        v_taxable := ROUND(COALESCE(v_pi.taxable_amount, 0), 2);
        v_gst_total := ROUND(COALESCE(v_pi.cgst_amount, 0) + COALESCE(v_pi.sgst_amount, 0) + COALESCE(v_pi.igst_amount, 0) + COALESCE(v_pi.freight_gst_amount, 0), 2);
        v_invoice_no := COALESCE(v_marg_bill, v_pi.proforma_number);
    END IF;

    -- 1. Create Franchise Partner record in public.customers
    INSERT INTO public.customers (
        name,
        firm_name,
        person_name,
        email,
        contact,
        alternate_contact,
        avatar,
        tier,
        monopoly_status,
        state,
        district,
        city,
        gstin,
        agreement_signed,
        agreement_status,
        covered_divisions,
        monthly_potential,
        preferred_payment_mode,
        sales_this_month,
        avg_6_mo_sales,
        outstanding_balance,
        last_order_date,
        days_since_last_order,
        tags,
        last_updated
    ) VALUES (
        v_firm_name,
        v_firm_name,
        v_contact_name,
        v_email,
        v_phone,
        v_lead.alternate_phone,
        '',
        'Bronze',
        v_lock_type,
        v_state,
        v_primary_district,
        NULLIF(COALESCE(NULLIF(TRIM(p_address), ''), v_city), ''),
        NULLIF(v_gstin, ''),
        TRUE,
        'Signed',
        COALESCE(v_lead.interested_segments, '{}'),
        GREATEST(COALESCE(v_lead.expected_first_order_value, 0), v_grand_total),
        'NEFT',
        CASE
            WHEN v_has_pi AND DATE_TRUNC('month', v_sale_date::timestamp) = DATE_TRUNC('month', CURRENT_DATE::timestamp)
            THEN v_grand_total
            ELSE 0
        END,
        CASE WHEN v_has_pi THEN v_grand_total ELSE 0 END,
        CASE WHEN v_has_pi THEN v_grand_total ELSE 0 END,
        CASE WHEN v_has_pi THEN v_sale_date ELSE NULL END,
        CASE WHEN v_has_pi THEN GREATEST(0, (CURRENT_DATE - v_sale_date)) ELSE NULL END,
        v_tags,
        NOW()
    )
    RETURNING id INTO v_new_customer_id;

    -- 2. Register all Monopoly / Non-Monopoly territories in public.customer_territories
    FOR v_dist_elem IN SELECT elem FROM jsonb_array_elements(v_districts_list) AS elem
    LOOP
        IF jsonb_typeof(v_dist_elem) = 'object' THEN
            v_d_state := COALESCE(NULLIF(TRIM(v_dist_elem->>'state'), ''), v_state);
            v_d_name := TRIM(COALESCE(v_dist_elem->>'district', ''));
        ELSE
            v_d_state := v_state;
            v_d_name := TRIM(BOTH '"' FROM v_dist_elem::TEXT);
        END IF;

        IF v_d_name <> '' THEN
            INSERT INTO public.customer_territories (customer_id, state, district, monopoly_status)
            SELECT v_new_customer_id, v_d_state, v_d_name, v_lock_type
             WHERE NOT EXISTS (
                 SELECT 1 FROM public.customer_territories ct
                  WHERE ct.customer_id = v_new_customer_id
                    AND LOWER(TRIM(ct.state)) = LOWER(TRIM(v_d_state))
                    AND public.normalize_district_key(ct.district) = public.normalize_district_key(v_d_name)
             );
        END IF;
    END LOOP;

    -- Copy pre-conversion lead touchpoints into Partner CRM remarks timeline
    FOR v_act IN
        SELECT activity_type, outcome, notes, performed_by, created_at
          FROM public.lead_activities
         WHERE lead_id = p_lead_id
         ORDER BY created_at ASC
    LOOP
        INSERT INTO public.remarks (customer_id, remark, "user", timestamp, sentiment)
        VALUES (
            v_new_customer_id,
            FORMAT('[Pre-Conversion %s%s] %s',
                v_act.activity_type,
                CASE WHEN v_act.outcome IS NOT NULL THEN ' · ' || v_act.outcome ELSE '' END,
                COALESCE(v_act.notes, 'Touchpoint logged prior to onboarding')
            ),
            COALESCE(v_act.performed_by, v_actor_name),
            v_act.created_at,
            'Positive'
        );
    END LOOP;

    -- Handover remark & welcome follow-up task
    INSERT INTO public.remarks (customer_id, remark, "user", timestamp, sentiment)
    VALUES (
        v_new_customer_id,
        FORMAT('Onboarded from Acquisition (%s · %s): Promoted by %s, assigned to Partner CRM Executive %s · %s in %s, %s%s.',
            v_lead.lead_code,
            v_lead.source,
            v_actor_name,
            v_exec_name,
            v_lock_type,
            COALESCE(NULLIF(ARRAY_TO_STRING(v_district_names, ', '), ''), v_primary_district),
            v_state,
            CASE WHEN v_has_pi THEN FORMAT(' · First Order %s booked (₹%s)', v_invoice_no, TO_CHAR(v_grand_total, 'FM99,99,99,990')) ELSE '' END
        ),
        v_actor_name,
        NOW(),
        'Positive'
    );

    INSERT INTO public.tasks (
        customer_id,
        customer_name,
        task,
        due_date,
        completed,
        task_type,
        priority,
        assigned_executive
    ) VALUES (
        v_new_customer_id,
        v_firm_name,
        FORMAT('[TaskType:General Follow-Up | Priority:High | Exec:%s] New Partner Onboarded — Welcome Call & First Order Setup (%s, %s)',
            v_exec_name,
            v_primary_district,
            v_state
        ),
        NOW() + INTERVAL '4 hours',
        FALSE,
        'General Follow-Up',
        'High',
        v_exec_name
    );

    -- 3. Book linked LPI into Partner Ledger, Sales, and SKU Velocity (when proforma provided)
    IF v_has_pi THEN
        INSERT INTO public.invoices (
            customer_id,
            invoice_no,
            date,
            total_amount,
            taxable_amount,
            gst_amount,
            transport_lr,
            source_tag,
            reconciliation_source,
            marg_voucher_ref,
            source_proforma_id,
            is_provisional_crm_sale,
            is_demo,
            created_at
        ) VALUES (
            v_new_customer_id,
            v_invoice_no,
            v_sale_date,
            v_grand_total,
            v_taxable,
            v_gst_total,
            NULLIF(TRIM(COALESCE(v_pi.freight_note, '')), ''),
            CASE WHEN v_is_provisional THEN 'CRM Proforma Sale' ELSE 'Marg ERP Import' END,
            CASE WHEN v_is_provisional THEN 'CRM' ELSE 'MARG_RECONCILED' END,
            v_marg_bill,
            v_pi.id,
            v_is_provisional,
            COALESCE(v_lead.is_demo, v_pi.is_demo, FALSE),
            NOW()
        )
        RETURNING id INTO v_invoice_id;

        INSERT INTO public.sales (
            customer_id,
            amount,
            date,
            source_proforma_id,
            is_provisional_crm_sale
        ) VALUES (
            v_new_customer_id,
            v_grand_total,
            v_sale_date,
            v_pi.id,
            v_is_provisional
        )
        RETURNING id INTO v_sale_id;

        FOR v_item IN
            SELECT elem FROM jsonb_array_elements(COALESCE(v_pi.items_json, '[]'::jsonb)) AS elem
        LOOP
            v_qty := COALESCE((v_item->>'qty')::NUMERIC, 0);
            IF v_qty <= 0 THEN
                CONTINUE;
            END IF;

            v_sku_count := v_sku_count + 1;
            v_brand_name := COALESCE(NULLIF(TRIM(v_item->>'brandName'), ''), 'Pharma SKU');
            v_packing := COALESCE(NULLIF(TRIM(v_item->>'packing'), ''), '10x10');
            v_free_qty := GREATEST(0, COALESCE((v_item->>'freeQty')::NUMERIC, 0));
            v_rate := GREATEST(0, COALESCE((v_item->>'appliedRate')::NUMERIC, (v_item->>'standardRate')::NUMERIC, 0));
            v_disc_pct := GREATEST(0, COALESCE((v_item->>'discountPct')::NUMERIC, 0));
            v_gst_pct := GREATEST(0, COALESCE((v_item->>'gstPct')::NUMERIC, 5));
            v_line_total := ROUND(COALESCE((v_item->>'lineTotal')::NUMERIC, (v_item->>'taxableAmount')::NUMERIC, v_qty * v_rate), 2);

            v_valid_prod_id := NULL;
            IF COALESCE(TRIM(v_item->>'productId'), '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
                v_item_prod_id := (v_item->>'productId')::UUID;
                SELECT p.id INTO v_valid_prod_id FROM public.products p WHERE p.id = v_item_prod_id LIMIT 1;
            END IF;
            IF v_valid_prod_id IS NULL THEN
                SELECT p.id INTO v_valid_prod_id
                  FROM public.products p
                 WHERE LOWER(TRIM(p.brand_name)) = LOWER(TRIM(v_brand_name))
                 LIMIT 1;
            END IF;

            INSERT INTO public.invoice_items (
                invoice_id,
                product_name,
                pack,
                quantity,
                rate,
                amount
            ) VALUES (
                v_invoice_id,
                v_brand_name,
                v_packing,
                v_qty,
                ROUND(v_rate * (1 - v_disc_pct / 100.0), 2),
                ROUND(COALESCE((v_item->>'taxableAmount')::NUMERIC, v_qty * v_rate * (1 - v_disc_pct / 100.0)), 2)
            );

            INSERT INTO public.invoice_line_items (
                invoice_id,
                customer_id,
                product_id,
                brand_name,
                qty,
                free_qty,
                rate,
                discount_pct,
                gst_pct,
                line_total,
                is_demo
            ) VALUES (
                v_invoice_id,
                v_new_customer_id,
                v_valid_prod_id,
                v_brand_name,
                v_qty,
                v_free_qty,
                v_rate,
                v_disc_pct,
                v_gst_pct,
                v_line_total,
                COALESCE(v_lead.is_demo, v_pi.is_demo, FALSE)
            );
        END LOOP;

        -- 4. Lock Acquisition LPI as Converted while preserving workspace = 'acquisition'
        UPDATE public.lead_proformas
           SET status = 'Converted',
               lead_id = COALESCE(lead_id, p_lead_id),
               converted_customer_id = v_new_customer_id,
               converted_sale_id = v_sale_id,
               converted_invoice_id = v_invoice_id,
               conversion_mode = 'lead_onboarding',
               marg_bill_no = v_marg_bill,
               converted_at = NOW(),
               updated_at = NOW()
         WHERE id = v_pi.id;
    END IF;

    -- Lock Lead as Converted & read-only
    UPDATE public.leads
       SET stage = 'Converted',
           firm_name = v_firm_name,
           contact_person = v_contact_name,
           phone_normalized = COALESCE(NULLIF(v_phone, ''), phone_normalized),
           email = COALESCE(v_email, email),
           state = v_state,
           district = v_primary_district,
           city_town = NULLIF(v_city, ''),
           gstin = COALESCE(NULLIF(v_gstin, ''), gstin),
           dl_20b_number = COALESCE(NULLIF(v_dl20b, ''), dl_20b_number),
           dl_21b_number = COALESCE(NULLIF(v_dl21b, ''), dl_21b_number),
           territory_lock_type = v_lock_type,
           allocated_crm_executive = v_exec_name,
           converted_customer_id = v_new_customer_id,
           converted_client_id = v_new_customer_id,
           converted_at = NOW(),
           converted_by = v_actor_name,
           monopoly_reserved_until = NULL,
           updated_at = NOW()
     WHERE id = p_lead_id;

    INSERT INTO public.lead_activities (lead_id, activity_type, outcome, notes, performed_by, is_demo)
    VALUES (
        p_lead_id,
        'Stage Change',
        'Converted',
        FORMAT('Onboarded to Partner CRM (%s · %s, %s) · Executive: %s%s.',
            v_lock_type,
            COALESCE(NULLIF(ARRAY_TO_STRING(v_district_names, ', '), ''), v_primary_district),
            v_state,
            v_exec_name,
            CASE WHEN v_has_pi THEN FORMAT(' · Booked %s (₹%s, %s SKUs)', v_invoice_no, TO_CHAR(v_grand_total, 'FM99,99,99,990'), v_sku_count) ELSE '' END
        ),
        v_actor_name,
        v_lead.is_demo
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'customer_id', v_new_customer_id,
        'sale_id', v_sale_id,
        'invoice_id', v_invoice_id,
        'lead_id', p_lead_id,
        'proforma_no', CASE WHEN v_has_pi THEN v_pi.proforma_number ELSE NULL END,
        'invoice_no', v_invoice_no,
        'is_provisional', v_is_provisional,
        'grand_total', v_grand_total,
        'sku_count', v_sku_count,
        'assigned_executive_name', v_exec_name
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.onboard_lead_and_convert_proforma(UUID, UUID, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN, JSONB, UUID, TEXT, DATE, TEXT, BOOLEAN) TO authenticated;

COMMIT;
