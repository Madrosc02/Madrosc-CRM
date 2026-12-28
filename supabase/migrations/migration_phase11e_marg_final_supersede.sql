-- ============================================================================
-- PHASE 11E: MARG ERP FINAL AUTHORITY ENGINE (SOFT-SUPERSEDE + UNDO ROLLBACK)
-- Target Supabase project: uxstrrdgyqdrcrpqtkwq
-- STRICTLY ADDITIVE & IDEMPOTENT (ZERO DROP TABLE, ZERO TRUNCATE, ZERO DELETE).
-- Safe to run multiple times in Supabase SQL Editor.
--
-- What this migration establishes:
--   1. Creates `public.marg_sync_batches` audit & rollback table with RLS.
--   2. Adds authoritative source / provisional / soft-supersede columns on:
--        - public.sales
--        - public.invoices
--        - public.invoice_line_items
--        - public.payments
--        - public.lead_proformas (finalized_by_marg tracking)
--      plus partial indexes WHERE is_superseded = FALSE for fast live queries.
--   3. Adds atomic SECURITY DEFINER RPCs:
--        - public.supersede_before_marg_upload(...)
--        - public.finalize_marg_sync_batch(...)
--        - public.rollback_marg_sync_batch(...)
--   4. Updates `convert_partner_proforma_to_sale`, `onboard_lead_and_convert_proforma`,
--      `fetch_top_demanding_products`, `fetch_client_product_billing_summary`,
--      `fetch_client_product_bill_history`, `check_district_monopoly_conflict`,
--      and `fetch_silent_partner_churn_alerts` to respect `is_superseded = FALSE`.
-- ============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- 0. INTERNAL HELPER: AUTHORIZED MARG AUTHORITY ADMIN CHECK (ENUM::TEXT SAFE)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_marg_authority_operator()
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_email TEXT := LOWER(COALESCE(auth.jwt() ->> 'email', ''));
    v_ok BOOLEAN := FALSE;
BEGIN
    IF v_uid IS NULL THEN
        RETURN FALSE;
    END IF;

    IF public.is_super_admin_user() OR v_email = 'mirmehrajahmad31@gmail.com' THEN
        RETURN TRUE;
    END IF;

    SELECT EXISTS (
        SELECT 1
          FROM public.user_roles ur
         WHERE ur.user_id = v_uid
           AND COALESCE((to_jsonb(ur)->>'is_active')::BOOLEAN, TRUE) = TRUE
           AND LOWER(COALESCE(to_jsonb(ur)->>'status', 'approved')) = 'approved'
           AND LOWER(COALESCE(to_jsonb(ur)->>'workspace_access', to_jsonb(ur)->>'portal_access', 'partner_crm')) IN ('partner_crm', 'both')
           AND (
               LOWER(COALESCE(ur.role::text, '')) IN ('admin', 'super_admin', 'manager')
               OR LOWER(COALESCE(ur.enterprise_role::text, '')) IN ('super_admin', 'admin', 'sales_manager', 'partner_crm_admin', 'accountant')
               OR COALESCE((to_jsonb(ur)->'user_authorities'->>'can_upload_marg_ledger')::BOOLEAN, FALSE) = TRUE
           )
    )
    INTO v_ok;

    RETURN COALESCE(v_ok, FALSE);
END;
$$;

GRANT EXECUTE ON FUNCTION public.is_marg_authority_operator() TO authenticated;

-- ----------------------------------------------------------------------------
-- 1. SYNC AUDIT BATCH TABLE (`public.marg_sync_batches`)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.marg_sync_batches (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    uploaded_by UUID,
    uploaded_by_name TEXT,
    file_name TEXT,
    sync_type TEXT NOT NULL
        CHECK (sync_type IN ('sales', 'payments', 'item_sales', 'combined')),
    replace_scope TEXT NOT NULL DEFAULT 'date_window'
        CHECK (replace_scope IN ('date_window', 'all_history')),
    date_from DATE,
    date_to DATE,
    inserted_count INT NOT NULL DEFAULT 0,
    superseded_sales_count INT NOT NULL DEFAULT 0,
    superseded_payments_count INT NOT NULL DEFAULT 0,
    superseded_provisional_count INT NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'completed'
        CHECK (status IN ('completed', 'rolled_back')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    rolled_back_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_marg_sync_batches_created
    ON public.marg_sync_batches (created_at DESC);

ALTER TABLE public.marg_sync_batches ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS marg_sync_batches_select ON public.marg_sync_batches;
CREATE POLICY marg_sync_batches_select
    ON public.marg_sync_batches
    FOR SELECT
    TO authenticated
    USING (public.is_marg_authority_operator());

DROP POLICY IF EXISTS marg_sync_batches_insert ON public.marg_sync_batches;
CREATE POLICY marg_sync_batches_insert
    ON public.marg_sync_batches
    FOR INSERT
    TO authenticated
    WITH CHECK (public.is_marg_authority_operator());

DROP POLICY IF EXISTS marg_sync_batches_update ON public.marg_sync_batches;
CREATE POLICY marg_sync_batches_update
    ON public.marg_sync_batches
    FOR UPDATE
    TO authenticated
    USING (public.is_marg_authority_operator())
    WITH CHECK (public.is_marg_authority_operator());

-- ----------------------------------------------------------------------------
-- 2. NON-DESTRUCTIVE AUTHORITY COLUMNS ON SALES, INVOICES, LINE ITEMS, PAYMENTS
-- ----------------------------------------------------------------------------
ALTER TABLE IF EXISTS public.sales
    ADD COLUMN IF NOT EXISTS data_source TEXT NOT NULL DEFAULT 'marg_erp',
    ADD COLUMN IF NOT EXISTS is_provisional BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS is_superseded BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS sync_batch_id UUID,
    ADD COLUMN IF NOT EXISTS superseded_by_batch_id UUID,
    ADD COLUMN IF NOT EXISTS superseded_at TIMESTAMPTZ;

ALTER TABLE IF EXISTS public.invoices
    ADD COLUMN IF NOT EXISTS data_source TEXT NOT NULL DEFAULT 'marg_erp',
    ADD COLUMN IF NOT EXISTS is_provisional BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS is_superseded BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS sync_batch_id UUID,
    ADD COLUMN IF NOT EXISTS superseded_by_batch_id UUID,
    ADD COLUMN IF NOT EXISTS superseded_at TIMESTAMPTZ;

ALTER TABLE IF EXISTS public.invoice_line_items
    ADD COLUMN IF NOT EXISTS data_source TEXT NOT NULL DEFAULT 'marg_erp',
    ADD COLUMN IF NOT EXISTS is_provisional BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS is_superseded BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS sync_batch_id UUID,
    ADD COLUMN IF NOT EXISTS superseded_by_batch_id UUID,
    ADD COLUMN IF NOT EXISTS superseded_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS sku_source TEXT NOT NULL DEFAULT 'marg_erp';

ALTER TABLE IF EXISTS public.payments
    ADD COLUMN IF NOT EXISTS data_source TEXT NOT NULL DEFAULT 'marg_erp',
    ADD COLUMN IF NOT EXISTS is_provisional BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS is_superseded BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS sync_batch_id UUID,
    ADD COLUMN IF NOT EXISTS superseded_by_batch_id UUID,
    ADD COLUMN IF NOT EXISTS superseded_at TIMESTAMPTZ;

ALTER TABLE IF EXISTS public.lead_proformas
    ADD COLUMN IF NOT EXISTS finalized_by_marg BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS finalized_marg_batch_id UUID,
    ADD COLUMN IF NOT EXISTS finalized_marg_at TIMESTAMPTZ;

-- Safe CHECK constraints (idempotent)
DO $$
DECLARE
    v_tbl TEXT;
    v_con TEXT;
BEGIN
    FOREACH v_tbl IN ARRAY ARRAY['sales', 'invoices', 'invoice_line_items', 'payments']
    LOOP
        IF to_regclass('public.' || v_tbl) IS NOT NULL THEN
            v_con := v_tbl || '_data_source_check';
            IF NOT EXISTS (
                SELECT 1 FROM pg_constraint
                 WHERE conname = v_con
                   AND conrelid = ('public.' || v_tbl)::regclass
            ) THEN
                EXECUTE FORMAT(
                    'ALTER TABLE public.%I ADD CONSTRAINT %I CHECK (data_source IN (''marg_erp'', ''proforma_conversion'', ''manual_crm''))',
                    v_tbl,
                    v_con
                );
            END IF;
        END IF;
    END LOOP;
EXCEPTION
    WHEN OTHERS THEN NULL;
END $$;

-- Non-destructive metadata backfill for existing provisional PI sales & legacy superseded rows
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'invoices' AND column_name = 'source_proforma_id'
    ) THEN
        UPDATE public.invoices
           SET data_source = 'proforma_conversion',
               is_provisional = TRUE
         WHERE source_proforma_id IS NOT NULL
           AND COALESCE(is_provisional_crm_sale, TRUE) = TRUE
           AND data_source = 'marg_erp';

        UPDATE public.invoices
           SET is_superseded = TRUE,
               superseded_at = COALESCE(superseded_at, NOW())
         WHERE reconciliation_source = 'SUPERSEDED_BY_MARG'
           AND is_superseded = FALSE;
    END IF;

    IF EXISTS (
        SELECT 1 FROM information_schema.columns
         WHERE table_schema = 'public' AND table_name = 'sales' AND column_name = 'source_proforma_id'
    ) THEN
        UPDATE public.sales
           SET data_source = 'proforma_conversion',
               is_provisional = TRUE
         WHERE source_proforma_id IS NOT NULL
           AND COALESCE(is_provisional_crm_sale, TRUE) = TRUE
           AND data_source = 'marg_erp';
    END IF;

    IF to_regclass('public.invoice_line_items') IS NOT NULL AND to_regclass('public.invoices') IS NOT NULL THEN
        UPDATE public.invoice_line_items ili
           SET data_source = 'proforma_conversion',
               is_provisional = TRUE,
               sku_source = 'proforma_reference'
          FROM public.invoices inv
         WHERE ili.invoice_id = inv.id
           AND inv.source_proforma_id IS NOT NULL
           AND COALESCE(inv.is_provisional_crm_sale, TRUE) = TRUE
           AND ili.data_source = 'marg_erp';
    END IF;

    IF to_regclass('public.payments') IS NOT NULL THEN
        UPDATE public.payments
           SET is_superseded = TRUE,
               superseded_at = COALESCE(superseded_at, NOW())
         WHERE reconciliation_source = 'SUPERSEDED_BY_MARG'
           AND is_superseded = FALSE;
    END IF;

    IF to_regclass('public.lead_proformas') IS NOT NULL THEN
        UPDATE public.lead_proformas
           SET finalized_by_marg = TRUE,
               finalized_marg_at = COALESCE(finalized_marg_at, converted_at, updated_at)
         WHERE status = 'Converted'
           AND NULLIF(TRIM(COALESCE(marg_bill_no, '')), '') IS NOT NULL
           AND finalized_by_marg = FALSE;
    END IF;
END $$;

-- Partial indexes WHERE is_superseded = FALSE for instant dashboard / ledger / SKU speed
CREATE INDEX IF NOT EXISTS idx_sales_active_cust_date
    ON public.sales (customer_id, date DESC)
    WHERE is_superseded = FALSE;

CREATE INDEX IF NOT EXISTS idx_invoices_active_cust_date
    ON public.invoices (customer_id, date DESC)
    WHERE is_superseded = FALSE;

CREATE INDEX IF NOT EXISTS idx_payments_active_cust_date
    ON public.payments (customer_id, date DESC)
    WHERE is_superseded = FALSE;

CREATE INDEX IF NOT EXISTS idx_invoice_line_items_active_cust
    ON public.invoice_line_items (customer_id, invoice_id)
    WHERE is_superseded = FALSE;

CREATE INDEX IF NOT EXISTS idx_invoices_superseded_batch
    ON public.invoices (superseded_by_batch_id)
    WHERE superseded_by_batch_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_sales_superseded_batch
    ON public.sales (superseded_by_batch_id)
    WHERE superseded_by_batch_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_payments_superseded_batch
    ON public.payments (superseded_by_batch_id)
    WHERE superseded_by_batch_id IS NOT NULL;

-- Refine unique source_proforma_id partial indexes so only active (non-superseded) conversions enforce uniqueness
DROP INDEX IF EXISTS public.idx_unique_invoice_source_proforma;
CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_invoice_source_proforma
    ON public.invoices (source_proforma_id)
    WHERE source_proforma_id IS NOT NULL AND is_superseded = FALSE;

DROP INDEX IF EXISTS public.idx_unique_sale_source_proforma;
CREATE UNIQUE INDEX IF NOT EXISTS idx_unique_sale_source_proforma
    ON public.sales (source_proforma_id)
    WHERE source_proforma_id IS NOT NULL AND is_superseded = FALSE;

-- ----------------------------------------------------------------------------
-- 3. ATOMIC SOFT-SUPERSEDE RPC BEFORE MARG UPLOAD
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.supersede_before_marg_upload(
    p_batch_id UUID,
    p_sync_type TEXT,
    p_replace_scope TEXT DEFAULT 'date_window',
    p_date_from DATE DEFAULT NULL,
    p_date_to DATE DEFAULT NULL,
    p_include_line_items BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_batch public.marg_sync_batches%ROWTYPE;
    v_superseded_sales INT := 0;
    v_superseded_invoices INT := 0;
    v_superseded_payments INT := 0;
    v_superseded_provisional INT := 0;
    v_superseded_line_items INT := 0;
    v_inv_ids UUID[] := '{}'::UUID[];
    v_prov_inv_ids UUID[] := '{}'::UUID[];
    v_pi_ids UUID[] := '{}'::UUID[];
BEGIN
    IF NOT public.is_marg_authority_operator() THEN
        RAISE EXCEPTION 'Approved Partner CRM Admin or Marg Upload Authority required';
    END IF;

    IF p_sync_type NOT IN ('sales', 'payments', 'item_sales', 'combined') THEN
        RAISE EXCEPTION 'Invalid Marg sync type: %', p_sync_type;
    END IF;

    IF p_replace_scope NOT IN ('date_window', 'all_history') THEN
        RAISE EXCEPTION 'Invalid replace scope: %', p_replace_scope;
    END IF;

    IF p_replace_scope = 'date_window' AND (p_date_from IS NULL OR p_date_to IS NULL OR p_date_from > p_date_to) THEN
        RAISE EXCEPTION 'Valid p_date_from and p_date_to are required for date_window overwrite';
    END IF;

    SELECT * INTO v_batch
      FROM public.marg_sync_batches
     WHERE id = p_batch_id
     FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Sync batch % not found', p_batch_id;
    END IF;

    IF v_batch.status = 'rolled_back' THEN
        RAISE EXCEPTION 'Sync batch % is already rolled back', p_batch_id;
    END IF;

    -- A. SALES + INVOICES + LINE ITEMS BRANCH
    IF p_sync_type IN ('sales', 'item_sales', 'combined') THEN
        WITH target_invoices AS (
            SELECT i.id,
                   i.source_proforma_id,
                   (
                       COALESCE(i.is_provisional, FALSE) = TRUE
                       OR COALESCE(i.is_provisional_crm_sale, FALSE) = TRUE
                       OR COALESCE(i.data_source, 'marg_erp') = 'proforma_conversion'
                   ) AS is_prov
              FROM public.invoices i
             WHERE COALESCE(i.is_superseded, FALSE) = FALSE
               AND COALESCE(i.is_demo, FALSE) = FALSE
               AND (
                   p_replace_scope = 'all_history'
                   OR (i.date::date >= p_date_from AND i.date::date <= p_date_to)
                   OR (
                       (
                           COALESCE(i.is_provisional, FALSE) = TRUE
                           OR COALESCE(i.is_provisional_crm_sale, FALSE) = TRUE
                           OR COALESCE(i.data_source, 'marg_erp') = 'proforma_conversion'
                       )
                       AND i.date::date <= p_date_to
                   )
               )
        ),
        upd_inv AS (
            UPDATE public.invoices inv
               SET is_superseded = TRUE,
                   superseded_by_batch_id = p_batch_id,
                   superseded_at = NOW(),
                   reconciliation_source = 'SUPERSEDED_BY_MARG'
              FROM target_invoices ti
             WHERE inv.id = ti.id
             RETURNING ti.id, ti.source_proforma_id, ti.is_prov
        )
        SELECT COALESCE(ARRAY_AGG(id), '{}'::UUID[]),
               COALESCE(ARRAY_AGG(id) FILTER (WHERE is_prov = TRUE), '{}'::UUID[]),
               COALESCE(ARRAY_AGG(source_proforma_id) FILTER (WHERE source_proforma_id IS NOT NULL), '{}'::UUID[]),
               COUNT(*),
               COUNT(*) FILTER (WHERE is_prov = TRUE)
          INTO v_inv_ids, v_prov_inv_ids, v_pi_ids, v_superseded_invoices, v_superseded_provisional
          FROM upd_inv;

        WITH upd_sales AS (
            UPDATE public.sales s
               SET is_superseded = TRUE,
                   superseded_by_batch_id = p_batch_id,
                   superseded_at = NOW()
             WHERE COALESCE(s.is_superseded, FALSE) = FALSE
               AND (
                   p_replace_scope = 'all_history'
                   OR (s.date::date >= p_date_from AND s.date::date <= p_date_to)
                   OR (
                       (
                           COALESCE(s.is_provisional, FALSE) = TRUE
                           OR COALESCE(s.is_provisional_crm_sale, FALSE) = TRUE
                           OR COALESCE(s.data_source, 'marg_erp') = 'proforma_conversion'
                       )
                       AND s.date::date <= p_date_to
                   )
               )
             RETURNING (
                 COALESCE(s.is_provisional, FALSE) = TRUE
                 OR COALESCE(s.is_provisional_crm_sale, FALSE) = TRUE
                 OR COALESCE(s.data_source, 'marg_erp') = 'proforma_conversion'
             ) AS is_prov
        )
        SELECT COUNT(*) INTO v_superseded_sales FROM upd_sales;

        IF v_superseded_provisional = 0 AND v_superseded_sales > 0 THEN
            SELECT COUNT(*) INTO v_superseded_provisional
              FROM public.sales s
             WHERE s.superseded_by_batch_id = p_batch_id
               AND (
                   COALESCE(s.is_provisional, FALSE) = TRUE
                   OR COALESCE(s.is_provisional_crm_sale, FALSE) = TRUE
                   OR COALESCE(s.data_source, 'marg_erp') = 'proforma_conversion'
               );
        END IF;

        -- Line-item supersede rule:
        --   - Itemized upload: supersede all active line items on replaced invoices.
        --   - Summary/voucher-only upload: supersede Marg line items on replaced invoices,
        --     and preserve provisional PI SKU links flagged `sku_source = 'proforma_reference'`
        --     so Increasing/Decreasing Product Velocity never goes blank before itemized Marg sync.
        IF COALESCE(ARRAY_LENGTH(v_inv_ids, 1), 0) > 0 THEN
            IF COALESCE(p_include_line_items, FALSE) = TRUE THEN
                WITH upd_li AS (
                    UPDATE public.invoice_line_items ili
                       SET is_superseded = TRUE,
                           superseded_by_batch_id = p_batch_id,
                           superseded_at = NOW()
                     WHERE ili.invoice_id = ANY(v_inv_ids)
                       AND COALESCE(ili.is_superseded, FALSE) = FALSE
                     RETURNING ili.id
                )
                SELECT COUNT(*) INTO v_superseded_line_items FROM upd_li;
            ELSE
                WITH upd_marg_li AS (
                    UPDATE public.invoice_line_items ili
                       SET is_superseded = TRUE,
                           superseded_by_batch_id = p_batch_id,
                           superseded_at = NOW()
                     WHERE ili.invoice_id = ANY(v_inv_ids)
                       AND COALESCE(ili.is_superseded, FALSE) = FALSE
                       AND COALESCE(ili.data_source, 'marg_erp') = 'marg_erp'
                     RETURNING ili.id
                )
                SELECT COUNT(*) INTO v_superseded_line_items FROM upd_marg_li;

                IF COALESCE(ARRAY_LENGTH(v_prov_inv_ids, 1), 0) > 0 THEN
                    UPDATE public.invoice_line_items ili
                       SET sku_source = 'proforma_reference'
                     WHERE ili.invoice_id = ANY(v_prov_inv_ids)
                       AND COALESCE(ili.is_superseded, FALSE) = FALSE
                       AND COALESCE(ili.data_source, 'marg_erp') = 'proforma_conversion';
                END IF;
            END IF;
        END IF;

        -- Upgrade linked converted Proformas cleanly to "Finalized by Marg"
        IF COALESCE(ARRAY_LENGTH(v_pi_ids, 1), 0) > 0 THEN
            UPDATE public.lead_proformas lp
               SET finalized_by_marg = TRUE,
                   finalized_marg_batch_id = p_batch_id,
                   finalized_marg_at = NOW(),
                   updated_at = NOW()
             WHERE lp.id = ANY(v_pi_ids);
        END IF;
    END IF;

    -- B. PAYMENTS / RECEIPTS BRANCH
    IF p_sync_type IN ('payments', 'combined') THEN
        WITH upd_pay AS (
            UPDATE public.payments p
               SET is_superseded = TRUE,
                   superseded_by_batch_id = p_batch_id,
                   superseded_at = NOW(),
                   reconciliation_source = 'SUPERSEDED_BY_MARG'
             WHERE COALESCE(p.is_superseded, FALSE) = FALSE
               AND COALESCE(p.is_demo, FALSE) = FALSE
               AND (
                   p_replace_scope = 'all_history'
                   OR (p.date::date >= p_date_from AND p.date::date <= p_date_to)
                   OR (
                       (
                           COALESCE(p.is_provisional, FALSE) = TRUE
                           OR COALESCE(p.is_provisional_crm_sale, FALSE) = TRUE
                           OR COALESCE(p.data_source, 'marg_erp') = 'proforma_conversion'
                       )
                       AND p.date::date <= p_date_to
                   )
               )
             RETURNING p.id
        )
        SELECT COUNT(*) INTO v_superseded_payments FROM upd_pay;
    END IF;

    UPDATE public.marg_sync_batches
       SET superseded_sales_count = GREATEST(v_superseded_sales, v_superseded_invoices),
           superseded_payments_count = v_superseded_payments,
           superseded_provisional_count = v_superseded_provisional
     WHERE id = p_batch_id;

    RETURN jsonb_build_object(
        'success', TRUE,
        'batch_id', p_batch_id,
        'superseded_sales', GREATEST(v_superseded_sales, v_superseded_invoices),
        'superseded_invoices', v_superseded_invoices,
        'superseded_payments', v_superseded_payments,
        'superseded_provisional', v_superseded_provisional,
        'superseded_line_items', v_superseded_line_items
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.supersede_before_marg_upload(UUID, TEXT, TEXT, DATE, DATE, BOOLEAN) TO authenticated;

-- ----------------------------------------------------------------------------
-- 4. BATCH FINALIZER (SETS EXACT INSERTED COUNT AFTER MARG UPLOAD)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.finalize_marg_sync_batch(
    p_batch_id UUID,
    p_inserted_count INT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF NOT public.is_marg_authority_operator() THEN
        RAISE EXCEPTION 'Approved Partner CRM Admin or Marg Upload Authority required';
    END IF;

    UPDATE public.marg_sync_batches
       SET inserted_count = GREATEST(0, COALESCE(p_inserted_count, 0))
     WHERE id = p_batch_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.finalize_marg_sync_batch(UUID, INT) TO authenticated;

-- ----------------------------------------------------------------------------
-- 5. ATOMIC 1-CLICK UNDO / ROLLBACK RPC (SAFETY NET)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.rollback_marg_sync_batch(
    p_batch_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_batch public.marg_sync_batches%ROWTYPE;
    v_removed_sales INT := 0;
    v_removed_invoices INT := 0;
    v_removed_payments INT := 0;
    v_restored_sales INT := 0;
    v_restored_invoices INT := 0;
    v_restored_payments INT := 0;
    v_restored_line_items INT := 0;
BEGIN
    IF NOT public.is_marg_authority_operator() THEN
        RAISE EXCEPTION 'Approved Partner CRM Admin or Super Admin required to rollback Marg sync batch';
    END IF;

    SELECT * INTO v_batch
      FROM public.marg_sync_batches
     WHERE id = p_batch_id
     FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Marg sync batch % not found', p_batch_id;
    END IF;

    IF v_batch.status = 'rolled_back' THEN
        RAISE EXCEPTION 'Marg sync batch % was already rolled back', p_batch_id;
    END IF;

    -- 1. Hide rows inserted by this batch
    WITH rem_li AS (
        UPDATE public.invoice_line_items
           SET is_superseded = TRUE,
               superseded_by_batch_id = p_batch_id,
               superseded_at = NOW()
         WHERE sync_batch_id = p_batch_id
           AND COALESCE(is_superseded, FALSE) = FALSE
         RETURNING id
    ),
    rem_inv AS (
        UPDATE public.invoices
           SET is_superseded = TRUE,
               superseded_by_batch_id = p_batch_id,
               superseded_at = NOW(),
               reconciliation_source = 'SUPERSEDED_BY_MARG'
         WHERE sync_batch_id = p_batch_id
           AND COALESCE(is_superseded, FALSE) = FALSE
         RETURNING id
    ),
    rem_sal AS (
        UPDATE public.sales
           SET is_superseded = TRUE,
               superseded_by_batch_id = p_batch_id,
               superseded_at = NOW()
         WHERE sync_batch_id = p_batch_id
           AND COALESCE(is_superseded, FALSE) = FALSE
         RETURNING id
    ),
    rem_pay AS (
        UPDATE public.payments
           SET is_superseded = TRUE,
               superseded_by_batch_id = p_batch_id,
               superseded_at = NOW(),
               reconciliation_source = 'SUPERSEDED_BY_MARG'
         WHERE sync_batch_id = p_batch_id
           AND COALESCE(is_superseded, FALSE) = FALSE
         RETURNING id
    )
    SELECT (SELECT COUNT(*) FROM rem_inv),
           (SELECT COUNT(*) FROM rem_sal),
           (SELECT COUNT(*) FROM rem_pay)
      INTO v_removed_invoices, v_removed_sales, v_removed_payments;

    -- 2. Restore prior rows superseded by this batch
    WITH res_inv AS (
        UPDATE public.invoices
           SET is_superseded = FALSE,
               superseded_by_batch_id = NULL,
               superseded_at = NULL,
               reconciliation_source = CASE
                   WHEN data_source = 'marg_erp' AND marg_voucher_ref IS NOT NULL THEN 'MARG_RECONCILED'
                   WHEN data_source = 'marg_erp' THEN 'MARG_IMPORTED'
                   ELSE 'CRM'
               END
         WHERE superseded_by_batch_id = p_batch_id
           AND (sync_batch_id IS NULL OR sync_batch_id <> p_batch_id)
         RETURNING id
    ),
    res_sal AS (
        UPDATE public.sales
           SET is_superseded = FALSE,
               superseded_by_batch_id = NULL,
               superseded_at = NULL
         WHERE superseded_by_batch_id = p_batch_id
           AND (sync_batch_id IS NULL OR sync_batch_id <> p_batch_id)
         RETURNING id
    ),
    res_li AS (
        UPDATE public.invoice_line_items
           SET is_superseded = FALSE,
               superseded_by_batch_id = NULL,
               superseded_at = NULL
         WHERE superseded_by_batch_id = p_batch_id
           AND (sync_batch_id IS NULL OR sync_batch_id <> p_batch_id)
         RETURNING id
    ),
    res_pay AS (
        UPDATE public.payments
           SET is_superseded = FALSE,
               superseded_by_batch_id = NULL,
               superseded_at = NULL,
               reconciliation_source = CASE
                   WHEN data_source = 'marg_erp' AND marg_voucher_ref IS NOT NULL THEN 'MARG_RECONCILED'
                   WHEN data_source = 'marg_erp' THEN 'MARG_IMPORTED'
                   ELSE 'CRM'
               END
         WHERE superseded_by_batch_id = p_batch_id
           AND (sync_batch_id IS NULL OR sync_batch_id <> p_batch_id)
         RETURNING id
    )
    SELECT (SELECT COUNT(*) FROM res_inv),
           (SELECT COUNT(*) FROM res_sal),
           (SELECT COUNT(*) FROM res_li),
           (SELECT COUNT(*) FROM res_pay)
      INTO v_restored_invoices, v_restored_sales, v_restored_line_items, v_restored_payments;

    UPDATE public.lead_proformas
       SET finalized_by_marg = FALSE,
           finalized_marg_batch_id = NULL,
           finalized_marg_at = NULL,
           updated_at = NOW()
     WHERE finalized_marg_batch_id = p_batch_id;

    UPDATE public.marg_sync_batches
       SET status = 'rolled_back',
           rolled_back_at = NOW()
     WHERE id = p_batch_id;

    RETURN jsonb_build_object(
        'success', TRUE,
        'batch_id', p_batch_id,
        'removed_invoices', v_removed_invoices,
        'removed_sales', v_removed_sales,
        'removed_payments', v_removed_payments,
        'restored_invoices', v_restored_invoices,
        'restored_sales', v_restored_sales,
        'restored_line_items', v_restored_line_items,
        'restored_payments', v_restored_payments
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.rollback_marg_sync_batch(UUID) TO authenticated;

-- ----------------------------------------------------------------------------
-- 6. UPGRADE PROFORMA CONVERSION RPCS TO TAG `data_source` / `is_provisional`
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
    v_data_source TEXT := CASE WHEN NULLIF(TRIM(COALESCE(p_marg_bill_no, '')), '') IS NULL THEN 'proforma_conversion' ELSE 'marg_erp' END;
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
       OR EXISTS (SELECT 1 FROM public.invoices inv WHERE inv.source_proforma_id = p_proforma_id AND COALESCE(inv.is_superseded, FALSE) = FALSE)
       OR EXISTS (SELECT 1 FROM public.sales sl WHERE sl.source_proforma_id = p_proforma_id AND COALESCE(sl.is_superseded, FALSE) = FALSE) THEN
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
        data_source,
        is_provisional,
        is_superseded,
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
        v_data_source,
        v_is_provisional,
        FALSE,
        COALESCE(v_pi.is_demo, FALSE),
        NOW()
    )
    RETURNING id INTO v_invoice_id;

    INSERT INTO public.sales (
        customer_id,
        amount,
        date,
        source_proforma_id,
        is_provisional_crm_sale,
        data_source,
        is_provisional,
        is_superseded
    ) VALUES (
        v_pi.customer_id,
        v_grand_total,
        v_sale_date,
        v_pi.id,
        v_is_provisional,
        v_data_source,
        v_is_provisional,
        FALSE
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
            data_source,
            is_provisional,
            is_superseded,
            sku_source,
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
            v_data_source,
            v_is_provisional,
            FALSE,
            CASE WHEN v_is_provisional THEN 'proforma_reference' ELSE 'marg_erp' END,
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
            CASE WHEN v_is_provisional THEN 'Temporary Provisional CRM Sale' ELSE 'Marg Bill Linked' END,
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
           finalized_by_marg = (NOT v_is_provisional),
           finalized_marg_at = CASE WHEN NOT v_is_provisional THEN NOW() ELSE NULL END,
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
    p_is_monopoly BOOLEAN DEFAULT TRUE,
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
    v_caller_ws TEXT := '';
    v_caller_active BOOLEAN := FALSE;
    v_caller_status TEXT := '';
    v_actor_name TEXT := 'Sales Team';
    v_lead public.leads%ROWTYPE;
    v_pi public.lead_proformas%ROWTYPE;
    v_has_pi BOOLEAN := FALSE;
    v_new_customer_id UUID;
    v_sale_id UUID := NULL;
    v_invoice_id UUID := NULL;
    v_sale_date DATE := COALESCE(p_sale_date, CURRENT_DATE);
    v_marg_bill TEXT := NULLIF(TRIM(COALESCE(p_marg_bill_no, '')), '');
    v_is_provisional BOOLEAN := (NULLIF(TRIM(COALESCE(p_marg_bill_no, '')), '') IS NULL);
    v_data_source TEXT := CASE WHEN NULLIF(TRIM(COALESCE(p_marg_bill_no, '')), '') IS NULL THEN 'proforma_conversion' ELSE 'marg_erp' END;
    v_invoice_no TEXT := NULL;
    v_grand_total NUMERIC(14, 2) := 0;
    v_taxable NUMERIC(14, 2) := 0;
    v_gst_total NUMERIC(14, 2) := 0;
    v_sku_count INTEGER := 0;
    v_firm_name TEXT;
    v_contact_name TEXT;
    v_phone TEXT;
    v_email TEXT;
    v_city TEXT;
    v_state TEXT;
    v_primary_district TEXT;
    v_gstin TEXT := UPPER(TRIM(COALESCE(p_gstin, '')));
    v_dl20b TEXT;
    v_dl21b TEXT;
    v_exec_name TEXT;
    v_lock_type TEXT := CASE WHEN COALESCE(p_is_monopoly, TRUE) THEN 'Monopoly' ELSE 'Open' END;
    v_tags TEXT[] := '{}'::TEXT[];
    v_dist_elem JSONB;
    v_d_state TEXT;
    v_d_name TEXT;
    v_d_norm TEXT;
    v_holder_name TEXT;
    v_district_names TEXT[] := '{}'::TEXT[];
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
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Authentication required to onboard lead';
    END IF;

    v_is_super_admin := public.is_super_admin_user() OR v_caller_email = 'mirmehrajahmad31@gmail.com';

    IF v_is_super_admin THEN
        v_is_admin := TRUE;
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
    ELSE
        SELECT LOWER(COALESCE(to_jsonb(ur)->>'workspace_access', to_jsonb(ur)->>'portal_access', 'partner_crm')),
               COALESCE((to_jsonb(ur)->>'is_active')::BOOLEAN, TRUE),
               LOWER(COALESCE(to_jsonb(ur)->>'status', 'approved')),
               (
                   LOWER(COALESCE(ur.role::text, '')) IN ('admin', 'super_admin')
                   OR LOWER(COALESCE(ur.enterprise_role::text, '')) IN ('admin', 'super_admin', 'sales_manager')
               ),
               COALESCE(
                   NULLIF(TRIM(to_jsonb(ur)->>'display_name'), ''),
                   NULLIF(TRIM(to_jsonb(ur)->>'name'), ''),
                   NULLIF(TRIM(ur.email), ''),
                   'Sales Team'
               )
          INTO v_caller_ws, v_caller_active, v_caller_status, v_is_admin, v_actor_name
          FROM public.user_roles ur
         WHERE ur.user_id = v_uid
         LIMIT 1;

        IF NOT FOUND OR NOT v_caller_active OR v_caller_status <> 'approved' THEN
            RAISE EXCEPTION 'Active approved CRM role is required';
        END IF;

        IF v_caller_ws NOT IN ('leads_acquisition', 'both') THEN
            RAISE EXCEPTION 'Growth & Acquisition workspace access is required to onboard leads';
        END IF;
    END IF;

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
           OR EXISTS (SELECT 1 FROM public.invoices inv WHERE inv.source_proforma_id = p_proforma_id AND COALESCE(inv.is_superseded, FALSE) = FALSE)
           OR EXISTS (SELECT 1 FROM public.sales sl WHERE sl.source_proforma_id = p_proforma_id AND COALESCE(sl.is_superseded, FALSE) = FALSE) THEN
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
    v_exec_name := COALESCE(
        NULLIF(TRIM(v_exec_name), ''),
        NULLIF(TRIM(p_assigned_executive_name), ''),
        NULLIF(TRIM(v_lead.assigned_to), ''),
        v_actor_name
    );

    v_primary_district := COALESCE(NULLIF(TRIM(v_city), ''), NULLIF(TRIM(v_lead.district), ''), v_state);
    IF COALESCE(jsonb_array_length(COALESCE(p_monopoly_districts, '[]'::jsonb)), 0) > 0 THEN
        v_primary_district := COALESCE(
            NULLIF(TRIM(p_monopoly_districts->0->>'district'), ''),
            v_primary_district
        );
    END IF;

    IF COALESCE(p_is_monopoly, TRUE) = TRUE THEN
        FOR v_dist_elem IN
            SELECT elem FROM jsonb_array_elements(
                CASE
                    WHEN COALESCE(jsonb_array_length(COALESCE(p_monopoly_districts, '[]'::jsonb)), 0) > 0
                    THEN p_monopoly_districts
                    ELSE jsonb_build_array(jsonb_build_object('state', v_state, 'district', v_primary_district))
                END
            ) AS elem
        LOOP
            v_d_state := COALESCE(NULLIF(TRIM(v_dist_elem->>'state'), ''), v_state);
            v_d_name := TRIM(COALESCE(v_dist_elem->>'district', ''));
            IF v_d_name = '' THEN
                CONTINUE;
            END IF;
            v_d_norm := REGEXP_REPLACE(LOWER(REGEXP_REPLACE(v_d_name, '\([^)]*\)', '', 'g')), '[^a-z0-9]', '', 'g');

            v_holder_name := NULL;
            SELECT COALESCE(NULLIF(TRIM(c.firm_name), ''), c.name)
              INTO v_holder_name
              FROM public.customer_territories ct
              JOIN public.customers c ON c.id = ct.customer_id
             WHERE ct.monopoly_status = 'Monopoly'
               AND LOWER(TRIM(ct.state)) = LOWER(TRIM(v_d_state))
               AND REGEXP_REPLACE(LOWER(REGEXP_REPLACE(COALESCE(ct.district, ''), '\([^)]*\)', '', 'g')), '[^a-z0-9]', '', 'g') = v_d_norm
               AND COALESCE(c.tier, 'Bronze') <> 'Dead'
             LIMIT 1;

            IF v_holder_name IS NULL THEN
                SELECT COALESCE(NULLIF(TRIM(c.firm_name), ''), c.name)
                  INTO v_holder_name
                  FROM public.customers c
                 WHERE c.monopoly_status = 'Monopoly'
                   AND LOWER(TRIM(COALESCE(c.state, ''))) = LOWER(TRIM(v_d_state))
                   AND REGEXP_REPLACE(LOWER(REGEXP_REPLACE(COALESCE(c.district, ''), '\([^)]*\)', '', 'g')), '[^a-z0-9]', '', 'g') = v_d_norm
                   AND COALESCE(c.tier, 'Bronze') <> 'Dead'
                 LIMIT 1;
            END IF;

            IF v_holder_name IS NOT NULL AND NOT (COALESCE(p_override_conflict, FALSE) AND v_is_admin) THEN
                RAISE EXCEPTION 'Monopoly conflict: % in % is already assigned to active partner "%"', v_d_name, v_d_state, v_holder_name;
            END IF;
        END LOOP;
    END IF;

    v_tags := ARRAY[
        'Owner:' || v_exec_name,
        'Source:' || COALESCE(v_lead.source, 'Acquisition'),
        'LeadCode:' || COALESCE(v_lead.lead_code, ''),
        'NewPartnerHandover:' || TO_CHAR(v_sale_date, 'YYYY-MM-DD')
    ];
    IF v_gstin <> '' THEN
        v_tags := ARRAY_APPEND(v_tags, 'GSTIN:' || v_gstin);
    END IF;
    IF v_dl20b <> '' THEN
        v_tags := ARRAY_APPEND(v_tags, 'DL20BNo:' || v_dl20b);
    END IF;
    IF v_dl21b <> '' THEN
        v_tags := ARRAY_APPEND(v_tags, 'DL21BNo:' || v_dl21b);
    END IF;

    IF v_has_pi THEN
        v_grand_total := ROUND(COALESCE(v_pi.grand_total, 0), 2);
        v_taxable := ROUND(COALESCE(v_pi.taxable_amount, 0), 2);
        v_gst_total := ROUND(COALESCE(v_pi.cgst_amount, 0) + COALESCE(v_pi.sgst_amount, 0) + COALESCE(v_pi.igst_amount, 0) + COALESCE(v_pi.freight_gst_amount, 0), 2);
        v_invoice_no := COALESCE(v_marg_bill, v_pi.proforma_number);
    END IF;

    INSERT INTO public.customers (
        name,
        firm_name,
        person_name,
        email,
        contact,
        alternate_contact,
        state,
        district,
        city,
        address,
        gstin,
        dl_20b_number,
        dl_21b_number,
        dl_20b_expiry,
        dl_21b_expiry,
        dl_expiry_date,
        agreement_signed,
        agreement_status,
        covered_divisions,
        monthly_potential,
        preferred_payment_mode,
        tier,
        monopoly_status,
        sales_this_month,
        outstanding_balance,
        last_order_date,
        days_since_last_order,
        tags,
        avatar,
        last_updated
    ) VALUES (
        v_firm_name,
        v_firm_name,
        v_contact_name,
        v_email,
        v_phone,
        v_lead.alternate_phone,
        v_state,
        v_primary_district,
        NULLIF(v_city, ''),
        NULLIF(TRIM(COALESCE(p_address, '')), ''),
        NULLIF(v_gstin, ''),
        NULLIF(v_dl20b, ''),
        NULLIF(v_dl21b, ''),
        v_lead.dl_20b_expiry,
        v_lead.dl_21b_expiry,
        COALESCE(v_lead.dl_20b_expiry, v_lead.dl_21b_expiry),
        TRUE,
        'Signed',
        COALESCE(v_lead.interested_segments, '{}'::TEXT[]),
        GREATEST(COALESCE(v_lead.expected_first_order_value, 0), v_grand_total),
        'NEFT',
        'Bronze',
        v_lock_type,
        CASE
            WHEN v_has_pi AND DATE_TRUNC('month', v_sale_date::timestamp) = DATE_TRUNC('month', CURRENT_DATE::timestamp)
            THEN v_grand_total
            ELSE 0
        END,
        CASE WHEN v_has_pi THEN v_grand_total ELSE 0 END,
        CASE WHEN v_has_pi THEN v_sale_date ELSE NULL END,
        CASE WHEN v_has_pi THEN GREATEST(0, (CURRENT_DATE - v_sale_date)) ELSE NULL END,
        v_tags,
        '',
        NOW()
    )
    RETURNING id INTO v_new_customer_id;

    IF to_regclass('public.customer_territories') IS NOT NULL THEN
        FOR v_dist_elem IN
            SELECT elem FROM jsonb_array_elements(
                CASE
                    WHEN COALESCE(jsonb_array_length(COALESCE(p_monopoly_districts, '[]'::jsonb)), 0) > 0
                    THEN p_monopoly_districts
                    ELSE jsonb_build_array(jsonb_build_object('state', v_state, 'district', v_primary_district))
                END
            ) AS elem
        LOOP
            v_d_state := COALESCE(NULLIF(TRIM(v_dist_elem->>'state'), ''), v_state);
            v_d_name := TRIM(COALESCE(v_dist_elem->>'district', ''));
            IF v_d_name = '' THEN
                CONTINUE;
            END IF;
            v_district_names := ARRAY_APPEND(v_district_names, v_d_name);
            INSERT INTO public.customer_territories (customer_id, state, district, monopoly_status)
            VALUES (v_new_customer_id, v_d_state, v_d_name, v_lock_type)
            ON CONFLICT DO NOTHING;
        END LOOP;
    END IF;

    IF v_gstin <> '' THEN
        INSERT INTO public.remarks (customer_id, remark, "user", timestamp, sentiment)
        VALUES (
            v_new_customer_id,
            FORMAT('[Phase5KYC] Statutory KYC on onboarding: GSTIN %s · DL 20B: %s · DL 21B: %s',
                v_gstin,
                COALESCE(NULLIF(v_dl20b, ''), 'Pending'),
                COALESCE(NULLIF(v_dl21b, ''), 'Pending')
            ),
            v_actor_name,
            NOW(),
            'Positive'
        );
    END IF;

    INSERT INTO public.remarks (customer_id, remark, "user", timestamp, sentiment)
    VALUES (
        v_new_customer_id,
        FORMAT('HANDOVER · Lead %s onboarded to Partner CRM by %s · Assigned Executive: %s (%s in %s, %s)%s',
            COALESCE(v_lead.lead_code, p_lead_id::TEXT),
            v_actor_name,
            v_exec_name,
            v_lock_type,
            COALESCE(NULLIF(ARRAY_TO_STRING(v_district_names, ', '), ''), v_primary_district),
            v_state,
            CASE WHEN v_has_pi THEN FORMAT(' · First Sale %s ₹%s (%s)', v_invoice_no, TO_CHAR(v_grand_total, 'FM99,99,99,990'), CASE WHEN v_is_provisional THEN 'Temporary Provisional CRM Sale' ELSE 'Marg Bill Linked' END) ELSE '' END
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
            data_source,
            is_provisional,
            is_superseded,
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
            v_data_source,
            v_is_provisional,
            FALSE,
            COALESCE(v_lead.is_demo, v_pi.is_demo, FALSE),
            NOW()
        )
        RETURNING id INTO v_invoice_id;

        INSERT INTO public.sales (
            customer_id,
            amount,
            date,
            source_proforma_id,
            is_provisional_crm_sale,
            data_source,
            is_provisional,
            is_superseded
        ) VALUES (
            v_new_customer_id,
            v_grand_total,
            v_sale_date,
            v_pi.id,
            v_is_provisional,
            v_data_source,
            v_is_provisional,
            FALSE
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
                data_source,
                is_provisional,
                is_superseded,
                sku_source,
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
                v_data_source,
                v_is_provisional,
                FALSE,
                CASE WHEN v_is_provisional THEN 'proforma_reference' ELSE 'marg_erp' END,
                COALESCE(v_lead.is_demo, v_pi.is_demo, FALSE)
            );
        END LOOP;

        UPDATE public.lead_proformas
           SET status = 'Converted',
               lead_id = COALESCE(lead_id, p_lead_id),
               converted_customer_id = v_new_customer_id,
               converted_sale_id = v_sale_id,
               converted_invoice_id = v_invoice_id,
               conversion_mode = 'lead_onboarding',
               marg_bill_no = v_marg_bill,
               finalized_by_marg = (NOT v_is_provisional),
               finalized_marg_at = CASE WHEN NOT v_is_provisional THEN NOW() ELSE NULL END,
               converted_at = NOW(),
               updated_at = NOW()
         WHERE id = v_pi.id;
    END IF;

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

-- ----------------------------------------------------------------------------
-- 7. UPDATE ANALYTICS & VELOCITY RPCS TO EXCLUDE `is_superseded = TRUE`
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fetch_client_product_billing_summary(
    p_customer_id UUID,
    p_is_demo BOOLEAN DEFAULT FALSE
)
RETURNS TABLE (
    product_id UUID,
    brand_name TEXT,
    composition TEXT,
    segment TEXT,
    total_bills BIGINT,
    total_qty NUMERIC,
    total_billed_value NUMERIC,
    avg_selling_rate NUMERIC,
    avg_margin_pct NUMERIC,
    last_billed_date DATE,
    last_3m_avg_value NUMERIC,
    prior_3m_avg_value NUMERIC,
    is_declining_3m BOOLEAN
)
LANGUAGE sql
STABLE
SECURITY INVOKER
AS $$
    WITH active_lines AS (
        SELECT
            ili.product_id,
            COALESCE(NULLIF(TRIM(p.brand_name), ''), TRIM(ili.brand_name)) AS brand_name,
            COALESCE(p.composition, '') AS composition,
            COALESCE(p.segment, 'General') AS segment,
            ili.invoice_id,
            i.date AS invoice_date,
            COALESCE(ili.qty, 0) AS qty,
            COALESCE(ili.free_qty, 0) AS free_qty,
            COALESCE(ili.rate, 0) AS rate,
            COALESCE(ili.line_total, 0) AS line_total,
            COALESCE(ili.unit_landing_cost_snapshot, p.purchase_rate * 0.58) AS unit_cost
        FROM public.invoice_line_items ili
        INNER JOIN public.invoices i
            ON i.id = ili.invoice_id
        LEFT JOIN public.products p
            ON p.id = ili.product_id
        WHERE ili.customer_id = p_customer_id
          AND COALESCE(ili.is_demo, FALSE) = COALESCE(p_is_demo, FALSE)
          AND COALESCE(ili.is_superseded, FALSE) = FALSE
          AND (
              (COALESCE(i.is_superseded, FALSE) = FALSE AND COALESCE(i.reconciliation_source, 'CRM') <> 'SUPERSEDED_BY_MARG')
              OR COALESCE(ili.sku_source, 'marg_erp') = 'proforma_reference'
          )
    ),
    grouped AS (
        SELECT
            (ARRAY_AGG(al.product_id ORDER BY al.invoice_date DESC) FILTER (WHERE al.product_id IS NOT NULL))[1] AS product_id,
            MAX(al.brand_name) AS brand_name,
            MAX(al.composition) AS composition,
            MAX(al.segment) AS segment,
            COUNT(DISTINCT al.invoice_id) AS total_bills,
            ROUND(SUM(al.qty), 2) AS total_qty,
            ROUND(SUM(al.line_total), 2) AS total_billed_value,
            ROUND(
                CASE WHEN SUM(al.qty) > 0 THEN SUM(al.qty * al.rate) / SUM(al.qty) ELSE AVG(al.rate) END,
                2
            ) AS avg_selling_rate,
            ROUND(
                AVG(
                    CASE
                        WHEN al.rate > 0 AND al.unit_cost IS NOT NULL AND al.unit_cost > 0
                        THEN ((al.rate - al.unit_cost) / al.rate) * 100
                        ELSE NULL
                    END
                ),
                2
            ) AS avg_margin_pct,
            MAX(al.invoice_date) AS last_billed_date,
            ROUND(
                COALESCE(SUM(al.line_total) FILTER (WHERE al.invoice_date >= (CURRENT_DATE - INTERVAL '90 days')::date), 0) / 3.0,
                2
            ) AS last_3m_avg_value,
            ROUND(
                COALESCE(
                    SUM(al.line_total) FILTER (
                        WHERE al.invoice_date >= (CURRENT_DATE - INTERVAL '180 days')::date
                          AND al.invoice_date < (CURRENT_DATE - INTERVAL '90 days')::date
                    ),
                    0
                ) / 3.0,
                2
            ) AS prior_3m_avg_value
        FROM active_lines al
        GROUP BY LOWER(TRIM(al.brand_name))
    )
    SELECT
        g.product_id,
        g.brand_name,
        g.composition,
        g.segment,
        g.total_bills,
        g.total_qty,
        g.total_billed_value,
        g.avg_selling_rate,
        g.avg_margin_pct,
        g.last_billed_date,
        g.last_3m_avg_value,
        g.prior_3m_avg_value,
        (g.prior_3m_avg_value > 0 AND g.last_3m_avg_value < g.prior_3m_avg_value) AS is_declining_3m
    FROM grouped g
    ORDER BY g.total_billed_value DESC;
$$;

GRANT EXECUTE ON FUNCTION public.fetch_client_product_billing_summary(UUID, BOOLEAN) TO authenticated;

CREATE OR REPLACE FUNCTION public.fetch_client_product_bill_history(
    p_customer_id UUID,
    p_product_id UUID DEFAULT NULL,
    p_brand_name TEXT DEFAULT NULL,
    p_is_demo BOOLEAN DEFAULT FALSE
)
RETURNS TABLE (
    invoice_number TEXT,
    invoice_date DATE,
    batch_no TEXT,
    expiry_date TEXT,
    qty NUMERIC,
    free_qty NUMERIC,
    rate NUMERIC,
    line_total NUMERIC,
    margin_pct NUMERIC
)
LANGUAGE sql
STABLE
SECURITY INVOKER
AS $$
    SELECT
        COALESCE(i.invoice_no, '—') AS invoice_number,
        i.date AS invoice_date,
        COALESCE(ili.batch_no, '—') AS batch_no,
        COALESCE(ili.expiry_date, '—') AS expiry_date,
        COALESCE(ili.qty, 0) AS qty,
        COALESCE(ili.free_qty, 0) AS free_qty,
        COALESCE(ili.rate, 0) AS rate,
        COALESCE(ili.line_total, 0) AS line_total,
        ROUND(
            CASE
                WHEN ili.rate > 0
                 AND COALESCE(ili.unit_landing_cost_snapshot, p.purchase_rate * 0.58) IS NOT NULL
                 AND COALESCE(ili.unit_landing_cost_snapshot, p.purchase_rate * 0.58) > 0
                THEN ((ili.rate - COALESCE(ili.unit_landing_cost_snapshot, p.purchase_rate * 0.58)) / ili.rate) * 100
                ELSE NULL
            END,
            2
        ) AS margin_pct
    FROM public.invoice_line_items ili
    INNER JOIN public.invoices i
        ON i.id = ili.invoice_id
    LEFT JOIN public.products p
        ON p.id = ili.product_id
    WHERE ili.customer_id = p_customer_id
      AND COALESCE(ili.is_demo, FALSE) = COALESCE(p_is_demo, FALSE)
      AND COALESCE(ili.is_superseded, FALSE) = FALSE
      AND (
          (COALESCE(i.is_superseded, FALSE) = FALSE AND COALESCE(i.reconciliation_source, 'CRM') <> 'SUPERSEDED_BY_MARG')
          OR COALESCE(ili.sku_source, 'marg_erp') = 'proforma_reference'
      )
      AND (
          (p_product_id IS NOT NULL AND ili.product_id = p_product_id)
          OR (p_brand_name IS NOT NULL AND LOWER(TRIM(ili.brand_name)) = LOWER(TRIM(p_brand_name)))
      )
    ORDER BY i.date DESC, ili.created_at DESC;
$$;

GRANT EXECUTE ON FUNCTION public.fetch_client_product_bill_history(UUID, UUID, TEXT, BOOLEAN) TO authenticated;

CREATE OR REPLACE FUNCTION public.fetch_top_demanding_products()
RETURNS TABLE (
    id UUID,
    brand_name TEXT,
    composition TEXT,
    segment TEXT,
    packing TEXT,
    hsn_code TEXT,
    gst_pct NUMERIC,
    mrp NUMERIC,
    ptr NUMERIC,
    pts NUMERIC,
    scheme_text TEXT,
    stock_qty NUMERIC,
    stock_status TEXT,
    is_new_launch BOOLEAN,
    is_slow_moving_offer BOOLEAN,
    medical_uses TEXT[],
    indication_summary TEXT,
    search_keywords TEXT[],
    demand_rank INTEGER,
    units_sold_90d NUMERIC,
    demand_tier TEXT
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    WITH sales_90d AS (
        SELECT
            LOWER(TRIM(ii.product_name)) AS brand_key,
            SUM(COALESCE(ii.quantity, 0)) AS units_90d
        FROM public.invoice_items ii
        JOIN public.invoices inv ON inv.id = ii.invoice_id
        WHERE inv.date >= (CURRENT_DATE - INTERVAL '90 days')
          AND COALESCE(inv.is_superseded, FALSE) = FALSE
          AND COALESCE(inv.reconciliation_source, 'CRM') <> 'SUPERSEDED_BY_MARG'
        GROUP BY LOWER(TRIM(ii.product_name))
    ),
    ranked AS (
        SELECT
            f.id,
            f.brand_name,
            f.composition,
            f.segment,
            f.packing,
            f.hsn_code,
            f.gst_percentage AS gst_pct,
            f.mrp,
            f.ptr,
            f.pts,
            f.scheme_text,
            f.stock_qty,
            f.stock_status,
            (f.lifecycle_tag = 'New Launch') AS is_new_launch,
            (f.scheme_text ~ '(10\+2|5\+1|20\+3)') AS is_slow_moving_offer,
            f.clinical_uses AS medical_uses,
            f.indication_summary,
            f.search_keywords,
            COALESCE(s.units_90d, 0) AS units_sold_90d,
            ROW_NUMBER() OVER (
                ORDER BY
                    COALESCE(s.units_90d, 0) DESC,
                    (f.lifecycle_tag = 'New Launch') DESC,
                    f.brand_name ASC
            )::INTEGER AS demand_rank
        FROM public.fetch_pitch_catalog_products() f
        LEFT JOIN sales_90d s ON s.brand_key = LOWER(TRIM(f.brand_name))
    )
    SELECT
        r.id,
        r.brand_name,
        r.composition,
        r.segment,
        r.packing,
        r.hsn_code,
        r.gst_pct,
        r.mrp,
        r.ptr,
        r.pts,
        r.scheme_text,
        r.stock_qty,
        r.stock_status,
        r.is_new_launch,
        r.is_slow_moving_offer,
        r.medical_uses,
        r.indication_summary,
        r.search_keywords,
        r.demand_rank,
        r.units_sold_90d,
        CASE
            WHEN r.units_sold_90d > 0 AND r.demand_rank <= 5 THEN 'Top Mover'
            WHEN r.units_sold_90d > 0 AND r.demand_rank <= 12 THEN 'Fast Moving'
            WHEN r.is_new_launch THEN 'Priority Launch'
            ELSE 'Core Demand'
        END AS demand_tier
    FROM ranked r
    ORDER BY r.demand_rank ASC;
$$;

GRANT EXECUTE ON FUNCTION public.fetch_top_demanding_products() TO authenticated;

CREATE OR REPLACE FUNCTION public.fetch_silent_partner_churn_alerts()
RETURNS TABLE (
    customer_id UUID,
    firm_name TEXT,
    assigned_executive TEXT,
    alert_type TEXT,
    days_since_last_order INTEGER,
    avg_reorder_days INTEGER,
    avg_6m_monthly_sale NUMERIC,
    recent_monthly_sale NUMERIC,
    drop_pct NUMERIC,
    last_order_date DATE
)
LANGUAGE sql
STABLE
SECURITY INVOKER
AS $$
    WITH valid_invoices AS (
        SELECT
            i.customer_id,
            i.date::DATE AS inv_date,
            COALESCE(i.total_amount, 0)::NUMERIC AS amount
        FROM public.invoices i
        WHERE COALESCE(i.is_superseded, FALSE) = FALSE
          AND COALESCE(i.reconciliation_source, 'CRM') <> 'SUPERSEDED_BY_MARG'
          AND COALESCE(i.is_demo, FALSE) = FALSE
    ),
    stats AS (
        SELECT
            c.id AS customer_id,
            COALESCE(NULLIF(TRIM(c.firm_name), ''), c.name) AS firm_name,
            COALESCE(
                (
                    SELECT NULLIF(TRIM(SPLIT_PART(t, ':', 2)), '')
                    FROM unnest(COALESCE(c.tags, '{}'::TEXT[])) t
                    WHERE t ILIKE 'Owner:%' OR t ILIKE 'Exec:%'
                    LIMIT 1
                ),
                'Unassigned'
            ) AS assigned_executive,
            MAX(vi.inv_date) AS last_order_date,
            COALESCE(
                GREATEST(0, (CURRENT_DATE - MAX(vi.inv_date))::INTEGER),
                COALESCE(c.days_since_last_order, 0)
            ) AS days_since_last_order,
            CASE
                WHEN COUNT(DISTINCT vi.inv_date) >= 2
                THEN GREATEST(
                    15,
                    ROUND(
                        ((MAX(vi.inv_date) - MIN(vi.inv_date))::NUMERIC)
                        / GREATEST(1, COUNT(DISTINCT vi.inv_date) - 1)
                    )::INTEGER
                )
                ELSE 30
            END AS avg_reorder_days,
            COALESCE(
                NULLIF(
                    ROUND(
                        COALESCE(
                            SUM(vi.amount) FILTER (
                                WHERE vi.inv_date >= (CURRENT_DATE - INTERVAL '180 days')::DATE
                                  AND vi.inv_date < (CURRENT_DATE - INTERVAL '30 days')::DATE
                            ),
                            0
                        ) / 5.0,
                        2
                    ),
                    0
                ),
                ROUND(COALESCE(c.avg_6_mo_sales, 0)::NUMERIC, 2)
            ) AS avg_6m_monthly_sale,
            ROUND(
                COALESCE(
                    SUM(vi.amount) FILTER (WHERE vi.inv_date >= (CURRENT_DATE - INTERVAL '30 days')::DATE),
                    0
                ),
                2
            ) AS recent_monthly_sale
        FROM public.customers c
        LEFT JOIN valid_invoices vi ON vi.customer_id = c.id
        WHERE COALESCE(c.tier, 'Bronze') <> 'Dead'
        GROUP BY c.id, c.firm_name, c.name, c.tags, c.days_since_last_order, c.avg_6_mo_sales
    ),
    flagged AS (
        SELECT
            s.*,
            CASE
                WHEN s.avg_6m_monthly_sale > 0
                THEN ROUND(((s.avg_6m_monthly_sale - s.recent_monthly_sale) / s.avg_6m_monthly_sale) * 100, 1)
                ELSE 0
            END AS drop_pct
        FROM stats s
    )
    SELECT
        f.customer_id,
        f.firm_name,
        f.assigned_executive,
        CASE
            WHEN f.days_since_last_order > GREATEST(ROUND(f.avg_reorder_days * 1.5)::INTEGER, 30)
            THEN 'Broken Reorder Rhythm'
            ELSE 'Wallet-Share Drop'
        END AS alert_type,
        f.days_since_last_order,
        f.avg_reorder_days,
        f.avg_6m_monthly_sale,
        f.recent_monthly_sale,
        GREATEST(0, f.drop_pct) AS drop_pct,
        f.last_order_date
    FROM flagged f
    WHERE f.last_order_date IS NOT NULL
      AND (
          f.days_since_last_order > GREATEST(ROUND(f.avg_reorder_days * 1.5)::INTEGER, 30)
          OR (f.avg_6m_monthly_sale >= 10000 AND f.drop_pct >= 35)
      )
    ORDER BY
        CASE
            WHEN f.days_since_last_order > GREATEST(ROUND(f.avg_reorder_days * 1.5)::INTEGER, 30) THEN 0
            ELSE 1
        END,
        f.avg_6m_monthly_sale DESC,
        f.days_since_last_order DESC
    LIMIT 50;
$$;

GRANT EXECUTE ON FUNCTION public.fetch_silent_partner_churn_alerts() TO authenticated;

COMMIT;
