-- ============================================================================
-- PHASE 24: PARTY LEDGER TRANSACTION EDITING, ADMIN-ONLY MARG LOCK,
-- IMMUTABLE AUDIT TRAIL, OPENING BALANCE b/f & SAFE BALANCE RECALCULATION
-- Target Supabase project: uxstrrdgyqdrcrpqtkwq
--
-- STRICTLY ADDITIVE & IDEMPOTENT:
--   - Zero DROP TABLE / DROP COLUMN / TRUNCATE / destructive DELETE.
--   - Zero fake/demo INSERT rows.
--   - Safe to re-run multiple times in Supabase SQL Editor.
--
-- Security Model:
--   - Manual / CRM entries (`reconciliation_source = 'CRM'`, not Marg-uploaded)
--     may be edited or soft-voided by approved Partner CRM users.
--   - Marg ERP uploaded / reconciled entries (`MARG_IMPORTED`, `MARG_RECONCILED`,
--     `source_tag = 'Marg ERP Import'`, `marg_voucher_ref IS NOT NULL`,
--     `sync_batch_id IS NOT NULL`, or non-manual `sales` rows) may ONLY be
--     edited, voided, or restored by Admin (`public.is_super_admin_user()`).
--   - Every edit, void, restore, party transfer, opening balance update, or
--     balance resync writes an immutable before/after JSON diff into
--     `public.ledger_entry_audit_logs`.
-- ============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ----------------------------------------------------------------------------
-- 1. ADDITIVE EDIT / VOID / LINKAGE METADATA COLUMNS
-- ----------------------------------------------------------------------------
ALTER TABLE IF EXISTS public.invoices
    ADD COLUMN IF NOT EXISTS edited_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS edited_by TEXT,
    ADD COLUMN IF NOT EXISTS edit_reason TEXT,
    ADD COLUMN IF NOT EXISTS edit_count INT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS void_reason TEXT,
    ADD COLUMN IF NOT EXISTS notes TEXT;

ALTER TABLE IF EXISTS public.payments
    ADD COLUMN IF NOT EXISTS edited_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS edited_by TEXT,
    ADD COLUMN IF NOT EXISTS edit_reason TEXT,
    ADD COLUMN IF NOT EXISTS edit_count INT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS void_reason TEXT,
    ADD COLUMN IF NOT EXISTS notes TEXT;

ALTER TABLE IF EXISTS public.sales
    ADD COLUMN IF NOT EXISTS linked_invoice_id UUID,
    ADD COLUMN IF NOT EXISTS edited_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS edited_by TEXT,
    ADD COLUMN IF NOT EXISTS edit_reason TEXT,
    ADD COLUMN IF NOT EXISTS edit_count INT NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS void_reason TEXT,
    ADD COLUMN IF NOT EXISTS notes TEXT;

ALTER TABLE IF EXISTS public.customers
    ADD COLUMN IF NOT EXISTS opening_balance_bf NUMERIC(14, 2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS opening_balance_date DATE;

CREATE INDEX IF NOT EXISTS idx_sales_linked_invoice_id
    ON public.sales (linked_invoice_id)
    WHERE linked_invoice_id IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 2. IMMUTABLE LEDGER ENTRY AUDIT LOG TABLE
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ledger_entry_audit_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    customer_id UUID NOT NULL REFERENCES public.customers(id) ON DELETE CASCADE,
    secondary_customer_id UUID REFERENCES public.customers(id) ON DELETE SET NULL,
    entity_type TEXT NOT NULL
        CHECK (entity_type IN ('invoice', 'payment', 'sale', 'opening_balance', 'balance_sync')),
    entity_id UUID,
    action TEXT NOT NULL
        CHECK (action IN ('edit', 'void', 'restore', 'transfer_party', 'opening_balance', 'balance_sync')),
    is_marg_entry BOOLEAN NOT NULL DEFAULT FALSE,
    voucher_no TEXT,
    reason TEXT NOT NULL,
    before_json JSONB,
    after_json JSONB,
    changed_by UUID,
    changed_by_name TEXT NOT NULL DEFAULT 'Team',
    changed_by_role TEXT NOT NULL DEFAULT 'user',
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX IF NOT EXISTS idx_ledger_audit_customer_created
    ON public.ledger_entry_audit_logs (customer_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ledger_audit_entity
    ON public.ledger_entry_audit_logs (entity_type, entity_id, created_at DESC)
    WHERE entity_id IS NOT NULL;

ALTER TABLE public.ledger_entry_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ledger_audit_select_partner_crm" ON public.ledger_entry_audit_logs;
CREATE POLICY "ledger_audit_select_partner_crm"
    ON public.ledger_entry_audit_logs FOR SELECT
    TO authenticated
    USING (
        auth.uid() IS NOT NULL
        AND (
            public.is_super_admin_user()
            OR EXISTS (
                SELECT 1
                  FROM public.user_roles ur
                 WHERE ur.user_id = auth.uid()
                   AND COALESCE((to_jsonb(ur)->>'is_active')::BOOLEAN, TRUE) = TRUE
                   AND LOWER(COALESCE(NULLIF(TRIM(to_jsonb(ur)->>'status'), ''), 'approved')) = 'approved'
                   AND LOWER(COALESCE(to_jsonb(ur)->>'workspace_access', to_jsonb(ur)->>'portal_access', 'partner_crm')) IN ('partner_crm', 'both')
            )
        )
    );

-- No direct client INSERT/UPDATE/DELETE policies: writes go through SECURITY DEFINER RPCs only (immutable).

-- ----------------------------------------------------------------------------
-- 3. INTERNAL ACCESS & MARG-LOCK HELPERS (ENUM::TEXT SAFE)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_partner_ledger_editor()
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
BEGIN
    IF v_uid IS NULL THEN
        RETURN FALSE;
    END IF;
    IF public.is_super_admin_user() THEN
        RETURN TRUE;
    END IF;
    RETURN EXISTS (
        SELECT 1
          FROM public.user_roles ur
         WHERE ur.user_id = v_uid
           AND COALESCE((to_jsonb(ur)->>'is_active')::BOOLEAN, TRUE) = TRUE
           AND LOWER(COALESCE(NULLIF(TRIM(to_jsonb(ur)->>'status'), ''), 'approved')) = 'approved'
           AND LOWER(COALESCE(to_jsonb(ur)->>'workspace_access', to_jsonb(ur)->>'portal_access', 'partner_crm')) IN ('partner_crm', 'both')
           AND (
               LOWER(COALESCE(ur.role::text, '')) IN ('admin', 'manager', 'user')
               OR LOWER(COALESCE(ur.enterprise_role::text, '')) IN ('super_admin', 'sales_manager', 'accounts_billing', 'accounts_compliance', 'inside_sales_executive')
           )
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.is_partner_ledger_editor() TO authenticated;

CREATE OR REPLACE FUNCTION public.ledger_actor_label()
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_name TEXT;
BEGIN
    SELECT COALESCE(
               NULLIF(TRIM(to_jsonb(ur)->>'display_name'), ''),
               NULLIF(TRIM(to_jsonb(ur)->>'name'), ''),
               NULLIF(TRIM(SPLIT_PART(ur.email, '@', 1)), ''),
               NULLIF(TRIM(SPLIT_PART(COALESCE(auth.jwt()->>'email', ''), '@', 1)), ''),
               'Team'
           )
      INTO v_name
      FROM public.user_roles ur
     WHERE ur.user_id = auth.uid()
     LIMIT 1;

    RETURN COALESCE(
        v_name,
        NULLIF(TRIM(SPLIT_PART(COALESCE(auth.jwt()->>'email', ''), '@', 1)), ''),
        'Team'
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.ledger_actor_label() TO authenticated;

-- Recomputes customer sales_this_month and last_order_date / days_since_last_order cleanly from active rows
CREATE OR REPLACE FUNCTION public.refresh_customer_sales_stats_internal(p_customer_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_month_start DATE := date_trunc('month', (now() AT TIME ZONE 'Asia/Kolkata')::date)::date;
    v_month_end DATE := (date_trunc('month', (now() AT TIME ZONE 'Asia/Kolkata')::date) + INTERVAL '1 month - 1 day')::date;
    v_today DATE := (now() AT TIME ZONE 'Asia/Kolkata')::date;
    v_mtd NUMERIC(14, 2) := 0;
    v_last_date DATE;
BEGIN
    IF p_customer_id IS NULL THEN
        RETURN;
    END IF;

    -- Reconcile active invoices + non-overlapping active sales without double-counting
    WITH active_inv AS (
        SELECT i.id,
               i.date::date AS dt,
               to_char(i.date::date, 'YYYY-MM') AS ym,
               COALESCE(i.total_amount, 0)::numeric(14, 2) AS amt
          FROM public.invoices i
         WHERE i.customer_id = p_customer_id
           AND COALESCE(i.is_superseded, FALSE) = FALSE
           AND COALESCE(i.reconciliation_source, 'CRM') <> 'SUPERSEDED_BY_MARG'
           AND COALESCE(i.is_demo, FALSE) = FALSE
           AND COALESCE(i.total_amount, 0) > 0
    ),
    active_sal AS (
        SELECT s.id,
               s.linked_invoice_id,
               s.date::date AS dt,
               to_char(s.date::date, 'YYYY-MM') AS ym,
               COALESCE(s.amount, 0)::numeric(14, 2) AS amt
          FROM public.sales s
         WHERE s.customer_id = p_customer_id
           AND COALESCE(s.is_superseded, FALSE) = FALSE
           AND COALESCE(s.amount, 0) > 0
           AND NOT EXISTS (
               SELECT 1 FROM active_inv ai
                WHERE ai.id = s.linked_invoice_id
                   OR (
                       s.linked_invoice_id IS NULL
                       AND ai.ym = to_char(s.date::date, 'YYYY-MM')
                       AND ABS(ai.amt - COALESCE(s.amount, 0)) < 1
                   )
           )
    ),
    unified AS (
        SELECT dt, amt FROM active_inv
        UNION ALL
        SELECT dt, amt FROM active_sal
    )
    SELECT COALESCE(SUM(amt) FILTER (WHERE dt >= v_month_start AND dt <= v_month_end), 0),
           MAX(dt)
      INTO v_mtd, v_last_date
      FROM unified;

    UPDATE public.customers
       SET sales_this_month = v_mtd,
           last_order_date = CASE WHEN v_last_date IS NOT NULL THEN v_last_date ELSE last_order_date END,
           days_since_last_order = CASE WHEN v_last_date IS NOT NULL THEN GREATEST(0, (v_today - v_last_date)) ELSE days_since_last_order END,
           last_updated = now()
     WHERE id = p_customer_id;
EXCEPTION
    WHEN undefined_column THEN
        UPDATE public.customers
           SET sales_this_month = v_mtd,
               days_since_last_order = CASE WHEN v_last_date IS NOT NULL THEN GREATEST(0, (v_today - v_last_date)) ELSE days_since_last_order END,
               last_updated = now()
         WHERE id = p_customer_id;
END;
$$;

-- ----------------------------------------------------------------------------
-- 4. ATOMIC EDIT LEDGER ENTRY RPC (MANUAL: STAFF | MARG: ADMIN ONLY)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.edit_ledger_entry(
    p_entity_type TEXT,
    p_entity_id UUID,
    p_patch JSONB,
    p_reason TEXT,
    p_new_customer_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_is_admin BOOLEAN := public.is_super_admin_user();
    v_actor TEXT := public.ledger_actor_label();
    v_role_label TEXT := CASE WHEN v_is_admin THEN 'admin' ELSE 'staff' END;
    v_reason TEXT := TRIM(COALESCE(p_reason, ''));
    v_is_marg BOOLEAN := FALSE;
    v_inv public.invoices%ROWTYPE;
    v_pay public.payments%ROWTYPE;
    v_sal public.sales%ROWTYPE;
    v_before JSONB;
    v_after JSONB;
    v_old_cust_id UUID;
    v_target_cust_id UUID;
    v_old_amt NUMERIC(14, 2) := 0;
    v_new_amt NUMERIC(14, 2) := 0;
    v_old_date DATE;
    v_new_date DATE;
    v_voucher_no TEXT;
    v_delta NUMERIC(14, 2) := 0;
BEGIN
    IF NOT public.is_partner_ledger_editor() THEN
        RAISE EXCEPTION 'Forbidden: Approved Partner CRM access required' USING ERRCODE = '42501';
    END IF;

    IF LENGTH(v_reason) < 3 THEN
        RAISE EXCEPTION 'Edit reason is required (minimum 3 characters)';
    END IF;

    IF p_entity_type NOT IN ('invoice', 'payment', 'sale') THEN
        RAISE EXCEPTION 'Unsupported entity_type: %', p_entity_type;
    END IF;

    -- ----- INVOICE -----
    IF p_entity_type = 'invoice' THEN
        SELECT * INTO v_inv FROM public.invoices WHERE id = p_entity_id FOR UPDATE;
        IF NOT FOUND THEN RAISE EXCEPTION 'Invoice not found'; END IF;
        IF COALESCE(v_inv.is_superseded, FALSE) = TRUE OR COALESCE(v_inv.reconciliation_source, 'CRM') = 'SUPERSEDED_BY_MARG' THEN
            RAISE EXCEPTION 'Cannot edit a superseded/voided invoice. Restore it first.';
        END IF;

        v_is_marg := (
            COALESCE(v_inv.reconciliation_source, 'CRM') IN ('MARG_IMPORTED', 'MARG_RECONCILED')
            OR LOWER(COALESCE(to_jsonb(v_inv)->>'source_tag', '')) LIKE '%marg%'
            OR NULLIF(TRIM(COALESCE(to_jsonb(v_inv)->>'marg_voucher_ref', '')), '') IS NOT NULL
            OR (to_jsonb(v_inv)->>'sync_batch_id') IS NOT NULL
        );

        IF v_is_marg AND NOT v_is_admin THEN
            RAISE EXCEPTION 'Forbidden: Only Admin can edit Marg-uploaded invoices' USING ERRCODE = '42501';
        END IF;

        v_old_cust_id := v_inv.customer_id;
        v_target_cust_id := COALESCE(p_new_customer_id, v_old_cust_id);
        v_old_amt := COALESCE(v_inv.total_amount, 0);
        v_new_amt := COALESCE(NULLIF(p_patch->>'totalAmount', '')::NUMERIC, v_old_amt);
        IF v_new_amt <= 0 THEN RAISE EXCEPTION 'Invoice amount must be positive'; END IF;
        v_old_date := v_inv.date::date;
        v_new_date := COALESCE(NULLIF(p_patch->>'date', '')::DATE, v_old_date);
        v_voucher_no := COALESCE(NULLIF(TRIM(p_patch->>'invoiceNo'), ''), v_inv.invoice_no);
        v_before := to_jsonb(v_inv);

        UPDATE public.invoices
           SET customer_id = v_target_cust_id,
               invoice_no = v_voucher_no,
               date = v_new_date,
               total_amount = v_new_amt,
               taxable_amount = CASE WHEN p_patch ? 'taxableAmount' THEN NULLIF(p_patch->>'taxableAmount', '')::NUMERIC ELSE taxable_amount END,
               gst_amount = CASE WHEN p_patch ? 'gstAmount' THEN NULLIF(p_patch->>'gstAmount', '')::NUMERIC ELSE gst_amount END,
               division = CASE WHEN p_patch ? 'division' THEN NULLIF(TRIM(p_patch->>'division'), '') ELSE division END,
               credit_days = CASE WHEN p_patch ? 'creditDays' THEN NULLIF(p_patch->>'creditDays', '')::INT ELSE credit_days END,
               due_date = CASE WHEN p_patch ? 'dueDate' THEN NULLIF(p_patch->>'dueDate', '')::DATE ELSE due_date END,
               transport_lr = CASE WHEN p_patch ? 'transportLr' THEN NULLIF(TRIM(p_patch->>'transportLr'), '') ELSE transport_lr END,
               bilty_lr_number = CASE WHEN p_patch ? 'transportLr' THEN NULLIF(TRIM(p_patch->>'transportLr'), '') ELSE bilty_lr_number END,
               notes = CASE WHEN p_patch ? 'notes' THEN NULLIF(TRIM(p_patch->>'notes'), '') ELSE notes END,
               edited_at = now(),
               edited_by = v_actor,
               edit_reason = v_reason,
               edit_count = COALESCE(edit_count, 0) + 1
         WHERE id = p_entity_id
         RETURNING to_jsonb(invoices.*) INTO v_after;

        -- Keep any mirrored sales row in lockstep so Dashboard/CallMode never double-count
        UPDATE public.sales s
           SET customer_id = v_target_cust_id,
               date = v_new_date,
               amount = v_new_amt,
               linked_invoice_id = p_entity_id,
               edited_at = now(),
               edited_by = v_actor,
               edit_reason = v_reason,
               edit_count = COALESCE(s.edit_count, 0) + 1
         WHERE s.id IN (
             SELECT s2.id FROM public.sales s2
              WHERE COALESCE(s2.is_superseded, FALSE) = FALSE
                AND (
                    s2.linked_invoice_id = p_entity_id
                    OR (
                        s2.linked_invoice_id IS NULL
                        AND s2.customer_id = v_old_cust_id
                        AND s2.date::date = v_old_date
                        AND ABS(COALESCE(s2.amount, 0) - v_old_amt) < 1
                    )
                )
              LIMIT 1
         );

        IF v_target_cust_id = v_old_cust_id THEN
            v_delta := v_new_amt - v_old_amt;
            UPDATE public.customers
               SET outstanding_balance = GREATEST(0, COALESCE(outstanding_balance, 0) + v_delta),
                   last_updated = now()
             WHERE id = v_old_cust_id;
        ELSE
            UPDATE public.customers
               SET outstanding_balance = GREATEST(0, COALESCE(outstanding_balance, 0) - v_old_amt),
                   last_updated = now()
             WHERE id = v_old_cust_id;
            UPDATE public.customers
               SET outstanding_balance = GREATEST(0, COALESCE(outstanding_balance, 0) + v_new_amt),
                   last_updated = now()
             WHERE id = v_target_cust_id;
        END IF;

        PERFORM public.refresh_customer_sales_stats_internal(v_old_cust_id);
        IF v_target_cust_id <> v_old_cust_id THEN
            PERFORM public.refresh_customer_sales_stats_internal(v_target_cust_id);
        END IF;

    -- ----- PAYMENT / CREDIT NOTE -----
    ELSIF p_entity_type = 'payment' THEN
        SELECT * INTO v_pay FROM public.payments WHERE id = p_entity_id FOR UPDATE;
        IF NOT FOUND THEN RAISE EXCEPTION 'Payment not found'; END IF;
        IF COALESCE(v_pay.is_superseded, FALSE) = TRUE OR COALESCE(v_pay.reconciliation_source, 'CRM') = 'SUPERSEDED_BY_MARG' THEN
            RAISE EXCEPTION 'Cannot edit a superseded/voided payment. Restore it first.';
        END IF;

        v_is_marg := (
            COALESCE(v_pay.reconciliation_source, 'CRM') IN ('MARG_IMPORTED', 'MARG_RECONCILED')
            OR NULLIF(TRIM(COALESCE(to_jsonb(v_pay)->>'marg_voucher_ref', '')), '') IS NOT NULL
            OR (to_jsonb(v_pay)->>'sync_batch_id') IS NOT NULL
        );

        IF v_is_marg AND NOT v_is_admin THEN
            RAISE EXCEPTION 'Forbidden: Only Admin can edit Marg-uploaded payments' USING ERRCODE = '42501';
        END IF;

        v_old_cust_id := v_pay.customer_id;
        v_target_cust_id := COALESCE(p_new_customer_id, v_old_cust_id);
        v_old_amt := COALESCE(v_pay.amount, 0);
        v_new_amt := COALESCE(NULLIF(p_patch->>'amount', '')::NUMERIC, v_old_amt);
        IF v_new_amt <= 0 THEN RAISE EXCEPTION 'Payment amount must be positive'; END IF;
        v_new_date := COALESCE(NULLIF(p_patch->>'date', '')::DATE, v_pay.date::date);
        v_voucher_no := COALESCE(
            NULLIF(TRIM(p_patch->>'utrReference'), ''),
            NULLIF(TRIM(p_patch->>'referenceNo'), ''),
            v_pay.utr_reference,
            v_pay.reference_no,
            'RCPT'
        );
        v_before := to_jsonb(v_pay);

        UPDATE public.payments
           SET customer_id = v_target_cust_id,
               date = v_new_date,
               amount = v_new_amt,
               payment_mode = CASE WHEN p_patch ? 'paymentMode' THEN NULLIF(TRIM(p_patch->>'paymentMode'), '') ELSE payment_mode END,
               reference_no = CASE WHEN p_patch ? 'utrReference' OR p_patch ? 'referenceNo' THEN v_voucher_no ELSE reference_no END,
               utr_reference = CASE WHEN p_patch ? 'utrReference' OR p_patch ? 'referenceNo' THEN v_voucher_no ELSE utr_reference END,
               bank_name = CASE WHEN p_patch ? 'bankName' THEN NULLIF(TRIM(p_patch->>'bankName'), '') ELSE bank_name END,
               notes = CASE WHEN p_patch ? 'notes' THEN NULLIF(TRIM(p_patch->>'notes'), '') ELSE notes END,
               edited_at = now(),
               edited_by = v_actor,
               edit_reason = v_reason,
               edit_count = COALESCE(edit_count, 0) + 1
         WHERE id = p_entity_id
         RETURNING to_jsonb(payments.*) INTO v_after;

        IF v_target_cust_id = v_old_cust_id THEN
            v_delta := v_old_amt - v_new_amt; -- higher payment reduces balance
            UPDATE public.customers
               SET outstanding_balance = GREATEST(0, COALESCE(outstanding_balance, 0) + v_delta),
                   last_updated = now()
             WHERE id = v_old_cust_id;
        ELSE
            UPDATE public.customers
               SET outstanding_balance = GREATEST(0, COALESCE(outstanding_balance, 0) + v_old_amt),
                   last_updated = now()
             WHERE id = v_old_cust_id;
            UPDATE public.customers
               SET outstanding_balance = GREATEST(0, COALESCE(outstanding_balance, 0) - v_new_amt),
                   last_updated = now()
             WHERE id = v_target_cust_id;
        END IF;

    -- ----- SALE SYNC ROW (public.sales) -----
    ELSE
        SELECT * INTO v_sal FROM public.sales WHERE id = p_entity_id FOR UPDATE;
        IF NOT FOUND THEN RAISE EXCEPTION 'Sale entry not found'; END IF;
        IF COALESCE(v_sal.is_superseded, FALSE) = TRUE THEN
            RAISE EXCEPTION 'Cannot edit a superseded/voided sale row. Restore it first.';
        END IF;

        v_is_marg := (
            (to_jsonb(v_sal)->>'sync_batch_id') IS NOT NULL
            OR (
                COALESCE(to_jsonb(v_sal)->>'data_source', 'marg_erp') NOT IN ('manual_crm', 'proforma_conversion')
            )
        );

        IF v_is_marg AND NOT v_is_admin THEN
            RAISE EXCEPTION 'Forbidden: Only Admin can edit Marg Sync sale entries' USING ERRCODE = '42501';
        END IF;

        v_old_cust_id := v_sal.customer_id;
        v_target_cust_id := COALESCE(p_new_customer_id, v_old_cust_id);
        v_old_amt := COALESCE(v_sal.amount, 0);
        v_new_amt := COALESCE(NULLIF(p_patch->>'amount', '')::NUMERIC, v_old_amt);
        IF v_new_amt <= 0 THEN RAISE EXCEPTION 'Sale amount must be positive'; END IF;
        v_new_date := COALESCE(NULLIF(p_patch->>'date', '')::DATE, v_sal.date::date);
        v_voucher_no := 'SYN-' || UPPER(RIGHT(REPLACE(v_sal.id::text, '-', ''), 6));
        v_before := to_jsonb(v_sal);

        UPDATE public.sales
           SET customer_id = v_target_cust_id,
               date = v_new_date,
               amount = v_new_amt,
               notes = CASE WHEN p_patch ? 'notes' THEN NULLIF(TRIM(p_patch->>'notes'), '') ELSE notes END,
               edited_at = now(),
               edited_by = v_actor,
               edit_reason = v_reason,
               edit_count = COALESCE(edit_count, 0) + 1
         WHERE id = p_entity_id
         RETURNING to_jsonb(sales.*) INTO v_after;

        -- Only shift outstanding_balance if this sale is NOT backed by a linked invoice
        IF v_sal.linked_invoice_id IS NULL THEN
            IF v_target_cust_id = v_old_cust_id THEN
                PERFORM public.refresh_customer_sales_stats_internal(v_old_cust_id);
            ELSE
                PERFORM public.refresh_customer_sales_stats_internal(v_old_cust_id);
                PERFORM public.refresh_customer_sales_stats_internal(v_target_cust_id);
            END IF;
        ELSE
            PERFORM public.refresh_customer_sales_stats_internal(v_old_cust_id);
        END IF;
    END IF;

    INSERT INTO public.ledger_entry_audit_logs (
        customer_id,
        secondary_customer_id,
        entity_type,
        entity_id,
        action,
        is_marg_entry,
        voucher_no,
        reason,
        before_json,
        after_json,
        changed_by,
        changed_by_name,
        changed_by_role
    ) VALUES (
        v_old_cust_id,
        CASE WHEN v_target_cust_id <> v_old_cust_id THEN v_target_cust_id ELSE NULL END,
        p_entity_type,
        p_entity_id,
        CASE WHEN v_target_cust_id <> v_old_cust_id THEN 'transfer_party' ELSE 'edit' END,
        v_is_marg,
        v_voucher_no,
        v_reason,
        v_before,
        v_after,
        auth.uid(),
        v_actor,
        v_role_label
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'entity_type', p_entity_type,
        'entity_id', p_entity_id,
        'is_marg_entry', v_is_marg,
        'record', v_after
    );
END;
$$;

GRANT EXECUTE ON FUNCTION public.edit_ledger_entry(TEXT, UUID, JSONB, TEXT, UUID) TO authenticated;

-- ----------------------------------------------------------------------------
-- 5. ATOMIC VOID (SOFT-DELETE) & ADMIN RESTORE RPCS (ZERO HARD DELETES)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.void_ledger_entry(
    p_entity_type TEXT,
    p_entity_id UUID,
    p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_is_admin BOOLEAN := public.is_super_admin_user();
    v_actor TEXT := public.ledger_actor_label();
    v_role_label TEXT := CASE WHEN v_is_admin THEN 'admin' ELSE 'staff' END;
    v_reason TEXT := TRIM(COALESCE(p_reason, ''));
    v_is_marg BOOLEAN := FALSE;
    v_inv public.invoices%ROWTYPE;
    v_pay public.payments%ROWTYPE;
    v_sal public.sales%ROWTYPE;
    v_before JSONB;
    v_cust_id UUID;
    v_voucher_no TEXT;
BEGIN
    IF NOT public.is_partner_ledger_editor() THEN
        RAISE EXCEPTION 'Forbidden: Approved Partner CRM access required' USING ERRCODE = '42501';
    END IF;
    IF LENGTH(v_reason) < 3 THEN
        RAISE EXCEPTION 'Void reason is required (minimum 3 characters)';
    END IF;

    IF p_entity_type = 'invoice' THEN
        SELECT * INTO v_inv FROM public.invoices WHERE id = p_entity_id FOR UPDATE;
        IF NOT FOUND THEN RAISE EXCEPTION 'Invoice not found'; END IF;
        IF COALESCE(v_inv.is_superseded, FALSE) = TRUE THEN
            RAISE EXCEPTION 'Invoice is already voided/superseded';
        END IF;
        v_is_marg := (
            COALESCE(v_inv.reconciliation_source, 'CRM') IN ('MARG_IMPORTED', 'MARG_RECONCILED')
            OR LOWER(COALESCE(to_jsonb(v_inv)->>'source_tag', '')) LIKE '%marg%'
            OR NULLIF(TRIM(COALESCE(to_jsonb(v_inv)->>'marg_voucher_ref', '')), '') IS NOT NULL
            OR (to_jsonb(v_inv)->>'sync_batch_id') IS NOT NULL
        );
        IF v_is_marg AND NOT v_is_admin THEN
            RAISE EXCEPTION 'Forbidden: Only Admin can void Marg-uploaded invoices' USING ERRCODE = '42501';
        END IF;

        v_before := to_jsonb(v_inv);
        v_cust_id := v_inv.customer_id;
        v_voucher_no := v_inv.invoice_no;

        UPDATE public.invoices
           SET is_superseded = TRUE,
               superseded_at = now(),
               void_reason = v_reason,
               edited_at = now(),
               edited_by = v_actor,
               edit_reason = v_reason,
               edit_count = COALESCE(edit_count, 0) + 1
         WHERE id = p_entity_id;

        UPDATE public.sales s
           SET is_superseded = TRUE,
               superseded_at = now(),
               void_reason = 'Mirrored invoice voided: ' || v_reason
         WHERE s.id IN (
             SELECT s2.id FROM public.sales s2
              WHERE COALESCE(s2.is_superseded, FALSE) = FALSE
                AND (
                    s2.linked_invoice_id = p_entity_id
                    OR (
                        s2.linked_invoice_id IS NULL
                        AND s2.customer_id = v_inv.customer_id
                        AND s2.date::date = v_inv.date::date
                        AND ABS(COALESCE(s2.amount, 0) - COALESCE(v_inv.total_amount, 0)) < 1
                    )
                )
              LIMIT 1
         );

        UPDATE public.customers
           SET outstanding_balance = GREATEST(0, COALESCE(outstanding_balance, 0) - COALESCE(v_inv.total_amount, 0)),
               last_updated = now()
         WHERE id = v_cust_id;

        PERFORM public.refresh_customer_sales_stats_internal(v_cust_id);

    ELSIF p_entity_type = 'payment' THEN
        SELECT * INTO v_pay FROM public.payments WHERE id = p_entity_id FOR UPDATE;
        IF NOT FOUND THEN RAISE EXCEPTION 'Payment not found'; END IF;
        IF COALESCE(v_pay.is_superseded, FALSE) = TRUE THEN
            RAISE EXCEPTION 'Payment is already voided/superseded';
        END IF;
        v_is_marg := (
            COALESCE(v_pay.reconciliation_source, 'CRM') IN ('MARG_IMPORTED', 'MARG_RECONCILED')
            OR NULLIF(TRIM(COALESCE(to_jsonb(v_pay)->>'marg_voucher_ref', '')), '') IS NOT NULL
            OR (to_jsonb(v_pay)->>'sync_batch_id') IS NOT NULL
        );
        IF v_is_marg AND NOT v_is_admin THEN
            RAISE EXCEPTION 'Forbidden: Only Admin can void Marg-uploaded payments' USING ERRCODE = '42501';
        END IF;

        v_before := to_jsonb(v_pay);
        v_cust_id := v_pay.customer_id;
        v_voucher_no := COALESCE(v_pay.utr_reference, v_pay.reference_no, 'RCPT');

        UPDATE public.payments
           SET is_superseded = TRUE,
               superseded_at = now(),
               void_reason = v_reason,
               edited_at = now(),
               edited_by = v_actor,
               edit_reason = v_reason,
               edit_count = COALESCE(edit_count, 0) + 1
         WHERE id = p_entity_id;

        UPDATE public.customers
           SET outstanding_balance = GREATEST(0, COALESCE(outstanding_balance, 0) + COALESCE(v_pay.amount, 0)),
               last_updated = now()
         WHERE id = v_cust_id;

    ELSIF p_entity_type = 'sale' THEN
        SELECT * INTO v_sal FROM public.sales WHERE id = p_entity_id FOR UPDATE;
        IF NOT FOUND THEN RAISE EXCEPTION 'Sale row not found'; END IF;
        IF COALESCE(v_sal.is_superseded, FALSE) = TRUE THEN
            RAISE EXCEPTION 'Sale row is already voided/superseded';
        END IF;
        v_is_marg := (
            (to_jsonb(v_sal)->>'sync_batch_id') IS NOT NULL
            OR COALESCE(to_jsonb(v_sal)->>'data_source', 'marg_erp') NOT IN ('manual_crm', 'proforma_conversion')
        );
        IF v_is_marg AND NOT v_is_admin THEN
            RAISE EXCEPTION 'Forbidden: Only Admin can void Marg Sync sale entries' USING ERRCODE = '42501';
        END IF;

        v_before := to_jsonb(v_sal);
        v_cust_id := v_sal.customer_id;
        v_voucher_no := 'SYN-' || UPPER(RIGHT(REPLACE(v_sal.id::text, '-', ''), 6));

        UPDATE public.sales
           SET is_superseded = TRUE,
               superseded_at = now(),
               void_reason = v_reason,
               edited_at = now(),
               edited_by = v_actor,
               edit_reason = v_reason,
               edit_count = COALESCE(edit_count, 0) + 1
         WHERE id = p_entity_id;

        PERFORM public.refresh_customer_sales_stats_internal(v_cust_id);
    ELSE
        RAISE EXCEPTION 'Unsupported entity_type: %', p_entity_type;
    END IF;

    INSERT INTO public.ledger_entry_audit_logs (
        customer_id, entity_type, entity_id, action, is_marg_entry, voucher_no,
        reason, before_json, after_json, changed_by, changed_by_name, changed_by_role
    ) VALUES (
        v_cust_id, p_entity_type, p_entity_id, 'void', v_is_marg, v_voucher_no,
        v_reason, v_before, jsonb_build_object('is_superseded', TRUE, 'void_reason', v_reason),
        auth.uid(), v_actor, v_role_label
    );

    RETURN jsonb_build_object('success', TRUE, 'entity_type', p_entity_type, 'entity_id', p_entity_id);
END;
$$;

GRANT EXECUTE ON FUNCTION public.void_ledger_entry(TEXT, UUID, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.restore_ledger_entry(
    p_entity_type TEXT,
    p_entity_id UUID,
    p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_actor TEXT := public.ledger_actor_label();
    v_reason TEXT := TRIM(COALESCE(p_reason, 'Restored by Admin'));
    v_inv public.invoices%ROWTYPE;
    v_pay public.payments%ROWTYPE;
    v_sal public.sales%ROWTYPE;
    v_cust_id UUID;
    v_voucher_no TEXT;
BEGIN
    IF NOT public.is_super_admin_user() THEN
        RAISE EXCEPTION 'Forbidden: Only Admin can restore voided/superseded ledger entries' USING ERRCODE = '42501';
    END IF;

    IF p_entity_type = 'invoice' THEN
        SELECT * INTO v_inv FROM public.invoices WHERE id = p_entity_id FOR UPDATE;
        IF NOT FOUND THEN RAISE EXCEPTION 'Invoice not found'; END IF;
        v_cust_id := v_inv.customer_id;
        v_voucher_no := v_inv.invoice_no;
        UPDATE public.invoices
           SET is_superseded = FALSE,
               superseded_at = NULL,
               void_reason = NULL,
               edited_at = now(),
               edited_by = v_actor,
               edit_reason = v_reason
         WHERE id = p_entity_id;
        UPDATE public.customers
           SET outstanding_balance = GREATEST(0, COALESCE(outstanding_balance, 0) + COALESCE(v_inv.total_amount, 0)),
               last_updated = now()
         WHERE id = v_cust_id;
        PERFORM public.refresh_customer_sales_stats_internal(v_cust_id);
    ELSIF p_entity_type = 'payment' THEN
        SELECT * INTO v_pay FROM public.payments WHERE id = p_entity_id FOR UPDATE;
        IF NOT FOUND THEN RAISE EXCEPTION 'Payment not found'; END IF;
        v_cust_id := v_pay.customer_id;
        v_voucher_no := COALESCE(v_pay.utr_reference, v_pay.reference_no, 'RCPT');
        UPDATE public.payments
           SET is_superseded = FALSE,
               superseded_at = NULL,
               void_reason = NULL,
               edited_at = now(),
               edited_by = v_actor,
               edit_reason = v_reason
         WHERE id = p_entity_id;
        UPDATE public.customers
           SET outstanding_balance = GREATEST(0, COALESCE(outstanding_balance, 0) - COALESCE(v_pay.amount, 0)),
               last_updated = now()
         WHERE id = v_cust_id;
    ELSIF p_entity_type = 'sale' THEN
        SELECT * INTO v_sal FROM public.sales WHERE id = p_entity_id FOR UPDATE;
        IF NOT FOUND THEN RAISE EXCEPTION 'Sale not found'; END IF;
        v_cust_id := v_sal.customer_id;
        v_voucher_no := 'SYN-' || UPPER(RIGHT(REPLACE(v_sal.id::text, '-', ''), 6));
        UPDATE public.sales
           SET is_superseded = FALSE,
               superseded_at = NULL,
               void_reason = NULL,
               edited_at = now(),
               edited_by = v_actor,
               edit_reason = v_reason
         WHERE id = p_entity_id;
        PERFORM public.refresh_customer_sales_stats_internal(v_cust_id);
    ELSE
        RAISE EXCEPTION 'Unsupported entity_type: %', p_entity_type;
    END IF;

    INSERT INTO public.ledger_entry_audit_logs (
        customer_id, entity_type, entity_id, action, is_marg_entry, voucher_no,
        reason, after_json, changed_by, changed_by_name, changed_by_role
    ) VALUES (
        v_cust_id, p_entity_type, p_entity_id, 'restore', FALSE, v_voucher_no,
        v_reason, jsonb_build_object('is_superseded', FALSE),
        auth.uid(), v_actor, 'admin'
    );

    RETURN jsonb_build_object('success', TRUE, 'entity_type', p_entity_type, 'entity_id', p_entity_id);
END;
$$;

GRANT EXECUTE ON FUNCTION public.restore_ledger_entry(TEXT, UUID, TEXT) TO authenticated;

-- ----------------------------------------------------------------------------
-- 6. ADMIN-ONLY OPENING BALANCE b/f & SAFE BALANCE RESYNC RPCS
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_customer_opening_balance(
    p_customer_id UUID,
    p_amount NUMERIC,
    p_date DATE,
    p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_actor TEXT := public.ledger_actor_label();
    v_old_bf NUMERIC(14, 2) := 0;
    v_old_dt DATE;
    v_new_bf NUMERIC(14, 2) := COALESCE(p_amount, 0);
BEGIN
    IF NOT public.is_super_admin_user() THEN
        RAISE EXCEPTION 'Forbidden: Only Admin can update Opening Balance b/f' USING ERRCODE = '42501';
    END IF;

    SELECT COALESCE(opening_balance_bf, 0), opening_balance_date
      INTO v_old_bf, v_old_dt
      FROM public.customers
     WHERE id = p_customer_id
     FOR UPDATE;

    UPDATE public.customers
       SET opening_balance_bf = v_new_bf,
           opening_balance_date = COALESCE(p_date, opening_balance_date, (date_trunc('year', now())::date)),
           last_updated = now()
     WHERE id = p_customer_id;

    INSERT INTO public.ledger_entry_audit_logs (
        customer_id, entity_type, entity_id, action, is_marg_entry, voucher_no,
        reason, before_json, after_json, changed_by, changed_by_name, changed_by_role
    ) VALUES (
        p_customer_id, 'opening_balance', p_customer_id, 'opening_balance', FALSE, 'OP-BAL',
        COALESCE(NULLIF(TRIM(p_reason), ''), 'Opening balance b/f updated'),
        jsonb_build_object('opening_balance_bf', v_old_bf, 'opening_balance_date', v_old_dt),
        jsonb_build_object('opening_balance_bf', v_new_bf, 'opening_balance_date', p_date),
        auth.uid(), v_actor, 'admin'
    );

    RETURN jsonb_build_object('success', TRUE, 'opening_balance_bf', v_new_bf, 'opening_balance_date', p_date);
END;
$$;

GRANT EXECUTE ON FUNCTION public.set_customer_opening_balance(UUID, NUMERIC, DATE, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.sync_customer_balance_to_ledger(
    p_customer_id UUID,
    p_target_balance NUMERIC,
    p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_actor TEXT := public.ledger_actor_label();
    v_old_bal NUMERIC(14, 2) := 0;
    v_new_bal NUMERIC(14, 2) := GREATEST(0, COALESCE(p_target_balance, 0));
BEGIN
    IF NOT public.is_super_admin_user() THEN
        RAISE EXCEPTION 'Forbidden: Only Admin can resync partner cached balance' USING ERRCODE = '42501';
    END IF;

    SELECT COALESCE(outstanding_balance, 0)
      INTO v_old_bal
      FROM public.customers
     WHERE id = p_customer_id
     FOR UPDATE;

    UPDATE public.customers
       SET outstanding_balance = v_new_bal,
           last_updated = now()
     WHERE id = p_customer_id;

    PERFORM public.refresh_customer_sales_stats_internal(p_customer_id);

    INSERT INTO public.ledger_entry_audit_logs (
        customer_id, entity_type, entity_id, action, is_marg_entry, voucher_no,
        reason, before_json, after_json, changed_by, changed_by_name, changed_by_role
    ) VALUES (
        p_customer_id, 'balance_sync', p_customer_id, 'balance_sync', FALSE, 'SYNC-BAL',
        COALESCE(NULLIF(TRIM(p_reason), ''), 'Cached partner balance synced to ledger statement'),
        jsonb_build_object('outstanding_balance', v_old_bal),
        jsonb_build_object('outstanding_balance', v_new_bal),
        auth.uid(), v_actor, 'admin'
    );

    RETURN jsonb_build_object('success', TRUE, 'previous_balance', v_old_bal, 'new_balance', v_new_bal);
END;
$$;

GRANT EXECUTE ON FUNCTION public.sync_customer_balance_to_ledger(UUID, NUMERIC, TEXT) TO authenticated;

COMMIT;
