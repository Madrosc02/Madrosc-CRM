-- ============================================================================
-- PHASE 8C: VENDOR MULTI-DEPARTMENT CONTACTS (RATES, FOLLOW-UP & MORE)
-- Target Supabase project: uxstrrdgyqdrcrpqtkwq
-- Strictly additive, idempotent, schema-only migration.
-- ZERO INSERT / UPDATE / DELETE / DROP statements.
-- Existing public.manufacturers RLS policies automatically protect this column.
-- ============================================================================

-- JSONB array item shape:
-- {
--   "id": "uuid-or-string",
--   "department": "Rates & Quotation" | "Order Follow-Up" | "Artwork & Packaging"
--                 | "Accounts & Billing" | "Dispatch & Logistics"
--                 | "QA / Regulatory" | "Management / Owner",
--   "name": "Contact Person Name",
--   "phone": "9876543210",
--   "whatsapp": "9876543210",
--   "email": "dept@plant.com",
--   "notes": "Handles Beta-Lactam quotes / Dispatch & Bilty"
-- }

ALTER TABLE public.manufacturers
    ADD COLUMN IF NOT EXISTS department_contacts JSONB NOT NULL DEFAULT '[]'::jsonb;
