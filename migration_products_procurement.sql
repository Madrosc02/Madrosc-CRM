-- Migration: 90-Day Procurement Reorder Engine & Packaging/Artwork Status for Products
ALTER TABLE IF EXISTS public.products
    ADD COLUMN IF NOT EXISTS vendor_name TEXT,
    ADD COLUMN IF NOT EXISTS batch_moq INTEGER DEFAULT 250,
    ADD COLUMN IF NOT EXISTS lead_time_days INTEGER DEFAULT 25,
    ADD COLUMN IF NOT EXISTS safety_stock_days INTEGER DEFAULT 15,
    ADD COLUMN IF NOT EXISTS artwork_status TEXT DEFAULT 'Market Ready';
