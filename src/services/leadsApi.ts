import { supabase } from '../lib/supabase';
import {
  ConvertLeadPayload,
  DistrictAvailabilityInfo,
  Lead,
  LeadActivity,
  LeadActivityType,
  LeadDeliveryStatus,
  LeadDuplicateMatch,
  LeadFormData,
  LeadKitType,
  LeadLostReason,
  LeadSampleDispatch,
  LeadStage,
  PitchCatalogProduct,
} from '../types';
import { inferDosageForm, loadPcdProductOverrides } from '../lib/pcdUnitEconomics';
import { ensureAuthenticatedSession } from './api';
import { normalizeGstinCode, normalizeIndianPhone } from '../lib/leadsEngine';

const mapLead = (r: any): Lead => ({
  id: r.id,
  leadCode: r.lead_code,
  firmName: r.firm_name,
  contactPerson: r.contact_person,
  phoneNormalized: r.phone_normalized,
  alternatePhone: r.alternate_phone ?? null,
  whatsappNumber: r.whatsapp_number ?? null,
  email: r.email ?? null,
  state: r.state,
  district: r.district,
  cityTown: r.city_town ?? null,
  source: r.source,
  campaignName: r.campaign_name ?? null,
  businessProfile: r.business_profile || 'Existing Pharma Distributor',
  licenseReadiness: r.license_readiness || 'Applied / Under Process',
  gstin: r.gstin ?? null,
  dl20bNumber: r.dl_20b_number ?? null,
  dl20bExpiry: r.dl_20b_expiry ?? null,
  dl21bNumber: r.dl_21b_number ?? null,
  dl21bExpiry: r.dl_21b_expiry ?? null,
  expectedFirstOrderValue: Number(r.expected_first_order_value) || 0,
  interestedSegments: Array.isArray(r.interested_segments) ? r.interested_segments : [],
  stage: r.stage || 'New',
  lostReason: r.lost_reason ?? null,
  assignedTo: r.assigned_to || 'Sneha M.',
  assignedAt: r.assigned_at || r.created_at,
  firstContactedAt: r.first_contacted_at ?? null,
  nextFollowupAt: r.next_followup_at ?? null,
  slaBreached: Boolean(r.sla_breached),
  territoryLockType: r.territory_lock_type ?? null,
  monopolyReservedUntil: r.monopoly_reserved_until ?? null,
  convertedClientId: r.converted_client_id ?? null,
  convertedAt: r.converted_at ?? null,
  convertedBy: r.converted_by ?? null,
  allocatedCrmExecutive: r.allocated_crm_executive ?? null,
  isDemo: Boolean(r.is_demo),
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

const mapLeadActivity = (r: any): LeadActivity => ({
  id: r.id,
  leadId: r.lead_id,
  activityType: r.activity_type,
  outcome: r.outcome ?? null,
  notes: r.notes ?? null,
  performedBy: r.performed_by || 'Sales Team',
  isDemo: Boolean(r.is_demo),
  createdAt: r.created_at,
});

const mapSampleDispatch = (r: any): LeadSampleDispatch => ({
  id: r.id,
  leadId: r.lead_id,
  kitType: r.kit_type,
  courierPartner: r.courier_partner,
  awbNumber: r.awb_number ?? null,
  dispatchDate: r.dispatch_date,
  deliveryStatus: r.delivery_status || 'Packed',
  isDemo: Boolean(r.is_demo),
  createdAt: r.created_at,
});

const mapAvailabilityRow = (r: any): DistrictAvailabilityInfo => ({
  state: r.state,
  district: r.district,
  isUt: Boolean(r.is_ut),
  availabilityStatus: r.availability_status,
  lockedByName: r.locked_by_name ?? null,
  entityType: r.entity_type ?? null,
  assignedTo: r.assigned_to ?? null,
  reservedUntil: r.reserved_until ?? null,
  nonMonopolyCount: Number(r.non_monopoly_count) || 0,
});

export async function fetchLeadsFromDb(isDemo: boolean): Promise<Lead[]> {
  await ensureAuthenticatedSession();
  const { data, error } = await supabase
    .from('leads')
    .select('*')
    .eq('is_demo', isDemo)
    .order('created_at', { ascending: false });

  if (error) {
    if (/does not exist|schema cache|42P01|PGRST/i.test(error.message || '')) return [];
    throw error;
  }
  return (data || []).map(mapLead);
}

export async function fetchLeadActivitiesFromDb(isDemo: boolean): Promise<LeadActivity[]> {
  await ensureAuthenticatedSession();
  const { data, error } = await supabase
    .from('lead_activities')
    .select('*')
    .eq('is_demo', isDemo)
    .order('created_at', { ascending: false })
    .limit(500);

  if (error) {
    if (/does not exist|schema cache|42P01|PGRST/i.test(error.message || '')) return [];
    throw error;
  }
  return (data || []).map(mapLeadActivity);
}

export async function fetchSampleDispatchesFromDb(isDemo: boolean): Promise<LeadSampleDispatch[]> {
  await ensureAuthenticatedSession();
  const { data, error } = await supabase
    .from('lead_sample_dispatches')
    .select('*')
    .eq('is_demo', isDemo)
    .order('created_at', { ascending: false })
    .limit(300);

  if (error) {
    if (/does not exist|schema cache|42P01|PGRST/i.test(error.message || '')) return [];
    throw error;
  }
  return (data || []).map(mapSampleDispatch);
}

export async function fetchDistrictAvailabilityView(): Promise<DistrictAvailabilityInfo[]> {
  try {
    await ensureAuthenticatedSession();
    const { data, error } = await supabase
      .from('v_district_availability')
      .select('*');
    if (error || !Array.isArray(data)) return [];
    return data.map(mapAvailabilityRow);
  } catch {
    return [];
  }
}

export async function checkLeadDuplicateInDb(params: {
  phone?: string | null;
  gstin?: string | null;
  isDemo: boolean;
}): Promise<LeadDuplicateMatch | null> {
  try {
    await ensureAuthenticatedSession();
    const { data, error } = await supabase.rpc('check_lead_duplicate', {
      p_phone: normalizeIndianPhone(params.phone),
      p_gstin: normalizeGstinCode(params.gstin) || null,
      p_is_demo: params.isDemo,
    });
    if (error || !data) return null;
    return {
      matchType: data.match_type || 'NONE',
      id: data.id,
      name: data.name,
      status: data.status,
      district: data.district,
      state: data.state,
      leadCode: data.lead_code,
      firmName: data.firm_name,
      stage: data.stage,
      assignedTo: data.assigned_to,
    };
  } catch {
    return null;
  }
}

export async function createLeadInDb(form: LeadFormData, isDemo: boolean): Promise<Lead> {
  await ensureAuthenticatedSession();
  const phone = normalizeIndianPhone(form.phoneNormalized);
  const nowIso = new Date().toISOString();
  const nextFollowup = form.nextFollowupAt || new Date(Date.now() + 15 * 60_000).toISOString();

  const row = {
    firm_name: form.firmName.trim(),
    contact_person: form.contactPerson.trim(),
    phone_normalized: phone,
    alternate_phone: form.alternatePhone ? normalizeIndianPhone(form.alternatePhone) : null,
    whatsapp_number: form.whatsappNumber ? normalizeIndianPhone(form.whatsappNumber) : phone,
    email: form.email?.trim() || null,
    state: form.state,
    district: form.district,
    city_town: form.cityTown?.trim() || null,
    source: form.source,
    campaign_name: form.campaignName?.trim() || null,
    business_profile: form.businessProfile,
    license_readiness: form.licenseReadiness,
    gstin: form.gstin ? normalizeGstinCode(form.gstin) : null,
    dl_20b_number: form.dl20bNumber?.trim() || null,
    dl_20b_expiry: form.dl20bExpiry || null,
    dl_21b_number: form.dl21bNumber?.trim() || null,
    dl_21b_expiry: form.dl21bExpiry || null,
    expected_first_order_value: Number(form.expectedFirstOrderValue) || 0,
    interested_segments: form.interestedSegments || [],
    stage: 'New',
    assigned_to: form.assignedTo || 'Sneha M.',
    assigned_at: nowIso,
    next_followup_at: nextFollowup,
    is_demo: isDemo,
  };

  const { data, error } = await supabase.from('leads').insert([row]).select().single();
  if (error) throw error;
  return mapLead(data);
}

export async function bulkCreateLeadsInDb(forms: LeadFormData[], isDemo: boolean): Promise<Lead[]> {
  await ensureAuthenticatedSession();
  if (forms.length === 0) return [];
  const nowIso = new Date().toISOString();
  const nextFollowup = new Date(Date.now() + 15 * 60_000).toISOString();

  const rows = forms.map((form) => {
    const phone = normalizeIndianPhone(form.phoneNormalized);
    return {
      firm_name: form.firmName.trim(),
      contact_person: form.contactPerson.trim(),
      phone_normalized: phone,
      alternate_phone: form.alternatePhone ? normalizeIndianPhone(form.alternatePhone) : null,
      whatsapp_number: form.whatsappNumber ? normalizeIndianPhone(form.whatsappNumber) : phone,
      email: form.email?.trim() || null,
      state: form.state,
      district: form.district,
      city_town: form.cityTown?.trim() || null,
      source: form.source || 'Bulk CSV',
      campaign_name: form.campaignName?.trim() || null,
      business_profile: form.businessProfile || 'Existing Pharma Distributor',
      license_readiness: form.licenseReadiness || 'Applied / Under Process',
      gstin: form.gstin ? normalizeGstinCode(form.gstin) : null,
      expected_first_order_value: Number(form.expectedFirstOrderValue) || 0,
      interested_segments: form.interestedSegments || [],
      stage: 'New',
      assigned_to: form.assignedTo || 'Sneha M.',
      assigned_at: nowIso,
      next_followup_at: nextFollowup,
      is_demo: isDemo,
    };
  });

  const { data, error } = await supabase.from('leads').insert(rows).select();
  if (error) throw error;
  return (data || []).map(mapLead);
}

export async function updateLeadInDb(
  leadId: string,
  patch: Partial<{
    stage: LeadStage;
    lostReason: LeadLostReason | null;
    assignedTo: string;
    firstContactedAt: string | null;
    nextFollowupAt: string | null;
    slaBreached: boolean;
    territoryLockType: 'Monopoly' | 'Non-Monopoly' | null;
    monopolyReservedUntil: string | null;
    gstin: string | null;
    dl20bNumber: string | null;
    dl20bExpiry: string | null;
    dl21bNumber: string | null;
    dl21bExpiry: string | null;
    licenseReadiness: Lead['licenseReadiness'];
  }>,
): Promise<Lead> {
  await ensureAuthenticatedSession();
  const dbPatch: Record<string, any> = {};
  if (patch.stage !== undefined) dbPatch.stage = patch.stage;
  if (patch.lostReason !== undefined) dbPatch.lost_reason = patch.lostReason;
  if (patch.assignedTo !== undefined) dbPatch.assigned_to = patch.assignedTo;
  if (patch.firstContactedAt !== undefined) dbPatch.first_contacted_at = patch.firstContactedAt;
  if (patch.nextFollowupAt !== undefined) dbPatch.next_followup_at = patch.nextFollowupAt;
  if (patch.slaBreached !== undefined) dbPatch.sla_breached = patch.slaBreached;
  if (patch.territoryLockType !== undefined) dbPatch.territory_lock_type = patch.territoryLockType;
  if (patch.monopolyReservedUntil !== undefined) dbPatch.monopoly_reserved_until = patch.monopolyReservedUntil;
  if (patch.gstin !== undefined) dbPatch.gstin = patch.gstin;
  if (patch.dl20bNumber !== undefined) dbPatch.dl_20b_number = patch.dl20bNumber;
  if (patch.dl20bExpiry !== undefined) dbPatch.dl_20b_expiry = patch.dl20bExpiry;
  if (patch.dl21bNumber !== undefined) dbPatch.dl_21b_number = patch.dl21bNumber;
  if (patch.dl21bExpiry !== undefined) dbPatch.dl_21b_expiry = patch.dl21bExpiry;
  if (patch.licenseReadiness !== undefined) dbPatch.license_readiness = patch.licenseReadiness;

  const { data, error } = await supabase
    .from('leads')
    .update(dbPatch)
    .eq('id', leadId)
    .select()
    .single();
  if (error) throw error;
  return mapLead(data);
}

export async function logLeadActivityInDb(input: {
  leadId: string;
  activityType: LeadActivityType;
  outcome?: string;
  notes?: string;
  performedBy: string;
  isDemo: boolean;
}): Promise<LeadActivity> {
  await ensureAuthenticatedSession();
  const { data, error } = await supabase
    .from('lead_activities')
    .insert([
      {
        lead_id: input.leadId,
        activity_type: input.activityType,
        outcome: input.outcome || null,
        notes: input.notes || null,
        performed_by: input.performedBy,
        is_demo: input.isDemo,
      },
    ])
    .select()
    .single();
  if (error) throw error;
  return mapLeadActivity(data);
}

export async function createSampleDispatchInDb(input: {
  leadId: string;
  kitType: LeadKitType;
  courierPartner: string;
  awbNumber?: string;
  dispatchDate?: string;
  isDemo: boolean;
}): Promise<LeadSampleDispatch> {
  await ensureAuthenticatedSession();
  const { data, error } = await supabase
    .from('lead_sample_dispatches')
    .insert([
      {
        lead_id: input.leadId,
        kit_type: input.kitType,
        courier_partner: input.courierPartner,
        awb_number: input.awbNumber?.trim() || null,
        dispatch_date: input.dispatchDate || new Date().toISOString().slice(0, 10),
        delivery_status: 'Packed',
        is_demo: input.isDemo,
      },
    ])
    .select()
    .single();
  if (error) throw error;
  return mapSampleDispatch(data);
}

export async function updateSampleDispatchStatusInDb(
  dispatchId: string,
  deliveryStatus: LeadDeliveryStatus,
): Promise<LeadSampleDispatch> {
  await ensureAuthenticatedSession();
  const { data, error } = await supabase
    .from('lead_sample_dispatches')
    .update({ delivery_status: deliveryStatus })
    .eq('id', dispatchId)
    .select()
    .single();
  if (error) throw error;
  return mapSampleDispatch(data);
}

export async function convertLeadToClientInDb(
  payload: ConvertLeadPayload,
  actorEmail?: string,
  actorName?: string,
  convertedBy?: string,
): Promise<{
  success: boolean;
  clientId: string;
  leadId: string;
  allocatedCrmExecutive: string;
}> {
  await ensureAuthenticatedSession();
  const { data, error } = await supabase.rpc('convert_lead_to_client', {
    p_lead_id: payload.leadId,
    p_gstin: normalizeGstinCode(payload.gstin),
    p_dl_20b_number: payload.dl20bNumber.trim(),
    p_dl_20b_expiry: payload.dl20bExpiry || null,
    p_dl_21b_number: payload.dl21bNumber.trim(),
    p_dl_21b_expiry: payload.dl21bExpiry || null,
    p_state: payload.state,
    p_district: payload.district,
    p_territory_lock_type: payload.territoryLockType,
    p_credit_limit: payload.creditLimit || 300000,
    p_credit_days: payload.creditDays || 30,
    p_payment_terms: payload.paymentTerms || 'NEFT',
    p_admin_override: payload.adminOverride,
    p_actor_email: actorEmail || null,
    p_actor_name: actorName || null,
    p_allocated_crm_executive: payload.allocatedCrmExecutive,
    p_converted_by: convertedBy || actorName || null,
  });

  if (error) throw error;
  return {
    success: Boolean(data?.success),
    clientId: data?.client_id,
    leadId: data?.lead_id || payload.leadId,
    allocatedCrmExecutive: data?.allocated_crm_executive || payload.allocatedCrmExecutive,
  };
}

/**
 * STRICT COST MASKING:
 * Fetches ONLY non-cost fields for the Acquisition Pitch Catalog.
 * Never queries purchase_rate, landing_cost, vendor_name, manufacturer, batch_moq, lead_time_days, or safety_stock_days.
 */
export async function fetchPitchCatalogProductsFromDb(): Promise<PitchCatalogProduct[]> {
  await ensureAuthenticatedSession();
  const overrides = loadPcdProductOverrides();

  const safeMap = (r: any): PitchCatalogProduct => {
    const ov = overrides[r.id];
    const mrp = Number(r.mrp) || 0;
    const ptr = ov?.ptr && ov.ptr > 0 ? ov.ptr : Math.round(mrp * 0.714 * 100) / 100;
    const pts = ov?.pts && ov.pts > 0 ? ov.pts : Math.round(ptr * 0.9 * 100) / 100;
    const dosage = inferDosageForm({
      brandName: r.brand_name,
      composition: r.composition || '',
      packing: r.packing || '',
      segment: r.segment || '',
    });
    const defaultScheme =
      dosage === 'Injectables' || dosage === 'Syrups' ? '10+1' : dosage === 'Ointments' ? '10+2' : '10+1';
    return {
      id: r.id,
      brandName: r.brand_name,
      composition: r.composition || '',
      mrp,
      ptr,
      pts,
      packing: r.packing || '10x10',
      segment: r.segment || 'General',
      hsnCode: r.hsn_code || '3004',
      gstPercentage: Number(r.gst_percentage) || 12,
      schemeLabel: ov?.schemeLabel || defaultScheme,
      clinicalUses: ov?.clinicalUses || (Array.isArray(r.clinical_uses) ? r.clinical_uses : []),
      lifecycleTag: ov?.lifecycleTag || r.lifecycle_tag || 'Standard',
      peakSeasonMonths: ov?.peakSeasonMonths || (Array.isArray(r.peak_season_months) ? r.peak_season_months : []),
      status: r.status === 'Inactive' ? 'Inactive' : 'Active',
    };
  };

  const rpcRes = await supabase.rpc('fetch_pitch_catalog_products');
  if (!rpcRes.error && Array.isArray(rpcRes.data)) {
    return rpcRes.data.map(safeMap);
  }

  // Fallback to explicit safe column projection (never SELECT * and never purchase_rate/vendor_name/manufacturer)
  const { data, error } = await supabase
    .from('products')
    .select(
      'id, brand_name, composition, mrp, packing, segment, hsn_code, gst_percentage, clinical_uses, lifecycle_tag, peak_season_months, status',
    )
    .eq('status', 'Active')
    .order('brand_name', { ascending: true });

  if (error) {
    // Minimal column projection if extended columns aren't present
    const basic = await supabase
      .from('products')
      .select('id, brand_name, composition, mrp, packing, segment, hsn_code, gst_percentage, status')
      .order('brand_name', { ascending: true });
    if (basic.error) return [];
    return (basic.data || []).filter((r: any) => r.status !== 'Inactive').map(safeMap);
  }

  return (data || []).map(safeMap);
}
