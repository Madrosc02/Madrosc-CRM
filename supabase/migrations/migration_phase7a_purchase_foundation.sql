-- ============================================================================
-- PHASE 7A: PURCHASE & THIRD-PARTY MANUFACTURING FOUNDATION (/purchase)
-- Target Supabase project: uxstrrdgyqdrcrpqtkwq
-- STRICTLY ADDITIVE, IDEMPOTENT & SCHEMA-ONLY.
-- ZERO DROP TABLE / TRUNCATE / DELETE / INSERT statements on live data.
-- Preserves protect_primary_owner_role() for mirmehrajahmad31@gmail.com.
-- Verified profiles table: public.user_roles (key: user_id).
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. ENABLE TRIGRAM SEARCH EXTENSION (fast partial/initials salt search)
-- ----------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- ----------------------------------------------------------------------------
-- 2. ADD PERMISSION FLAG ON VERIFIED USER PROFILES TABLE (public.user_roles)
-- ----------------------------------------------------------------------------
ALTER TABLE IF EXISTS public.user_roles
    ADD COLUMN IF NOT EXISTS can_access_purchase BOOLEAN NOT NULL DEFAULT false;

-- ----------------------------------------------------------------------------
-- 3. CENTRAL SECURITY GATEKEEPER FUNCTION: public.has_purchase_access()
--    Returns TRUE ONLY if:
--      a) Authenticated JWT email is Super Admin (mirmehrajahmad31@gmail.com), OR
--      b) An active, approved row exists in public.user_roles matching auth.uid()
--         with can_access_purchase = true.
--    Note: Uses SECURITY DEFINER + locked search_path to avoid RLS recursion.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.has_purchase_access()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT (
        LOWER(COALESCE(auth.jwt() ->> 'email', '')) = 'mirmehrajahmad31@gmail.com'
        OR EXISTS (
            SELECT 1
            FROM public.user_roles ur
            WHERE ur.user_id = auth.uid()
              AND (
                  LOWER(COALESCE(ur.email, '')) = 'mirmehrajahmad31@gmail.com'
                  OR (
                      COALESCE(ur.can_access_purchase, false) = true
                      AND COALESCE((to_jsonb(ur) ->> 'is_active')::BOOLEAN, true) = true
                      AND COALESCE(NULLIF(TRIM(to_jsonb(ur) ->> 'status'), ''), 'approved') = 'approved'
                  )
              )
        )
    );
$$;

REVOKE ALL ON FUNCTION public.has_purchase_access() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.has_purchase_access() FROM anon;
GRANT EXECUTE ON FUNCTION public.has_purchase_access() TO authenticated;

-- ----------------------------------------------------------------------------
-- 4. TABLE 1: public.manufacturers (Third-Party Manufacturing Plants)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.manufacturers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    manufacturer_name TEXT NOT NULL,
    plant_address TEXT,
    office_address TEXT,
    city TEXT,
    state TEXT,
    state_code TEXT,
    contact_person TEXT,
    secondary_contact TEXT,
    phone TEXT,
    whatsapp TEXT,
    email TEXT,
    gstin TEXT,
    mfg_license_no TEXT,
    mfg_license_expiry DATE,
    certifications TEXT[] NOT NULL DEFAULT '{}',
    certification_expiry DATE,
    segments TEXT[] NOT NULL DEFAULT '{}',
    payment_terms TEXT,
    lead_time_new_days INTEGER DEFAULT 45,
    lead_time_repeat_days INTEGER DEFAULT 25,
    is_active BOOLEAN NOT NULL DEFAULT true,
    notes TEXT,
    created_by UUID REFERENCES auth.users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_manufacturers_segments_gin
    ON public.manufacturers USING GIN (segments);

CREATE INDEX IF NOT EXISTS idx_manufacturers_certifications_gin
    ON public.manufacturers USING GIN (certifications);

CREATE INDEX IF NOT EXISTS idx_manufacturers_name_trgm
    ON public.manufacturers USING GIN (manufacturer_name gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_manufacturers_is_active
    ON public.manufacturers (is_active);

-- ----------------------------------------------------------------------------
-- 5. TABLE 2: public.manufacturer_approvals (Salt Approvals & Rate Cards)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.manufacturer_approvals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    manufacturer_id UUID NOT NULL REFERENCES public.manufacturers(id) ON DELETE CASCADE,
    raw_composition TEXT NOT NULL,
    normalized_composition TEXT NOT NULL,
    dosage_form TEXT,
    segment TEXT,
    regulatory_category TEXT NOT NULL DEFAULT 'Drug / Pharma',
    approval_type TEXT DEFAULT 'State FDA',
    packing TEXT,
    quoted_rate NUMERIC(12,2),
    rate_unit TEXT DEFAULT 'Per Strip / Unit',
    moq INTEGER,
    gst_percent NUMERIC(5,2) DEFAULT 12,
    rate_updated_at TIMESTAMPTZ,
    source_file_name TEXT,
    dedupe_fingerprint TEXT NOT NULL,
    notes TEXT,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_by UUID REFERENCES auth.users(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_mfg_approvals_unique_fingerprint
    ON public.manufacturer_approvals (manufacturer_id, dedupe_fingerprint);

CREATE INDEX IF NOT EXISTS idx_mfg_approvals_norm_comp_trgm
    ON public.manufacturer_approvals USING GIN (normalized_composition gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_mfg_approvals_raw_comp_trgm
    ON public.manufacturer_approvals USING GIN (raw_composition gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_mfg_approvals_manufacturer_id
    ON public.manufacturer_approvals (manufacturer_id);

CREATE INDEX IF NOT EXISTS idx_mfg_approvals_segment
    ON public.manufacturer_approvals (segment);

CREATE INDEX IF NOT EXISTS idx_mfg_approvals_approval_type
    ON public.manufacturer_approvals (approval_type);

CREATE INDEX IF NOT EXISTS idx_mfg_approvals_regulatory_category
    ON public.manufacturer_approvals (regulatory_category);

-- ----------------------------------------------------------------------------
-- 6. TABLE 3: public.purchase_upload_mappings (Saved Excel Column Layouts)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.purchase_upload_mappings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    manufacturer_id UUID REFERENCES public.manufacturers(id) ON DELETE CASCADE,
    mapping_name TEXT NOT NULL,
    column_map JSONB NOT NULL DEFAULT '{}'::jsonb,
    updated_by UUID REFERENCES auth.users(id),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_purchase_upload_mappings_mfg
    ON public.purchase_upload_mappings (manufacturer_id);

-- ----------------------------------------------------------------------------
-- 7. STRICT ROW LEVEL SECURITY (RLS) ON ALL 3 TABLES
--    Zero access for anon. Full CRUD strictly gated by public.has_purchase_access().
-- ----------------------------------------------------------------------------
ALTER TABLE public.manufacturers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.manufacturer_approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.purchase_upload_mappings ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.manufacturers FROM anon;
REVOKE ALL ON TABLE public.manufacturer_approvals FROM anon;
REVOKE ALL ON TABLE public.purchase_upload_mappings FROM anon;

-- manufacturers policies
DROP POLICY IF EXISTS manufacturers_select_purchase ON public.manufacturers;
CREATE POLICY manufacturers_select_purchase
    ON public.manufacturers
    FOR SELECT
    TO authenticated
    USING (public.has_purchase_access());

DROP POLICY IF EXISTS manufacturers_insert_purchase ON public.manufacturers;
CREATE POLICY manufacturers_insert_purchase
    ON public.manufacturers
    FOR INSERT
    TO authenticated
    WITH CHECK (public.has_purchase_access());

DROP POLICY IF EXISTS manufacturers_update_purchase ON public.manufacturers;
CREATE POLICY manufacturers_update_purchase
    ON public.manufacturers
    FOR UPDATE
    TO authenticated
    USING (public.has_purchase_access())
    WITH CHECK (public.has_purchase_access());

DROP POLICY IF EXISTS manufacturers_delete_purchase ON public.manufacturers;
CREATE POLICY manufacturers_delete_purchase
    ON public.manufacturers
    FOR DELETE
    TO authenticated
    USING (public.has_purchase_access());

-- manufacturer_approvals policies
DROP POLICY IF EXISTS mfg_approvals_select_purchase ON public.manufacturer_approvals;
CREATE POLICY mfg_approvals_select_purchase
    ON public.manufacturer_approvals
    FOR SELECT
    TO authenticated
    USING (public.has_purchase_access());

DROP POLICY IF EXISTS mfg_approvals_insert_purchase ON public.manufacturer_approvals;
CREATE POLICY mfg_approvals_insert_purchase
    ON public.manufacturer_approvals
    FOR INSERT
    TO authenticated
    WITH CHECK (public.has_purchase_access());

DROP POLICY IF EXISTS mfg_approvals_update_purchase ON public.manufacturer_approvals;
CREATE POLICY mfg_approvals_update_purchase
    ON public.manufacturer_approvals
    FOR UPDATE
    TO authenticated
    USING (public.has_purchase_access())
    WITH CHECK (public.has_purchase_access());

DROP POLICY IF EXISTS mfg_approvals_delete_purchase ON public.manufacturer_approvals;
CREATE POLICY mfg_approvals_delete_purchase
    ON public.manufacturer_approvals
    FOR DELETE
    TO authenticated
    USING (public.has_purchase_access());

-- purchase_upload_mappings policies
DROP POLICY IF EXISTS purchase_upload_mappings_select_purchase ON public.purchase_upload_mappings;
CREATE POLICY purchase_upload_mappings_select_purchase
    ON public.purchase_upload_mappings
    FOR SELECT
    TO authenticated
    USING (public.has_purchase_access());

DROP POLICY IF EXISTS purchase_upload_mappings_insert_purchase ON public.purchase_upload_mappings;
CREATE POLICY purchase_upload_mappings_insert_purchase
    ON public.purchase_upload_mappings
    FOR INSERT
    TO authenticated
    WITH CHECK (public.has_purchase_access());

DROP POLICY IF EXISTS purchase_upload_mappings_update_purchase ON public.purchase_upload_mappings;
CREATE POLICY purchase_upload_mappings_update_purchase
    ON public.purchase_upload_mappings
    FOR UPDATE
    TO authenticated
    USING (public.has_purchase_access())
    WITH CHECK (public.has_purchase_access());

DROP POLICY IF EXISTS purchase_upload_mappings_delete_purchase ON public.purchase_upload_mappings;
CREATE POLICY purchase_upload_mappings_delete_purchase
    ON public.purchase_upload_mappings
    FOR DELETE
    TO authenticated
    USING (public.has_purchase_access());

COMMIT;
