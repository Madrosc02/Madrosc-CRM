-- ============================================================================
-- Phase 25: Pinned Remarks (up to 3/partner) & Smart Transport / Delivery Address
-- Project: uxstrrdgyqdrcrpqtkwq (Madrosc CRM)
-- Purpose:
--   1. Allow pinning important client remarks (pinned_remark_ids on customers +
--      is_pinned/pinned_at/pinned_by on remarks with scoped UPDATE RLS policy).
--   2. Store structured Preferred Transport, 2-line dispatch remark, and
--      Delivery Address / Pincode when different from registered DL address.
-- Guardrails: Strictly additive & idempotent. Zero DROP / TRUNCATE / DELETE / demo INSERT.
-- ============================================================================

BEGIN;

-- 1. Partner transport, 2-line dispatch note, separate delivery address/pincode & pinned remark IDs
ALTER TABLE IF EXISTS public.customers
    ADD COLUMN IF NOT EXISTS preferred_transport TEXT,
    ADD COLUMN IF NOT EXISTS transport_remark TEXT,
    ADD COLUMN IF NOT EXISTS delivery_diff_from_dl BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS delivery_address TEXT,
    ADD COLUMN IF NOT EXISTS delivery_pincode TEXT,
    ADD COLUMN IF NOT EXISTS pinned_remark_ids TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

COMMENT ON COLUMN public.customers.transport_remark IS
    'Short dispatch/transport instruction (UI enforces max 2 lines / 140 chars).';
COMMENT ON COLUMN public.customers.delivery_diff_from_dl IS
    'True when physical delivery/godown address or pincode differs from registered DL address.';
COMMENT ON COLUMN public.customers.pinned_remark_ids IS
    'Ordered list of up to 3 pinned public.remarks IDs surfaced without scrolling.';

-- 2. Pin metadata on public.remarks
ALTER TABLE IF EXISTS public.remarks
    ADD COLUMN IF NOT EXISTS is_pinned BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS pinned_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS pinned_by TEXT;

CREATE INDEX IF NOT EXISTS idx_remarks_customer_pinned
    ON public.remarks (customer_id, pinned_at DESC)
    WHERE is_pinned = TRUE;

-- 3. Scoped UPDATE RLS policy on public.remarks (reuses Phase 13 helpers when present)
DO $$
BEGIN
    IF to_regclass('public.remarks') IS NOT NULL THEN
        ALTER TABLE public.remarks ENABLE ROW LEVEL SECURITY;
        DROP POLICY IF EXISTS "remarks_update_phase25_scoped" ON public.remarks;

        IF to_regprocedure('public.is_partner_admin_or_manager()') IS NOT NULL
           AND to_regprocedure('public.customer_visible_to_current_user(uuid,text[])') IS NOT NULL THEN
            CREATE POLICY "remarks_update_phase25_scoped"
                ON public.remarks FOR UPDATE TO authenticated
                USING (
                    public.is_partner_admin_or_manager()
                    OR EXISTS (
                        SELECT 1
                        FROM public.customers c
                        WHERE c.id::text = remarks.customer_id::text
                          AND (
                              COALESCE((to_jsonb(c)->>'is_demo')::BOOLEAN, FALSE) = TRUE
                              OR public.customer_visible_to_current_user(c.owner_user_id, c.tags)
                          )
                    )
                )
                WITH CHECK (
                    public.is_partner_admin_or_manager()
                    OR EXISTS (
                        SELECT 1
                        FROM public.customers c
                        WHERE c.id::text = remarks.customer_id::text
                          AND (
                              COALESCE((to_jsonb(c)->>'is_demo')::BOOLEAN, FALSE) = TRUE
                              OR public.customer_visible_to_current_user(c.owner_user_id, c.tags)
                          )
                    )
                );
        ELSE
            CREATE POLICY "remarks_update_phase25_scoped"
                ON public.remarks FOR UPDATE TO authenticated
                USING (auth.uid() IS NOT NULL)
                WITH CHECK (auth.uid() IS NOT NULL);
        END IF;
    END IF;
END $$;

COMMIT;
