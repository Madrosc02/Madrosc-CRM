-- ============================================================================
-- PHASE 6B: MARG DAILY SYNC HUB & NEAR-EXPIRY BATCH CLEARANCE ALERTS
-- Target Supabase project: uxstrrdgyqdrcrpqtkwq
-- STRICTLY SCHEMA / POLICY / INDEX-ONLY (ADDITIVE & IDEMPOTENT).
-- ZERO INSERT / UPDATE / DELETE statements on live production tables.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. PRODUCT BATCHES & EXPIRY TABLE (`public.product_batches`)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.product_batches (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
    batch_no TEXT NOT NULL,
    expiry_date DATE NOT NULL,
    qty_available NUMERIC(12, 2) NOT NULL DEFAULT 0,
    mrp NUMERIC(12, 2),
    ptr NUMERIC(12, 2),
    pts NUMERIC(12, 2),
    clearance_scheme TEXT,
    last_synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (product_id, batch_no)
);

CREATE INDEX IF NOT EXISTS idx_product_batches_product_expiry
    ON public.product_batches (product_id, expiry_date ASC);

CREATE INDEX IF NOT EXISTS idx_product_batches_expiry_date
    ON public.product_batches (expiry_date ASC)
    WHERE qty_available > 0;

ALTER TABLE public.product_batches ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS product_batches_select_authenticated ON public.product_batches;
CREATE POLICY product_batches_select_authenticated
    ON public.product_batches
    FOR SELECT
    TO authenticated
    USING (TRUE);

DROP POLICY IF EXISTS product_batches_write_authorized ON public.product_batches;
CREATE POLICY product_batches_write_authorized
    ON public.product_batches
    FOR ALL
    TO authenticated
    USING (
        public.is_super_admin_user()
        OR EXISTS (
            SELECT 1
            FROM public.user_roles ur
            WHERE ur.user_id = auth.uid()
              AND COALESCE((to_jsonb(ur)->>'is_active')::BOOLEAN, TRUE) = TRUE
              AND COALESCE((to_jsonb(ur)->'user_authorities'->>'can_upload_marg_ledger')::BOOLEAN, FALSE) = TRUE
        )
    )
    WITH CHECK (
        public.is_super_admin_user()
        OR EXISTS (
            SELECT 1
            FROM public.user_roles ur
            WHERE ur.user_id = auth.uid()
              AND COALESCE((to_jsonb(ur)->>'is_active')::BOOLEAN, TRUE) = TRUE
              AND COALESCE((to_jsonb(ur)->'user_authorities'->>'can_upload_marg_ledger')::BOOLEAN, FALSE) = TRUE
        )
    );

-- ----------------------------------------------------------------------------
-- 2. DAILY MARG SYNC AUDIT TABLE (`public.marg_daily_sync_runs`)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.marg_daily_sync_runs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sync_type TEXT NOT NULL
        CHECK (sync_type IN ('SALE_REGISTER', 'STOCK_AND_BATCH', 'RECEIPT_REGISTER')),
    sync_date DATE NOT NULL DEFAULT CURRENT_DATE,
    file_name TEXT NOT NULL,
    total_rows INTEGER NOT NULL DEFAULT 0,
    matched_rows INTEGER NOT NULL DEFAULT 0,
    inserted_rows INTEGER NOT NULL DEFAULT 0,
    updated_rows INTEGER NOT NULL DEFAULT 0,
    unmatched_rows INTEGER NOT NULL DEFAULT 0,
    unmatched_details_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    status TEXT NOT NULL DEFAULT 'Completed'
        CHECK (status IN ('Completed', 'Completed with Unmatched', 'Failed')),
    uploaded_by TEXT NOT NULL DEFAULT 'Admin',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_marg_daily_sync_runs_created
    ON public.marg_daily_sync_runs (created_at DESC);

ALTER TABLE public.marg_daily_sync_runs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS marg_daily_sync_runs_select ON public.marg_daily_sync_runs;
CREATE POLICY marg_daily_sync_runs_select
    ON public.marg_daily_sync_runs
    FOR SELECT
    TO authenticated
    USING (
        public.is_super_admin_user()
        OR EXISTS (
            SELECT 1
            FROM public.user_roles ur
            WHERE ur.user_id = auth.uid()
              AND COALESCE((to_jsonb(ur)->>'is_active')::BOOLEAN, TRUE) = TRUE
              AND COALESCE((to_jsonb(ur)->'user_authorities'->>'can_upload_marg_ledger')::BOOLEAN, FALSE) = TRUE
        )
    );

DROP POLICY IF EXISTS marg_daily_sync_runs_write ON public.marg_daily_sync_runs;
CREATE POLICY marg_daily_sync_runs_write
    ON public.marg_daily_sync_runs
    FOR INSERT
    TO authenticated
    WITH CHECK (
        public.is_super_admin_user()
        OR EXISTS (
            SELECT 1
            FROM public.user_roles ur
            WHERE ur.user_id = auth.uid()
              AND COALESCE((to_jsonb(ur)->>'is_active')::BOOLEAN, TRUE) = TRUE
              AND COALESCE((to_jsonb(ur)->'user_authorities'->>'can_upload_marg_ledger')::BOOLEAN, FALSE) = TRUE
        )
    );

-- ----------------------------------------------------------------------------
-- 3. SAVED MARG COLUMN MAPPING TEMPLATES (`public.marg_column_mappings`)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.marg_column_mappings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sync_type TEXT NOT NULL UNIQUE
        CHECK (sync_type IN ('SALE_REGISTER', 'STOCK_AND_BATCH', 'RECEIPT_REGISTER')),
    mapping_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_by TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.marg_column_mappings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS marg_column_mappings_rw ON public.marg_column_mappings;
CREATE POLICY marg_column_mappings_rw
    ON public.marg_column_mappings
    FOR ALL
    TO authenticated
    USING (
        public.is_super_admin_user()
        OR EXISTS (
            SELECT 1
            FROM public.user_roles ur
            WHERE ur.user_id = auth.uid()
              AND COALESCE((to_jsonb(ur)->>'is_active')::BOOLEAN, TRUE) = TRUE
              AND COALESCE((to_jsonb(ur)->'user_authorities'->>'can_upload_marg_ledger')::BOOLEAN, FALSE) = TRUE
        )
    )
    WITH CHECK (
        public.is_super_admin_user()
        OR EXISTS (
            SELECT 1
            FROM public.user_roles ur
            WHERE ur.user_id = auth.uid()
              AND COALESCE((to_jsonb(ur)->>'is_active')::BOOLEAN, TRUE) = TRUE
              AND COALESCE((to_jsonb(ur)->'user_authorities'->>'can_upload_marg_ledger')::BOOLEAN, FALSE) = TRUE
        )
    );

-- ----------------------------------------------------------------------------
-- 4. ADDITIVE NEAR-EXPIRY SUMMARY COLUMNS ON public.products
-- ----------------------------------------------------------------------------
ALTER TABLE IF EXISTS public.products
    ADD COLUMN IF NOT EXISTS nearest_expiry_date DATE,
    ADD COLUMN IF NOT EXISTS near_expiry_qty NUMERIC(12, 2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS clearance_scheme_override TEXT;

COMMIT;
