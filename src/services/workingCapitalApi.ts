import { supabase, isSupabaseConfigured } from '../lib/supabase';
import {
  DEFAULT_CREDIT_GOV_SETTINGS,
  type CreditGovernanceSettings,
  type NearExpiryBatchBuyerMatch,
} from '../lib/workingCapitalEngine';

export interface LostOrderEventInput {
  workspace: 'partner_crm' | 'acquisition';
  customerId?: string | null;
  leadId?: string | null;
  partyName: string;
  productId?: string | null;
  brandName: string;
  reasonCode: 'out_of_stock' | 'rate_gap' | 'short_expiry' | 'not_in_catalog' | 'other';
  estimatedBoxes: number;
  appliedRate: number;
  notes?: string | null;
  recordedBy: string;
  isDemo?: boolean;
}

export interface LostOrderEventRow {
  id: string;
  workspace: 'partner_crm' | 'acquisition';
  customerId: string | null;
  leadId: string | null;
  partyName: string;
  productId: string | null;
  brandName: string;
  reasonCode: 'out_of_stock' | 'rate_gap' | 'short_expiry' | 'not_in_catalog' | 'other';
  estimatedBoxes: number;
  appliedRate: number;
  estimatedValue: number;
  notes: string | null;
  recordedBy: string;
  createdAt: string;
}

export type InvoiceFulfillmentStatus =
  | 'Marg Billed'
  | 'Packed'
  | 'LR Dispatched'
  | 'Delivered'
  | 'Claim Raised';

export interface InvoiceClaimRow {
  id: string;
  customerId: string;
  invoiceId: string | null;
  invoiceNo: string | null;
  claimType:
    | 'Short Expiry'
    | 'Breakage / Transit Damage'
    | 'Rate Difference'
    | 'Shortage / Missing Box'
    | 'Other';
  brandName: string | null;
  batchNo: string | null;
  claimQty: number;
  claimAmount: number;
  status: 'Open' | 'Under Review' | 'Credit Note Issued' | 'Rejected';
  creditNoteNo: string | null;
  notes: string | null;
  createdBy: string;
  resolvedBy: string | null;
  resolvedAt: string | null;
  createdAt: string;
}

export interface PortalLeadSyncConfigRow {
  portalKey: 'indiamart' | 'tradeindia' | 'pharmahopers' | 'website';
  displayName: string;
  isEnabled: boolean;
  lastSyncedAt: string | null;
  lastStatus: string | null;
  lastImportedCount: number;
  lastDuplicateCount: number;
  lastError: string | null;
}

export interface GlobalSearchResultsPayload {
  customers: Array<{
    id: string;
    firmName: string;
    district: string;
    state: string;
    contact: string;
    outstandingBalance: number;
  }>;
  leads: Array<{
    id: string;
    leadCode: string;
    firmName: string;
    contactPerson: string;
    phoneNormalized: string;
    district: string;
    state: string;
    stage: string;
  }>;
  products: Array<{
    id: string;
    brandName: string;
    composition: string;
    packing: string;
    mrp: number;
    rate: number;
    segment: string;
  }>;
  proformas: Array<{
    id: string;
    proformaNumber: string;
    billToFirm: string;
    grandTotal: number;
    status: string;
    customerId?: string | null;
    leadId?: string | null;
  }>;
  invoices: Array<{
    id: string;
    invoiceNo: string;
    customerId: string;
    date: string;
    totalAmount: number;
  }>;
}

function isMissingSchemaError(err: any): boolean {
  const msg = `${err?.code || ''} ${err?.message || ''}`;
  return /does not exist|schema cache|42P01|42703|PGRST202|PGRST204|PGRST205|42883/i.test(msg);
}

export async function fetchCreditGovernanceSettings(
  isDemoMode = false,
): Promise<CreditGovernanceSettings> {
  if (isDemoMode || !isSupabaseConfigured) return DEFAULT_CREDIT_GOV_SETTINGS;
  try {
    const { data, error } = await supabase
      .from('customer_credit_governance_settings')
      .select('*')
      .eq('id', 'default')
      .maybeSingle();
    if (error || !data) return DEFAULT_CREDIT_GOV_SETTINGS;
    return {
      shadowModeEnabled: Boolean(data.shadow_mode_enabled),
      amberOverdueDays: Number(data.amber_overdue_days) || DEFAULT_CREDIT_GOV_SETTINGS.amberOverdueDays,
      redOverdueDays: Number(data.red_overdue_days) || DEFAULT_CREDIT_GOV_SETTINGS.redOverdueDays,
      amberBrokenPromises:
        Number(data.amber_broken_promises) || DEFAULT_CREDIT_GOV_SETTINGS.amberBrokenPromises,
      margFreshnessHours:
        Number(data.marg_freshness_hours) || DEFAULT_CREDIT_GOV_SETTINGS.margFreshnessHours,
      tier1MonthlyBenchmark:
        Number(data.tier1_monthly_benchmark) || DEFAULT_CREDIT_GOV_SETTINGS.tier1MonthlyBenchmark,
      tier2MonthlyBenchmark:
        Number(data.tier2_monthly_benchmark) || DEFAULT_CREDIT_GOV_SETTINGS.tier2MonthlyBenchmark,
      tier3MonthlyBenchmark:
        Number(data.tier3_monthly_benchmark) || DEFAULT_CREDIT_GOV_SETTINGS.tier3MonthlyBenchmark,
    };
  } catch {
    return DEFAULT_CREDIT_GOV_SETTINGS;
  }
}

export async function upsertCreditGovernanceSettings(
  settings: CreditGovernanceSettings,
  userId?: string | null,
): Promise<void> {
  if (!isSupabaseConfigured) return;
  const { error } = await supabase
    .from('customer_credit_governance_settings')
    .upsert(
      {
        id: 'default',
        shadow_mode_enabled: settings.shadowModeEnabled,
        amber_overdue_days: settings.amberOverdueDays,
        red_overdue_days: settings.redOverdueDays,
        amber_broken_promises: settings.amberBrokenPromises,
        marg_freshness_hours: settings.margFreshnessHours,
        tier1_monthly_benchmark: settings.tier1MonthlyBenchmark,
        tier2_monthly_benchmark: settings.tier2MonthlyBenchmark,
        tier3_monthly_benchmark: settings.tier3MonthlyBenchmark,
        updated_by: userId || null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'id' },
    );
  if (error) throw error;
}

export async function recordLostOrderEvent(input: LostOrderEventInput): Promise<LostOrderEventRow> {
  const boxes = Math.max(0, Number(input.estimatedBoxes) || 0);
  const rate = Math.max(0, Number(input.appliedRate) || 0);
  const estimatedValue = Math.round(boxes * rate * 100) / 100;
  const fallback: LostOrderEventRow = {
    id: `lost-${Date.now()}`,
    workspace: input.workspace,
    customerId: input.customerId ?? null,
    leadId: input.leadId ?? null,
    partyName: input.partyName,
    productId: input.productId ?? null,
    brandName: input.brandName,
    reasonCode: input.reasonCode,
    estimatedBoxes: boxes,
    appliedRate: rate,
    estimatedValue,
    notes: input.notes ?? null,
    recordedBy: input.recordedBy,
    createdAt: new Date().toISOString(),
  };
  if (input.isDemo || !isSupabaseConfigured) return fallback;
  const { data, error } = await supabase
    .from('lost_order_events')
    .insert([
      {
        workspace: input.workspace,
        customer_id: input.customerId ?? null,
        lead_id: input.leadId ?? null,
        party_name: input.partyName,
        product_id: input.productId ?? null,
        brand_name: input.brandName,
        reason_code: input.reasonCode,
        estimated_boxes: boxes,
        applied_rate: rate,
        estimated_value: estimatedValue,
        notes: input.notes ?? null,
        recorded_by: input.recordedBy,
        is_demo: Boolean(input.isDemo),
      },
    ])
    .select()
    .single();
  if (error) {
    if (isMissingSchemaError(error)) return fallback;
    throw error;
  }
  return {
    id: String(data.id),
    workspace: data.workspace,
    customerId: data.customer_id ?? null,
    leadId: data.lead_id ?? null,
    partyName: data.party_name,
    productId: data.product_id ?? null,
    brandName: data.brand_name,
    reasonCode: data.reason_code,
    estimatedBoxes: Number(data.estimated_boxes) || 0,
    appliedRate: Number(data.applied_rate) || 0,
    estimatedValue: Number(data.estimated_value) || 0,
    notes: data.notes ?? null,
    recordedBy: data.recorded_by,
    createdAt: data.created_at,
  };
}

export async function fetchLostOrderEvents(isDemo = false): Promise<LostOrderEventRow[]> {
  if (isDemo || !isSupabaseConfigured) return [];
  try {
    const all: LostOrderEventRow[] = [];
    const chunk = 500;
    for (let i = 0; i < 10; i += 1) {
      const from = i * chunk;
      const to = from + chunk - 1;
      const { data, error } = await supabase
        .from('lost_order_events')
        .select('*')
        .eq('is_demo', false)
        .order('created_at', { ascending: false })
        .range(from, to);
      if (error) {
        if (isMissingSchemaError(error)) return [];
        throw error;
      }
      const batch = (data || []).map((d: any): LostOrderEventRow => ({
        id: String(d.id),
        workspace: d.workspace || 'partner_crm',
        customerId: d.customer_id ?? null,
        leadId: d.lead_id ?? null,
        partyName: String(d.party_name || ''),
        productId: d.product_id ?? null,
        brandName: String(d.brand_name || ''),
        reasonCode: d.reason_code || 'out_of_stock',
        estimatedBoxes: Number(d.estimated_boxes) || 0,
        appliedRate: Number(d.applied_rate) || 0,
        estimatedValue: Number(d.estimated_value) || 0,
        notes: d.notes ?? null,
        recordedBy: String(d.recorded_by || 'Team'),
        createdAt: d.created_at,
      }));
      all.push(...batch);
      if (batch.length < chunk) break;
    }
    return all;
  } catch {
    return [];
  }
}

export async function updateInvoiceFulfillmentStatusInDb(params: {
  invoiceId: string;
  fulfillmentStatus: InvoiceFulfillmentStatus;
  updatedBy: string;
}): Promise<void> {
  if (!isSupabaseConfigured) return;
  const { error } = await supabase
    .from('invoices')
    .update({
      fulfillment_status: params.fulfillmentStatus,
      fulfillment_updated_by: params.updatedBy,
      delivered_at: params.fulfillmentStatus === 'Delivered' ? new Date().toISOString() : null,
    })
    .eq('id', params.invoiceId);
  if (error && !isMissingSchemaError(error)) throw error;
}

export async function fetchInvoiceClaimsForCustomer(
  customerId: string,
  isDemo = false,
): Promise<InvoiceClaimRow[]> {
  if (isDemo || !isSupabaseConfigured || !customerId) return [];
  try {
    const { data, error } = await supabase
      .from('invoice_claims')
      .select('*')
      .eq('customer_id', customerId)
      .order('created_at', { ascending: false })
      .range(0, 499);
    if (error) {
      if (isMissingSchemaError(error)) return [];
      throw error;
    }
    return (data || []).map((r: any): InvoiceClaimRow => ({
      id: String(r.id),
      customerId: String(r.customer_id),
      invoiceId: r.invoice_id ?? null,
      invoiceNo: r.invoice_no ?? null,
      claimType: r.claim_type,
      brandName: r.brand_name ?? null,
      batchNo: r.batch_no ?? null,
      claimQty: Number(r.claim_qty) || 0,
      claimAmount: Number(r.claim_amount) || 0,
      status: r.status || 'Open',
      creditNoteNo: r.credit_note_no ?? null,
      notes: r.notes ?? null,
      createdBy: String(r.created_by || 'Team'),
      resolvedBy: r.resolved_by ?? null,
      resolvedAt: r.resolved_at ?? null,
      createdAt: r.created_at,
    }));
  } catch {
    return [];
  }
}

export async function createInvoiceClaimInDb(input: {
  customerId: string;
  invoiceId?: string | null;
  invoiceNo?: string | null;
  claimType: InvoiceClaimRow['claimType'];
  brandName?: string | null;
  batchNo?: string | null;
  claimQty: number;
  claimAmount: number;
  notes?: string | null;
  createdBy: string;
}): Promise<InvoiceClaimRow> {
  const { data, error } = await supabase
    .from('invoice_claims')
    .insert([
      {
        customer_id: input.customerId,
        invoice_id: input.invoiceId ?? null,
        invoice_no: input.invoiceNo ?? null,
        claim_type: input.claimType,
        brand_name: input.brandName ?? null,
        batch_no: input.batchNo ?? null,
        claim_qty: Math.max(0, Number(input.claimQty) || 0),
        claim_amount: Math.max(0, Number(input.claimAmount) || 0),
        notes: input.notes ?? null,
        created_by: input.createdBy,
      },
    ])
    .select()
    .single();
  if (error) throw error;
  return {
    id: String(data.id),
    customerId: String(data.customer_id),
    invoiceId: data.invoice_id ?? null,
    invoiceNo: data.invoice_no ?? null,
    claimType: data.claim_type,
    brandName: data.brand_name ?? null,
    batchNo: data.batch_no ?? null,
    claimQty: Number(data.claim_qty) || 0,
    claimAmount: Number(data.claim_amount) || 0,
    status: data.status || 'Open',
    creditNoteNo: data.credit_note_no ?? null,
    notes: data.notes ?? null,
    createdBy: String(data.created_by || 'Team'),
    resolvedBy: data.resolved_by ?? null,
    resolvedAt: data.resolved_at ?? null,
    createdAt: data.created_at,
  };
}

export async function updateInvoiceClaimStatusInDb(params: {
  claimId: string;
  status: InvoiceClaimRow['status'];
  creditNoteNo?: string | null;
  resolvedBy: string;
}): Promise<void> {
  const isFinal = params.status === 'Credit Note Issued' || params.status === 'Rejected';
  const { error } = await supabase
    .from('invoice_claims')
    .update({
      status: params.status,
      credit_note_no: params.creditNoteNo ?? null,
      resolved_by: isFinal ? params.resolvedBy : null,
      resolved_at: isFinal ? new Date().toISOString() : null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', params.claimId);
  if (error) throw error;
}

export async function fetchNearExpiryBuyerMatchesFromDb(
  maxMonths = 12,
  isDemo = false,
): Promise<NearExpiryBatchBuyerMatch[]> {
  if (isDemo || !isSupabaseConfigured) return [];
  try {
    const { data, error } = await supabase.rpc('get_near_expiry_buyer_matches', {
      p_max_months: maxMonths,
    });
    if (error || !Array.isArray(data)) return [];
    return (data as any[]).map((r) => ({
      batchId: r.batch_id ? String(r.batch_id) : undefined,
      productId: String(r.product_id || ''),
      brandName: String(r.brand_name || ''),
      composition: String(r.composition || ''),
      packing: String(r.packing || ''),
      batchNo: String(r.batch_no || ''),
      expiryDate: String(r.expiry_date || ''),
      daysToExpiry: Number(r.days_to_expiry) || 0,
      qtyAvailable: Number(r.qty_available) || 0,
      mrp: Number(r.mrp) || 0,
      rate: Number(r.rate) || 0,
      suggestedScheme: String(r.suggested_scheme || '10+2 Near Expiry'),
      matchedBuyers: Array.isArray(r.matched_buyers)
        ? r.matched_buyers.map((b: any) => ({
            customerId: String(b.customer_id || ''),
            firmName: String(b.firm_name || ''),
            district: String(b.district || ''),
            state: String(b.state || ''),
            assignedExecutive: String(b.assigned_executive || ''),
            units180d: Number(b.units_180d) || 0,
            lastBoughtDate: b.last_bought_date ? String(b.last_bought_date) : null,
          }))
        : [],
    }));
  } catch {
    return [];
  }
}

export async function fetchGlobalCrmSearch(
  query: string,
  workspace: 'partner_crm' | 'leads_acquisition',
  isDemo = false,
): Promise<GlobalSearchResultsPayload | null> {
  if (isDemo || !isSupabaseConfigured || query.trim().length < 2) return null;
  try {
    const { data, error } = await supabase.rpc('global_crm_search', {
      p_query: query.trim(),
      p_workspace: workspace,
    });
    if (error || !data) return null;
    const raw = data as any;
    return {
      customers: (raw.customers || []).map((c: any) => ({
        id: String(c.id),
        firmName: String(c.firm_name || ''),
        district: String(c.district || ''),
        state: String(c.state || ''),
        contact: String(c.contact || ''),
        outstandingBalance: Number(c.outstanding_balance) || 0,
      })),
      leads: (raw.leads || []).map((l: any) => ({
        id: String(l.id),
        leadCode: String(l.lead_code || ''),
        firmName: String(l.firm_name || ''),
        contactPerson: String(l.contact_person || ''),
        phoneNormalized: String(l.phone_normalized || ''),
        district: String(l.district || ''),
        state: String(l.state || ''),
        stage: String(l.stage || 'New'),
      })),
      products: (raw.products || []).map((p: any) => ({
        id: String(p.id),
        brandName: String(p.brand_name || ''),
        composition: String(p.composition || ''),
        packing: String(p.packing || ''),
        mrp: Number(p.mrp) || 0,
        rate: Number(p.rate) || 0,
        segment: String(p.segment || 'General'),
      })),
      proformas: (raw.proformas || []).map((pf: any) => ({
        id: String(pf.id),
        proformaNumber: String(pf.proforma_number || ''),
        billToFirm: String(pf.bill_to_firm || ''),
        grandTotal: Number(pf.grand_total) || 0,
        status: String(pf.status || 'Draft'),
        customerId: pf.customer_id ?? null,
        leadId: pf.lead_id ?? null,
      })),
      invoices: (raw.invoices || []).map((i: any) => ({
        id: String(i.id),
        invoiceNo: String(i.invoice_no || ''),
        customerId: String(i.customer_id || ''),
        date: String(i.date || ''),
        totalAmount: Number(i.total_amount) || 0,
      })),
    };
  } catch {
    return null;
  }
}

export async function fetchPortalSyncConfigs(isDemo = false): Promise<PortalLeadSyncConfigRow[]> {
  if (isDemo || !isSupabaseConfigured) return [];
  try {
    const { data, error } = await supabase
      .from('portal_lead_sync_configs')
      .select('*')
      .order('portal_key', { ascending: true });
    if (error || !Array.isArray(data)) return [];
    return data.map((r: any) => ({
      portalKey: r.portal_key,
      displayName: String(r.display_name || r.portal_key),
      isEnabled: Boolean(r.is_enabled),
      lastSyncedAt: r.last_synced_at ?? null,
      lastStatus: r.last_status ?? null,
      lastImportedCount: Number(r.last_imported_count) || 0,
      lastDuplicateCount: Number(r.last_duplicate_count) || 0,
      lastError: r.last_error ?? null,
    }));
  } catch {
    return [];
  }
}

export async function triggerPortalLeadPull(
  portal: 'indiamart' | 'tradeindia',
): Promise<{ status: string; created?: number; duplicates?: number; message?: string }> {
  const { data, error } = await supabase.functions.invoke('portal-lead-sync', {
    body: {
      action: portal === 'indiamart' ? 'pull_indiamart' : 'pull_tradeindia',
    },
  });
  if (error) throw error;
  return data || { status: 'error', message: 'Unknown portal response' };
}
