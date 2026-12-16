import {
  indianStates,
  indianStatesAndDistricts,
  resolveMasterStateName,
  UNION_TERRITORIES,
} from '../data/indianStatesAndDistricts';
import {
  Customer,
  DistrictAvailabilityInfo,
  Lead,
  LeadBusinessProfile,
  LeadDuplicateMatch,
  LeadLicenseReadiness,
  LeadSource,
  LeadStage,
} from '../types';
import { getCustomerAllocations, normalizeDistrictKey, resolveMasterDistrictName } from './territoryIntelligence';

export const LEAD_EXECUTIVES = ['Sneha M.', 'Arjun V.', 'Rajesh K.'] as const;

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
  'Existing Pharma Distributor',
  'Retail Chemist Upgrading',
  'Experienced MR Starting PCD',
  'Hospital Supplier',
  'Other',
];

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
  'District Locked',
  'Price / Margin Mismatch',
  'No Drug License',
  'Competitor Chosen',
  'Unresponsive',
  'Other',
] as const;

export function normalizeIndianPhone(raw?: string | null): string {
  const digits = String(raw || '').replace(/\D/g, '');
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

export function isValidIndianPhone(raw?: string | null): boolean {
  return /^[6-9]\d{9}$/.test(normalizeIndianPhone(raw));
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
        district: l.district,
        state: l.state,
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
    name: 'Price List & PTR/PTS Sheet',
    outcome: 'Price List Shared',
    activityType: 'Price List Shared',
    body: 'Hi {{contact_person}}, sharing Madrosc Pharma’s latest PCD Rate Card (MRP, PTR & PTS) with active 10+1 / 10+2 scheme slabs for {{firm_name}} ({{district}}). Let us know your priority therapeutic segments ({{segments}}) so we can dispatch your starter visual aid & sample kit!',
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
    .replace(/\{\{\s*district\s*\}\}/gi, lead.district)
    .replace(/\{\{\s*state\s*\}\}/gi, lead.state)
    .replace(/\{\{\s*territory\s*\}\}/gi, `${lead.district}, ${lead.state}`)
    .replace(/\{\{\s*exec_name\s*\}\}/gi, execName)
    .replace(/\{\{\s*owner_name\s*\}\}/gi, execName)
    .replace(/\{\{\s*segments\s*\}\}/gi, segments);
}
