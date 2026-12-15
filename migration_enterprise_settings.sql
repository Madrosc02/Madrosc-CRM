-- Migration: Enterprise Control Center Settings & Communication Templates
-- Adds JSONB enterprise_settings column to public.user_settings for centralized workspace configuration.

ALTER TABLE public.user_settings
  ADD COLUMN IF NOT EXISTS enterprise_settings JSONB NOT NULL DEFAULT '{}'::jsonb;

-- Seed additional default templates for Dispatch LR Alerts, Live Call Quotes, and Price List Sharing
INSERT INTO public.message_templates (slug, name, channel, category, subject_template, body_template, outcome_tag)
VALUES
  (
    'dispatch-lr-alert',
    'Dispatch & LR Alert',
    'Both',
    'General',
    'Dispatched: Invoice {{invoice_no}} · LR {{LR_Number}} — {{Partner_Name}}',
    'Namaste {{contact_person}}, your order {{invoice_no}} for {{Partner_Name}} has been dispatched! Transport LR / GR #: {{LR_Number}}. Kindly confirm receipt upon delivery. — {{owner_name}}, Madrosc Pharma.',
    'Sent'
  ),
  (
    'live-call-quote',
    'Live Call Quote',
    'Both',
    'Scheme Offer',
    'Madrosc Pharma Quotation & Scheme Offer — {{Partner_Name}}',
    'Namaste {{contact_person}}, sharing your special in-call quotation for {{Partner_Name}} ({{territory}}) under {{Scheme_Offer}}. Reply OK to confirm same-day dispatch from our Chandigarh depot. — {{owner_name}}',
    'QuoteSent'
  ),
  (
    'price-list-share',
    'Price List Sharing',
    'Both',
    'Rate Card',
    'Updated Madrosc Pharma PTR/MRP Price List — {{Partner_Name}}',
    'Hi {{contact_person}}, attached/shared is the updated Madrosc Pharma PTR & MRP Price List for {{Partner_Name}} ({{territory}}) with active {{Scheme_Offer}} slabs. Let us know your priority SKUs for dispatch!',
    'QuoteSent'
  )
ON CONFLICT (slug) DO NOTHING;
