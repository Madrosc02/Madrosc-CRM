-- ============================================================================
-- MADROSC CRM — READ-ONLY LIVE SCHEMA VERIFICATION AUDIT
-- Target Supabase project: uxstrrdgyqdrcrpqtkwq
-- 100% READ-ONLY: Contains ONLY SELECT queries against PostgreSQL system catalogs.
-- ZERO CREATE / ALTER / INSERT / UPDATE / DELETE statements.
-- Output sorted with '❌ MISSING' FIRST at the top, '✅ EXISTS' below.
-- ============================================================================

WITH expected_objects (object_type, schema_name, table_name, obj_name, display_name, phase) AS (
    VALUES
        -- ====================================================================
        -- TABLES (Phase 1)
        -- ====================================================================
        ('TABLE', 'public', NULL, 'customers',                     'public.customers',                     'Phase 1'),
        ('TABLE', 'public', NULL, 'customer_territories',          'public.customer_territories',          'Phase 1'),
        ('TABLE', 'public', NULL, 'products',                      'public.products',                      'Phase 1'),
        ('TABLE', 'public', NULL, 'sales',                         'public.sales',                         'Phase 1'),
        ('TABLE', 'public', NULL, 'invoices',                      'public.invoices',                      'Phase 1'),
        ('TABLE', 'public', NULL, 'invoice_items',                 'public.invoice_items',                 'Phase 1'),
        ('TABLE', 'public', NULL, 'payments',                      'public.payments',                      'Phase 1'),
        ('TABLE', 'public', NULL, 'remarks',                       'public.remarks',                       'Phase 1'),
        ('TABLE', 'public', NULL, 'tasks',                         'public.tasks',                         'Phase 1'),
        ('TABLE', 'public', NULL, 'goals',                         'public.goals',                         'Phase 1'),
        ('TABLE', 'public', NULL, 'milestones',                    'public.milestones',                    'Phase 1'),
        ('TABLE', 'public', NULL, 'historical_snapshots',          'public.historical_snapshots',          'Phase 1'),
        ('TABLE', 'public', NULL, 'user_settings',                 'public.user_settings',                 'Phase 1'),
        ('TABLE', 'public', NULL, 'user_roles',                    'public.user_roles',                    'Phase 1'),
        ('TABLE', 'public', NULL, 'role_permission_matrix',        'public.role_permission_matrix',        'Phase 1'),
        ('TABLE', 'public', NULL, 'admin_approvals',               'public.admin_approvals',               'Phase 1'),
        ('TABLE', 'public', NULL, 'admin_audit_logs',              'public.admin_audit_logs',              'Phase 1'),
        ('TABLE', 'public', NULL, 'message_templates',             'public.message_templates',             'Phase 1'),
        ('TABLE', 'public', NULL, 'message_dispatch_logs',         'public.message_dispatch_logs',         'Phase 1'),
        ('TABLE', 'public', NULL, 'payment_commitments',           'public.payment_commitments',           'Phase 1'),
        ('TABLE', 'public', NULL, 'call_quotes',                   'public.call_quotes',                   'Phase 1'),
        ('TABLE', 'public', NULL, 'special_molecule_demands',      'public.special_molecule_demands',      'Phase 1'),

        -- ====================================================================
        -- TABLES (Phase 2 — Growth & Acquisition)
        -- ====================================================================
        ('TABLE', 'public', NULL, 'leads',                         'public.leads',                         'Phase 2'),
        ('TABLE', 'public', NULL, 'lead_activities',               'public.lead_activities',               'Phase 2'),
        ('TABLE', 'public', NULL, 'lead_sample_dispatches',        'public.lead_sample_dispatches',        'Phase 2'),
        ('TABLE', 'public', NULL, 'lead_proformas',                'public.lead_proformas',                'Phase 2'),
        ('TABLE', 'public', NULL, 'acquisition_rate_approvals',    'public.acquisition_rate_approvals',    'Phase 2'),
        ('TABLE', 'public', NULL, 'acquisition_tasks',             'public.acquisition_tasks',             'Phase 2'),
        ('TABLE', 'public', NULL, 'acquisition_targets',           'public.acquisition_targets',           'Phase 2'),
        ('TABLE', 'public', NULL, 'acquisition_sequences',         'public.acquisition_sequences',         'Phase 2'),
        ('TABLE', 'public', NULL, 'acquisition_channel_spend',     'public.acquisition_channel_spend',     'Phase 2'),
        ('TABLE', 'public', NULL, 'acquisition_battlecards',       'public.acquisition_battlecards',       'Phase 2'),
        ('TABLE', 'public', NULL, 'acquisition_collaterals',       'public.acquisition_collaterals',       'Phase 2'),
        ('TABLE', 'public', NULL, 'collateral_share_events',       'public.collateral_share_events',       'Phase 2'),
        ('TABLE', 'public', NULL, 'company_pitch_assets',          'public.company_pitch_assets',          'Phase 2'),
        ('TABLE', 'public', NULL, 'yearly_incentive_slabs',        'public.yearly_incentive_slabs',        'Phase 2'),

        -- ====================================================================
        -- TABLES (Phase 3A — Financial Documents & Marg Reconciliation)
        -- ====================================================================
        ('TABLE', 'public', NULL, 'invoice_line_items',            'public.invoice_line_items',            'Phase 3A'),
        ('TABLE', 'public', NULL, 'marg_ledger_reconciliations',   'public.marg_ledger_reconciliations',   'Phase 3A'),

        -- ====================================================================
        -- CRITICAL COLUMNS (Phase 2)
        -- ====================================================================
        ('COLUMN', 'public', 'user_roles',      'workspace_access',    'public.user_roles.workspace_access',       'Phase 2'),
        ('COLUMN', 'public', 'user_roles',      'enterprise_role',     'public.user_roles.enterprise_role',        'Phase 2'),
        ('COLUMN', 'public', 'leads',           'is_demo',             'public.leads.is_demo',                     'Phase 2'),
        ('COLUMN', 'public', 'leads',           'demanded_molecules',  'public.leads.demanded_molecules',          'Phase 2'),
        ('COLUMN', 'public', 'leads',           'whatsapp_opt_in',     'public.leads.whatsapp_opt_in',             'Phase 2'),
        ('COLUMN', 'public', 'leads',           'converted_by',        'public.leads.converted_by',                'Phase 2'),
        ('COLUMN', 'public', 'leads',           'allocated_crm_executive', 'public.leads.allocated_crm_executive', 'Phase 2'),
        ('COLUMN', 'public', 'lead_activities', 'duration_seconds',    'public.lead_activities.duration_seconds',  'Phase 2'),
        ('COLUMN', 'public', 'customers',       'firm_name',           'public.customers.firm_name',               'Phase 1'),
        ('COLUMN', 'public', 'customers',       'last_updated',        'public.customers.last_updated',            'Phase 1'),

        -- ====================================================================
        -- CRITICAL COLUMNS (Phase 3A — GST Invoice, Payment Proof, Bilty, Marg)
        -- ====================================================================
        ('COLUMN', 'public', 'invoices', 'gst_invoice_file_url',   'public.invoices.gst_invoice_file_url',   'Phase 3A'),
        ('COLUMN', 'public', 'invoices', 'bilty_file_url',         'public.invoices.bilty_file_url',         'Phase 3A'),
        ('COLUMN', 'public', 'invoices', 'bilty_lr_number',        'public.invoices.bilty_lr_number',        'Phase 3A'),
        ('COLUMN', 'public', 'invoices', 'transporter_name',       'public.invoices.transporter_name',       'Phase 3A'),
        ('COLUMN', 'public', 'invoices', 'dispatch_date',          'public.invoices.dispatch_date',          'Phase 3A'),
        ('COLUMN', 'public', 'invoices', 'cases_count',            'public.invoices.cases_count',            'Phase 3A'),
        ('COLUMN', 'public', 'invoices', 'reconciliation_source',  'public.invoices.reconciliation_source',  'Phase 3A'),
        ('COLUMN', 'public', 'invoices', 'marg_voucher_ref',       'public.invoices.marg_voucher_ref',       'Phase 3A'),
        ('COLUMN', 'public', 'invoices', 'is_demo',                'public.invoices.is_demo',                'Phase 3A'),
        ('COLUMN', 'public', 'payments', 'proof_file_url',         'public.payments.proof_file_url',         'Phase 3A'),
        ('COLUMN', 'public', 'payments', 'source_message_text',    'public.payments.source_message_text',    'Phase 3A'),
        ('COLUMN', 'public', 'payments', 'utr_reference',          'public.payments.utr_reference',          'Phase 3A'),
        ('COLUMN', 'public', 'payments', 'bank_name',              'public.payments.bank_name',              'Phase 3A'),
        ('COLUMN', 'public', 'payments', 'reconciliation_source',  'public.payments.reconciliation_source',  'Phase 3A'),
        ('COLUMN', 'public', 'payments', 'marg_voucher_ref',       'public.payments.marg_voucher_ref',       'Phase 3A'),
        ('COLUMN', 'public', 'payments', 'is_demo',                'public.payments.is_demo',                'Phase 3A'),

        -- ====================================================================
        -- CRITICAL COLUMNS (Phase 3B — FY Gift Slabs & Client Proforma)
        -- ====================================================================
        ('COLUMN', 'public', 'yearly_incentive_slabs', 'gift_article_name', 'public.yearly_incentive_slabs.gift_article_name', 'Phase 3B'),
        ('COLUMN', 'public', 'yearly_incentive_slabs', 'gift_category',     'public.yearly_incentive_slabs.gift_category',     'Phase 3B'),
        ('COLUMN', 'public', 'yearly_incentive_slabs', 'gift_image_url',    'public.yearly_incentive_slabs.gift_image_url',    'Phase 3B'),
        ('COLUMN', 'public', 'yearly_incentive_slabs', 'applies_to',        'public.yearly_incentive_slabs.applies_to',        'Phase 3B'),
        ('COLUMN', 'public', 'lead_proformas',         'customer_id',       'public.lead_proformas.customer_id',               'Phase 3B'),
        ('COLUMN', 'public', 'lead_proformas',         'entity_context',    'public.lead_proformas.entity_context',            'Phase 3B'),

        -- ====================================================================
        -- CRITICAL COLUMNS (Phase 3C — Multi-District & Smart Catalog)
        -- ====================================================================
        ('COLUMN', 'public', 'customer_territories', 'lock_type',           'public.customer_territories.lock_type',      'Phase 3C'),
        ('COLUMN', 'public', 'customer_territories', 'is_primary',          'public.customer_territories.is_primary',     'Phase 3C'),
        ('COLUMN', 'public', 'customer_territories', 'allocated_at',        'public.customer_territories.allocated_at',   'Phase 3C'),
        ('COLUMN', 'public', 'products',             'manufacturer_name',   'public.products.manufacturer_name',          'Phase 3C'),
        ('COLUMN', 'public', 'products',             'indication_summary',  'public.products.indication_summary',         'Phase 3C'),
        ('COLUMN', 'public', 'products',             'search_keywords',     'public.products.search_keywords',            'Phase 3C'),

        -- ====================================================================
        -- VIEWS
        -- ====================================================================
        ('VIEW', 'public', NULL, 'v_district_availability', 'public.v_district_availability', 'Phase 2'),
        ('VIEW', 'public', NULL, 'v_territory_whitespace',  'public.v_territory_whitespace',  'Phase 2'),

        -- ====================================================================
        -- RPC FUNCTIONS
        -- ====================================================================
        ('RPC FUNCTION', 'public', NULL, 'create_sale_txn',                     'public.create_sale_txn',                     'Phase 1'),
        ('RPC FUNCTION', 'public', NULL, 'create_payment_txn',                  'public.create_payment_txn',                  'Phase 1'),
        ('RPC FUNCTION', 'public', NULL, 'create_invoice_txn',                  'public.create_invoice_txn',                  'Phase 1'),
        ('RPC FUNCTION', 'public', NULL, 'create_bill_txn',                     'public.create_bill_txn',                     'Phase 1'),
        ('RPC FUNCTION', 'public', NULL, 'get_client_sales_timeseries',         'public.get_client_sales_timeseries',         'Phase 1'),
        ('RPC FUNCTION', 'public', NULL, 'check_lead_duplicate',                'public.check_lead_duplicate',                'Phase 2'),
        ('RPC FUNCTION', 'public', NULL, 'convert_lead_to_client',              'public.convert_lead_to_client',              'Phase 2'),
        ('RPC FUNCTION', 'public', NULL, 'merge_duplicate_lead',                'public.merge_duplicate_lead',                'Phase 2'),
        ('RPC FUNCTION', 'public', NULL, 'search_leads_and_clients',            'public.search_leads_and_clients',            'Phase 2'),
        ('RPC FUNCTION', 'public', NULL, 'fetch_pitch_catalog_products',        'public.fetch_pitch_catalog_products',        'Phase 2'),
        ('RPC FUNCTION', 'public', NULL, 'fetch_top_demanding_products',        'public.fetch_top_demanding_products',        'Phase 2'),
        ('RPC FUNCTION', 'public', NULL, 'get_district_availability',           'public.get_district_availability',           'Phase 2'),
        ('RPC FUNCTION', 'public', NULL, 'get_collateral_by_token',             'public.get_collateral_by_token',             'Phase 2'),
        ('RPC FUNCTION', 'public', NULL, 'record_collateral_view',              'public.record_collateral_view',              'Phase 2'),
        ('RPC FUNCTION', 'public', NULL, 'fetch_client_product_billing_summary','public.fetch_client_product_billing_summary','Phase 3B'),
        ('RPC FUNCTION', 'public', NULL, 'fetch_client_product_bill_history',   'public.fetch_client_product_bill_history',   'Phase 3B'),
        ('RPC FUNCTION', 'public', NULL, 'check_district_monopoly_conflict',    'public.check_district_monopoly_conflict',    'Phase 3C'),

        -- ====================================================================
        -- STORAGE BUCKETS
        -- ====================================================================
        ('STORAGE BUCKET', 'storage', NULL, 'invoice_pdfs',       'storage.buckets: invoice_pdfs',       'Phase 1'),
        ('STORAGE BUCKET', 'storage', NULL, 'crm-financial-docs', 'storage.buckets: crm-financial-docs', 'Phase 3A')
),
checked AS (
    SELECT
        e.object_type,
        e.display_name AS object_name,
        e.phase,
        CASE
            WHEN e.object_type = 'TABLE' THEN EXISTS (
                SELECT 1
                FROM information_schema.tables t
                WHERE t.table_schema = e.schema_name
                  AND t.table_name = e.obj_name
                  AND t.table_type = 'BASE TABLE'
            )
            WHEN e.object_type = 'VIEW' THEN EXISTS (
                SELECT 1
                FROM information_schema.views v
                WHERE v.table_schema = e.schema_name
                  AND v.table_name = e.obj_name
            )
            WHEN e.object_type = 'COLUMN' THEN EXISTS (
                SELECT 1
                FROM information_schema.columns c
                WHERE c.table_schema = e.schema_name
                  AND c.table_name = e.table_name
                  AND c.column_name = e.obj_name
            )
            WHEN e.object_type = 'RPC FUNCTION' THEN EXISTS (
                SELECT 1
                FROM pg_proc p
                INNER JOIN pg_namespace n ON n.oid = p.pronamespace
                WHERE n.nspname = e.schema_name
                  AND p.proname = e.obj_name
            )
            WHEN e.object_type = 'STORAGE BUCKET' THEN EXISTS (
                SELECT 1
                FROM storage.buckets b
                WHERE b.id = e.obj_name
            )
            ELSE FALSE
        END AS is_present
    FROM expected_objects e
)
SELECT
    CASE WHEN c.is_present THEN '✅ EXISTS' ELSE '❌ MISSING' END AS status,
    c.object_type,
    c.object_name,
    c.phase
FROM checked c
ORDER BY
    c.is_present ASC, -- '❌ MISSING' FIRST at the top
    CASE c.object_type
        WHEN 'TABLE' THEN 1
        WHEN 'COLUMN' THEN 2
        WHEN 'VIEW' THEN 3
        WHEN 'RPC FUNCTION' THEN 4
        WHEN 'STORAGE BUCKET' THEN 5
        ELSE 6
    END,
    c.phase,
    c.object_name;
