import {
  indianStates,
  indianStatesAndDistricts,
  resolveMasterStateName,
  UNION_TERRITORIES,
} from '../data/indianStatesAndDistricts';
import {
  BattlecardCategory,
  CollateralType,
  CompanyPitchAsset,
  Customer,
  DistrictAvailabilityInfo,
  Lead,
  LeadBusinessProfile,
  LeadDuplicateMatch,
  LeadLicenseReadiness,
  LeadSource,
  LeadStage,
  PitchCatalogProduct,
  TerritoryWhitespaceInfo,
  WhitespaceOpportunityTier,
} from '../types';
import { getCustomerAllocations, normalizeDistrictKey, resolveMasterDistrictName } from './territoryIntelligence';
import { cleanIndianLeadPhone, normalizePhoneForComparison } from '../utils/phoneSanitizer';

export const LEAD_EXECUTIVES: string[] = [];

export const LEAD_SOURCES: LeadSource[] = [
  'Meta Ads',
  'IndiaMART',
  'PharmaHopers',
  'TradeIndia',
  'Website',
  'Referral',
  'Walk-In / Direct',
  'Bulk CSV',
];

export const LEAD_STAGES: LeadStage[] = [
  'New',
  'Qualified',
  'Price List / Sample Kit Sent',
  'Pitching & Negotiation',
  'Monopoly Reserved',
  'Converted',
  'Lost',
];

export const LEAD_BUSINESS_PROFILES: LeadBusinessProfile[] = [
  'Prospect · Wholesale Medical',
  'Prospect · Retail Chemist',
  'Prospect · Field MR Startup',
  'Prospect · Institutional Buyer',
];

/**
 * Clean display label for pipeline stages.
 * Maps legacy 'Monopoly Reserved' rows to 'Closing / Docs Pending' without data loss.
 */
export function formatLeadStageLabel(stage?: LeadStage | string | null): string {
  if (!stage) return 'New';
  if (stage === 'Monopoly Reserved') return 'Closing / Docs Pending';
  return stage;
}

/**
 * Clean pre-onboarding business profile label.
 * Never labels an unconverted prospect as an "Existing Pharma Distributor".
 */
export function formatBusinessProfileLabel(profile?: string | null): string {
  if (!profile) return 'Prospect · Wholesale Medical';
  switch (profile) {
    case 'Existing Pharma Distributor':
      return 'Prospect · Wholesale Medical';
    case 'Retail Chemist Upgrading':
      return 'Prospect · Retail Chemist';
    case 'Experienced MR Starting PCD':
      return 'Prospect · Field MR Startup';
    case 'Hospital Supplier':
      return 'Prospect · Institutional Buyer';
    case 'Other':
      return 'Prospect · Wholesale Medical';
    default:
      return profile;
  }
}

/**
 * Computes formatted creation date & live age in days for aging triage badges.
 * - 0–7 days: neutral
 * - 8–21 days: amber
 * - 22+ days: rose
 */
export function getLeadAgeInfo(createdAt?: string | null): {
  formattedDate: string;
  daysOld: number;
  tone: 'neutral' | 'amber' | 'rose';
} {
  if (!createdAt) {
    return { formattedDate: '—', daysOld: 0, tone: 'neutral' };
  }
  const dt = new Date(createdAt);
  if (Number.isNaN(dt.getTime())) {
    return { formattedDate: '—', daysOld: 0, tone: 'neutral' };
  }
  const formattedDate = dt.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  const daysOld = Math.max(0, Math.floor((Date.now() - dt.getTime()) / 86_400_000));
  const tone: 'neutral' | 'amber' | 'rose' =
    daysOld >= 22 ? 'rose' : daysOld >= 8 ? 'amber' : 'neutral';
  return { formattedDate, daysOld, tone };
}

export const LEAD_LICENSE_READINESS: LeadLicenseReadiness[] = [
  'Verified 20B/21B + GST',
  'Applied / Under Process',
  'Third-Party Billing Tie-Up',
];

export const LEAD_SEGMENTS = [
  'Ortho',
  'Gastro',
  'Cardiac-Diabetic',
  'Derma',
  'Pediatric',
  'Antibiotics',
  'General',
] as const;

export const LEAD_LOST_REASONS = [
  'Wrong Number / Invalid Lead',
  'Not Interested / Refused',
  'District Locked',
  'Price / Margin Mismatch',
  'No Drug License',
  'Already Existing Partner',
  'Competitor Chosen',
  'Unresponsive (3+ Attempts)',
  'Other',
] as const;

export function normalizeIndianPhone(raw?: string | null): string {
  return normalizePhoneForComparison(raw);
}

export function isValidIndianPhone(raw?: string | null): boolean {
  return cleanIndianLeadPhone(raw).isValid;
}

export function normalizeGstinCode(raw?: string | null): string {
  return String(raw || '').trim().toUpperCase();
}

export function matchMasterStateAndDistrict(
  rawState?: string | null,
  rawDistrict?: string | null,
): { state: string; district: string; stateMatched: boolean; districtMatched: boolean } {
  const cleanState = String(rawState || '').trim();
  const cleanDist = String(rawDistrict || '').trim();
  if (!cleanState) {
    return { state: '', district: cleanDist, stateMatched: false, districtMatched: false };
  }

  const resolvedState = resolveMasterStateName(cleanState);
  const stateMatched = Boolean(
    resolvedState && indianStates.some((s) => s.toLowerCase() === resolvedState.toLowerCase()),
  );
  const canonicalState = stateMatched && resolvedState ? resolvedState : cleanState;

  const masterList = indianStatesAndDistricts[canonicalState] || [];
  if (masterList.length === 0 || !cleanDist) {
    return {
      state: canonicalState,
      district: cleanDist,
      stateMatched,
      districtMatched: false,
    };
  }

  const resolvedDist = resolveMasterDistrictName(canonicalState, cleanDist);
  const districtMatched = masterList.some((d) => d.toLowerCase() === resolvedDist.toLowerCase());
  return {
    state: canonicalState,
    district: resolvedDist,
    stateMatched,
    districtMatched,
  };
}

export function getHoursUntil(iso?: string | null): number | null {
  if (!iso) return null;
  const ms = new Date(iso).getTime();
  if (Number.isNaN(ms)) return null;
  return Math.max(0, Math.round(((ms - Date.now()) / 3_600_000) * 10) / 10);
}

export function getMonopolyHoldStatus(lead: Lead): {
  isActiveHold: boolean;
  isExpired: boolean;
  isExpiringSoon: boolean;
  hoursRemaining: number | null;
  label: string;
} {
  if (lead.stage !== 'Monopoly Reserved' || !lead.monopolyReservedUntil) {
    return {
      isActiveHold: false,
      isExpired: false,
      isExpiringSoon: false,
      hoursRemaining: null,
      label: '',
    };
  }
  const diffMs = new Date(lead.monopolyReservedUntil).getTime() - Date.now();
  if (Number.isNaN(diffMs) || diffMs <= 0) {
    return {
      isActiveHold: false,
      isExpired: true,
      isExpiringSoon: false,
      hoursRemaining: 0,
      label: 'Hold Expired',
    };
  }
  const hours = Math.max(1, Math.ceil(diffMs / 3_600_000));
  return {
    isActiveHold: true,
    isExpired: false,
    isExpiringSoon: hours <= 12,
    hoursRemaining: hours,
    label: `Expires in ${hours}h`,
  };
}

export function getSpeedToLeadMinutes(lead: Lead): number | null {
  if (!lead.firstContactedAt) return null;
  const created = new Date(lead.createdAt).getTime();
  const contacted = new Date(lead.firstContactedAt).getTime();
  if (Number.isNaN(created) || Number.isNaN(contacted)) return null;
  return Math.max(1, Math.round((contacted - created) / 60_000));
}

export function getSlaStatus(lead: Lead): {
  isDueToday: boolean;
  isSlaBreached: boolean;
  isUrgent: boolean;
  label: string;
  tone: 'emerald' | 'amber' | 'rose' | 'slate';
} {
  if (lead.stage === 'Converted' || lead.stage === 'Lost') {
    return {
      isDueToday: false,
      isSlaBreached: false,
      isUrgent: false,
      label: lead.stage,
      tone: 'slate',
    };
  }

  const now = Date.now();
  const endOfToday = new Date();
  endOfToday.setHours(23, 59, 59, 999);

  if (!lead.firstContactedAt && lead.stage === 'New') {
    const createdMs = new Date(lead.createdAt).getTime();
    const minsElapsed = Math.max(0, Math.round((now - createdMs) / 60_000));
    const breached = minsElapsed > 15 || lead.slaBreached;
    if (breached) {
      return {
        isDueToday: true,
        isSlaBreached: true,
        isUrgent: true,
        label: `SLA Breached (${minsElapsed}m)`,
        tone: 'rose',
      };
    }
    return {
      isDueToday: true,
      isSlaBreached: false,
      isUrgent: true,
      label: `${Math.max(1, 15 - minsElapsed)}m left (15m SLA)`,
      tone: 'amber',
    };
  }

  if (lead.nextFollowupAt) {
    const nextMs = new Date(lead.nextFollowupAt).getTime();
    if (!Number.isNaN(nextMs)) {
      if (nextMs <= now) {
        const overdueHrs = Math.max(1, Math.round((now - nextMs) / 3_600_000));
        return {
          isDueToday: true,
          isSlaBreached: true,
          isUrgent: true,
          label: `Follow-up overdue (${overdueHrs}h)`,
          tone: 'rose',
        };
      }
      if (nextMs <= endOfToday.getTime()) {
        const hrsLeft = Math.max(1, Math.round((nextMs - now) / 3_600_000));
        return {
          isDueToday: true,
          isSlaBreached: false,
          isUrgent: false,
          label: `Due today (${hrsLeft}h)`,
          tone: 'amber',
        };
      }
    }
  }

  const speedMins = getSpeedToLeadMinutes(lead);
  return {
    isDueToday: false,
    isSlaBreached: false,
    isUrgent: false,
    label: speedMins !== null ? `1st Call: ${speedMins}m` : 'On Track',
    tone: speedMins !== null && speedMins <= 15 ? 'emerald' : 'slate',
  };
}

export function buildDistrictKey(state: string, district: string): string {
  const canonicalState = resolveMasterStateName(state) || state;
  const canonicalDist = resolveMasterDistrictName(canonicalState, district);
  return `${canonicalState.trim().toLowerCase()}::${normalizeDistrictKey(canonicalDist)}`;
}

export function buildDistrictAvailabilityMap(params: {
  customers: Customer[];
  leads: Lead[];
  isDemoMode: boolean;
  dbRows?: DistrictAvailabilityInfo[];
}): Map<string, DistrictAvailabilityInfo> {
  const { customers, leads, isDemoMode, dbRows = [] } = params;
  const map = new Map<string, DistrictAvailabilityInfo>();

  // Seed all 36 States/UTs & 785 Districts as Vacant
  for (const state of indianStates) {
    const isUt = UNION_TERRITORIES.has(state);
    for (const district of indianStatesAndDistricts[state] || []) {
      const key = buildDistrictKey(state, district);
      map.set(key, {
        state,
        district,
        isUt,
        availabilityStatus: 'Vacant - Monopoly Available',
        lockedByName: null,
        entityType: null,
        assignedTo: null,
        reservedUntil: null,
        hoursRemaining: null,
        nonMonopolyCount: 0,
      });
    }
  }

  // Merge DB view rows if available in Live mode
  if (!isDemoMode && dbRows.length > 0) {
    for (const row of dbRows) {
      const key = buildDistrictKey(row.state, row.district);
      const hrs = getHoursUntil(row.reservedUntil);
      map.set(key, {
        ...row,
        hoursRemaining: hrs,
      });
    }
  }

  // Overlay live Customers in React state (always authoritative for Demo mode & immediate Live updates)
  const nonMonopolyPartnersByKey = new Map<string, Set<string>>();
  for (const cust of customers) {
    if (cust.tier === 'Dead') continue;
    for (const alloc of getCustomerAllocations(cust)) {
      const key = buildDistrictKey(alloc.state, alloc.district);
      const base = map.get(key) || {
        state: alloc.state,
        district: alloc.district,
        isUt: UNION_TERRITORIES.has(alloc.state),
        availabilityStatus: 'Vacant - Monopoly Available' as const,
        nonMonopolyCount: 0,
      };
      if (alloc.monopolyStatus === 'Monopoly') {
        map.set(key, {
          ...base,
          availabilityStatus: 'Locked',
          lockedByName: cust.firmName || cust.name,
          entityType: 'Client',
          assignedTo: null,
          reservedUntil: null,
          hoursRemaining: null,
        });
      } else {
        const set = nonMonopolyPartnersByKey.get(key) || new Set<string>();
        set.add(cust.id);
        nonMonopolyPartnersByKey.set(key, set);
        if (base.availabilityStatus !== 'Locked') {
          map.set(key, {
            ...base,
            availabilityStatus: 'Non-Monopoly Open',
            nonMonopolyCount: set.size,
          });
        }
      }
    }
  }

  // Overlay active Monopoly Reserved soft-locks from Leads (matching current sandbox scope)
  for (const lead of leads) {
    if (lead.isDemo !== isDemoMode) continue;
    if (lead.stage !== 'Monopoly Reserved' || !lead.monopolyReservedUntil) continue;
    if (!lead.state || !lead.district) continue;
    const hrs = getHoursUntil(lead.monopolyReservedUntil);
    if (hrs === null || hrs <= 0) continue;

    const key = buildDistrictKey(lead.state, lead.district);
    const current = map.get(key);
    if (current?.availabilityStatus === 'Locked') continue; // Active Client Monopoly always wins

    map.set(key, {
      state: current?.state || lead.state,
      district: current?.district || lead.district,
      isUt: current?.isUt ?? UNION_TERRITORIES.has(lead.state),
      availabilityStatus: 'Monopoly Reserved',
      lockedByName: lead.firmName,
      entityType: 'Lead',
      assignedTo: lead.assignedTo,
      reservedUntil: lead.monopolyReservedUntil,
      hoursRemaining: hrs,
      nonMonopolyCount: current?.nonMonopolyCount || 0,
    });
  }

  return map;
}

export function lookupDistrictAvailability(
  availabilityMap: Map<string, DistrictAvailabilityInfo>,
  state?: string | null,
  district?: string | null,
): DistrictAvailabilityInfo | null {
  if (!state || !district) return null;
  const key = buildDistrictKey(state, district);
  return (
    availabilityMap.get(key) || {
      state,
      district,
      availabilityStatus: 'Vacant - Monopoly Available',
      nonMonopolyCount: 0,
    }
  );
}

export function checkDuplicateLocally(params: {
  phone?: string | null;
  gstin?: string | null;
  customers: Customer[];
  leads: Lead[];
  isDemoMode: boolean;
  excludeLeadId?: string;
}): LeadDuplicateMatch {
  const normPhone = normalizeIndianPhone(params.phone);
  const normGstin = normalizeGstinCode(params.gstin);

  if (normPhone.length < 10 && !normGstin) {
    return { matchType: 'NONE' };
  }

  // Check Clients FIRST
  for (const c of params.customers) {
    const cPhone = normalizeIndianPhone(c.contact);
    const cAlt = normalizeIndianPhone(c.alternateContact);
    const cGstin = normalizeGstinCode(
      c.gstin || (c.tags || []).find((t) => t.toLowerCase().startsWith('gstin:'))?.slice(6),
    );
    const phoneMatch = normPhone.length === 10 && (cPhone === normPhone || cAlt === normPhone);
    const gstinMatch = Boolean(normGstin && cGstin && cGstin === normGstin);
    if (phoneMatch || gstinMatch) {
      return {
        matchType: 'CLIENT',
        id: c.id,
        name: c.firmName || c.name,
        status: c.tier,
        district: c.district,
        state: c.state,
      };
    }
  }

  // Check existing Leads in current sandbox scope
  for (const l of params.leads) {
    if (l.isDemo !== params.isDemoMode) continue;
    if (params.excludeLeadId && l.id === params.excludeLeadId) continue;
    const lPhone = normalizeIndianPhone(l.phoneNormalized);
    const lAlt = normalizeIndianPhone(l.alternatePhone);
    const lWa = normalizeIndianPhone(l.whatsappNumber);
    const lGstin = normalizeGstinCode(l.gstin);
    const phoneMatch =
      normPhone.length === 10 &&
      (lPhone === normPhone || lAlt === normPhone || lWa === normPhone);
    const gstinMatch = Boolean(normGstin && lGstin && lGstin === normGstin);
    if (phoneMatch || gstinMatch) {
      return {
        matchType: 'LEAD',
        id: l.id,
        leadCode: l.leadCode,
        firmName: l.firmName,
        stage: l.stage,
        assignedTo: l.assignedTo,
        district: l.district || undefined,
        state: l.state || undefined,
      };
    }
  }

  return { matchType: 'NONE' };
}

export interface LeadWhatsAppTemplate {
  id: string;
  name: string;
  outcome: string;
  activityType: 'WhatsApp Pitch' | 'Price List Shared';
  body: string;
}

export const LEAD_WHATSAPP_TEMPLATES: LeadWhatsAppTemplate[] = [
  {
    id: 'lead-intro-pcd',
    name: 'Introductory PCD Offer',
    outcome: 'Intro Pitch Sent',
    activityType: 'WhatsApp Pitch',
    body: 'Namaste {{contact_person}}, this is {{exec_name}} from Madrosc Pharma. Thank you for your PCD Franchise inquiry for {{firm_name}} in {{district}}, {{state}}. We offer WHO-GMP certified formulations with monopoly rights, visual aids, and 10+1 promotional schemes. Shall we schedule a quick 5-min call today?',
  },
  {
    id: 'lead-monopoly-alert',
    name: 'Monopoly District Availability Alert',
    outcome: 'Monopoly Alert Sent',
    activityType: 'WhatsApp Pitch',
    body: 'Namaste {{contact_person}}, great news for {{firm_name}}! Exclusive Monopoly rights for {{district}}, {{state}} are currently open/reserved for review. Confirm your GSTIN & Drug License (20B/21B) details today to lock {{district}} exclusively for your firm. — {{exec_name}}, Madrosc Pharma',
  },
  {
    id: 'lead-price-list',
    name: 'Price List & Rate Sheet',
    outcome: 'Price List Shared',
    activityType: 'Price List Shared',
    body: 'Hi {{contact_person}}, sharing Madrosc Pharma’s latest PCD Rate Card (Rate & MRP) with active 10+1 / 10+2 scheme slabs for {{firm_name}} ({{district}}). Let us know your priority therapeutic segments ({{segments}}) so we can dispatch your starter visual aid & sample kit!',
  },
  {
    id: 'lead-followup-reminder',
    name: 'Follow-Up Reminder',
    outcome: 'Follow-Up Sent',
    activityType: 'WhatsApp Pitch',
    body: 'Namaste {{contact_person}}, following up on our discussion for Madrosc Pharma PCD partnership in {{district}}, {{state}}. Please let me know a convenient time today to finalize your first order & territory allocation for {{firm_name}}. — {{exec_name}}',
  },
];

export function renderLeadWhatsAppTemplate(rawBody: string, lead: Lead, execOverride?: string): string {
  const execName = execOverride || lead.assignedTo || 'Madrosc Acquisition Team';
  const segments = lead.interestedSegments.length > 0 ? lead.interestedSegments.join(', ') : 'General & Gastro';
  return rawBody
    .replace(/\{\{\s*firm_name\s*\}\}/gi, lead.firmName)
    .replace(/\{\{\s*partner_name\s*\}\}/gi, lead.firmName)
    .replace(/\{\{\s*contact_person\s*\}\}/gi, lead.contactPerson)
    .replace(/\{\{\s*district\s*\}\}/gi, lead.district || 'your district')
    .replace(/\{\{\s*state\s*\}\}/gi, lead.state || 'your state')
    .replace(
      /\{\{\s*territory\s*\}\}/gi,
      lead.district && lead.state ? `${lead.district}, ${lead.state}` : lead.rawLocationHint || 'your territory',
    )
    .replace(/\{\{\s*exec_name\s*\}\}/gi, execName)
    .replace(/\{\{\s*owner_name\s*\}\}/gi, execName)
    .replace(/\{\{\s*segments\s*\}\}/gi, segments);
}

const SEGMENT_SYNONYMS: Record<string, string[]> = {
  ortho: ['ortho', 'orthopedics', 'orthopaedic', 'pain', 'diclofenac', 'aceclofenac'],
  gastro: ['gastro', 'gastroenterology', 'ppi', 'pantoprazole', 'rabeprazole', 'domperidone'],
  cardio: ['cardio', 'cardiology', 'cardiac', 'telmisartan', 'amlodipine'],
  diabetic: ['diab', 'diabetology', 'diabetic', 'glimepiride', 'metformin'],
  derma: ['derma', 'dermatology', 'cream', 'gel', 'itraconazole', 'fungal'],
  pediatric: ['pedia', 'pediatric', 'paediatric', 'suspension', 'syrup'],
  antibiotics: ['antibio', 'cefixime', 'azithromycin', 'ofloxacin', 'anti-infective'],
  general: ['general', 'nutra', 'nutraceutical', 'multivitamin', 'lycopene'],
};

const STOP_MOLECULE_TOKENS = new Set([
  'mg',
  'ml',
  'gm',
  'sr',
  'ip',
  'tablets',
  'tablet',
  'tab',
  'capsules',
  'capsule',
  'cap',
  'syrup',
  'oral',
  'suspension',
  'gel',
  'cream',
  'softgels',
  'softgel',
  'dispersible',
  'with',
  'and',
]);

function extractMoleculeTokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .split(/\s+/)
    .filter((tok) => tok.length >= 4 && !STOP_MOLECULE_TOKENS.has(tok) && !/^\d+$/.test(tok));
}

export interface MatchedCatalogItem {
  product: PitchCatalogProduct;
  matchScore: number;
  matchReason: 'Matches Demanded Salt' | 'Matches Segment' | null;
  matchedMolecule?: string;
}

export function matchProductsToProspectDemand(
  lead: Lead | null,
  catalog: PitchCatalogProduct[],
): MatchedCatalogItem[] {
  if (!lead) {
    return catalog.map((product) => ({ product, matchScore: 0, matchReason: null }));
  }

  const demandedList = lead.demandedMolecules || [];
  const segList = (lead.interestedSegments || []).map((s) => s.toLowerCase());

  return catalog
    .map((product) => {
      const haystack = `${product.brandName} ${product.composition} ${product.segment}`.toLowerCase();
      let matchScore = 0;
      let matchReason: MatchedCatalogItem['matchReason'] = null;
      let matchedMolecule: string | undefined;

      for (const mol of demandedList) {
        const tokens = extractMoleculeTokens(mol);
        const hits = tokens.filter((t) => haystack.includes(t));
        if (hits.length > 0) {
          matchScore += 50 + hits.length * 15;
          matchReason = 'Matches Demanded Salt';
          matchedMolecule = mol;
          break;
        }
      }

      if (!matchReason && segList.length > 0) {
        for (const seg of segList) {
          const directHit = haystack.includes(seg);
          const synKeys = Object.keys(SEGMENT_SYNONYMS).filter((k) => seg.includes(k));
          const synHit = synKeys.some((k) => SEGMENT_SYNONYMS[k].some((term) => haystack.includes(term)));
          if (directHit || synHit) {
            matchScore += 25;
            matchReason = 'Matches Segment';
            break;
          }
        }
      }

      return { product, matchScore, matchReason, matchedMolecule };
    })
    .sort((a, b) => b.matchScore - a.matchScore || a.product.brandName.localeCompare(b.product.brandName));
}

export const DIALER_DISPOSITIONS = [
  'Connected — High Interest',
  'Connected — Price List Sent',
  'Connected — Sample Requested',
  'Connected — DL Under Process',
  'Callback Requested',
  'Busy / No Answer (Auto-Retry +2h)',
  'Not Qualified / Lost',
] as const;

export function isConnectedDisposition(disposition: string): boolean {
  const matched = UNIFIED_CALL_OUTCOMES.find(
    (o) => o.outcome.toLowerCase() === String(disposition || '').trim().toLowerCase(),
  );
  if (matched) return matched.isConnected;
  return /^(connected|interested|price\s*list|sample|dl\s)/i.test(disposition || '');
}

export function computeNextReadinessScore(lead: Lead, disposition: string): number {
  let score = Number.isFinite(lead.readinessScore) ? lead.readinessScore : 50;
  const d = String(disposition || '').trim();

  if (d === 'Interested — Pitching' || d === 'Connected — High Interest') {
    score = Math.max(score + 12, 82);
  } else if (d === 'DL Verified / Ready to Close') {
    score = Math.max(score + 16, 88);
  } else if (
    d === 'Price List / Proforma Requested' ||
    d === 'Connected — Price List / Proforma' ||
    d === 'Connected — Price List Sent'
  ) {
    score = Math.max(score + 8, 74);
  } else if (d === 'Sample Kit Requested' || d === 'Connected — Sample Requested') {
    score = Math.max(score + 10, 78);
  } else if (d === 'Connected — DL Under Process') {
    score = Math.max(score + 5, 72);
  } else if (d === 'Connected — Callback Requested' || d === 'Callback Requested') {
    score = Math.min(95, Math.max(score + 3, 62));
  } else if (
    d === 'No Answer / Ringing / Switched Off' ||
    d === 'Callback / Busy / No Answer' ||
    d.startsWith('Busy')
  ) {
    score = Math.max(20, score - 5);
  } else if (d === 'Wrong Number / Not Interested / Lost' || d === 'Not Qualified / Lost') {
    score = 10;
  }

  if (
    lead.licenseReadiness === 'Verified 20B/21B + GST' &&
    d !== 'Wrong Number / Not Interested / Lost' &&
    d !== 'Not Qualified / Lost'
  ) {
    score = Math.min(100, Math.max(score, 75));
  }
  return Math.max(0, Math.min(100, Math.round(score)));
}

export function buildWhatsAppPitchMessage(params: {
  lead: Lead;
  execName: string;
  selectedSkus: PitchCatalogProduct[];
  selectedAssets: CompanyPitchAsset[];
  customNote?: string;
}): string {
  const { lead, execName, selectedSkus, selectedAssets, customNote } = params;
  const usps = selectedAssets.filter((a) => a.assetType === 'USP');
  const offers = selectedAssets.filter((a) => a.assetType === 'FRANCHISE_OFFER');

  const lines: string[] = [
    `Namaste *${lead.contactPerson}* ji (${lead.firmName}, ${lead.district}),`,
    `This is *${execName}* from *Madrosc Pharma*. Sharing our curated PCD Franchise Proposal for *${lead.district}, ${lead.state}*:`,
  ];

  if (selectedSkus.length > 0) {
    lines.push('', '*📋 Curated Product Rate & Scheme Sheet (WHO-GMP):*');
    selectedSkus.forEach((p, idx) => {
      const rate = Number(p.ptr) > 0 ? Number(p.ptr) : Number(p.pts) > 0 ? Number(p.pts) : Number(p.mrp) || 0;
      lines.push(
        `${idx + 1}. *${p.brandName}* (${p.composition}) | Pack: ${p.packing} | Rate: ₹${rate} | MRP: ₹${p.mrp} | Scheme: *${p.schemeLabel}*`,
      );
    });
  }

  if (usps.length > 0) {
    lines.push('', '*🛡️ Why Partner With Madrosc Pharma:*');
    usps.forEach((u) => {
      lines.push(u.whatsappSnippet || `• *${u.title}* — ${u.description}`);
    });
  }

  if (offers.length > 0) {
    lines.push('', '*🎁 Active Franchise Onboarding Offers:*');
    offers.forEach((o) => {
      lines.push(o.whatsappSnippet || `• *${o.title}*`);
    });
  }

  if (customNote && customNote.trim()) {
    lines.push('', customNote.trim());
  }

  lines.push(
    '',
    `Reply *"LOCK ${(lead.district || 'TERRITORY').toUpperCase()}"* or share your Form 20B/21B & GSTIN to reserve *${lead.district || 'your district'}* Monopoly rights & dispatch your Visual Aid + Sample Kit today.`,
  );

  return lines.join('\n');
}

export const STAGE_PROBABILITY_WEIGHTS: Record<LeadStage, number> = {
  New: 0.1,
  Qualified: 0.25,
  'Price List / Sample Kit Sent': 0.45,
  'Pitching & Negotiation': 0.65,
  'Monopoly Reserved': 0.85,
  Converted: 1,
  Lost: 0,
};

export const BATTLECARD_CATEGORIES: BattlecardCategory[] = [
  'Price / Rate Comparison',
  'Credit Terms Demand',
  'Competitor Brand Switch',
  'Drug License / GST Delay',
  'Monopoly Territory Query',
];

export const COLLATERAL_TYPES: CollateralType[] = [
  'Segment Visual Aid',
  'Product Price List',
  'WHO-GMP / ISO Certificate',
  'Sample Box Showcase',
  'Company Profile Deck',
];

export type MarginSegmentMix = 'ortho_gastro_general' | 'cardio_derma_specialty';
export type MarginSchemeOption = '10+1' | '10+2' | '20+3';

export interface DistributorMarginSimulation {
  orderValue: number;
  segmentMixLabel: string;
  schemeLabel: string;
  schemeBonusPct: number;
  bonusGoodsValue: number;
  ptrSaleValue: number;
  mrpRetailValue: number;
  stockistTradeMargin: number;
  stockistMarginPct: number;
  retailerMarginAmount: number;
  retailerMarginPct: number;
  totalDistributorProfit: number;
  effectiveRoiPct: number;
}

export function simulateDistributorMargin(params: {
  orderValue: number;
  segmentMix: MarginSegmentMix;
  scheme: MarginSchemeOption;
}): DistributorMarginSimulation {
  const orderValue = Math.max(10000, Number(params.orderValue) || 100000);

  // Standard Indian PCD Pharma spread:
  // Ortho/Gastro/General: PTS is ~80% of PTR (20% stockist margin), PTR is ~71.4% of MRP (28.6% retailer margin)
  // Cardiac-Diabetic/Derma Specialty: higher gross spread (22% stockist margin, 30% retailer margin)
  const stockistMarginPct = params.segmentMix === 'cardio_derma_specialty' ? 22 : 20;
  const retailerMarginPct = params.segmentMix === 'cardio_derma_specialty' ? 30 : 28.6;

  const schemeBonusPct =
    params.scheme === '10+2' ? 20.0 : params.scheme === '20+3' ? 15.0 : 10.0;
  // Paid-basis free goods multiplier: 10+2 => 2 free per 10 paid (20%), 20+3 => 3/20 (15%), 10+1 => 1/10 (10%)
  const freeMultiplier =
    params.scheme === '10+2' ? 2 / 10 : params.scheme === '20+3' ? 3 / 20 : 1 / 10;

  // Distributor pays orderValue at Rate; resale value on paid stock + free scheme goods
  const ptrOnPaid = Math.round(orderValue / (1 - stockistMarginPct / 100));
  const bonusGoodsPtrValue = Math.round(ptrOnPaid * freeMultiplier);
  const totalPtrSaleValue = ptrOnPaid + bonusGoodsPtrValue;
  const mrpRetailValue = Math.round(totalPtrSaleValue / (1 - retailerMarginPct / 100));

  const stockistTradeMargin = ptrOnPaid - orderValue;
  const totalDistributorProfit = totalPtrSaleValue - orderValue;
  const retailerMarginAmount = mrpRetailValue - totalPtrSaleValue;
  const effectiveRoiPct = Math.round((totalDistributorProfit / orderValue) * 1000) / 10;

  return {
    orderValue,
    segmentMixLabel:
      params.segmentMix === 'cardio_derma_specialty'
        ? 'Cardiac-Diabetic & Derma Specialty'
        : 'Ortho, Gastro & General Core',
    schemeLabel:
      params.scheme === '10+2'
        ? '10+2 (16.7% Bonus)'
        : params.scheme === '20+3'
        ? '20+3 (13.0% Bonus)'
        : '10+1 (9.1% Bonus)',
    schemeBonusPct,
    bonusGoodsValue: bonusGoodsPtrValue,
    ptrSaleValue: totalPtrSaleValue,
    mrpRetailValue,
    stockistTradeMargin,
    stockistMarginPct,
    retailerMarginAmount,
    retailerMarginPct,
    totalDistributorProfit,
    effectiveRoiPct,
  };
}

export function buildTerritoryWhitespaceList(params: {
  availabilityMap: Map<string, DistrictAvailabilityInfo>;
  leads: Lead[];
  customers: Customer[];
  isDemoMode: boolean;
  dbRows?: TerritoryWhitespaceInfo[];
}): TerritoryWhitespaceInfo[] {
  const { availabilityMap, leads, customers, isDemoMode, dbRows = [] } = params;

  if (!isDemoMode && dbRows.length > 0) {
    return dbRows;
  }

  const thirtyDaysAgoMs = Date.now() - 30 * 86_400_000;
  const leadDemandMap = new Map<string, { count: number; value: number }>();
  for (const l of leads) {
    if (l.isDemo !== isDemoMode) continue;
    if (!l.state || !l.district) continue;
    const createdMs = new Date(l.createdAt).getTime();
    if (!Number.isNaN(createdMs) && createdMs < thirtyDaysAgoMs) continue;
    const key = buildDistrictKey(l.state, l.district);
    const cur = leadDemandMap.get(key) || { count: 0, value: 0 };
    leadDemandMap.set(key, {
      count: cur.count + 1,
      value: cur.value + (l.expectedFirstOrderValue || 0),
    });
  }

  const stateCommercialMap = new Map<string, { partners: number; salesMtd: number }>();
  for (const c of customers) {
    if (c.tier === 'Dead' || !c.state) continue;
    const stKey = c.state.trim().toLowerCase();
    const cur = stateCommercialMap.get(stKey) || { partners: 0, salesMtd: 0 };
    stateCommercialMap.set(stKey, {
      partners: cur.partners + 1,
      salesMtd: cur.salesMtd + (c.salesThisMonth || 0),
    });
  }

  const rows: TerritoryWhitespaceInfo[] = [];
  for (const cell of availabilityMap.values()) {
    const key = buildDistrictKey(cell.state, cell.district);
    const demand = leadDemandMap.get(key) || { count: 0, value: 0 };
    const stStats = stateCommercialMap.get(cell.state.trim().toLowerCase()) || {
      partners: 0,
      salesMtd: 0,
    };

    const baseScore =
      cell.availabilityStatus === 'Vacant - Monopoly Available'
        ? 55
        : cell.availabilityStatus === 'Non-Monopoly Open'
        ? 38
        : cell.availabilityStatus === 'Monopoly Reserved'
        ? 32
        : 12;

    const whitespaceScore =
      cell.availabilityStatus === 'Locked'
        ? 12
        : Math.min(
            100,
            Math.max(15, baseScore + Math.min(30, demand.count * 12) + Math.min(15, stStats.partners * 3)),
          );

    let opportunityTier: WhitespaceOpportunityTier = 'Monitor';
    if (cell.availabilityStatus === 'Locked') opportunityTier = 'Saturated / Locked';
    else if (cell.availabilityStatus === 'Vacant - Monopoly Available' && whitespaceScore >= 65)
      opportunityTier = 'High-Priority Expansion';
    else if (demand.count > 0 || cell.availabilityStatus === 'Monopoly Reserved')
      opportunityTier = 'Active Demand';

    rows.push({
      ...cell,
      inquiryCount30d: demand.count,
      pipelineValue30d: demand.value,
      statePartnerCount: stStats.partners,
      stateSalesMtd: stStats.salesMtd,
      whitespaceScore,
      opportunityTier,
    });
  }

  return rows.sort(
    (a, b) =>
      b.whitespaceScore - a.whitespaceScore ||
      b.inquiryCount30d - a.inquiryCount30d ||
      a.state.localeCompare(b.state) ||
      a.district.localeCompare(b.district),
  );
}

export function formatDurationMmSs(totalSeconds: number): string {
  const safe = Math.max(0, Math.round(totalSeconds || 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatTalkTimeMinutes(totalSeconds: number): string {
  const safe = Math.max(0, Math.round(totalSeconds || 0));
  if (safe === 0) return '0m 00s';
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}m ${String(secs).padStart(2, '0')}s`;
}

export function formatDailyAvgTalkTime(totalSeconds: number, activeDays: number): string {
  const days = Math.max(1, activeDays || 1);
  const avgSec = Math.round(Math.max(0, totalSeconds || 0) / days);
  const totalMins = Math.round(avgSec / 60);
  const hrs = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  return `${hrs}h ${String(mins).padStart(2, '0')}m / day`;
}

export const RATE_APPROVAL_REQUEST_TYPES = [
  'Special SKU Rate',
  'Extra Scheme Slab',
  'Additional Cash Discount',
  'Credit Exception',
  'Bonus Promo Kit',
] as const;

export interface UnifiedCallOutcomeSpec {
  outcome: string;
  shortLabel: string;
  targetStage: LeadStage | null;
  stageHint: string;
  isConnected: boolean;
  isTerminal: boolean;
  group: 'connected' | 'retry_or_exit';
  shortcutKey: string;
  defaultFollowupHours: number | null;
  actionSuggestion?: 'proforma' | 'sample' | 'onboard' | null;
}

export const UNIFIED_CALL_OUTCOMES: UnifiedCallOutcomeSpec[] = [
  {
    outcome: 'Interested — Pitching',
    shortLabel: 'Interested — Pitching',
    targetStage: 'Pitching & Negotiation',
    stageHint: 'Moves to Pitching & Negotiation',
    isConnected: true,
    isTerminal: false,
    group: 'connected',
    shortcutKey: '1',
    defaultFollowupHours: 24,
    actionSuggestion: null,
  },
  {
    outcome: 'Price List / Proforma Requested',
    shortLabel: 'Price List / Proforma',
    targetStage: 'Price List / Sample Kit Sent',
    stageHint: 'Moves to Price List / Sample Sent',
    isConnected: true,
    isTerminal: false,
    group: 'connected',
    shortcutKey: '2',
    defaultFollowupHours: 48,
    actionSuggestion: 'proforma',
  },
  {
    outcome: 'Sample Kit Requested',
    shortLabel: 'Sample Kit Requested',
    targetStage: 'Price List / Sample Kit Sent',
    stageHint: 'Moves to Price List / Sample Sent',
    isConnected: true,
    isTerminal: false,
    group: 'connected',
    shortcutKey: '3',
    defaultFollowupHours: 72,
    actionSuggestion: 'sample',
  },
  {
    outcome: 'DL Verified / Ready to Close',
    shortLabel: 'DL Verified / Ready to Close',
    targetStage: 'Monopoly Reserved',
    stageHint: 'Moves to Closing / Docs Pending',
    isConnected: true,
    isTerminal: false,
    group: 'connected',
    shortcutKey: '4',
    defaultFollowupHours: 24,
    actionSuggestion: 'onboard',
  },
  {
    outcome: 'Connected — Callback Requested',
    shortLabel: 'Callback Requested (Spoken)',
    targetStage: 'Qualified',
    stageHint: 'Holds stage (moves New → Qualified)',
    isConnected: true,
    isTerminal: false,
    group: 'connected',
    shortcutKey: '5',
    defaultFollowupHours: 24,
    actionSuggestion: null,
  },
  {
    outcome: 'No Answer / Ringing / Switched Off',
    shortLabel: 'No Answer / Busy / Switched Off',
    targetStage: null,
    stageHint: 'No Stage Change · Retry Business Hrs',
    isConnected: false,
    isTerminal: false,
    group: 'retry_or_exit',
    shortcutKey: '6',
    defaultFollowupHours: 2,
    actionSuggestion: null,
  },
  {
    outcome: 'Wrong Number / Not Interested / Lost',
    shortLabel: 'Wrong Number / Not Interested / Lost',
    targetStage: 'Lost',
    stageHint: 'Locks Lead as Lost',
    isConnected: false,
    isTerminal: true,
    group: 'retry_or_exit',
    shortcutKey: '7',
    defaultFollowupHours: null,
    actionSuggestion: null,
  },
];

const STAGE_PROGRESS_RANK: Record<LeadStage, number> = {
  New: 0,
  Qualified: 1,
  'Price List / Sample Kit Sent': 2,
  'Pitching & Negotiation': 3,
  'Monopoly Reserved': 4,
  Converted: 5,
  Lost: -1,
};

/**
 * Resolves the authoritative pipeline stage from selected Call Outcome & optional manual adjustment:
 * - Terminal outcomes (Wrong Number / Lost) ALWAYS lock stage to 'Lost' (prevents Lost + Qualified contradiction).
 * - Unconnected outcomes (No Answer) NEVER auto-advance or allow jumping forward into Pitching/Closing stages.
 * - Callback Requested preserves higher stages (e.g. won't downgrade Pitching back to Qualified).
 */
export function resolveSmartPipelineStage(params: {
  currentStage: LeadStage;
  selectedOutcomeIdx: number | null;
  manualStage: LeadStage | '';
}): {
  effectiveStage: LeadStage | undefined;
  isLockedTerminal: boolean;
  blockedInvalidAdvance: boolean;
  source: 'auto' | 'manual' | 'none';
} {
  const { currentStage, selectedOutcomeIdx, manualStage } = params;
  if (selectedOutcomeIdx === null || !UNIFIED_CALL_OUTCOMES[selectedOutcomeIdx]) {
    return {
      effectiveStage: undefined,
      isLockedTerminal: false,
      blockedInvalidAdvance: false,
      source: 'none',
    };
  }

  const opt = UNIFIED_CALL_OUTCOMES[selectedOutcomeIdx];
  if (opt.isTerminal || opt.targetStage === 'Lost') {
    return {
      effectiveStage: 'Lost',
      isLockedTerminal: true,
      blockedInvalidAdvance: false,
      source: 'auto',
    };
  }

  if (manualStage) {
    if (!opt.isConnected && STAGE_PROGRESS_RANK[manualStage] > STAGE_PROGRESS_RANK[currentStage] && manualStage !== 'Lost') {
      return {
        effectiveStage: currentStage,
        isLockedTerminal: false,
        blockedInvalidAdvance: true,
        source: 'auto',
      };
    }
    return {
      effectiveStage: manualStage,
      isLockedTerminal: false,
      blockedInvalidAdvance: false,
      source: 'manual',
    };
  }

  if (!opt.targetStage) {
    return {
      effectiveStage: currentStage,
      isLockedTerminal: false,
      blockedInvalidAdvance: false,
      source: 'auto',
    };
  }

  // Prevent 'Connected — Callback Requested' or earlier-tier outcomes from regressing a hot closing lead backward
  const nextRank = STAGE_PROGRESS_RANK[opt.targetStage] ?? 0;
  const curRank = STAGE_PROGRESS_RANK[currentStage] ?? 0;
  if (curRank > nextRank && opt.targetStage === 'Qualified') {
    return {
      effectiveStage: currentStage,
      isLockedTerminal: false,
      blockedInvalidAdvance: false,
      source: 'auto',
    };
  }

  return {
    effectiveStage: opt.targetStage,
    isLockedTerminal: false,
    blockedInvalidAdvance: false,
    source: 'auto',
  };
}

export interface OutcomeNoteContradiction {
  kind: 'wrong_number' | 'no_answer';
  suggestedOutcomeIdx: number;
  message: string;
  buttonLabel: string;
}

/**
 * Prevents logging "not answering" or "wrong number" notes under a Connected outcome.
 */
export function detectOutcomeNoteContradiction(
  selectedOutcome: UnifiedCallOutcomeSpec | null,
  notes: string,
): OutcomeNoteContradiction | null {
  if (!selectedOutcome || !selectedOutcome.isConnected) return null;
  const text = String(notes || '').trim();
  if (!text) return null;

  if (/\b(wrong\s*no|wrog\s*no|wrog\s*number|wrong\s*number|invalid\s*number|not\s*in\s*pharma|galat\s*number)\b/i.test(text)) {
    const idx = UNIFIED_CALL_OUTCOMES.findIndex((o) => o.isTerminal);
    return {
      kind: 'wrong_number',
      suggestedOutcomeIdx: idx >= 0 ? idx : 6,
      message: 'Notes indicate a wrong/invalid number while a Connected outcome is selected.',
      buttonLabel: 'Switch to Wrong Number / Lost [7]',
    };
  }

  if (
    /\b(not\s*answ(?:er(?:ing)?|r(?:ing)?)?|no\s*answer|unanswered|did\s*not\s*(?:pick|answer)|call\s*(?:nahi|nhi)\s*uthaya|switch(?:ed)?\s*off|not\s*reachable|ringing\s*only)\b/i.test(
      text,
    )
  ) {
    const idx = UNIFIED_CALL_OUTCOMES.findIndex((o) => o.group === 'retry_or_exit' && !o.isTerminal);
    return {
      kind: 'no_answer',
      suggestedOutcomeIdx: idx >= 0 ? idx : 5,
      message: 'Notes suggest the prospect did not pick up — avoid inflating Connect & Readiness KPIs.',
      buttonLabel: 'Switch to No Answer / Busy [6]',
    };
  }

  return null;
}

/**
 * Clamps any scheduled follow-up within prime Pharma PCD calling hours (09:30 AM – 07:30 PM local/IST).
 * Never schedules a middle-of-the-night callback like 12:04 AM.
 */
export function clampToBusinessHours(date: Date): Date {
  const d = new Date(date.getTime());
  d.setSeconds(0, 0);
  const mins = d.getHours() * 60 + d.getMinutes();
  const OPEN_MINS = 9 * 60 + 30;
  const CLOSE_MINS = 19 * 60 + 30;
  if (mins < OPEN_MINS) {
    d.setHours(10, 30, 0, 0);
  } else if (mins > CLOSE_MINS) {
    d.setDate(d.getDate() + 1);
    d.setHours(10, 30, 0, 0);
  }
  return d;
}

/**
 * Computes a business-hours-safe follow-up Date given hours from now.
 */
export function computeBusinessHoursFollowupDate(
  hoursFromNow: number,
  now: Date = new Date(),
): Date {
  if (hoursFromNow >= 24) {
    const days = Math.max(1, Math.round(hoursFromNow / 24));
    const target = new Date(now.getTime());
    target.setDate(target.getDate() + days);
    const curMins = now.getHours() * 60 + now.getMinutes();
    if (curMins < 9 * 60 + 30 || curMins > 19 * 60 + 30) {
      target.setHours(11, 0, 0, 0);
    } else {
      target.setSeconds(0, 0);
    }
    return target;
  }
  const raw = new Date(now.getTime() + hoursFromNow * 3_600_000);
  return clampToBusinessHours(raw);
}

export function parseSchemeRatio(schemeLabel: string): { paid: number; free: number } {
  const m = String(schemeLabel || '').match(/(\d+)\s*\+\s*(\d+)/);
  if (!m) return { paid: 10, free: 0 };
  const paid = Math.max(1, Number(m[1]) || 10);
  const free = Math.max(0, Number(m[2]) || 0);
  return { paid, free };
}

export function computeDefaultFreeQty(qty: number, schemeLabel: string): number {
  const { paid, free } = parseSchemeRatio(schemeLabel);
  if (qty <= 0 || free <= 0) return 0;
  return Math.floor(qty / paid) * free;
}

const ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen',
];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function twoDigitWords(n: number): string {
  if (n < 20) return ONES[n];
  return `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ''}`.trim();
}

function threeDigitWords(n: number): string {
  const h = Math.floor(n / 100);
  const rem = n % 100;
  return [h > 0 ? `${ONES[h]} Hundred` : '', rem > 0 ? twoDigitWords(rem) : '']
    .filter(Boolean)
    .join(' ');
}

export function numberToIndianWords(amount: number): string {
  const rounded = Math.round(Math.max(0, Number(amount) || 0));
  if (rounded === 0) return 'Zero Rupees Only';

  const crore = Math.floor(rounded / 10_000_000);
  const lakh = Math.floor((rounded % 10_000_000) / 100_000);
  const thousand = Math.floor((rounded % 100_000) / 1_000);
  const rest = rounded % 1_000;

  const parts: string[] = [];
  if (crore > 0) parts.push(`${twoDigitWords(crore) || threeDigitWords(crore)} Crore`);
  if (lakh > 0) parts.push(`${twoDigitWords(lakh)} Lakh`);
  if (thousand > 0) parts.push(`${twoDigitWords(thousand)} Thousand`);
  if (rest > 0) parts.push(threeDigitWords(rest));

  return `Rupees ${parts.join(' ')} Only`;
}
