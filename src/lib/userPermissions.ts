export type PartnerModuleKey =
  | 'dashboard'
  | 'analytics'
  | 'call_mode'
  | 'clients'
  | 'products'
  | 'party_ledger'
  | 'marg_daily_sync'
  | 'purchase'
  | 'reports'
  | 'settings'
  | 'admin_panel';

export type LeadsModuleKey =
  | 'leads_dashboard'
  | 'leads_call_mode'
  | 'leads_pipeline'
  | 'leads_proforma'
  | 'leads_territory'
  | 'leads_samples'
  | 'leads_vault'
  | 'leads_catalog'
  | 'leads_analytics';

export type AppModuleKey = PartnerModuleKey | LeadsModuleKey;

export type UserAuthorityKey =
  | 'can_edit_leads'
  | 'can_delete_records'
  | 'can_bulk_csv_import'
  | 'can_export_data'
  | 'can_view_product_margin'
  | 'can_view_manufacturer'
  | 'can_generate_proforma'
  | 'can_approve_special_rates'
  | 'can_convert_lead_to_client'
  | 'can_reassign_leads'
  | 'can_transfer_team_leads'
  | 'can_override_monopoly'
  | 'can_upload_marg_ledger'
  | 'can_access_purchase'
  | 'can_manage_schemes_and_gifts'
  | 'can_manage_users';

export type VisibleModulesMap = Partial<Record<AppModuleKey, boolean>>;
export type UserAuthoritiesMap = Partial<Record<UserAuthorityKey, boolean>>;

export interface PermissionItemDef<K extends string> {
  key: K;
  label: string;
  description?: string;
}

export const PARTNER_CRM_MODULE_DEFS: PermissionItemDef<PartnerModuleKey>[] = [
  { key: 'dashboard', label: 'Dashboard', description: 'Main executive KPI command center' },
  { key: 'analytics', label: 'Analytics Hub', description: 'Trends, cohorts & revenue intelligence' },
  { key: 'call_mode', label: 'Call Mode', description: 'Partner replenishment & follow-up dialer' },
  { key: 'clients', label: 'Clients', description: 'Active franchise partners directory' },
  { key: 'products', label: 'Products', description: 'Product master & portfolio catalog' },
  { key: 'party_ledger', label: 'Party Ledger', description: 'Outstanding dues & Marg statements' },
  { key: 'marg_daily_sync', label: 'Marg Daily Sync', description: 'Daily Sale Register, Stock/Batch & Receipt uploads' },
  { key: 'purchase', label: 'Purchase & Manufacturing Vault', description: 'Trade-Secret Restricted: 3rd-party manufacturers, salt approvals & rates' },
  { key: 'reports', label: 'Reports Studio', description: 'Custom reports & printable exports' },
  { key: 'settings', label: 'Settings', description: 'Workspace preferences & templates' },
  { key: 'admin_panel', label: 'Admin Governance Panel', description: 'Team, permissions & audit controls' },
];

export const LEADS_MODULE_DEFS: PermissionItemDef<LeadsModuleKey>[] = [
  { key: 'leads_dashboard', label: 'Acquisition Command', description: 'Lead pipeline KPIs & SLA queue' },
  { key: 'leads_call_mode', label: 'Acquisition Call Mode', description: 'Dialer, salt lookup & live logging' },
  { key: 'leads_pipeline', label: 'Leads & Pipeline Hub', description: 'Kanban, table & bulk actions' },
  { key: 'leads_proforma', label: 'Proforma Builder', description: 'Generate & print proforma invoices' },
  { key: 'leads_territory', label: 'Territory Radar', description: 'District vacancy & whitespace map' },
  { key: 'leads_samples', label: 'Sample Kit Tracker', description: 'Courier AWB & sample dispatches' },
  { key: 'leads_vault', label: 'Collateral Vault', description: 'Visual aids, PDFs & price lists' },
  { key: 'leads_catalog', label: 'Product Pitch Catalog', description: 'Cost-masked pitch catalog' },
  { key: 'leads_analytics', label: 'Acquisition Analytics', description: 'Funnel ROI & source attribution' },
];

export const USER_AUTHORITY_DEFS: PermissionItemDef<UserAuthorityKey>[] = [
  { key: 'can_edit_leads', label: 'Can Edit Leads & Clients' },
  { key: 'can_delete_records', label: 'Can Delete Records' },
  { key: 'can_bulk_csv_import', label: 'Can Bulk CSV Import' },
  { key: 'can_export_data', label: 'Can Export Excel / PDF Reports' },
  { key: 'can_view_product_margin', label: 'Can View Product Landing Cost / Margin %' },
  { key: 'can_view_manufacturer', label: 'Can View Manufacturer Names' },
  { key: 'can_generate_proforma', label: 'Can Generate Proforma Invoices' },
  { key: 'can_approve_special_rates', label: 'Can Approve Special Rates & Schemes' },
  { key: 'can_convert_lead_to_client', label: 'Can Convert Lead to Active Client' },
  { key: 'can_reassign_leads', label: 'Can Transfer Own / Assigned Leads Between Executives' },
  { key: 'can_transfer_team_leads', label: 'Can Transfer Leads Across Team (Bulk / Any Executive)' },
  { key: 'can_override_monopoly', label: 'Can Override Monopoly Territory' },
  { key: 'can_upload_marg_ledger', label: 'Can Upload & Reconcile Marg Ledger' },
  { key: 'can_access_purchase', label: 'Purchase & Manufacturing Vault (Trade-Secret Restricted)' },
  { key: 'can_manage_schemes_and_gifts', label: 'Can Manage Company Offers & FY Gift Slabs' },
  { key: 'can_manage_users', label: 'Can Manage Users & Permissions' },
];

export function getDefaultVisibleModules(
  enterpriseRole: string | null | undefined,
  workspaceAccess: string | null | undefined = 'both',
): Record<AppModuleKey, boolean> {
  const isSuperAdmin = enterpriseRole === 'super_admin';
  const isManager = enterpriseRole === 'sales_manager';
  const hasPartner = workspaceAccess === 'partner_crm' || workspaceAccess === 'both' || isSuperAdmin;
  const hasLeads = workspaceAccess === 'leads_acquisition' || workspaceAccess === 'both' || isSuperAdmin;

  return {
    dashboard: hasPartner,
    analytics: hasPartner,
    call_mode: hasPartner,
    clients: hasPartner,
    products: hasPartner,
    party_ledger: hasPartner,
    marg_daily_sync: hasPartner && (isSuperAdmin || enterpriseRole === 'accounts_billing'),
    purchase: isSuperAdmin,
    reports: hasPartner && (isSuperAdmin || isManager),
    settings: isSuperAdmin || isManager,
    admin_panel: isSuperAdmin,
    leads_dashboard: hasLeads,
    leads_call_mode: hasLeads,
    leads_pipeline: hasLeads,
    leads_proforma: hasLeads,
    leads_territory: hasLeads,
    leads_samples: hasLeads,
    leads_vault: hasLeads,
    leads_catalog: hasLeads,
    leads_analytics: hasLeads && (isSuperAdmin || isManager),
  };
}

export function getDefaultUserAuthorities(
  enterpriseRole: string | null | undefined,
): Record<UserAuthorityKey, boolean> {
  const isSuperAdmin = enterpriseRole === 'super_admin';
  const isManager = enterpriseRole === 'sales_manager';
  const isAccounts = enterpriseRole === 'accounts_billing';
  const isOps = enterpriseRole === 'dispatch_ops';

  return {
    can_edit_leads: isSuperAdmin || isManager || (!isAccounts && !isOps),
    can_delete_records: isSuperAdmin,
    can_bulk_csv_import: isSuperAdmin || isManager,
    can_export_data: isSuperAdmin || isManager || isAccounts,
    can_view_product_margin: isSuperAdmin,
    can_view_manufacturer: isSuperAdmin || isOps,
    can_generate_proforma: isSuperAdmin || isManager || isAccounts || !isOps,
    can_approve_special_rates: isSuperAdmin || isManager,
    can_convert_lead_to_client: isSuperAdmin || isManager,
    can_reassign_leads: isSuperAdmin || isManager,
    can_transfer_team_leads: isSuperAdmin || isManager,
    can_override_monopoly: isSuperAdmin,
    can_upload_marg_ledger: isSuperAdmin || isAccounts,
    can_access_purchase: isSuperAdmin,
    can_manage_schemes_and_gifts: isSuperAdmin,
    can_manage_users: isSuperAdmin,
  };
}
