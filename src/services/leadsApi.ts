import { supabase } from '../lib/supabase';
import {
  AcquisitionBattlecard,
  AcquisitionChannelSpend,
  AcquisitionCollateral,
  AcquisitionRateApproval,
  AcquisitionSequence,
  AcquisitionTarget,
  AcquisitionTask,
  AcquisitionTaskPriority,
  AcquisitionTaskStatus,
  BattlecardCategory,
  CollateralShareEvent,
  CollateralType,
  CompanyPitchAsset,
  ConvertLeadPayload,
  DeadReasonCategory,
  DeadReasonCode,
  DistrictAvailabilityInfo,
  Lead,
  LeadActivity,
  LeadActivityType,
  LeadDeliveryStatus,
  LeadDuplicateMatch,
  LeadFormData,
  LeadKitType,
  LeadLostReason,
  LeadProforma,
  LeadSampleDispatch,
  LeadSource,
  LeadStage,
  PitchAssetType,
  PitchCatalogProduct,
  ProformaItem,
  ProformaStatus,
  PublicCollateralViewPayload,
  RateApprovalRequestType,
  RateApprovalStatus,
  TerritoryWhitespaceInfo,
  UnifiedSearchPartyResult,
  YearlyIncentiveSlab,
} from '../types';
import { inferDosageForm, loadPcdProductOverrides } from '../lib/pcdUnitEconomics';
import { ensureAuthenticatedSession } from './api';
import { normalizeGstinCode, normalizeIndianPhone } from '../lib/leadsEngine';
import { resolveSmartLeadSource } from '../lib/leadSourceResolver';
import {
  filterProformasByWorkspace,
  resolveProformaWorkspace,
  type ProformaWorkspaceMode,
} from '../lib/partnerProforma';

const ALLOWED_DB_BUSINESS_PROFILES = new Set([
  'Existing Pharma Distributor',
  'Retail Chemist Upgrading',
  'Experienced MR Starting PCD',
  'Hospital Supplier',
  'Other',
]);

const ALLOWED_DB_SOURCES = new Set([
  'Meta Ads',
  'IndiaMART',
  'PharmaHopers',
  'TradeIndia',
  'Website',
  'Referral',
  'Walk-In / Direct',
  'Bulk CSV',
]);

const ALLOWED_DB_LICENSE_READINESS = new Set([
  'Verified 20B/21B + GST',
  'Applied / Under Process',
  'Third-Party Billing Tie-Up',
]);

const ALLOWED_DB_STAGES = new Set([
  'New',
  'Qualified',
  'Price List / Sample Kit Sent',
  'Pitching & Negotiation',
  'Monopoly Reserved',
  'Converted',
  'Lost',
]);

function toDbBusinessProfile(raw?: string | null): string {
  const s = String(raw ?? '').trim();
  if (!s) return 'Existing Pharma Distributor';
  if (ALLOWED_DB_BUSINESS_PROFILES.has(s)) return s;
  const lower = s.toLowerCase();
  if (lower.includes('retail') || lower.includes('chemist')) return 'Retail Chemist Upgrading';
  if (lower.includes('mr') || lower.includes('field') || lower.includes('startup')) return 'Experienced MR Starting PCD';
  if (lower.includes('hospital') || lower.includes('institutional') || lower.includes('buyer')) return 'Hospital Supplier';
  if (lower.includes('wholesale') || lower.includes('distributor') || lower.includes('medical') || lower.includes('stockist')) {
    return 'Existing Pharma Distributor';
  }
  if (lower === 'other') return 'Other';
  return 'Existing Pharma Distributor';
}

function toDbSource(raw?: string | null, fallback = 'Bulk CSV'): string {
  const s = String(raw ?? '').trim();
  if (!s) return fallback;
  return resolveSmartLeadSource({ rawSource: s, fallbackSource: fallback }).canonicalSource;
}

function toDbLicenseReadiness(raw?: string | null): string {
  const s = String(raw ?? '').trim();
  if (!s) return 'Applied / Under Process';
  if (ALLOWED_DB_LICENSE_READINESS.has(s)) return s;
  const lower = s.toLowerCase();
  if (lower.includes('verified') || lower.includes('20b') || lower.includes('21b')) return 'Verified 20B/21B + GST';
  if (lower.includes('third') || lower.includes('tie')) return 'Third-Party Billing Tie-Up';
  return 'Applied / Under Process';
}

function toDbStage(raw?: string | null): string {
  const s = String(raw ?? '').trim();
  if (!s) return 'New';
  if (ALLOWED_DB_STAGES.has(s)) return s;
  return 'New';
}

function formatLeadsConstraintError(err: any): string {
  const msg = String(err?.message || err || 'Failed to save lead(s).');
  if (/leads_business_profile_check/i.test(msg)) {
    return 'Import blocked: invalid Business Profile value (database requires Wholesale/Distributor, Retail Chemist, MR Startup, Hospital Supplier, or Other).';
  }
  if (/leads_source_check/i.test(msg)) {
    return 'Custom Lead Source requires running migration_phase11g_dynamic_lead_sources.sql once in Supabase SQL Editor.';
  }
  if (/leads_license_readiness_check/i.test(msg)) {
    return 'Import blocked: invalid License Readiness value.';
  }
  if (/leads_stage_check/i.test(msg)) {
    return 'Import blocked: invalid Lead Stage value.';
  }
  return msg;
}

const mapLead = (r: any): Lead => ({
  id: r.id,
  leadCode: r.lead_code,
  firmName: r.firm_name,
  contactPerson: r.contact_person,
  phoneNormalized: r.phone_normalized,
  alternatePhone: r.alternate_phone ?? null,
  whatsappNumber: r.whatsapp_number ?? null,
  email: r.email ?? null,
  state: r.state ?? null,
  district: r.district ?? null,
  cityTown: r.city_town ?? null,
  locationConfirmed: r.location_confirmed !== undefined ? Boolean(r.location_confirmed) : Boolean(r.state && r.district),
  rawLocationHint: r.raw_location_hint ?? null,
  firmNameConfirmed: r.firm_name_confirmed !== undefined ? Boolean(r.firm_name_confirmed) : true,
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
  demandedMolecules: Array.isArray(r.demanded_molecules) ? r.demanded_molecules : [],
  demandNotes: r.demand_notes ?? null,
  readinessScore: Number.isFinite(Number(r.readiness_score)) ? Number(r.readiness_score) : 50,
  callAttempts: Number(r.call_attempts) || 0,
  callsConnected: Number(r.calls_connected) || 0,
  lastCallDisposition: r.last_call_disposition ?? null,
  sequenceId: r.sequence_id ?? null,
  sequenceStep: Number(r.sequence_step) || 0,
  nextBestAction: r.next_best_action ?? null,
  stage: r.stage || 'New',
  lostReason: r.lost_reason ?? null,
  assignedTo: r.assigned_to || 'Unassigned',
  assignedAt: r.assigned_at || r.created_at,
  firstContactedAt: r.first_contacted_at ?? null,
  nextFollowupAt: r.next_followup_at ?? null,
  nextFollowupOwnerId: r.next_followup_owner_id ?? null,
  nextFollowupNote: r.next_followup_note ?? null,
  slaBreached: Boolean(r.sla_breached),
  territoryLockType: r.territory_lock_type ?? null,
  monopolyReservedUntil: r.monopoly_reserved_until ?? null,
  convertedClientId: r.converted_client_id ?? r.converted_customer_id ?? null,
  convertedCustomerId: r.converted_customer_id ?? r.converted_client_id ?? null,
  convertedAt: r.converted_at ?? null,
  convertedBy: r.converted_by ?? null,
  allocatedCrmExecutive: r.allocated_crm_executive ?? null,
  whatsappOptIn: r.whatsapp_opt_in !== undefined ? Boolean(r.whatsapp_opt_in) : true,
  consentSource: r.consent_source || 'Manual Entry',
  consentCapturedAt: r.consent_captured_at || r.created_at,
  doNotDisturb: Boolean(r.do_not_disturb),
  optOutReason: r.opt_out_reason ?? null,
  deadReasonCategory: r.dead_reason_category ?? null,
  deadReasonCode: r.dead_reason_code ?? null,
  deadNote: r.dead_note ?? null,
  markedDeadAt: r.marked_dead_at ?? null,
  duplicateOfLeadId: r.duplicate_of_lead_id ?? null,
  metaCampaignName: r.meta_campaign_name ?? null,
  metaAdName: r.meta_ad_name ?? null,
  transferredAt: r.transferred_at ?? null,
  transferredFrom: r.transferred_from ?? null,
  transferredBy: r.transferred_by ?? null,
  transferReason: r.transfer_reason ?? null,
  reactivatedAt: r.reactivated_at ?? null,
  reactivatedBy: r.reactivated_by ?? null,
  pendingReinquiryAlert: Boolean(r.pending_reinquiry_alert),
  pendingReinquiryNote: r.pending_reinquiry_note ?? null,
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
  durationSeconds: Number(r.duration_seconds) || 0,
  isConnected: Boolean(r.is_connected),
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

async function fetchAllByDemoPaginated(table: string, isDemo: boolean): Promise<any[]> {
  const all: any[] = [];
  const chunkSize = 1000;
  for (let i = 0; i < 25; i += 1) {
    const from = i * chunkSize;
    const to = from + chunkSize - 1;
    const { data, error } = await supabase
      .from(table)
      .select('*')
      .eq('is_demo', isDemo)
      .order('created_at', { ascending: false })
      .order('id', { ascending: true })
      .range(from, to);
    if (error) {
      throw error;
    }
    const batch = data || [];
    all.push(...batch);
    if (batch.length < chunkSize) break;
  }
  return all;
}

export async function fetchLeadsFromDb(isDemo: boolean): Promise<Lead[]> {
  await ensureAuthenticatedSession();
  try {
    const rows = await fetchAllByDemoPaginated('leads', isDemo);
    return rows.map(mapLead);
  } catch (error: any) {
    if (/does not exist|schema cache|42P01|PGRST/i.test(error?.message || '')) return [];
    throw error;
  }
}

export async function fetchLeadActivitiesFromDb(isDemo: boolean): Promise<LeadActivity[]> {
  await ensureAuthenticatedSession();
  try {
    const rows = await fetchAllByDemoPaginated('lead_activities', isDemo);
    return rows.map(mapLeadActivity);
  } catch (error: any) {
    if (/does not exist|schema cache|42P01|PGRST/i.test(error?.message || '')) return [];
    throw error;
  }
}

export async function fetchLeadActivitiesForLead(leadId: string): Promise<LeadActivity[]> {
  if (!leadId) return [];
  await ensureAuthenticatedSession();
  try {
    const { data, error } = await supabase
      .from('lead_activities')
      .select('*')
      .eq('lead_id', leadId)
      .order('created_at', { ascending: false })
      .limit(100);
    if (error) {
      if (/does not exist|schema cache|42P01|PGRST/i.test(error.message || '')) return [];
      throw error;
    }
    return (data || []).map(mapLeadActivity);
  } catch (error: any) {
    if (/does not exist|schema cache|42P01|PGRST/i.test(error?.message || '')) return [];
    throw error;
  }
}

export async function fetchSampleDispatchesFromDb(isDemo: boolean): Promise<LeadSampleDispatch[]> {
  await ensureAuthenticatedSession();
  try {
    const rows = await fetchAllByDemoPaginated('lead_sample_dispatches', isDemo);
    return rows.map(mapSampleDispatch);
  } catch (error: any) {
    if (/does not exist|schema cache|42P01|PGRST/i.test(error?.message || '')) return [];
    throw error;
  }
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
    state: form.state ? form.state.trim() : null,
    district: form.district ? form.district.trim() : null,
    city_town: form.cityTown?.trim() || null,
    source: toDbSource(form.source, 'Walk-In / Direct'),
    campaign_name: form.campaignName?.trim() || null,
    business_profile: toDbBusinessProfile(form.businessProfile),
    license_readiness: toDbLicenseReadiness(form.licenseReadiness),
    gstin: form.gstin ? normalizeGstinCode(form.gstin) || null : null,
    dl_20b_number: form.dl20bNumber?.trim() || null,
    dl_20b_expiry: form.dl20bExpiry || null,
    dl_21b_number: form.dl21bNumber?.trim() || null,
    dl_21b_expiry: form.dl21bExpiry || null,
    expected_first_order_value: Number(form.expectedFirstOrderValue) || 0,
    interested_segments: form.interestedSegments || [],
    stage: 'New',
    assigned_to: form.assignedTo || 'Unassigned',
    assigned_at: nowIso,
    next_followup_at: nextFollowup,
    whatsapp_opt_in: form.whatsappOptIn ?? true,
    consent_source: form.consentSource || form.source || 'Manual Entry',
    is_demo: isDemo,
  };

  let { data, error } = await supabase.from('leads').insert([row]).select().single();
  if (error && /column .* does not exist|schema cache/i.test(error.message || '')) {
    const { whatsapp_opt_in: _w, consent_source: _c, ...legacyRow } = row;
    const retry = await supabase.from('leads').insert([legacyRow]).select().single();
    data = retry.data;
    error = retry.error;
  }
  if (error) throw new Error(formatLeadsConstraintError(error));
  return mapLead(data);
}

export async function bulkCreateLeadsInDb(forms: LeadFormData[], isDemo: boolean): Promise<Lead[]> {
  await ensureAuthenticatedSession();
  if (forms.length === 0) return [];
  const nowIso = new Date().toISOString();
  const nextFollowup = new Date(Date.now() + 15 * 60_000).toISOString();

  const rows = forms.map((form) => {
    const phone = normalizeIndianPhone(form.phoneNormalized);
    const cleanEmail = form.email?.trim() || null;
    const cleanGstin = form.gstin ? normalizeGstinCode(form.gstin) || null : null;
    return {
      firm_name: form.firmName.trim(),
      contact_person: form.contactPerson.trim() || 'Proprietor',
      phone_normalized: phone,
      alternate_phone: form.alternatePhone ? normalizeIndianPhone(form.alternatePhone) || null : null,
      whatsapp_number: form.whatsappNumber ? normalizeIndianPhone(form.whatsappNumber) || phone : phone,
      email: cleanEmail,
      state: form.state ? form.state.trim() : null,
      district: form.district ? form.district.trim() : null,
      city_town: form.cityTown?.trim() || null,
      location_confirmed: form.locationConfirmed ?? Boolean(form.state && form.district),
      raw_location_hint: form.rawLocationHint?.trim() || null,
      firm_name_confirmed: form.firmNameConfirmed ?? true,
      source: toDbSource(form.source, 'Bulk CSV'),
      campaign_name: form.campaignName?.trim() || null,
      business_profile: toDbBusinessProfile(form.businessProfile),
      license_readiness: toDbLicenseReadiness(form.licenseReadiness),
      gstin: cleanGstin,
      expected_first_order_value: Number(form.expectedFirstOrderValue) || 0,
      interested_segments: form.interestedSegments || [],
      stage: 'New',
      assigned_to: form.assignedTo || 'Unassigned',
      assigned_at: nowIso,
      next_followup_at: nextFollowup,
      whatsapp_opt_in: form.whatsappOptIn ?? true,
      consent_source: form.consentSource || toDbSource(form.source, 'Bulk CSV'),
      is_demo: isDemo,
    };
  });

  let { data, error } = await supabase.from('leads').insert(rows).select();
  if (error && /column .* does not exist|schema cache/i.test(error.message || '')) {
    const legacyRows = rows.map(
      ({
        whatsapp_opt_in: _w,
        consent_source: _c,
        location_confirmed: _lc,
        raw_location_hint: _rh,
        firm_name_confirmed: _fc,
        ...rest
      }) => rest,
    );
    const retry = await supabase.from('leads').insert(legacyRows).select();
    data = retry.data;
    error = retry.error;
  }
  if (error) throw new Error(formatLeadsConstraintError(error));
  return (data || []).map(mapLead);
}

export async function updateLeadInDb(
  leadId: string,
  patch: Partial<{
    stage: LeadStage;
    lostReason: LeadLostReason | null;
    firmName: string;
    contactPerson: string;
    phoneNormalized: string;
    alternatePhone: string | null;
    cityTown: string | null;
    district: string | null;
    state: string | null;
    locationConfirmed: boolean;
    rawLocationHint: string | null;
    firmNameConfirmed: boolean;
    source: Lead['source'];
    businessProfile: Lead['businessProfile'];
    interestedSegments: string[];
    expectedFirstOrderValue: number;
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
    demandedMolecules: string[];
    demandNotes: string | null;
    readinessScore: number;
    callAttempts: number;
    callsConnected: number;
    lastCallDisposition: string | null;
    sequenceId: string | null;
    sequenceStep: number;
    nextBestAction: string | null;
    whatsappOptIn: boolean;
    consentSource: string;
    doNotDisturb: boolean;
    optOutReason: string | null;
    nextFollowupOwnerId: string | null;
    nextFollowupNote: string | null;
    deadReasonCategory: DeadReasonCategory | null;
    deadReasonCode: DeadReasonCode | null;
    deadNote: string | null;
    markedDeadAt: string | null;
    duplicateOfLeadId: string | null;
    metaCampaignName: string | null;
    metaAdName: string | null;
  }>,
): Promise<Lead> {
  await ensureAuthenticatedSession();
  const dbPatch: Record<string, any> = {};
  if (patch.firmName !== undefined) dbPatch.firm_name = patch.firmName.trim();
  if (patch.contactPerson !== undefined) dbPatch.contact_person = patch.contactPerson.trim();
  if (patch.phoneNormalized !== undefined) dbPatch.phone_normalized = normalizeIndianPhone(patch.phoneNormalized);
  if (patch.alternatePhone !== undefined) dbPatch.alternate_phone = patch.alternatePhone ? normalizeIndianPhone(patch.alternatePhone) : null;
  if (patch.cityTown !== undefined) dbPatch.city_town = patch.cityTown ? patch.cityTown.trim() : null;
  if (patch.district !== undefined) dbPatch.district = patch.district ? patch.district.trim() : null;
  if (patch.state !== undefined) dbPatch.state = patch.state ? patch.state.trim() : null;
  if (patch.locationConfirmed !== undefined) dbPatch.location_confirmed = patch.locationConfirmed;
  if (patch.rawLocationHint !== undefined) dbPatch.raw_location_hint = patch.rawLocationHint ? patch.rawLocationHint.trim() : null;
  if (patch.firmNameConfirmed !== undefined) dbPatch.firm_name_confirmed = patch.firmNameConfirmed;
  if (patch.source !== undefined) dbPatch.source = toDbSource(patch.source, 'Bulk CSV');
  if (patch.businessProfile !== undefined) dbPatch.business_profile = toDbBusinessProfile(patch.businessProfile);
  if (patch.interestedSegments !== undefined) dbPatch.interested_segments = patch.interestedSegments;
  if (patch.expectedFirstOrderValue !== undefined) dbPatch.expected_first_order_value = Number(patch.expectedFirstOrderValue) || 0;
  if (patch.stage !== undefined) dbPatch.stage = toDbStage(patch.stage);
  if (patch.lostReason !== undefined) dbPatch.lost_reason = patch.lostReason;
  if (patch.deadReasonCategory !== undefined) dbPatch.dead_reason_category = patch.deadReasonCategory;
  if (patch.deadReasonCode !== undefined) dbPatch.dead_reason_code = patch.deadReasonCode;
  if (patch.deadNote !== undefined) dbPatch.dead_note = patch.deadNote;
  if (patch.markedDeadAt !== undefined) dbPatch.marked_dead_at = patch.markedDeadAt;
  if (patch.duplicateOfLeadId !== undefined) dbPatch.duplicate_of_lead_id = patch.duplicateOfLeadId;
  if (patch.assignedTo !== undefined) dbPatch.assigned_to = patch.assignedTo;
  if (patch.firstContactedAt !== undefined) dbPatch.first_contacted_at = patch.firstContactedAt;
  if (patch.nextFollowupAt !== undefined) dbPatch.next_followup_at = patch.nextFollowupAt;
  if (patch.nextFollowupOwnerId !== undefined) dbPatch.next_followup_owner_id = patch.nextFollowupOwnerId;
  if (patch.nextFollowupNote !== undefined) dbPatch.next_followup_note = patch.nextFollowupNote;
  if (patch.slaBreached !== undefined) dbPatch.sla_breached = patch.slaBreached;
  if (patch.territoryLockType !== undefined) dbPatch.territory_lock_type = patch.territoryLockType;
  if (patch.monopolyReservedUntil !== undefined) dbPatch.monopoly_reserved_until = patch.monopolyReservedUntil;
  if (patch.gstin !== undefined) dbPatch.gstin = patch.gstin;
  if (patch.dl20bNumber !== undefined) dbPatch.dl_20b_number = patch.dl20bNumber;
  if (patch.dl20bExpiry !== undefined) dbPatch.dl_20b_expiry = patch.dl20bExpiry;
  if (patch.dl21bNumber !== undefined) dbPatch.dl_21b_number = patch.dl21bNumber;
  if (patch.dl21bExpiry !== undefined) dbPatch.dl_21b_expiry = patch.dl21bExpiry;
  if (patch.licenseReadiness !== undefined) dbPatch.license_readiness = patch.licenseReadiness;
  if (patch.demandedMolecules !== undefined) dbPatch.demanded_molecules = patch.demandedMolecules;
  if (patch.demandNotes !== undefined) dbPatch.demand_notes = patch.demandNotes;
  if (patch.readinessScore !== undefined) dbPatch.readiness_score = patch.readinessScore;
  if (patch.callAttempts !== undefined) dbPatch.call_attempts = patch.callAttempts;
  if (patch.callsConnected !== undefined) dbPatch.calls_connected = patch.callsConnected;
  if (patch.lastCallDisposition !== undefined) dbPatch.last_call_disposition = patch.lastCallDisposition;
  if (patch.sequenceId !== undefined) dbPatch.sequence_id = patch.sequenceId;
  if (patch.sequenceStep !== undefined) dbPatch.sequence_step = patch.sequenceStep;
  if (patch.nextBestAction !== undefined) dbPatch.next_best_action = patch.nextBestAction;
  if (patch.whatsappOptIn !== undefined) dbPatch.whatsapp_opt_in = patch.whatsappOptIn;
  if (patch.consentSource !== undefined) dbPatch.consent_source = patch.consentSource;
  if (patch.doNotDisturb !== undefined) dbPatch.do_not_disturb = patch.doNotDisturb;
  if (patch.optOutReason !== undefined) dbPatch.opt_out_reason = patch.optOutReason;

  const { data, error } = await supabase
    .from('leads')
    .update(dbPatch)
    .eq('id', leadId)
    .select()
    .single();
  if (error) {
    // Graceful fallback if Phase 2B/2C columns haven't been migrated in DB yet
    if (/column|schema cache|PGRST204|42703/i.test(error.message || '')) {
      const legacyPatch = { ...dbPatch };
      delete legacyPatch.demanded_molecules;
      delete legacyPatch.demand_notes;
      delete legacyPatch.readiness_score;
      delete legacyPatch.call_attempts;
      delete legacyPatch.calls_connected;
      delete legacyPatch.last_call_disposition;
      delete legacyPatch.sequence_id;
      delete legacyPatch.sequence_step;
      delete legacyPatch.next_best_action;
      delete legacyPatch.whatsapp_opt_in;
      delete legacyPatch.consent_source;
      delete legacyPatch.do_not_disturb;
      delete legacyPatch.opt_out_reason;
      delete legacyPatch.next_followup_owner_id;
      delete legacyPatch.next_followup_note;
      delete legacyPatch.dead_reason_category;
      delete legacyPatch.dead_reason_code;
      delete legacyPatch.dead_note;
      delete legacyPatch.marked_dead_at;
      delete legacyPatch.duplicate_of_lead_id;
      delete legacyPatch.meta_campaign_name;
      delete legacyPatch.meta_ad_name;
      if (Object.keys(legacyPatch).length === 0) {
        const existing = await supabase.from('leads').select('*').eq('id', leadId).single();
        if (existing.error) throw existing.error;
        return mapLead(existing.data);
      }
      const retry = await supabase.from('leads').update(legacyPatch).eq('id', leadId).select().single();
      if (retry.error) throw retry.error;
      return mapLead(retry.data);
    }
    throw error;
  }
  return mapLead(data);
}

export async function updateLeadFollowupMeta(
  leadId: string,
  payload: {
    nextFollowupAt: string | null;
    ownerId?: string | null;
    note?: string | null;
  },
): Promise<boolean> {
  try {
    const dbPatch: Record<string, any> = {
      next_followup_at: payload.nextFollowupAt,
      next_followup_owner_id: payload.ownerId ?? null,
      next_followup_note: payload.note ?? null,
    };
    let { error } = await supabase.from('leads').update(dbPatch).eq('id', leadId);
    if (error && /column|schema cache|PGRST204|42703/i.test(error.message || '')) {
      const retry = await supabase
        .from('leads')
        .update({ next_followup_at: payload.nextFollowupAt })
        .eq('id', leadId);
      error = retry.error;
    }
    return !error;
  } catch {
    return false;
  }
}

export async function logLeadActivityInDb(input: {
  leadId: string;
  activityType: LeadActivityType;
  outcome?: string;
  notes?: string;
  performedBy: string;
  durationSeconds?: number;
  isConnected?: boolean;
  isDemo: boolean;
}): Promise<LeadActivity> {
  await ensureAuthenticatedSession();
  const baseRow = {
    lead_id: input.leadId,
    activity_type: input.activityType,
    outcome: input.outcome || null,
    notes: input.notes || null,
    performed_by: input.performedBy,
    is_demo: input.isDemo,
  };
  const extendedRow = {
    ...baseRow,
    duration_seconds: Math.max(0, Math.round(input.durationSeconds || 0)),
    is_connected: Boolean(input.isConnected),
  };
  let { data, error } = await supabase
    .from('lead_activities')
    .insert([extendedRow])
    .select()
    .single();
  if (error && /column|schema cache|PGRST204|42703/i.test(error.message || '')) {
    const retry = await supabase.from('lead_activities').insert([baseRow]).select().single();
    data = retry.data;
    error = retry.error;
  }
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
 * PHASE 11D: Atomic Partner CRM Proforma -> Sale / Party Ledger / SKU Velocity RPC.
 */
export async function convertPartnerProformaToSaleInDb(params: {
  proformaId: string;
  saleDate: string;
  margBillNo?: string | null;
  notes?: string | null;
}) {
  await ensureAuthenticatedSession();
  const { data, error } = await supabase.rpc('convert_partner_proforma_to_sale', {
    p_proforma_id: params.proformaId,
    p_sale_date: params.saleDate || null,
    p_marg_bill_no: params.margBillNo?.trim() || null,
    p_notes: params.notes?.trim() || null,
  });
  if (error) {
    if (/function .*convert_partner_proforma_to_sale.* does not exist|PGRST202/i.test(error.message || '')) {
      throw new Error('Run supabase/migrations/migration_phase11d_proforma_sale_and_onboarding.sql once in Supabase SQL Editor to enable atomic PI-to-Sale conversion.');
    }
    throw error;
  }
  return {
    success: Boolean(data?.success),
    saleId: String(data?.sale_id || ''),
    invoiceId: String(data?.invoice_id || ''),
    customerId: String(data?.customer_id || ''),
    proformaNo: String(data?.proforma_no || ''),
    invoiceNo: String(data?.invoice_no || ''),
    isProvisional: Boolean(data?.is_provisional),
    grandTotal: Number(data?.grand_total) || 0,
    skuCount: Number(data?.sku_count) || 0,
  };
}

/**
 * PHASE 11D: Atomic Growth & Acquisition Lead Onboarding + Optional LPI Sale Conversion RPC.
 */
export async function onboardLeadAndConvertProformaInDb(payload: {
  leadId: string;
  proformaId?: string | null;
  firmName: string;
  contactName: string;
  phone: string;
  email?: string | null;
  address?: string | null;
  city?: string | null;
  state: string;
  dl20bNumber?: string | null;
  dl21bNumber?: string | null;
  gstin?: string | null;
  isMonopoly: boolean;
  monopolyDistricts: Array<{ state: string; district: string }>;
  assignedExecutiveId?: string | null;
  assignedExecutiveName: string;
  saleDate?: string;
  margBillNo?: string | null;
  overrideConflict?: boolean;
}) {
  await ensureAuthenticatedSession();
  const { data, error } = await supabase.rpc('onboard_lead_and_convert_proforma', {
    p_lead_id: payload.leadId,
    p_proforma_id: payload.proformaId || null,
    p_firm_name: payload.firmName.trim(),
    p_contact_name: payload.contactName.trim(),
    p_phone: payload.phone.trim(),
    p_email: payload.email?.trim() || null,
    p_address: payload.address?.trim() || null,
    p_city: payload.city?.trim() || null,
    p_state: payload.state.trim(),
    p_dl_20b: payload.dl20bNumber?.trim() || null,
    p_dl_21b: payload.dl21bNumber?.trim() || null,
    p_gstin: normalizeGstinCode(payload.gstin || '') || null,
    p_is_monopoly: Boolean(payload.isMonopoly),
    p_monopoly_districts: payload.monopolyDistricts || [],
    p_assigned_executive_id: payload.assignedExecutiveId || null,
    p_assigned_executive_name: payload.assignedExecutiveName.trim(),
    p_sale_date: payload.saleDate || null,
    p_marg_bill_no: payload.margBillNo?.trim() || null,
    p_override_conflict: Boolean(payload.overrideConflict),
  });
  if (error) {
    if (/function .*onboard_lead_and_convert_proforma.* does not exist|PGRST202/i.test(error.message || '')) {
      throw new Error('Run supabase/migrations/migration_phase11d_proforma_sale_and_onboarding.sql once in Supabase SQL Editor to enable atomic Lead Onboarding & LPI conversion.');
    }
    throw error;
  }
  return {
    success: Boolean(data?.success),
    customerId: String(data?.customer_id || ''),
    saleId: data?.sale_id ? String(data.sale_id) : null,
    invoiceId: data?.invoice_id ? String(data.invoice_id) : null,
    leadId: String(data?.lead_id || payload.leadId),
    proformaNo: data?.proforma_no ? String(data.proforma_no) : null,
    invoiceNo: data?.invoice_no ? String(data.invoice_no) : null,
    isProvisional: Boolean(data?.is_provisional),
    grandTotal: Number(data?.grand_total) || 0,
    skuCount: Number(data?.sku_count) || 0,
    assignedExecutiveName: String(data?.assigned_executive_name || payload.assignedExecutiveName),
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
    const ov = overrides[r.id] || {};
    const dbMrp = Number(r.mrp) || 0;
    const mrp = dbMrp > 0 ? dbMrp : 0;
    const dbPtr = Number(r.ptr) > 0 ? Number(r.ptr) : 0;
    const dbPts = Number(r.pts) > 0 ? Number(r.pts) : 0;
    const ovNetRate = Number(ov.netPcdRate) > 0 ? Number(ov.netPcdRate) : 0;
    const ovPts = Number(ov.pts) > 0 ? Number(ov.pts) : 0;
    const ovPtr = Number(ov.ptr) > 0 ? Number(ov.ptr) : 0;
    const ptr = dbPtr > 0 ? dbPtr : ovPtr > 0 ? ovPtr : ovNetRate;
    const pts = dbPts > 0 ? dbPts : ovNetRate > 0 ? ovNetRate : ovPts > 0 ? ovPts : ptr;
    const schemeLabel = r.scheme_text
      ? String(r.scheme_text).trim()
      : ov.schemeLabel
        ? String(ov.schemeLabel).trim()
        : 'Net';
    const medicalUses = Array.isArray(r.medical_uses)
      ? r.medical_uses
      : Array.isArray(r.clinical_uses)
      ? r.clinical_uses
      : [];
    const lifecycleTag = r.lifecycle_tag || (r.is_new_launch ? 'New Launch' : 'Standard');
    const rawStock =
      r.stock_qty !== null && r.stock_qty !== undefined
        ? Number(r.stock_qty)
        : r.current_stock !== null && r.current_stock !== undefined
        ? Number(r.current_stock)
        : r.closing_stock !== null && r.closing_stock !== undefined
        ? Number(r.closing_stock)
        : null;
    const stockQty = rawStock !== null && Number.isFinite(rawStock) ? rawStock : null;
    const stockStatus: 'In Stock' | 'Low Stock' | 'Out of Stock' =
      r.stock_status === 'Out of Stock' || r.stock_status === 'Low Stock' || r.stock_status === 'In Stock'
        ? r.stock_status
        : stockQty === null
        ? 'In Stock'
        : stockQty <= 0
        ? 'Out of Stock'
        : stockQty <= 50
        ? 'Low Stock'
        : 'In Stock';
    return {
      id: r.id,
      brandName: String(r.brand_name || '').trim(),
      composition: r.composition || '',
      mrp,
      ptr,
      pts,
      packing: r.packing || '10x10',
      segment: r.segment || 'General',
      hsnCode: r.hsn_code || '3004',
      gstPercentage: Number(r.gst_percentage) || Number(ov.gstPercentage) || 12,
      schemeLabel,
      stockQty,
      stockStatus,
      indicationSummary: r.indication_summary || undefined,
      searchKeywords: Array.isArray(r.search_keywords) ? r.search_keywords : [],
      isNewLaunch: Boolean(r.is_new_launch) || lifecycleTag === 'New Launch',
      isSlowMovingOffer: Boolean(r.is_slow_moving_offer) || /(10\+2|5\+1|20\+3)/.test(schemeLabel),
      clinicalUses: medicalUses,
      lifecycleTag,
      peakSeasonMonths: Array.isArray(r.peak_season_months) ? r.peak_season_months : [],
      status: r.status === 'Inactive' ? 'Inactive' : 'Active',
    };
  };

  const hasValidBrand = (p: PitchCatalogProduct) => Boolean(p.brandName && p.brandName.trim().length > 0);

  const rpcRes = await supabase.rpc('fetch_pitch_catalog_products');
  if (!rpcRes.error && Array.isArray(rpcRes.data)) {
    return rpcRes.data.map(safeMap).filter(hasValidBrand);
  }

  // Fallback to explicit safe column projection (never SELECT * and never purchase_rate/vendor_name/manufacturer)
  const { data, error } = await supabase
    .from('products')
    .select(
      'id, brand_name, composition, mrp, packing, segment, hsn_code, gst_percentage, clinical_uses, lifecycle_tag, peak_season_months, status',
    )
    .eq('status', 'Active')
    .order('brand_name', { ascending: true })
    .range(0, 1999);

  if (error) {
    // Minimal column projection if extended columns aren't present
    const basic = await supabase
      .from('products')
      .select('id, brand_name, composition, mrp, packing, segment, hsn_code, gst_percentage, status')
      .order('brand_name', { ascending: true })
      .range(0, 1999);
    if (basic.error) return [];
    return (basic.data || [])
      .filter((r: any) => r.status !== 'Inactive')
      .map(safeMap)
      .filter(hasValidBrand);
  }

  return (data || []).map(safeMap).filter(hasValidBrand);
}

// ============================================================================
// COMPANY PITCH ASSETS (USPs & FRANCHISE OFFERS)
// ============================================================================

const mapPitchAsset = (r: any): CompanyPitchAsset => ({
  id: r.id,
  assetType: r.asset_type === 'FRANCHISE_OFFER' ? 'FRANCHISE_OFFER' : 'USP',
  title: r.title,
  description: r.description || '',
  badgeTag: r.badge_tag || '',
  whatsappSnippet: r.whatsapp_snippet || r.title,
  sortOrder: Number(r.sort_order) || 0,
  isActive: Boolean(r.is_active),
  isDemo: Boolean(r.is_demo),
  updatedBy: r.updated_by ?? null,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export async function fetchCompanyPitchAssetsFromDb(isDemo: boolean): Promise<CompanyPitchAsset[]> {
  await ensureAuthenticatedSession();
  const { data, error } = await supabase
    .from('company_pitch_assets')
    .select('*')
    .eq('is_demo', isDemo)
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true });

  if (error) {
    if (/does not exist|schema cache|42P01|PGRST/i.test(error.message || '')) return [];
    throw error;
  }
  return (data || []).map(mapPitchAsset);
}

export async function createCompanyPitchAssetInDb(input: {
  assetType: PitchAssetType;
  title: string;
  description: string;
  badgeTag: string;
  whatsappSnippet: string;
  sortOrder: number;
  isActive: boolean;
  isDemo: boolean;
  updatedBy: string;
}): Promise<CompanyPitchAsset> {
  await ensureAuthenticatedSession();
  const { data, error } = await supabase
    .from('company_pitch_assets')
    .insert([
      {
        asset_type: input.assetType,
        title: input.title.trim(),
        description: input.description.trim(),
        badge_tag: input.badgeTag.trim(),
        whatsapp_snippet: input.whatsappSnippet.trim() || `• *${input.title.trim()}*`,
        sort_order: input.sortOrder,
        is_active: input.isActive,
        is_demo: input.isDemo,
        updated_by: input.updatedBy,
      },
    ])
    .select()
    .single();
  if (error) throw error;
  return mapPitchAsset(data);
}

export async function updateCompanyPitchAssetInDb(
  id: string,
  patch: Partial<{
    assetType: PitchAssetType;
    title: string;
    description: string;
    badgeTag: string;
    whatsappSnippet: string;
    sortOrder: number;
    isActive: boolean;
    updatedBy: string;
  }>,
): Promise<CompanyPitchAsset> {
  await ensureAuthenticatedSession();
  const dbPatch: Record<string, any> = { updated_at: new Date().toISOString() };
  if (patch.assetType !== undefined) dbPatch.asset_type = patch.assetType;
  if (patch.title !== undefined) dbPatch.title = patch.title.trim();
  if (patch.description !== undefined) dbPatch.description = patch.description.trim();
  if (patch.badgeTag !== undefined) dbPatch.badge_tag = patch.badgeTag.trim();
  if (patch.whatsappSnippet !== undefined) dbPatch.whatsapp_snippet = patch.whatsappSnippet.trim();
  if (patch.sortOrder !== undefined) dbPatch.sort_order = patch.sortOrder;
  if (patch.isActive !== undefined) dbPatch.is_active = patch.isActive;
  if (patch.updatedBy !== undefined) dbPatch.updated_by = patch.updatedBy;

  const { data, error } = await supabase
    .from('company_pitch_assets')
    .update(dbPatch)
    .eq('id', id)
    .select()
    .single();
  if (error) throw error;
  return mapPitchAsset(data);
}

export async function deleteCompanyPitchAssetInDb(id: string): Promise<void> {
  await ensureAuthenticatedSession();
  const { error } = await supabase.from('company_pitch_assets').delete().eq('id', id);
  if (error) throw error;
}

// ============================================================================
// ACQUISITION SEQUENCES & CHANNEL SPEND
// ============================================================================

export async function fetchAcquisitionSequencesFromDb(isDemo: boolean): Promise<AcquisitionSequence[]> {
  await ensureAuthenticatedSession();
  const { data, error } = await supabase
    .from('acquisition_sequences')
    .select('*')
    .eq('is_demo', isDemo)
    .order('created_at', { ascending: true });

  if (error) {
    if (/does not exist|schema cache|42P01|PGRST/i.test(error.message || '')) return [];
    throw error;
  }
  return (data || []).map((r: any) => ({
    id: r.id,
    name: r.name,
    targetProfile: r.target_profile || 'All Profiles',
    steps: Array.isArray(r.steps_json) ? r.steps_json : [],
    isActive: Boolean(r.is_active),
    isDemo: Boolean(r.is_demo),
    createdAt: r.created_at,
  }));
}

export async function createAcquisitionSequenceInDb(input: {
  name: string;
  targetProfile: string;
  steps: AcquisitionSequence['steps'];
  isDemo: boolean;
}): Promise<AcquisitionSequence> {
  await ensureAuthenticatedSession();
  const { data, error } = await supabase
    .from('acquisition_sequences')
    .insert([
      {
        name: input.name.trim(),
        target_profile: input.targetProfile.trim(),
        steps_json: input.steps,
        is_active: true,
        is_demo: input.isDemo,
      },
    ])
    .select()
    .single();
  if (error) throw error;
  return {
    id: data.id,
    name: data.name,
    targetProfile: data.target_profile,
    steps: Array.isArray(data.steps_json) ? data.steps_json : [],
    isActive: Boolean(data.is_active),
    isDemo: Boolean(data.is_demo),
    createdAt: data.created_at,
  };
}

export async function fetchChannelSpendFromDb(isDemo: boolean): Promise<AcquisitionChannelSpend[]> {
  await ensureAuthenticatedSession();
  const { data, error } = await supabase
    .from('acquisition_channel_spend')
    .select('*')
    .eq('is_demo', isDemo)
    .order('month_key', { ascending: false });

  if (error) {
    if (/does not exist|schema cache|42P01|PGRST/i.test(error.message || '')) return [];
    throw error;
  }
  return (data || []).map((r: any) => ({
    id: r.id,
    monthKey: r.month_key,
    source: r.source as LeadSource,
    spendAmount: Number(r.spend_amount) || 0,
    isDemo: Boolean(r.is_demo),
  }));
}

export async function upsertChannelSpendInDb(input: {
  monthKey: string;
  source: LeadSource;
  spendAmount: number;
  isDemo: boolean;
}): Promise<AcquisitionChannelSpend> {
  await ensureAuthenticatedSession();
  const { data, error } = await supabase
    .from('acquisition_channel_spend')
    .upsert(
      {
        month_key: input.monthKey,
        source: input.source,
        spend_amount: Math.max(0, Number(input.spendAmount) || 0),
        is_demo: input.isDemo,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'month_key,source,is_demo' },
    )
    .select()
    .single();
  if (error) throw error;
  return {
    id: data.id,
    monthKey: data.month_key,
    source: data.source as LeadSource,
    spendAmount: Number(data.spend_amount) || 0,
    isDemo: Boolean(data.is_demo),
  };
}

// ============================================================================
// OBJECTION BATTLECARDS, COLLATERAL VAULT, DUPLICATE MERGE & WHITESPACE
// ============================================================================

const mapBattlecard = (r: any): AcquisitionBattlecard => ({
  id: r.id,
  category: r.category as BattlecardCategory,
  objectionTrigger: r.objection_trigger,
  counterTalkingPoints: Array.isArray(r.counter_talking_points) ? r.counter_talking_points : [],
  commercialProof: r.commercial_proof || '',
  whatsappProofSnippet: r.whatsapp_proof_snippet || '',
  sortOrder: Number(r.sort_order) || 0,
  isActive: Boolean(r.is_active),
  isDemo: Boolean(r.is_demo),
  updatedBy: r.updated_by ?? null,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export async function fetchBattlecardsFromDb(isDemo: boolean): Promise<AcquisitionBattlecard[]> {
  await ensureAuthenticatedSession();
  const { data, error } = await supabase
    .from('acquisition_battlecards')
    .select('*')
    .eq('is_demo', isDemo)
    .order('sort_order', { ascending: true })
    .order('created_at', { ascending: true });
  if (error) {
    if (/does not exist|schema cache|42P01|PGRST/i.test(error.message || '')) return [];
    throw error;
  }
  return (data || []).map(mapBattlecard);
}

export async function createBattlecardInDb(input: {
  category: BattlecardCategory;
  objectionTrigger: string;
  counterTalkingPoints: string[];
  commercialProof: string;
  whatsappProofSnippet: string;
  sortOrder: number;
  isActive: boolean;
  isDemo: boolean;
  updatedBy: string;
}): Promise<AcquisitionBattlecard> {
  await ensureAuthenticatedSession();
  const { data, error } = await supabase
    .from('acquisition_battlecards')
    .insert([
      {
        category: input.category,
        objection_trigger: input.objectionTrigger.trim(),
        counter_talking_points: input.counterTalkingPoints,
        commercial_proof: input.commercialProof.trim(),
        whatsapp_proof_snippet: input.whatsappProofSnippet.trim(),
        sort_order: input.sortOrder,
        is_active: input.isActive,
        is_demo: input.isDemo,
        updated_by: input.updatedBy,
      },
    ])
    .select()
    .single();
  if (error) throw error;
  return mapBattlecard(data);
}

export async function updateBattlecardInDb(
  id: string,
  patch: Partial<{
    category: BattlecardCategory;
    objectionTrigger: string;
    counterTalkingPoints: string[];
    commercialProof: string;
    whatsappProofSnippet: string;
    sortOrder: number;
    isActive: boolean;
    updatedBy: string;
  }>,
): Promise<AcquisitionBattlecard> {
  await ensureAuthenticatedSession();
  const dbPatch: Record<string, any> = { updated_at: new Date().toISOString() };
  if (patch.category !== undefined) dbPatch.category = patch.category;
  if (patch.objectionTrigger !== undefined) dbPatch.objection_trigger = patch.objectionTrigger.trim();
  if (patch.counterTalkingPoints !== undefined) dbPatch.counter_talking_points = patch.counterTalkingPoints;
  if (patch.commercialProof !== undefined) dbPatch.commercial_proof = patch.commercialProof.trim();
  if (patch.whatsappProofSnippet !== undefined) dbPatch.whatsapp_proof_snippet = patch.whatsappProofSnippet.trim();
  if (patch.sortOrder !== undefined) dbPatch.sort_order = patch.sortOrder;
  if (patch.isActive !== undefined) dbPatch.is_active = patch.isActive;
  if (patch.updatedBy !== undefined) dbPatch.updated_by = patch.updatedBy;

  const { data, error } = await supabase
    .from('acquisition_battlecards')
    .update(dbPatch)
    .eq('id', id)
    .select()
    .single();
  if (error) throw error;
  return mapBattlecard(data);
}

export async function deleteBattlecardInDb(id: string): Promise<void> {
  await ensureAuthenticatedSession();
  const { error } = await supabase.from('acquisition_battlecards').delete().eq('id', id);
  if (error) throw error;
}

const mapCollateral = (r: any): AcquisitionCollateral => ({
  id: r.id,
  title: r.title,
  collateralType: r.collateral_type as CollateralType,
  segment: r.segment || 'All',
  fileUrl: r.file_url,
  summaryNote: r.summary_note || '',
  whatsappCaption: r.whatsapp_caption || '',
  isActive: Boolean(r.is_active),
  isDemo: Boolean(r.is_demo),
  createdAt: r.created_at,
});

export async function fetchCollateralsFromDb(isDemo: boolean): Promise<AcquisitionCollateral[]> {
  await ensureAuthenticatedSession();
  const { data, error } = await supabase
    .from('acquisition_collaterals')
    .select('*')
    .eq('is_demo', isDemo)
    .order('created_at', { ascending: false });
  if (error) {
    if (/does not exist|schema cache|42P01|PGRST/i.test(error.message || '')) return [];
    throw error;
  }
  return (data || []).map(mapCollateral);
}

export async function createCollateralInDb(input: {
  title: string;
  collateralType: CollateralType;
  segment: string;
  fileUrl: string;
  summaryNote: string;
  whatsappCaption: string;
  isActive: boolean;
  isDemo: boolean;
}): Promise<AcquisitionCollateral> {
  await ensureAuthenticatedSession();
  const { data, error } = await supabase
    .from('acquisition_collaterals')
    .insert([
      {
        title: input.title.trim(),
        collateral_type: input.collateralType,
        segment: input.segment.trim() || 'All',
        file_url: input.fileUrl.trim(),
        summary_note: input.summaryNote.trim(),
        whatsapp_caption: input.whatsappCaption.trim(),
        is_active: input.isActive,
        is_demo: input.isDemo,
      },
    ])
    .select()
    .single();
  if (error) throw error;
  return mapCollateral(data);
}

export async function updateCollateralInDb(
  id: string,
  patch: Partial<{
    title: string;
    collateralType: CollateralType;
    segment: string;
    fileUrl: string;
    summaryNote: string;
    whatsappCaption: string;
    isActive: boolean;
  }>,
): Promise<AcquisitionCollateral> {
  await ensureAuthenticatedSession();
  const dbPatch: Record<string, any> = {};
  if (patch.title !== undefined) dbPatch.title = patch.title.trim();
  if (patch.collateralType !== undefined) dbPatch.collateral_type = patch.collateralType;
  if (patch.segment !== undefined) dbPatch.segment = patch.segment.trim();
  if (patch.fileUrl !== undefined) dbPatch.file_url = patch.fileUrl.trim();
  if (patch.summaryNote !== undefined) dbPatch.summary_note = patch.summaryNote.trim();
  if (patch.whatsappCaption !== undefined) dbPatch.whatsapp_caption = patch.whatsappCaption.trim();
  if (patch.isActive !== undefined) dbPatch.is_active = patch.isActive;

  const { data, error } = await supabase
    .from('acquisition_collaterals')
    .update(dbPatch)
    .eq('id', id)
    .select()
    .single();
  if (error) throw error;
  return mapCollateral(data);
}

export async function deleteCollateralInDb(id: string): Promise<void> {
  await ensureAuthenticatedSession();
  const { error } = await supabase.from('acquisition_collaterals').delete().eq('id', id);
  if (error) throw error;
}

const mapShareEvent = (r: any): CollateralShareEvent => ({
  id: r.id,
  collateralId: r.collateral_id,
  leadId: r.lead_id,
  sharedBy: r.shared_by,
  sharedVia: r.shared_via,
  shareToken: r.share_token,
  openedAt: r.opened_at ?? null,
  openCount: Number(r.open_count) || 0,
  isDemo: Boolean(r.is_demo),
  createdAt: r.created_at,
});

export async function fetchCollateralShareEventsFromDb(isDemo: boolean): Promise<CollateralShareEvent[]> {
  await ensureAuthenticatedSession();
  const { data, error } = await supabase
    .from('collateral_share_events')
    .select('*')
    .eq('is_demo', isDemo)
    .order('created_at', { ascending: false })
    .limit(200);
  if (error) {
    if (/does not exist|schema cache|42P01|PGRST/i.test(error.message || '')) return [];
    throw error;
  }
  return (data || []).map(mapShareEvent);
}

export async function createCollateralShareEventInDb(input: {
  collateralId: string;
  leadId: string;
  sharedBy: string;
  sharedVia: 'WhatsApp' | 'Email' | 'Link Copy';
  shareToken: string;
  isDemo: boolean;
}): Promise<CollateralShareEvent> {
  await ensureAuthenticatedSession();
  const { data, error } = await supabase
    .from('collateral_share_events')
    .insert([
      {
        collateral_id: input.collateralId,
        lead_id: input.leadId,
        shared_by: input.sharedBy,
        shared_via: input.sharedVia,
        share_token: input.shareToken,
        is_demo: input.isDemo,
      },
    ])
    .select()
    .single();
  if (error) throw error;
  return mapShareEvent(data);
}

export async function getCollateralByTokenInDb(token: string): Promise<PublicCollateralViewPayload | null> {
  const { data, error } = await supabase.rpc('get_collateral_by_token', { p_token: token });
  if (error || !data) return null;
  return {
    eventId: data.event_id,
    shareToken: data.share_token,
    sharedBy: data.shared_by,
    sharedVia: data.shared_via,
    openedAt: data.opened_at ?? null,
    openCount: Number(data.open_count) || 0,
    sharedAt: data.shared_at,
    collateralId: data.collateral_id,
    title: data.title,
    collateralType: data.collateral_type,
    segment: data.segment || 'All',
    fileUrl: data.file_url,
    summaryNote: data.summary_note || '',
    whatsappCaption: data.whatsapp_caption || '',
    prospectFirm: data.prospect_firm || 'Franchise Partner',
    district: data.district || '',
    state: data.state || '',
  };
}

export async function recordCollateralViewInDb(token: string): Promise<{ openedAt?: string; openCount?: number } | null> {
  const { data, error } = await supabase.rpc('record_collateral_view', { p_token: token });
  if (error || !data?.found) return null;
  return {
    openedAt: data.opened_at,
    openCount: Number(data.open_count) || 1,
  };
}

export async function mergeDuplicateLeadInDb(params: {
  existingLeadId: string;
  newMolecules: string[];
  newSource?: string;
  newNotes?: string;
  performedBy: string;
  reactivateDead?: boolean;
}): Promise<Lead> {
  await ensureAuthenticatedSession();
  const { data, error } = await supabase.rpc('merge_duplicate_lead', {
    p_existing_lead_id: params.existingLeadId,
    p_new_molecules: params.newMolecules,
    p_new_source: params.newSource || null,
    p_new_notes: params.newNotes || null,
    p_performed_by: params.performedBy,
    p_reactivate_dead: Boolean(params.reactivateDead),
  });
  if (error) throw error;
  return mapLead(data);
}

export async function fetchTerritoryWhitespaceView(): Promise<TerritoryWhitespaceInfo[]> {
  try {
    await ensureAuthenticatedSession();
    const { data, error } = await supabase.from('v_territory_whitespace').select('*');
    if (error || !Array.isArray(data)) return [];
    return data.map((r: any) => ({
      state: r.state,
      district: r.district,
      isUt: Boolean(r.is_ut),
      availabilityStatus: r.availability_status,
      lockedByName: r.locked_by_name ?? null,
      entityType: r.entity_type ?? null,
      assignedTo: r.assigned_to ?? null,
      reservedUntil: r.reserved_until ?? null,
      nonMonopolyCount: Number(r.non_monopoly_count) || 0,
      activeLeadCount: Number(r.active_lead_count) || 0,
      inquiryCount30d: Number(r.inquiry_count_30d) || 0,
      pipelineValue30d: Number(r.pipeline_value_30d) || 0,
      statePartnerCount: Number(r.state_partner_count) || 0,
      stateSalesMtd: Number(r.state_sales_mtd) || 0,
      whitespaceScore: Number(r.whitespace_score) || 0,
      opportunityTier: r.opportunity_tier || 'Monitor',
    }));
  } catch {
    return [];
  }
}

// ============================================================================
// PHASE 2D: EXECUTIVE TARGETS, TWO-WAY TASKS & UNIFIED SEARCH
// ============================================================================

const mapTarget = (r: any): AcquisitionTarget => ({
  id: r.id,
  monthKey: r.month_key,
  executiveName: r.executive_name,
  targetRevenue: Number(r.target_revenue) || 0,
  targetConversions: Number(r.target_conversions) || 0,
  isDemo: Boolean(r.is_demo),
  updatedAt: r.updated_at,
});

const mapAcquisitionTask = (r: any): AcquisitionTask => ({
  id: r.id,
  title: r.title,
  description: r.description || '',
  priority: (r.priority || 'Medium') as AcquisitionTaskPriority,
  dueAt: r.due_at,
  status: (r.status || 'Pending') as AcquisitionTaskStatus,
  createdBy: r.created_by || 'Unassigned',
  assignedTo: r.assigned_to || 'Management',
  entityType: r.entity_type ?? null,
  entityId: r.entity_id ?? null,
  entityName: r.entity_name ?? null,
  entityPhone: r.entity_phone ?? null,
  assigneeResponse: r.assignee_response ?? null,
  respondedAt: r.responded_at ?? null,
  reminderCount: Number(r.reminder_count) || 0,
  lastRemindedAt: r.last_reminded_at ?? null,
  isDemo: Boolean(r.is_demo),
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export async function fetchAcquisitionTargetsFromDb(isDemo: boolean): Promise<AcquisitionTarget[]> {
  await ensureAuthenticatedSession();
  const { data, error } = await supabase
    .from('acquisition_targets')
    .select('*')
    .eq('is_demo', isDemo)
    .order('month_key', { ascending: false });
  if (error) {
    if (/does not exist|schema cache|42P01|PGRST/i.test(error.message || '')) return [];
    throw error;
  }
  return (data || []).map(mapTarget);
}

export async function upsertAcquisitionTargetInDb(input: {
  monthKey: string;
  executiveName: string;
  targetRevenue: number;
  targetConversions: number;
  isDemo: boolean;
}): Promise<AcquisitionTarget> {
  await ensureAuthenticatedSession();
  const { data, error } = await supabase
    .from('acquisition_targets')
    .upsert(
      [
        {
          month_key: input.monthKey,
          executive_name: input.executiveName,
          target_revenue: Math.max(0, Number(input.targetRevenue) || 0),
          target_conversions: Math.max(0, Math.round(Number(input.targetConversions) || 0)),
          is_demo: input.isDemo,
          updated_at: new Date().toISOString(),
        },
      ],
      { onConflict: 'month_key,executive_name,is_demo' },
    )
    .select()
    .single();
  if (error) throw error;
  return mapTarget(data);
}

export async function fetchAcquisitionTasksFromDb(isDemo: boolean): Promise<AcquisitionTask[]> {
  await ensureAuthenticatedSession();
  const all: any[] = [];
  const chunk = 1000;
  for (let i = 0; i < 20; i += 1) {
    const from = i * chunk;
    const to = from + chunk - 1;
    const { data, error } = await supabase
      .from('acquisition_tasks')
      .select('*')
      .eq('is_demo', isDemo)
      .order('due_at', { ascending: true })
      .range(from, to);
    if (error) {
      if (/does not exist|schema cache|42P01|PGRST/i.test(error.message || '')) return [];
      throw error;
    }
    const batch = data || [];
    all.push(...batch);
    if (batch.length < chunk) break;
  }
  return all.map(mapAcquisitionTask);
}

export async function createAcquisitionTaskInDb(input: {
  title: string;
  description: string;
  priority: AcquisitionTaskPriority;
  dueAt: string;
  createdBy: string;
  assignedTo: string;
  entityType?: 'LEAD' | 'CLIENT' | null;
  entityId?: string | null;
  entityName?: string | null;
  entityPhone?: string | null;
  isDemo: boolean;
}): Promise<AcquisitionTask> {
  await ensureAuthenticatedSession();
  const { data, error } = await supabase
    .from('acquisition_tasks')
    .insert([
      {
        title: input.title.trim(),
        description: input.description.trim(),
        priority: input.priority,
        due_at: input.dueAt,
        status: 'Pending',
        created_by: input.createdBy,
        assigned_to: input.assignedTo,
        entity_type: input.entityType || null,
        entity_id: input.entityId || null,
        entity_name: input.entityName || null,
        entity_phone: input.entityPhone || null,
        is_demo: input.isDemo,
      },
    ])
    .select()
    .single();
  if (error) throw error;
  return mapAcquisitionTask(data);
}

export async function updateAcquisitionTaskInDb(
  id: string,
  patch: Partial<{
    status: AcquisitionTaskStatus;
    assigneeResponse: string | null;
    respondedAt: string | null;
    reminderCount: number;
    lastRemindedAt: string | null;
  }>,
): Promise<AcquisitionTask> {
  await ensureAuthenticatedSession();
  const dbPatch: Record<string, any> = { updated_at: new Date().toISOString() };
  if (patch.status !== undefined) dbPatch.status = patch.status;
  if (patch.assigneeResponse !== undefined) dbPatch.assignee_response = patch.assigneeResponse;
  if (patch.respondedAt !== undefined) dbPatch.responded_at = patch.respondedAt;
  if (patch.reminderCount !== undefined) dbPatch.reminder_count = patch.reminderCount;
  if (patch.lastRemindedAt !== undefined) dbPatch.last_reminded_at = patch.lastRemindedAt;

  const { data, error } = await supabase
    .from('acquisition_tasks')
    .update(dbPatch)
    .eq('id', id)
    .select()
    .single();
  if (error) throw error;
  return mapAcquisitionTask(data);
}

export async function searchLeadsAndClientsInDb(
  query: string,
  isDemo: boolean,
): Promise<UnifiedSearchPartyResult[]> {
  await ensureAuthenticatedSession();
  const { data, error } = await supabase.rpc('search_leads_and_clients', {
    p_query: query,
    p_is_demo: isDemo,
  });
  if (error || !Array.isArray(data)) return [];
  return data.map((r: any) => ({
    entityType: r.entity_type === 'CLIENT' ? 'CLIENT' : 'LEAD',
    id: r.id,
    code: r.code || '',
    firmName: r.firm_name || '',
    contactPerson: r.contact_person || '',
    phone: r.phone || '',
    district: r.district || '',
    state: r.state || '',
    stageOrStatus: r.stage_or_status || '',
  }));
}

// ============================================================================
// PHASE 2E: TOP DEMANDING PRODUCTS, YEARLY SLABS, PROFORMAS & RATE APPROVALS
// ============================================================================

export async function fetchTopDemandingProductsFromDb(): Promise<PitchCatalogProduct[]> {
  try {
    await ensureAuthenticatedSession();
    const { data, error } = await supabase.rpc('fetch_top_demanding_products');
    if (error || !Array.isArray(data) || data.length === 0) return [];
    return data.map((r: any) => {
      // PHASE 5A: Exact live DB pricing — zero 0.714 / 0.90 derivation or local override drift.
      const mrp = Number(r.mrp) || 0;
      const ptr = Number(r.ptr) > 0 ? Number(r.ptr) : 0;
      const pts = Number(r.pts) > 0 ? Number(r.pts) : ptr;
      const rawStock =
        r.stock_qty !== null && r.stock_qty !== undefined ? Number(r.stock_qty) : null;
      const stockQty = rawStock !== null && Number.isFinite(rawStock) ? rawStock : null;
      const stockStatus: 'In Stock' | 'Low Stock' | 'Out of Stock' =
        r.stock_status === 'Out of Stock' ||
        r.stock_status === 'Low Stock' ||
        r.stock_status === 'In Stock'
          ? r.stock_status
          : stockQty === null
          ? 'In Stock'
          : stockQty <= 0
          ? 'Out of Stock'
          : stockQty <= 50
          ? 'Low Stock'
          : 'In Stock';
      return {
        id: r.id,
        brandName: r.brand_name,
        composition: r.composition || '',
        mrp,
        ptr,
        pts,
        packing: r.packing || '10x10',
        segment: r.segment || 'General',
        hsnCode: r.hsn_code || '30049099',
        gstPercentage: Number(r.gst_pct) || 12,
        schemeLabel: r.scheme_text || 'Net',
        stockQty,
        stockStatus,
        indicationSummary: r.indication_summary || undefined,
        searchKeywords: Array.isArray(r.search_keywords) ? r.search_keywords : [],
        isNewLaunch: Boolean(r.is_new_launch),
        isSlowMovingOffer: Boolean(r.is_slow_moving_offer),
        clinicalUses: Array.isArray(r.medical_uses) ? r.medical_uses : [],
        lifecycleTag: r.is_new_launch ? 'New Launch' : 'Standard',
        peakSeasonMonths: [],
        status: 'Active' as const,
        demandRank: Number(r.demand_rank) || undefined,
        unitsSold90d: Number(r.units_sold_90d) || 0,
        demandTier: r.demand_tier || 'Core Demand',
      };
    });
  } catch {
    return [];
  }
}

const mapYearlySlab = (r: any): YearlyIncentiveSlab => ({
  id: r.id,
  financialYear: r.financial_year || 'FY 2026-27',
  slabName: r.slab_name,
  minAnnualTurnover: Number(r.min_annual_turnover) || 0,
  maxAnnualTurnover:
    r.max_annual_turnover !== null && r.max_annual_turnover !== undefined
      ? Number(r.max_annual_turnover)
      : null,
  incentivePercent: Number(r.incentive_percent) || 0,
  bonusReward: r.bonus_reward || '',
  giftArticleName: r.gift_article_name || null,
  giftCategory: r.gift_category || null,
  giftImageUrl: r.gift_image_url || null,
  appliesTo: (r.applies_to || 'BOTH') as 'BOTH' | 'LEAD' | 'CLIENT',
  description: r.description || '',
  sortOrder: Number(r.sort_order) || 0,
  isActive: Boolean(r.is_active),
  isDemo: Boolean(r.is_demo),
  updatedBy: r.updated_by ?? null,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export async function fetchYearlyIncentiveSlabsFromDb(isDemo: boolean): Promise<YearlyIncentiveSlab[]> {
  await ensureAuthenticatedSession();
  const { data, error } = await supabase
    .from('yearly_incentive_slabs')
    .select('*')
    .eq('is_demo', isDemo)
    .order('sort_order', { ascending: true });
  if (error) {
    if (/does not exist|schema cache|42P01|PGRST/i.test(error.message || '')) return [];
    throw error;
  }
  return (data || []).map(mapYearlySlab);
}

export async function createYearlyIncentiveSlabInDb(input: {
  financialYear: string;
  slabName: string;
  minAnnualTurnover: number;
  maxAnnualTurnover?: number | null;
  incentivePercent: number;
  bonusReward: string;
  giftArticleName?: string | null;
  giftCategory?: string | null;
  giftImageUrl?: string | null;
  appliesTo?: 'BOTH' | 'LEAD' | 'CLIENT';
  description: string;
  sortOrder: number;
  isActive?: boolean;
  isDemo: boolean;
  updatedBy: string;
}): Promise<YearlyIncentiveSlab> {
  await ensureAuthenticatedSession();
  const payload: Record<string, any> = {
    financial_year: input.financialYear,
    slab_name: input.slabName.trim(),
    min_annual_turnover: Number(input.minAnnualTurnover) || 0,
    max_annual_turnover:
      input.maxAnnualTurnover !== undefined && input.maxAnnualTurnover !== null
        ? Number(input.maxAnnualTurnover)
        : null,
    incentive_percent: Number(input.incentivePercent) || 0,
    bonus_reward: input.bonusReward.trim(),
    description: input.description.trim(),
    sort_order: input.sortOrder,
    is_active: input.isActive ?? true,
    is_demo: input.isDemo,
    updated_by: input.updatedBy,
    gift_article_name: input.giftArticleName?.trim() || null,
    gift_category: input.giftCategory?.trim() || null,
    gift_image_url: input.giftImageUrl?.trim() || null,
    applies_to: input.appliesTo || 'BOTH',
  };
  let { data, error } = await supabase
    .from('yearly_incentive_slabs')
    .insert([payload])
    .select()
    .single();
  if (error && /column|schema cache|PGRST204|42703/i.test(error.message || '')) {
    delete payload.gift_article_name;
    delete payload.gift_category;
    delete payload.gift_image_url;
    delete payload.applies_to;
    const retry = await supabase.from('yearly_incentive_slabs').insert([payload]).select().single();
    data = retry.data;
    error = retry.error;
  }
  if (error) throw error;
  return mapYearlySlab(data);
}

export async function updateYearlyIncentiveSlabInDb(
  id: string,
  patch: Partial<{
    financialYear: string;
    slabName: string;
    minAnnualTurnover: number;
    maxAnnualTurnover: number | null;
    incentivePercent: number;
    bonusReward: string;
    giftArticleName: string | null;
    giftCategory: string | null;
    giftImageUrl: string | null;
    appliesTo: 'BOTH' | 'LEAD' | 'CLIENT';
    description: string;
    sortOrder: number;
    isActive: boolean;
    updatedBy: string;
  }>,
): Promise<YearlyIncentiveSlab> {
  await ensureAuthenticatedSession();
  const dbPatch: Record<string, any> = { updated_at: new Date().toISOString() };
  if (patch.financialYear !== undefined) dbPatch.financial_year = patch.financialYear;
  if (patch.slabName !== undefined) dbPatch.slab_name = patch.slabName.trim();
  if (patch.minAnnualTurnover !== undefined) dbPatch.min_annual_turnover = patch.minAnnualTurnover;
  if (patch.maxAnnualTurnover !== undefined) dbPatch.max_annual_turnover = patch.maxAnnualTurnover;
  if (patch.incentivePercent !== undefined) dbPatch.incentive_percent = patch.incentivePercent;
  if (patch.bonusReward !== undefined) dbPatch.bonus_reward = patch.bonusReward.trim();
  if (patch.giftArticleName !== undefined) dbPatch.gift_article_name = patch.giftArticleName?.trim() || null;
  if (patch.giftCategory !== undefined) dbPatch.gift_category = patch.giftCategory?.trim() || null;
  if (patch.giftImageUrl !== undefined) dbPatch.gift_image_url = patch.giftImageUrl?.trim() || null;
  if (patch.appliesTo !== undefined) dbPatch.applies_to = patch.appliesTo;
  if (patch.description !== undefined) dbPatch.description = patch.description.trim();
  if (patch.sortOrder !== undefined) dbPatch.sort_order = patch.sortOrder;
  if (patch.isActive !== undefined) dbPatch.is_active = patch.isActive;
  if (patch.updatedBy !== undefined) dbPatch.updated_by = patch.updatedBy;

  let { data, error } = await supabase
    .from('yearly_incentive_slabs')
    .update(dbPatch)
    .eq('id', id)
    .select()
    .single();
  if (error && /column|schema cache|PGRST204|42703/i.test(error.message || '')) {
    delete dbPatch.gift_article_name;
    delete dbPatch.gift_category;
    delete dbPatch.gift_image_url;
    delete dbPatch.applies_to;
    const retry = await supabase.from('yearly_incentive_slabs').update(dbPatch).eq('id', id).select().single();
    data = retry.data;
    error = retry.error;
  }
  if (error) throw error;
  return mapYearlySlab(data);
}

export async function deleteYearlyIncentiveSlabInDb(id: string): Promise<void> {
  await ensureAuthenticatedSession();
  const { error } = await supabase.from('yearly_incentive_slabs').delete().eq('id', id);
  if (error) throw error;
}

const mapProforma = (r: any): LeadProforma => {
  const inferredWorkspace = resolveProformaWorkspace({
    workspace: r.workspace,
    entityContext: r.entity_context,
    customerId: r.customer_id ?? null,
    leadId: r.lead_id ?? null,
    proformaNumber: r.proforma_number,
  });
  return {
    id: r.id,
    proformaNumber: r.proforma_number,
    workspace: inferredWorkspace,
    leadId: r.lead_id ?? null,
    customerId: r.customer_id ?? null,
    entityContext: (r.entity_context || (inferredWorkspace === 'partner_crm' ? 'CLIENT' : 'LEAD')) as 'LEAD' | 'CLIENT',
    billToFirm: r.bill_to_firm,
    billToContact: r.bill_to_contact || '',
    billToPhone: r.bill_to_phone || '',
    billToAddress: r.bill_to_address || '',
    billToDistrict: r.bill_to_district || '',
    billToState: r.bill_to_state || '',
    billToGstin: r.bill_to_gstin ?? null,
    billToDl20b: r.bill_to_dl_20b ?? null,
    billToDl21b: r.bill_to_dl_21b ?? null,
    rateBasis: r.rate_basis === 'PTR' ? 'PTR' : 'PTS',
    items: Array.isArray(r.items_json) ? (r.items_json as ProformaItem[]) : [],
    subtotalAmount: Number(r.subtotal_amount) || 0,
    freeGoodsValue: Number(r.free_goods_value) || 0,
    taxableAmount: Number(r.taxable_amount) || 0,
    taxType: r.tax_type === 'CGST_SGST' ? 'CGST_SGST' : 'IGST',
    cgstAmount: Number(r.cgst_amount) || 0,
    sgstAmount: Number(r.sgst_amount) || 0,
    igstAmount: Number(r.igst_amount) || 0,
    roundOff: Number(r.round_off) || 0,
    grandTotal: Number(r.grand_total) || 0,
    freightAmount: Number(r.freight_amount) || 0,
    freightGstPct: Number(r.freight_gst_pct) || 0,
    freightGstAmount: Number(r.freight_gst_amount) || 0,
    freightNote: r.freight_note ?? null,
    validityDays: Number(r.validity_days) || 7,
    paymentTerms: r.payment_terms || '',
    notes: r.notes || '',
    status: (r.status || 'Draft') as ProformaStatus,
    approvalId: r.approval_id ?? null,
    createdBy: r.created_by || 'Inside Sales',
    isDemo: Boolean(r.is_demo),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    deletedAt: r.deleted_at ?? null,
    deletedBy: r.deleted_by ?? null,
    deleteReason: r.delete_reason ?? null,
    revisionNo: Number(r.revision_no) || 1,
    lastEditedAt: r.last_edited_at ?? null,
    lastEditedBy: r.last_edited_by ?? null,
    cancelReason: r.cancel_reason ?? null,
    cancelledAt: r.cancelled_at ?? null,
    cancelledBy: r.cancelled_by ?? null,
    margBillNo: r.marg_bill_no ?? r.marg_bill_number ?? null,
    convertedAt: r.converted_at ?? null,
    convertedSaleId: r.converted_sale_id ?? null,
    convertedInvoiceId: r.converted_invoice_id ?? null,
    convertedCustomerId: r.converted_customer_id ?? null,
    conversionMode: r.conversion_mode === 'partner_sale' || r.conversion_mode === 'lead_onboarding' ? r.conversion_mode : null,
    finalizedByMarg: Boolean(r.finalized_by_marg),
    finalizedMargBatchId: r.finalized_marg_batch_id ?? null,
    finalizedMargAt: r.finalized_marg_at ?? null,
    creditLightStatus: r.credit_light_status ?? null,
    creditScore: r.credit_score != null ? Number(r.credit_score) : null,
    creditOverrideReason: r.credit_override_reason ?? null,
    creditOverrideBy: r.credit_override_by ?? null,
    creditOverrideAt: r.credit_override_at ?? null,
  };
};

export interface ProformaRegisterQueryResult {
  rows: LeadProforma[];
  totalCount: number;
  truncated?: boolean;
}

/**
 * Fetches date-windowed proformas scoped strictly to `workspaceMode` using explicit
 * `.eq('workspace', workspaceMode)` + `.range(from, to)` pagination + `{ count: 'exact', head: true }`
 * so large datasets never silently stop at PostgREST's 1,000-row cap.
 * Falls back safely to client-side `resolveProformaWorkspace` filter if Phase 11C migration hasn't run yet.
 */
export async function fetchProformaRegisterWindowFromDb(params: {
  isDemo: boolean;
  workspaceMode: ProformaWorkspaceMode;
  fromIso?: string | null;
  toIso?: string | null;
  page?: number;
  pageSize?: number;
  fetchAllInWindow?: boolean;
}): Promise<ProformaRegisterQueryResult> {
  await ensureAuthenticatedSession();

  const buildBaseQuery = (headOnly: boolean, includeWorkspaceFilter: boolean) => {
    let q = headOnly
      ? supabase.from('lead_proformas').select('id', { count: 'exact', head: true })
      : supabase.from('lead_proformas').select('*');
    q = q.eq('is_demo', params.isDemo).is('deleted_at', null);
    if (includeWorkspaceFilter) {
      q = q.eq('workspace', params.workspaceMode);
    }
    if (params.fromIso) q = q.gte('created_at', params.fromIso);
    if (params.toIso) q = q.lte('created_at', params.toIso);
    if (!headOnly) {
      q = q.order('created_at', { ascending: false });
    }
    return q;
  };

  let useWorkspaceColumn = true;
  let totalCount = 0;
  const countRes = await buildBaseQuery(true, true);
  if (!countRes.error && typeof countRes.count === 'number') {
    totalCount = countRes.count;
  } else if (countRes.error && /workspace|column .* does not exist|schema cache|42703|PGRST204/i.test(countRes.error.message || '')) {
    useWorkspaceColumn = false;
  } else if (countRes.error && /does not exist|schema cache|42P01|PGRST/i.test(countRes.error.message || '')) {
    return { rows: [], totalCount: 0 };
  }

  if (params.fetchAllInWindow || !useWorkspaceColumn) {
    const chunkSize = 500;
    const maxPages = 10;
    const collected: LeadProforma[] = [];
    for (let pageIdx = 0; pageIdx < maxPages; pageIdx += 1) {
      const from = pageIdx * chunkSize;
      const to = from + chunkSize - 1;
      const { data, error } = await buildBaseQuery(false, useWorkspaceColumn).range(from, to);
      if (error) {
        if (/does not exist|schema cache|42P01|PGRST/i.test(error.message || '')) break;
        throw error;
      }
      const batch = filterProformasByWorkspace((data || []).map(mapProforma), params.workspaceMode);
      collected.push(...batch);
      if ((data || []).length < chunkSize) break;
    }
    return {
      rows: collected,
      totalCount: useWorkspaceColumn ? Math.max(totalCount, collected.length) : collected.length,
      truncated: useWorkspaceColumn ? totalCount > collected.length : false,
    };
  }

  const pageSize = Math.max(10, params.pageSize || 50);
  const page = Math.max(0, params.page || 0);
  const from = page * pageSize;
  const to = from + pageSize - 1;
  const { data, error } = await buildBaseQuery(false, true).range(from, to);
  if (error) {
    if (/does not exist|schema cache|42P01|PGRST/i.test(error.message || '')) {
      return { rows: [], totalCount: 0 };
    }
    throw error;
  }
  const rows = filterProformasByWorkspace((data || []).map(mapProforma), params.workspaceMode);
  return {
    rows,
    totalCount: Math.max(totalCount, rows.length),
  };
}

export async function fetchLeadProformasFromDb(
  isDemo: boolean,
  includeDeleted = false,
  workspaceMode?: ProformaWorkspaceMode,
): Promise<LeadProforma[]> {
  await ensureAuthenticatedSession();

  const runQuery = async (withDeletedFilter: boolean, withWorkspaceFilter: boolean, from: number, to: number) => {
    let q = supabase
      .from('lead_proformas')
      .select('*')
      .eq('is_demo', isDemo)
      .order('created_at', { ascending: false })
      .order('id', { ascending: true })
      .range(from, to);
    if (withDeletedFilter) {
      q = q.is('deleted_at', null);
    }
    if (withWorkspaceFilter && workspaceMode) {
      q = q.eq('workspace', workspaceMode);
    }
    return q;
  };

  let withDeleted = !includeDeleted;
  let withWorkspace = Boolean(workspaceMode);
  const allRows: any[] = [];
  const chunk = 1000;
  for (let i = 0; i < 20; i += 1) {
    const from = i * chunk;
    const to = from + chunk - 1;
    let { data, error } = await runQuery(withDeleted, withWorkspace, from, to);

    if (error && /workspace|column .* does not exist|schema cache|42703|PGRST204/i.test(error.message || '')) {
      if (/deleted_at/i.test(error.message || '')) withDeleted = false;
      if (/workspace/i.test(error.message || '')) withWorkspace = false;
      const retry = await runQuery(withDeleted, withWorkspace, from, to);
      data = retry.data;
      error = retry.error;
      if (retry.error && /deleted_at/i.test(retry.error.message || '')) {
        withDeleted = false;
        const retry2 = await runQuery(false, withWorkspace, from, to);
        data = retry2.data;
        error = retry2.error;
      }
    }
    if (error) {
      if (/does not exist|schema cache|42P01|PGRST/i.test(error.message || '')) return [];
      throw error;
    }
    const batch = data || [];
    allRows.push(...batch);
    if (batch.length < chunk) break;
  }
  const mapped = allRows.map(mapProforma);
  return workspaceMode ? filterProformasByWorkspace(mapped, workspaceMode) : mapped;
}

export async function softDeleteLeadProformaInDb(
  proformaId: string,
  reason?: string,
): Promise<void> {
  await ensureAuthenticatedSession();
  const { data: userData } = await supabase.auth.getUser();
  const { error } = await supabase
    .from('lead_proformas')
    .update({
      deleted_at: new Date().toISOString(),
      deleted_by: userData?.user?.id ?? null,
      delete_reason: reason?.trim() || null,
    })
    .eq('id', proformaId);
  if (error) throw error;
}

export async function restoreLeadProformaInDb(proformaId: string): Promise<void> {
  await ensureAuthenticatedSession();
  const { error } = await supabase
    .from('lead_proformas')
    .update({
      deleted_at: null,
      deleted_by: null,
      delete_reason: null,
    })
    .eq('id', proformaId);
  if (error) throw error;
}

export async function purgeLeadProformaForeverInDb(proformaId: string): Promise<void> {
  await ensureAuthenticatedSession();
  const { error } = await supabase
    .from('lead_proformas')
    .delete()
    .eq('id', proformaId);
  if (error) throw error;
}

export async function cancelProformaInDb(
  proformaId: string,
  reason: string,
): Promise<LeadProforma> {
  await ensureAuthenticatedSession();
  const { data: userData } = await supabase.auth.getUser();
  const nowIso = new Date().toISOString();
  const cleanedReason = reason.replace(/\s+/g, ' ').trim();

  const { data, error } = await supabase
    .from('lead_proformas')
    .update({
      status: 'Cancelled',
      cancel_reason: cleanedReason,
      cancelled_at: nowIso,
      cancelled_by: userData?.user?.id ?? null,
      updated_at: nowIso,
    })
    .eq('id', proformaId)
    .select()
    .single();
  if (error) {
    if (/cancel_reason|cancelled_at|cancelled_by|lead_proformas_status_check|violates check constraint/i.test(error.message || '')) {
      throw new Error(
        'Please run supabase/migrations/migration_phase11b_proforma_register_audit.sql in Supabase SQL Editor first to enable audit-safe Cancelled status.',
      );
    }
    throw error;
  }
  return mapProforma(data);
}

export async function markProformaConvertedInDb(
  proformaId: string,
  margBillNo: string,
): Promise<LeadProforma> {
  await ensureAuthenticatedSession();
  const nowIso = new Date().toISOString();
  const cleanedBillNo = margBillNo.trim();

  let { data, error } = await supabase
    .from('lead_proformas')
    .update({
      status: 'Converted',
      marg_bill_no: cleanedBillNo,
      marg_bill_number: cleanedBillNo,
      converted_at: nowIso,
      updated_at: nowIso,
    })
    .eq('id', proformaId)
    .select()
    .single();

  if (error && /marg_bill_no|converted_at|column .* does not exist/i.test(error.message || '')) {
    const retry = await supabase
      .from('lead_proformas')
      .update({
        status: 'Converted',
        marg_bill_number: cleanedBillNo,
        updated_at: nowIso,
      })
      .eq('id', proformaId)
      .select()
      .single();
    data = retry.data;
    error = retry.error;
  }
  if (error) throw error;
  return mapProforma(data);
}

export async function updateProformaStatusInDb(
  proformaId: string,
  status: ProformaStatus,
): Promise<LeadProforma> {
  await ensureAuthenticatedSession();
  const nowIso = new Date().toISOString();
  const { data, error } = await supabase
    .from('lead_proformas')
    .update({
      status,
      updated_at: nowIso,
    })
    .eq('id', proformaId)
    .select()
    .single();
  if (error) {
    if (/lead_proformas_status_check|violates check constraint/i.test(error.message || '')) {
      throw new Error(
        `Status "${status}" requires running supabase/migrations/migration_phase11c_proforma_workspace_isolation.sql in Supabase SQL Editor.`,
      );
    }
    throw error;
  }
  return mapProforma(data);
}

export async function fetchNextAvailableProformaNumberFromDb(
  isDemo = false,
  workspaceMode: ProformaWorkspaceMode = 'partner_crm',
): Promise<string> {
  await ensureAuthenticatedSession();
  const year = new Date().getFullYear();
  const prefix = workspaceMode === 'acquisition' ? 'LPI' : 'PI';
  const strictRe = workspaceMode === 'acquisition' ? /^LPI-\d{4}-(\d+)$/i : /^PI-\d{4}-(\d+)$/i;
  let maxSeq = workspaceMode === 'acquisition' ? 0 : 100;
  try {
    let { data, error } = await supabase
      .from('lead_proformas')
      .select('proforma_number, workspace, customer_id, lead_id, entity_context')
      .eq('is_demo', isDemo)
      .eq('workspace', workspaceMode);
    if (error && /workspace|column .* does not exist|schema cache|42703|PGRST204/i.test(error.message || '')) {
      const retry = await supabase
        .from('lead_proformas')
        .select('proforma_number, customer_id, lead_id, entity_context')
        .eq('is_demo', isDemo);
      data = retry.data as any;
    }
    for (const row of data || []) {
      const r = row as any;
      const rowWs = resolveProformaWorkspace({
        workspace: r.workspace,
        customerId: r.customer_id ?? null,
        leadId: r.lead_id ?? null,
        entityContext: r.entity_context,
        proformaNumber: r.proforma_number,
      });
      if (rowWs !== workspaceMode) continue;
      const rawNo = String(r.proforma_number || '').trim();
      const strictMatch = rawNo.match(strictRe);
      if (strictMatch) {
        const n = Number(strictMatch[1]);
        if (Number.isFinite(n) && n > maxSeq && n < 999999) {
          maxSeq = n;
        }
      } else if (workspaceMode === 'partner_crm' && !/^LPI-/i.test(rawNo)) {
        const m = rawNo.match(/(\d+)$/);
        if (m) {
          const n = Number(m[1]);
          if (Number.isFinite(n) && n > maxSeq && n < 999999) {
            maxSeq = n;
          }
        }
      }
    }
  } catch {
    // Fallback to baseline
  }
  return `${prefix}-${year}-${String(maxSeq + 1).padStart(4, '0')}`;
}

export async function upsertLeadProformaInDb(
  proforma: Omit<LeadProforma, 'id' | 'createdAt' | 'updatedAt'> & { id?: string },
): Promise<LeadProforma> {
  await ensureAuthenticatedSession();
  const resolvedWorkspace: ProformaWorkspaceMode = resolveProformaWorkspace(proforma);
  const normalizedLeadId = resolvedWorkspace === 'acquisition' ? proforma.leadId || null : null;
  const normalizedCustomerId = resolvedWorkspace === 'partner_crm' ? proforma.customerId || null : null;
  const normalizedEntityContext = resolvedWorkspace === 'acquisition' ? 'LEAD' : 'CLIENT';

  const payload: Record<string, any> = {
    proforma_number: proforma.proformaNumber,
    workspace: resolvedWorkspace,
    lead_id: normalizedLeadId,
    customer_id: normalizedCustomerId,
    entity_context: normalizedEntityContext,
    bill_to_firm: proforma.billToFirm,
    bill_to_contact: proforma.billToContact,
    bill_to_phone: proforma.billToPhone,
    bill_to_address: proforma.billToAddress,
    bill_to_district: proforma.billToDistrict,
    bill_to_state: proforma.billToState,
    bill_to_gstin: proforma.billToGstin || null,
    bill_to_dl_20b: proforma.billToDl20b || null,
    bill_to_dl_21b: proforma.billToDl21b || null,
    rate_basis: proforma.rateBasis,
    items_json: proforma.items,
    subtotal_amount: proforma.subtotalAmount,
    free_goods_value: proforma.freeGoodsValue,
    taxable_amount: proforma.taxableAmount,
    tax_type: proforma.taxType,
    cgst_amount: proforma.cgstAmount,
    sgst_amount: proforma.sgstAmount,
    igst_amount: proforma.igstAmount,
    round_off: proforma.roundOff,
    grand_total: proforma.grandTotal,
    freight_amount: Number(proforma.freightAmount) || 0,
    freight_gst_pct: Number(proforma.freightGstPct) || 0,
    freight_gst_amount: Number(proforma.freightGstAmount) || 0,
    freight_note: proforma.freightNote || null,
    validity_days: proforma.validityDays,
    payment_terms: proforma.paymentTerms,
    notes: proforma.notes,
    status: proforma.status,
    approval_id: proforma.approvalId || null,
    created_by: proforma.createdBy,
    credit_light_status: proforma.creditLightStatus ?? null,
    credit_score: proforma.creditScore ?? null,
    credit_override_reason: proforma.creditOverrideReason ?? null,
    credit_override_by: proforma.creditOverrideBy ?? null,
    credit_override_at: proforma.creditOverrideAt ?? null,
    is_demo: proforma.isDemo,
    updated_at: new Date().toISOString(),
  };

  const stripOptionalCols = (obj: Record<string, any>, dropWorkspace: boolean) => {
    const {
      credit_light_status: _cls,
      credit_score: _cs,
      credit_override_reason: _cor,
      credit_override_by: _cob,
      credit_override_at: _coa,
      ...withoutCredit
    } = obj;
    if (!dropWorkspace) return withoutCredit;
    const { workspace: _ws, ...withoutWs } = withoutCredit;
    return withoutWs;
  };

  if (proforma.id && !proforma.id.startsWith('demo-')) {
    const { data: userData } = await supabase.auth.getUser();
    const updatePayload: Record<string, any> = {
      ...payload,
      revision_no: (proforma.revisionNo || 1) + 1,
      last_edited_at: new Date().toISOString(),
      last_edited_by: userData?.user?.id ?? null,
    };
    let { data, error } = await supabase
      .from('lead_proformas')
      .update(updatePayload)
      .eq('id', proforma.id)
      .select()
      .single();
    if (error && /workspace|revision_no|last_edited|credit_light|credit_score|credit_override|column .* does not exist|schema cache/i.test(error.message || '')) {
      const legacyUpdate = stripOptionalCols(payload, /workspace/i.test(error.message || ''));
      const retry = await supabase
        .from('lead_proformas')
        .update(legacyUpdate)
        .eq('id', proforma.id)
        .select()
        .single();
      data = retry.data;
      error = retry.error;
    }
    if (error) throw error;
    return mapProforma(data);
  }

  let insertPayload: Record<string, any> = payload;
  let { data, error } = await supabase
    .from('lead_proformas')
    .insert([insertPayload])
    .select()
    .single();
  if (error && /workspace|credit_light|credit_score|credit_override|does not exist|schema cache|42703|PGRST204/i.test(error.message || '')) {
    insertPayload = stripOptionalCols(payload, /workspace/i.test(error.message || ''));
    const retry = await supabase
      .from('lead_proformas')
      .insert([insertPayload])
      .select()
      .single();
    data = retry.data;
    error = retry.error;
  }
  if (!error) return mapProforma(data);

  const errMsg = `${error.code || ''} ${error.message || ''} ${error.details || ''}`;
  const isDuplicateNumber =
    error.code === '23505' || /lead_proformas_proforma_number|duplicate key/i.test(errMsg);
  if (!isDuplicateNumber) throw error;

  // Auto-resolve next free Proforma # strictly within that workspace's prefix (PI vs LPI)
  let candidate = await fetchNextAvailableProformaNumberFromDb(Boolean(proforma.isDemo), resolvedWorkspace);
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const retryRes = await supabase
      .from('lead_proformas')
      .insert([{ ...insertPayload, proforma_number: candidate }])
      .select()
      .single();
    if (!retryRes.error) return mapProforma(retryRes.data);
    const retryErr = `${retryRes.error.code || ''} ${retryRes.error.message || ''}`;
    if (retryRes.error.code !== '23505' && !/duplicate key/i.test(retryErr)) {
      throw retryRes.error;
    }
    const m = candidate.match(/^(.*?)(\d+)$/);
    if (m) {
      candidate = `${m[1]}${String(Number(m[2]) + 1).padStart(m[2].length, '0')}`;
    } else {
      candidate = `${candidate}-${attempt + 2}`;
    }
  }
  throw error;
}

const mapRateApproval = (r: any): AcquisitionRateApproval => ({
  id: r.id,
  requestCode: r.request_code,
  leadId: r.lead_id,
  proformaId: r.proforma_id ?? null,
  requestType: r.request_type as RateApprovalRequestType,
  productSummary: r.product_summary || '',
  standardOffer: r.standard_offer || '',
  requestedOffer: r.requested_offer || '',
  expectedOrderValue: Number(r.expected_order_value) || 0,
  justification: r.justification || '',
  requestedBy: r.requested_by || 'Inside Sales',
  routedTo: r.routed_to === 'Management' ? 'Management' : 'Team Lead',
  status: (r.status || 'Pending') as RateApprovalStatus,
  decisionNote: r.decision_note ?? null,
  decidedBy: r.decided_by ?? null,
  decidedAt: r.decided_at ?? null,
  validUntil: r.valid_until ?? null,
  isDemo: Boolean(r.is_demo),
  createdAt: r.created_at,
  updatedAt: r.updated_at,
});

export async function fetchRateApprovalsFromDb(isDemo: boolean): Promise<AcquisitionRateApproval[]> {
  await ensureAuthenticatedSession();
  const { data, error } = await supabase
    .from('acquisition_rate_approvals')
    .select('*')
    .eq('is_demo', isDemo)
    .order('created_at', { ascending: false });
  if (error) {
    if (/does not exist|schema cache|42P01|PGRST/i.test(error.message || '')) return [];
    throw error;
  }
  return (data || []).map(mapRateApproval);
}

export async function createRateApprovalInDb(input: {
  requestCode: string;
  leadId: string;
  proformaId?: string | null;
  requestType: RateApprovalRequestType;
  productSummary: string;
  standardOffer: string;
  requestedOffer: string;
  expectedOrderValue: number;
  justification: string;
  requestedBy: string;
  routedTo: 'Team Lead' | 'Management';
  isDemo: boolean;
}): Promise<AcquisitionRateApproval> {
  await ensureAuthenticatedSession();
  const { data, error } = await supabase
    .from('acquisition_rate_approvals')
    .insert([
      {
        request_code: input.requestCode,
        lead_id: input.leadId,
        proforma_id: input.proformaId || null,
        request_type: input.requestType,
        product_summary: input.productSummary.trim(),
        standard_offer: input.standardOffer.trim(),
        requested_offer: input.requestedOffer.trim(),
        expected_order_value: Number(input.expectedOrderValue) || 0,
        justification: input.justification.trim(),
        requested_by: input.requestedBy,
        routed_to: input.routedTo,
        status: 'Pending',
        is_demo: input.isDemo,
      },
    ])
    .select()
    .single();
  if (error) throw error;
  return mapRateApproval(data);
}

export async function decideRateApprovalInDb(params: {
  id: string;
  status: RateApprovalStatus;
  decisionNote: string;
  decidedBy: string;
  validUntil?: string | null;
}): Promise<AcquisitionRateApproval> {
  await ensureAuthenticatedSession();
  const nowIso = new Date().toISOString();
  const { data, error } = await supabase
    .from('acquisition_rate_approvals')
    .update({
      status: params.status,
      decision_note: params.decisionNote.trim(),
      decided_by: params.decidedBy,
      decided_at: nowIso,
      valid_until: params.validUntil || null,
      updated_at: nowIso,
    })
    .eq('id', params.id)
    .select()
    .single();
  if (error) throw error;
  return mapRateApproval(data);
}

/**
 * PHASE 4A: Fast live salt/brand/initials search RPC for Call Mode Activity & Call Log.
 * Strictly cost-masked: NEVER returns landing_cost, purchase_rate, vendor_name, or manufacturer_name.
 */
export async function searchPitchProductsLiveFromDb(query: string): Promise<PitchCatalogProduct[]> {
  await ensureAuthenticatedSession();
  const q = query.trim();
  const { data, error } = await supabase.rpc('search_pitch_products_live', {
    p_query: q,
  });
  if (error || !Array.isArray(data)) {
    return [];
  }
  return data.map((r: any) => {
    const rawStock =
      r.stock_qty !== null && r.stock_qty !== undefined ? Number(r.stock_qty) : null;
    const stockQty = rawStock !== null && Number.isFinite(rawStock) ? rawStock : null;
    const stockStatus: 'In Stock' | 'Low Stock' | 'Out of Stock' =
      r.stock_status === 'Out of Stock' || r.stock_status === 'Low Stock' || r.stock_status === 'In Stock'
        ? r.stock_status
        : stockQty === null
        ? 'In Stock'
        : stockQty <= 0
        ? 'Out of Stock'
        : stockQty <= 50
        ? 'Low Stock'
        : 'In Stock';
    return {
      id: r.id,
      brandName: r.brand_name,
      composition: r.composition || '',
      segment: r.segment || 'General',
      packing: r.packing || '10x10',
      mrp: Number(r.mrp) || 0,
      ptr: Number(r.ptr) || 0,
      pts: Number(r.pts) || 0,
      gstPercentage: 12,
      schemeLabel: r.scheme_text || 'Net',
      stockQty,
      stockStatus,
      indicationSummary: r.indication_summary || undefined,
      searchKeywords: Array.isArray(r.search_keywords) ? r.search_keywords : [],
      clinicalUses: [],
      lifecycleTag: 'Standard',
      peakSeasonMonths: [],
      status: 'Active',
    };
  });
}

// ============================================================================
// PHASE 11F: SUPER ADMIN ACQUISITION INTELLIGENCE HUB RPCS & AI BRIEF
// ============================================================================

export interface FormattedRpcDiagnostic {
  code: string;
  message: string;
  details: string | null;
  hint: string | null;
  isMissingMigration: boolean;
  displayMessage: string;
}

export function formatPhase11fRpcError(err: unknown): FormattedRpcDiagnostic {
  const raw = (err && typeof err === 'object' ? err : {}) as {
    code?: unknown;
    message?: unknown;
    details?: unknown;
    hint?: unknown;
  };
  const code =
    typeof raw.code === 'string' && raw.code.trim()
      ? raw.code.trim().toUpperCase()
      : 'UNKNOWN';
  const message =
    err instanceof Error
      ? err.message
      : typeof raw.message === 'string' && raw.message.trim()
        ? raw.message.trim()
        : String(err || 'Unknown Supabase RPC error');
  const details =
    typeof raw.details === 'string' && raw.details.trim() ? raw.details.trim() : null;
  const hint =
    typeof raw.hint === 'string' && raw.hint.trim() ? raw.hint.trim() : null;

  const isMissingMigration =
    code === 'PGRST202' || code === '42883' || code === '42P01';

  const displayMessage = isMissingMigration
    ? `[${code}] Phase 11F schema/RPC missing (${message}) — Run migration_phase11f_super_admin_lead_intelligence.sql once in Supabase SQL Editor.`
    : code !== 'UNKNOWN'
      ? `[${code}] ${message}${hint ? ` (${hint})` : ''}`
      : message;

  return {
    code,
    message,
    details,
    hint,
    isMissingMigration,
    displayMessage,
  };
}

export async function fetchSuperAdminLeadIntelligenceFromDb(params: {
  dateFrom?: string | null;
  dateTo?: string | null;
  executive?: string | null;
  source?: string | null;
  state?: string | null;
  streakThreshold?: number | null;
  isDemo?: boolean;
}) {
  await ensureAuthenticatedSession();
  const { data, error } = await supabase.rpc('get_super_admin_lead_intelligence', {
    p_date_from: params.dateFrom || null,
    p_date_to: params.dateTo || null,
    p_executive_id: params.executive || null,
    p_source: params.source || null,
    p_state: params.state || null,
    p_streak_threshold: params.streakThreshold ?? null,
    p_is_demo: Boolean(params.isDemo),
  });
  if (error) throw error;
  return data;
}

export async function fetchSuperAdminLeadExplorerFromDb(params: {
  dateFrom?: string | null;
  dateTo?: string | null;
  executive?: string | null;
  source?: string | null;
  state?: string | null;
  bucket?: string;
  search?: string;
  streakThreshold?: number;
  limit?: number;
  offset?: number;
  isDemo?: boolean;
}) {
  await ensureAuthenticatedSession();
  const { data, error } = await supabase.rpc('get_super_admin_lead_explorer', {
    p_date_from: params.dateFrom || null,
    p_date_to: params.dateTo || null,
    p_executive_id: params.executive || null,
    p_source: params.source || null,
    p_state: params.state || null,
    p_bucket: params.bucket || 'all',
    p_search: params.search || null,
    p_streak_threshold: params.streakThreshold ?? 7,
    p_limit: params.limit ?? 50,
    p_offset: params.offset ?? 0,
    p_is_demo: Boolean(params.isDemo),
  });
  if (error) throw error;
  return data as { total_count: number; rows: any[] };
}

export async function fetchAcquisitionAdSpendForMonthFromDb(monthStartYmd: string): Promise<
  Array<{ source: string; spend_amount: number; notes?: string | null }>
> {
  await ensureAuthenticatedSession();
  const { data, error } = await supabase
    .from('acquisition_ad_spend')
    .select('source, spend_amount, notes')
    .eq('month_start', monthStartYmd)
    .range(0, 999);
  if (error) {
    if (/does not exist|schema cache|42P01|PGRST/i.test(error.message || '')) return [];
    throw error;
  }
  return (data || []).map((r: any) => ({
    source: r.source,
    spend_amount: Number(r.spend_amount) || 0,
    notes: r.notes ?? null,
  }));
}

export async function upsertAcquisitionIntelligenceSettingsInDb(input: {
  unresponsive_streak_threshold: number;
  negotiation_stall_days: number;
  speed_to_lead_warn_mins: number;
  speed_to_lead_crit_mins: number;
  lpi_expiry_warn_hours: number;
}) {
  await ensureAuthenticatedSession();
  const { data, error } = await supabase.rpc('upsert_acquisition_intelligence_settings', {
    p_unresponsive_streak_threshold: input.unresponsive_streak_threshold,
    p_negotiation_stall_days: input.negotiation_stall_days,
    p_speed_to_lead_warn_mins: input.speed_to_lead_warn_mins,
    p_speed_to_lead_crit_mins: input.speed_to_lead_crit_mins,
    p_lpi_expiry_warn_hours: input.lpi_expiry_warn_hours,
  });
  if (error) throw error;
  return data;
}

export async function upsertAcquisitionAdSpendBatchInDb(
  monthStartYmd: string,
  entries: Array<{ source: string; spend_amount: number; notes?: string | null }>,
) {
  await ensureAuthenticatedSession();
  const { data, error } = await supabase.rpc('upsert_acquisition_ad_spend_batch', {
    p_month_start: monthStartYmd,
    p_entries: entries,
  });
  if (error) throw error;
  return data;
}

export async function bulkUpdateLeadsSuperAdminInDb(params: {
  leadIds: string[];
  action: 'reassign' | 'move_to_retry_pool';
  assignedTo?: string | null;
}) {
  await ensureAuthenticatedSession();
  const { data, error } = await supabase.rpc('bulk_update_leads_super_admin', {
    p_lead_ids: params.leadIds,
    p_action: params.action,
    p_assigned_to: params.assignedTo || null,
  });
  if (error) throw error;
  return data as { success: boolean; updated_count: number; action: string };
}

export async function fetchAcquisitionFunnelBriefFromAi(params: {
  dateRangeLabel: string;
  summary: Record<string, unknown>;
  byExecutive: Array<Record<string, unknown>>;
  bySource: Array<Record<string, unknown>>;
  deadAutopsy: Record<string, unknown>;
  vacantHotspots: Array<Record<string, unknown>>;
  criticalCounts: Record<string, unknown>;
}): Promise<{ brief: string; source: 'ai' | 'fallback'; modelUsed?: string }> {
  await ensureAuthenticatedSession();
  const { data, error } = await supabase.functions.invoke('ai-remark-parser', {
    body: {
      action: 'acquisition_funnel_brief',
      dateRangeLabel: params.dateRangeLabel,
      funnelSummary: params.summary,
      byExecutive: params.byExecutive,
      bySource: params.bySource,
      deadAutopsy: params.deadAutopsy,
      vacantHotspots: params.vacantHotspots,
      criticalCounts: params.criticalCounts,
    },
  });
  if (error) throw error;
  return {
    brief: String(data?.brief || ''),
    source: data?.source === 'ai' ? 'ai' : 'fallback',
    modelUsed: data?.modelUsed,
  };
}

// ============================================================================
// PHASE 11G: DYNAMIC CUSTOM LEAD SOURCES MASTER
// ============================================================================

export async function fetchLeadSourcesFromDb(): Promise<string[]> {
  await ensureAuthenticatedSession();
  const { data, error } = await supabase
    .from('lead_sources_master')
    .select('name')
    .eq('is_active', true)
    .order('name', { ascending: true })
    .range(0, 999);
  if (error) {
    if (/does not exist|schema cache|42P01|PGRST/i.test(error.message || '')) return [];
    throw error;
  }
  return (data || [])
    .map((r: any) => String(r?.name || '').trim())
    .filter(Boolean);
}

export async function upsertCustomLeadSourcesInDb(names: string[]): Promise<void> {
  const cleanNames = Array.from(
    new Set(
      names
        .map((n) => String(n || '').trim())
        .filter((n) => n.length >= 2 && n.length <= 80),
    ),
  );
  if (cleanNames.length === 0) return;

  await ensureAuthenticatedSession();
  const rows = cleanNames.map((name) => ({
    name,
    category: 'Custom Channel',
    is_active: true,
  }));
  const { error } = await supabase
    .from('lead_sources_master')
    .upsert(rows, { onConflict: 'name', ignoreDuplicates: true });
  if (error && !/does not exist|schema cache|42P01|PGRST|23505/i.test(error.message || '')) {
    throw error;
  }
}

// ============================================================================
// PHASE 11H: DEAD VAULT REACTIVATION & EXECUTIVE LEAD TRANSFER RPCs
// ============================================================================

export async function reactivateDeadLeadInDb(params: {
  leadId: string;
  targetStage?: LeadStage;
  reason?: string;
  assignTo?: string;
  nextFollowupAt?: string | null;
}): Promise<Lead> {
  await ensureAuthenticatedSession();
  const { data, error } = await supabase.rpc('reactivate_dead_lead', {
    p_lead_id: params.leadId,
    p_target_stage: params.targetStage || 'Qualified',
    p_reason: params.reason || null,
    p_assign_to: params.assignTo || null,
    p_next_followup_at: params.nextFollowupAt || null,
  });
  if (error) throw error;
  return mapLead(data);
}

export interface TransferLeadsRpcResult {
  success: boolean;
  transferredCount: number;
  skippedConvertedCount: number;
  skippedDeadCount: number;
  toExecutive: string;
  toUserId?: string | null;
  transferredBy: string;
  transferredAt: string;
}

export async function transferLeadsBetweenExecutivesInDb(params: {
  leadIds: string[];
  toExecutiveName: string;
  toUserId?: string | null;
  reason: string;
  handoverNote?: string;
  resetHandoverSla?: boolean;
  includeDead?: boolean;
}): Promise<TransferLeadsRpcResult> {
  await ensureAuthenticatedSession();
  const { data, error } = await supabase.rpc('transfer_leads_between_executives', {
    p_lead_ids: params.leadIds,
    p_to_executive_name: params.toExecutiveName,
    p_to_user_id: params.toUserId || null,
    p_reason: params.reason || 'Territory / Load Rebalance',
    p_handover_note: params.handoverNote || null,
    p_reset_handover_sla: params.resetHandoverSla ?? true,
    p_include_dead: Boolean(params.includeDead),
  });
  if (error) throw error;
  const raw = (data || {}) as Record<string, any>;
  return {
    success: Boolean(raw.success),
    transferredCount: Number(raw.transferred_count) || 0,
    skippedConvertedCount: Number(raw.skipped_converted_count) || 0,
    skippedDeadCount: Number(raw.skipped_dead_count) || 0,
    toExecutive: String(raw.to_executive || params.toExecutiveName),
    toUserId: raw.to_user_id ?? params.toUserId ?? null,
    transferredBy: String(raw.transferred_by || ''),
    transferredAt: String(raw.transferred_at || new Date().toISOString()),
  };
}

