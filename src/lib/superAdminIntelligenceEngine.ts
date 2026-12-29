import type {
  AcquisitionIntelligenceSettings,
  Customer,
  DeadReasonCategory,
  DeadReasonCode,
  Invoice,
  Lead,
  LeadActivity,
  LeadStage,
  SuperAdminCriticalAlertItem,
  SuperAdminDeadReasonRow,
  SuperAdminExecutiveRow,
  SuperAdminLeadExplorerRow,
  SuperAdminLeadIntelligencePayload,
  SuperAdminSourceRow,
  SuperAdminVacantHotspotRow,
} from '../types';

export interface DeadReasonSpec {
  code: DeadReasonCode;
  category: DeadReasonCategory;
  categoryLabel: string;
  label: string;
  legacyLostReason: string;
  description: string;
}

export const DEAD_REASON_BUCKETS: Array<{
  category: DeadReasonCategory;
  label: string;
  badgeClass: string;
}> = [
  {
    category: 'contact_junk',
    label: 'Contact / Junk',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-200 dark:border-amber-800/60',
  },
  {
    category: 'eligibility',
    label: 'Eligibility / Compliance',
    badgeClass: 'bg-indigo-50 text-indigo-800 border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-200 dark:border-indigo-800/60',
  },
  {
    category: 'commercial_loss',
    label: 'Commercial Loss',
    badgeClass: 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-950/40 dark:text-rose-200 dark:border-rose-800/60',
  },
  {
    category: 'legacy_uncategorized',
    label: 'Legacy / Uncategorized',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
  },
];

export const DEAD_REASON_OPTIONS: DeadReasonSpec[] = [
  // Contact / Junk
  {
    code: 'invalid_wrong_number',
    category: 'contact_junk',
    categoryLabel: 'Contact / Junk',
    label: 'Invalid / Wrong Number',
    legacyLostReason: 'Wrong Number / Invalid Lead',
    description: 'Number switched permanently / wrong person / not in service.',
  },
  {
    code: 'non_pharma_spam',
    category: 'contact_junk',
    categoryLabel: 'Contact / Junk',
    label: 'Non-Pharma / Job / Consumer Inquiry',
    legacyLostReason: 'Non-Pharma / Spam',
    description: 'Patient buying retail tablet, job seeker, or accidental ad click.',
  },
  {
    code: 'duplicate_inquiry',
    category: 'contact_junk',
    categoryLabel: 'Contact / Junk',
    label: 'Duplicate / Existing Partner',
    legacyLostReason: 'Duplicate Inquiry',
    description: 'Duplicate inquiry or already working with Madrosc Pharma.',
  },
  {
    code: 'unresponsive_7x',
    category: 'contact_junk',
    categoryLabel: 'Contact / Junk',
    label: '7× Consecutive Unresponsive',
    legacyLostReason: 'Unresponsive (7+ Attempts)',
    description: 'No pickup across 7+ consecutive No Answer / Busy / Ringing attempts.',
  },
  // Eligibility / Compliance
  {
    code: 'no_drug_license',
    category: 'eligibility',
    categoryLabel: 'Eligibility / Compliance',
    label: 'No Drug License / GST',
    legacyLostReason: 'No Drug License',
    description: 'Does not hold 20B/21B Drug License and cannot arrange tie-up.',
  },
  {
    code: 'district_already_booked',
    category: 'eligibility',
    categoryLabel: 'Eligibility / Compliance',
    label: 'District Monopoly Already Booked',
    legacyLostReason: 'District Locked',
    description: 'Requested monopoly district is already locked by an active partner.',
  },
  {
    code: 'low_investment',
    category: 'eligibility',
    categoryLabel: 'Eligibility / Compliance',
    label: 'Low Budget / Below Opening Cap',
    legacyLostReason: 'Low Investment',
    description: 'Cannot fund initial PCD franchise stock / working capital.',
  },
  // Commercial Loss
  {
    code: 'price_rate_high',
    category: 'commercial_loss',
    categoryLabel: 'Commercial Loss',
    label: 'Price / Rate Mismatch',
    legacyLostReason: 'Price / Margin Mismatch',
    description: 'Found opening Rate / net scheme higher than local competitors.',
  },
  {
    code: 'credit_terms',
    category: 'commercial_loss',
    categoryLabel: 'Commercial Loss',
    label: 'Demanded Unapproved Credit',
    legacyLostReason: 'Credit Terms',
    description: 'Refused 100% advance billing on initial franchise order.',
  },
  {
    code: 'moq_issue',
    category: 'commercial_loss',
    categoryLabel: 'Commercial Loss',
    label: 'MOQ / Packing Batch Size Issue',
    legacyLostReason: 'MOQ Issue',
    description: 'Minimum order quantity per SKU higher than desired trial lot.',
  },
  {
    code: 'product_range_gap',
    category: 'commercial_loss',
    categoryLabel: 'Commercial Loss',
    label: 'Requested Molecule Unavailable',
    legacyLostReason: 'Product Range Gap',
    description: 'Sought specific division/molecule currently outside catalog.',
  },
  {
    code: 'joined_competitor',
    category: 'commercial_loss',
    categoryLabel: 'Commercial Loss',
    label: 'Joined Competitor Company',
    legacyLostReason: 'Competitor Chosen',
    description: 'Signed monopoly franchise with another PCD pharma company.',
  },
  {
    code: 'deferred_plan',
    category: 'commercial_loss',
    categoryLabel: 'Commercial Loss',
    label: 'Deferred Plan (3+ Months Later)',
    legacyLostReason: 'Deferred Plan',
    description: 'Genuine prospect postponing launch to next quarter.',
  },
];

export const SELECTABLE_DEAD_REASONS = DEAD_REASON_OPTIONS;

const CODE_LOOKUP = new Map<string, DeadReasonSpec>(
  DEAD_REASON_OPTIONS.map((spec) => [spec.code, spec]),
);

const LEGACY_UNCATEGORIZED_SPEC: DeadReasonSpec = {
  code: 'legacy_uncategorized',
  category: 'legacy_uncategorized',
  categoryLabel: 'Legacy / Uncategorized',
  label: 'Legacy / Uncategorized',
  legacyLostReason: 'Legacy / Uncategorized',
  description: 'Historic lost lead with uncategorized or free-text remark.',
};

export function getDeadReasonMeta(
  code?: DeadReasonCode | string | null,
  _category?: DeadReasonCategory | string | null,
): DeadReasonSpec {
  if (!code || code === 'legacy_uncategorized') return LEGACY_UNCATEGORIZED_SPEC;
  return CODE_LOOKUP.get(code) || LEGACY_UNCATEGORIZED_SPEC;
}

export function resolveDeadReasonFromLegacy(
  lostReason?: string | null,
  deadCategory?: DeadReasonCategory | string | null,
  deadCode?: DeadReasonCode | string | null,
): { category: DeadReasonCategory; code: DeadReasonCode; label: string } {
  if (deadCode && deadCategory && deadCode !== 'legacy_uncategorized') {
    const spec = CODE_LOOKUP.get(deadCode);
    if (spec) {
      return { category: spec.category, code: spec.code, label: spec.label };
    }
  }

  const normalized = String(lostReason || '').trim().toLowerCase();
  if (!normalized || normalized === 'other' || normalized === 'not interested / refused' || normalized === 'legacy / uncategorized') {
    return {
      category: 'legacy_uncategorized',
      code: 'legacy_uncategorized',
      label: LEGACY_UNCATEGORIZED_SPEC.label,
    };
  }

  if (normalized === 'wrong number / invalid lead') return pickSpec('invalid_wrong_number');
  if (normalized === 'non-pharma / spam') return pickSpec('non_pharma_spam');
  if (normalized === 'duplicate inquiry' || normalized === 'already existing partner') return pickSpec('duplicate_inquiry');
  if (normalized.includes('unresponsive')) return pickSpec('unresponsive_7x');
  if (normalized === 'no drug license') return pickSpec('no_drug_license');
  if (normalized === 'district locked') return pickSpec('district_already_booked');
  if (normalized === 'low investment') return pickSpec('low_investment');
  if (normalized === 'price / margin mismatch') return pickSpec('price_rate_high');
  if (normalized === 'credit terms') return pickSpec('credit_terms');
  if (normalized === 'moq issue') return pickSpec('moq_issue');
  if (normalized === 'product range gap') return pickSpec('product_range_gap');
  if (normalized === 'competitor chosen') return pickSpec('joined_competitor');
  if (normalized === 'deferred plan') return pickSpec('deferred_plan');

  // Ambiguous free-text remarks NEVER silently guessed as Price
  return {
    category: 'legacy_uncategorized',
    code: 'legacy_uncategorized',
    label: LEGACY_UNCATEGORIZED_SPEC.label,
  };
}

function pickSpec(code: DeadReasonCode): { category: DeadReasonCategory; code: DeadReasonCode; label: string } {
  const s = getDeadReasonMeta(code);
  return { category: s.category, code: s.code, label: s.label };
}

export function isInvalidNumberDisposition(outcome?: string | null, notes?: string | null): boolean {
  const combined = `${String(outcome || '')} ${String(notes || '')}`.toLowerCase();
  if (!combined.trim()) return false;
  return /\b(invalid\s*(?:no|num|number)|wrong\s*(?:no|num|number)|wrog\s*(?:no|num|number)|not\s*in\s*service|galat\s*(?:no|num|number)|wrong number\s*\/\s*invalid lead)\b/i.test(
    combined,
  );
}

export function isConnectedResetOutcome(outcome?: string | null, isConnected?: boolean | null): boolean {
  const text = String(outcome || '').trim().toLowerCase();
  if (!text && !isConnected) return false;
  if (isInvalidNumberDisposition(text, '')) return false;
  if (/\b(not interested|lost|non[- ]?pharma|spam)\b/i.test(text)) return false;
  if (isConnected) return true;
  return /\b(connected|interested|high interest|price list|proforma|quote sent|sample|dl verified|dl under process|ready to close|callback requested|quoted|negotiat|order|onboard)\b/i.test(
    text,
  );
}

export function isUnansweredAttemptOutcome(outcome?: string | null, isConnected?: boolean | null): boolean {
  const text = String(outcome || '').trim().toLowerCase();
  if (!text) return false;
  if (isInvalidNumberDisposition(text, '')) return false;
  if (/\b(not interested|lost|non[- ]?pharma|spam)\b/i.test(text)) return false;
  if (isConnectedResetOutcome(text, isConnected)) return false;
  return /\b(no answer|busy|ringing|switched off|not answering|not reachable|unresponsive)\b/i.test(text);
}

export interface StreakComputationResult {
  streak: number;
  isFlagged: boolean;
  lastConnectedAt: string | null;
  firstCallAt: string | null;
  totalCalls: number;
  connectedCalls: number;
}

/**
 * Strict 7x Consecutive Unanswered Call Streak Engine:
 * - Counts ONLY newest-first consecutive unanswered attempts (`No Answer`, `Busy`, `Ringing`, `Switched Off`).
 * - Answering ANY call resets the streak strictly to 0.
 * - `Invalid Number` / `Wrong Number` / `Not in Service` are NEVER counted in the streak.
 */
export function computeConsecutiveUnansweredStreak(
  activities: Pick<LeadActivity, 'activityType' | 'outcome' | 'isConnected' | 'createdAt' | 'notes'>[],
  threshold = 7,
): StreakComputationResult {
  const calls = activities
    .filter((a) => a.activityType === 'Call')
    .slice()
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  let streak = 0;
  let broken = false;
  let lastConnectedAt: string | null = null;
  let firstCallAt: string | null = calls.length > 0 ? calls[calls.length - 1].createdAt : null;
  let connectedCalls = 0;

  for (const call of calls) {
    const tMs = new Date(call.createdAt).getTime();
    if (firstCallAt && tMs < new Date(firstCallAt).getTime()) {
      firstCallAt = call.createdAt;
    }

    const isInvalid = isInvalidNumberDisposition(call.outcome, null);
    const isReset = isConnectedResetOutcome(call.outcome, call.isConnected);

    if (isReset) {
      connectedCalls += 1;
      if (!lastConnectedAt) lastConnectedAt = call.createdAt;
      broken = true;
      continue;
    }

    if (isInvalid) {
      // Excluded from consecutive unanswered streak count
      continue;
    }

    if (!broken && isUnansweredAttemptOutcome(call.outcome, call.isConnected)) {
      streak += 1;
    } else if (!broken && /\b(lost|not interested|wrong number \/ not interested \/ lost)\b/i.test(String(call.outcome || ''))) {
      broken = true;
    }
  }

  const safeThreshold = Math.max(1, Number(threshold) || 7);
  return {
    streak,
    isFlagged: streak >= safeThreshold,
    lastConnectedAt,
    firstCallAt,
    totalCalls: calls.length,
    connectedCalls,
  };
}

/**
 * Polite 8th-Touch Breakup WhatsApp message for PCD Pharma monopoly inquiries.
 * Safely formats territory fallback so "undefined" or "null" can never appear.
 */
export function buildBreakupWhatsAppMessage(input: {
  firmName?: string | null;
  contactPerson?: string | null;
  district?: string | null;
  state?: string | null;
}): string {
  const greetingName = String(input.contactPerson || input.firmName || 'Sir/Ma’am').trim();
  const cleanDistrict = String(input.district || '').trim();
  const cleanState = String(input.state || '').trim();
  const territoryLabel = cleanDistrict && cleanState
    ? `${cleanDistrict}, ${cleanState}`
    : cleanDistrict || (cleanState ? `your area in ${cleanState}` : 'your district');

  return [
    `Namaste ${greetingName} ji,`,
    '',
    `This is the Franchise Desk at *Madrosc Pharma* following up regarding your PCD Monopoly inquiry for *${territoryLabel}*.`,
    '',
    `We tried reaching you on call a few times without connecting. Because we allot only 1 exclusive partner per district, we do not want to disturb you unnecessarily — if you have paused plans for now, no problem at all, we will close your file and reopen *${territoryLabel}* for other applicants.`,
    '',
    `If you still wish to review our WHO-GMP Rate List & MRP margin structure before we close this inquiry, simply reply *RATE* or *CALL* here.`,
    '',
    `Best regards,`,
    `Madrosc Pharma Franchise Team`,
  ].join('\n');
}

export function formatIndianLocationClean(city?: string | null, district?: string | null, state?: string | null): string {
  const norm = (val?: string | null) => String(val || '').trim();
  const d = norm(district) || norm(city);
  const rawState = norm(state);
  const STATE_ABBR: Record<string, string> = {
    'uttar pradesh': 'UP',
    'madhya pradesh': 'MP',
    'himachal pradesh': 'HP',
    'andhra pradesh': 'AP',
    'arunachal pradesh': 'AR',
    'west bengal': 'WB',
    'tamil nadu': 'TN',
    'jammu and kashmir': 'J&K',
    'jammu & kashmir': 'J&K',
    uttarakhand: 'UK',
    maharashtra: 'MH',
    rajasthan: 'RJ',
    gujarat: 'GJ',
    karnataka: 'KA',
    kerala: 'KL',
    bihar: 'BR',
    jharkhand: 'JH',
    odisha: 'OD',
    punjab: 'PB',
    haryana: 'HR',
    assam: 'AS',
    chhattisgarh: 'CG',
    telangana: 'TS',
    delhi: 'DL',
  };
  const st = rawState ? STATE_ABBR[rawState.toLowerCase()] || rawState : '';
  if (d && st) return `${d}, ${st}`;
  return d || st || 'Location Pending';
}

export function computeDeadAutopsyAnomalies(
  reasons: SuperAdminDeadReasonRow[],
  executives: SuperAdminExecutiveRow[],
): {
  priceSkewFlag: boolean;
  pricePctOfCommercial: number;
  outlierExecutives: string[];
} {
  let totalCommercial = 0;
  let priceCount = 0;
  for (const r of reasons) {
    if (r.category === 'commercial_loss') {
      totalCommercial += Number(r.count) || 0;
      if (r.reason_code === 'price_rate_high') {
        priceCount += Number(r.count) || 0;
      }
    }
  }
  const pricePctOfCommercial =
    totalCommercial > 0 ? Math.round((priceCount / totalCommercial) * 1000) / 10 : 0;
  const priceSkewFlag = totalCommercial > 0 && pricePctOfCommercial > 50;

  const eligibleExecs = executives.filter((e) => e.assigned >= 3).map((e) => e.dead_pct);
  const medDead = medianNumber(eligibleExecs);
  const outlierExecutives =
    medDead > 0
      ? executives
          .filter((e) => e.assigned >= 3 && e.dead_pct > medDead * 1.75)
          .map((e) => e.executive)
      : [];

  return { priceSkewFlag, pricePctOfCommercial, outlierExecutives };
}

function medianNumber(nums: number[]): number {
  const valid = nums.filter((n) => Number.isFinite(n)).sort((a, b) => a - b);
  if (valid.length === 0) return 0;
  const mid = Math.floor(valid.length / 2);
  if (valid.length % 2 === 1) return valid[mid];
  return Math.round(((valid[mid - 1] + valid[mid]) / 2) * 10) / 10;
}

export interface LocalIntelligenceInput {
  leads: Lead[];
  activities: LeadActivity[];
  proformas?: Array<{
    id: string;
    leadId?: string | null;
    proformaNumber: string;
    workspace?: string | null;
    grandTotal: number;
    validityDays?: number;
    status?: string;
    createdAt: string;
  }>;
  customers?: Customer[];
  invoices?: Invoice[];
  bookedDistrictKeys?: Set<string>;
  adSpendBySource?: Record<string, number>;
  settings?: Partial<AcquisitionIntelligenceSettings>;
  filters?: {
    dateFromMs?: number | null;
    dateToMs?: number | null;
    executive?: string | null;
    source?: string | null;
    state?: string | null;
  };
}

/**
 * Pure local parity computation (used for Demo Sandbox & deterministic unit tests).
 * Strictly isolated from any cost / purchase_rate / margin fields.
 */
export function computeSuperAdminIntelligenceLocal(input: LocalIntelligenceInput): {
  payload: SuperAdminLeadIntelligencePayload;
  explorerRows: SuperAdminLeadExplorerRow[];
} {
  const settings: AcquisitionIntelligenceSettings = {
    unresponsive_streak_threshold: Math.max(1, Number(input.settings?.unresponsive_streak_threshold) || 7),
    negotiation_stall_days: Math.max(1, Number(input.settings?.negotiation_stall_days) || 7),
    speed_to_lead_warn_mins: Math.max(1, Number(input.settings?.speed_to_lead_warn_mins) || 15),
    speed_to_lead_crit_mins: Math.max(5, Number(input.settings?.speed_to_lead_crit_mins) || 60),
    lpi_expiry_warn_hours: Math.max(4, Number(input.settings?.lpi_expiry_warn_hours) || 48),
  };

  const bookedKeys = new Set<string>(input.bookedDistrictKeys || []);
  for (const cust of input.customers || []) {
    if ((cust.tier || 'Bronze') !== 'Dead' && cust.monopolyStatus === 'Monopoly' && cust.state && cust.district) {
      bookedKeys.add(`${cust.state.trim().toLowerCase()}::${cust.district.trim().toLowerCase()}`);
    }
  }

  const actsByLead = new Map<string, LeadActivity[]>();
  for (const act of input.activities) {
    const arr = actsByLead.get(act.leadId) || [];
    arr.push(act);
    actsByLead.set(act.leadId, arr);
  }

  const lpisByLead = new Map<string, NonNullable<LocalIntelligenceInput['proformas']>>();
  for (const pi of input.proformas || []) {
    if (!pi.leadId) continue;
    if (pi.status === 'Cancelled') continue;
    if (pi.workspace && pi.workspace !== 'acquisition') continue;
    const arr = lpisByLead.get(pi.leadId) || [];
    arr.push(pi);
    lpisByLead.set(pi.leadId, arr);
  }

  // First non-superseded invoice per customer (preferring marg_erp over proforma_conversion)
  const firstInvoiceByCustomer = new Map<
    string,
    { amount: number; date: string; source: 'marg_erp' | 'proforma_conversion'; repeat90d: boolean }
  >();
  const invoicesByCust = new Map<string, Invoice[]>();
  for (const inv of input.invoices || []) {
    if ((inv as any).isSuperseded) continue;
    const list = invoicesByCust.get(inv.customerId) || [];
    list.push(inv);
    invoicesByCust.set(inv.customerId, list);
  }
  for (const [custId, list] of invoicesByCust.entries()) {
    const sorted = list.slice().sort((a, b) => {
      const aMarg = (a as any).dataSource !== 'proforma_conversion' && !(a as any).isProvisional ? 0 : 1;
      const bMarg = (b as any).dataSource !== 'proforma_conversion' && !(b as any).isProvisional ? 0 : 1;
      if (aMarg !== bMarg) return aMarg - bMarg;
      return new Date(a.date).getTime() - new Date(b.date).getTime();
    });
    const best = sorted[0];
    if (best) {
      const bestMs = new Date(best.date).getTime();
      const within90d = list.filter((x) => {
        const dMs = new Date(x.date).getTime();
        return dMs >= bestMs && dMs <= bestMs + 90 * 86_400_000;
      });
      firstInvoiceByCustomer.set(custId, {
        amount: Number(best.totalAmount) || 0,
        date: best.date,
        source: (best as any).dataSource === 'proforma_conversion' || (best as any).isProvisional ? 'proforma_conversion' : 'marg_erp',
        repeat90d: within90d.length >= 2,
      });
    }
  }

  const filters = input.filters || {};
  const scopedLeads = input.leads.filter((l) => {
    const cMs = new Date(l.createdAt).getTime();
    if (filters.dateFromMs && cMs < filters.dateFromMs) return false;
    if (filters.dateToMs && cMs > filters.dateToMs) return false;
    const execName = (l.assignedTo || '').trim() || 'Unassigned';
    if (filters.executive && execName.toLowerCase() !== filters.executive.toLowerCase()) return false;
    if (filters.source && (l.source || 'Website').toLowerCase() !== filters.source.toLowerCase()) return false;
    if (filters.state && (l.state || '').toLowerCase() !== filters.state.toLowerCase()) return false;
    return true;
  });

  const nowMs = Date.now();

  interface EnrichedLocal {
    lead: Lead;
    execName: string;
    sourceName: string;
    isBookedDistrict: boolean;
    isJunkOrDup: boolean;
    isDlQualified: boolean;
    isNegotiating: boolean;
    isStalled: boolean;
    daysOld: number;
    daysInStage: number;
    streak: number;
    isUnresponsive: boolean;
    connectedCalls: number;
    speedToLeadMins: number | null;
    lastConnectedAt: string | null;
    lpiNumber: string | null;
    lpiTotal: number;
    isLpiShared: boolean;
    isLpiExpiring: boolean;
    latestLpiAt: string | null;
    isDead: boolean;
    isOnboarded: boolean;
    firstBillAmount: number;
    firstBillSource: string | null;
    hasFirstBill: boolean;
    hasRepeat90d: boolean;
    deadCategory: DeadReasonCategory | null;
    deadCode: DeadReasonCode | null;
  }

  const enriched: EnrichedLocal[] = scopedLeads.map((lead) => {
    const execName = (lead.assignedTo || '').trim() || 'Unassigned';
    const sourceName = (lead.source || '').trim() || 'Website';
    const distKey =
      lead.state && lead.district
        ? `${lead.state.trim().toLowerCase()}::${lead.district.trim().toLowerCase()}`
        : '';
    const isBookedDistrict = Boolean(distKey && bookedKeys.has(distKey));

    const acts = actsByLead.get(lead.id) || [];
    const streakInfo = computeConsecutiveUnansweredStreak(acts, settings.unresponsive_streak_threshold);
    const createdMs = new Date(lead.createdAt).getTime();
    const speedToLeadMins =
      streakInfo.firstCallAt && new Date(streakInfo.firstCallAt).getTime() >= createdMs
        ? Math.round(((new Date(streakInfo.firstCallAt).getTime() - createdMs) / 60_000) * 10) / 10
        : null;

    const leadLpis = (lpisByLead.get(lead.id) || [])
      .slice()
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    const latestLpi = leadLpis[0] || null;
    const lpiTotal = latestLpi ? Number(latestLpi.grandTotal) || 0 : 0;
    const isLpiShared = leadLpis.length > 0;
    const lpiExpMs = latestLpi
      ? new Date(latestLpi.createdAt).getTime() + Math.max(1, latestLpi.validityDays || 7) * 86_400_000
      : 0;
    const isLpiExpiring =
      Boolean(latestLpi) &&
      lead.stage !== 'Converted' &&
      lead.stage !== 'Lost' &&
      lpiExpMs >= nowMs &&
      lpiExpMs <= nowMs + settings.lpi_expiry_warn_hours * 3_600_000;

    const effCustId = lead.convertedCustomerId || lead.convertedClientId || null;
    const firstBill = effCustId ? firstInvoiceByCustomer.get(effCustId) || null : null;

    const deadMeta =
      lead.stage === 'Lost'
        ? resolveDeadReasonFromLegacy(lead.lostReason, lead.deadReasonCategory, lead.deadReasonCode)
        : null;

    const isJunkOrDup = Boolean(
      lead.duplicateOfLeadId ||
        deadMeta?.code === 'invalid_wrong_number' ||
        deadMeta?.code === 'non_pharma_spam' ||
        deadMeta?.code === 'duplicate_inquiry',
    );
    const isDlQualified = Boolean(
      lead.licenseReadiness === 'Verified 20B/21B + GST' || lead.dl20bNumber || lead.dl21bNumber,
    );
    const isNegotiating = lead.stage === 'Pitching & Negotiation' || lead.stage === 'Monopoly Reserved';
    const updatedMs = new Date(lead.updatedAt || lead.createdAt).getTime();
    const lastContactMs = new Date(
      streakInfo.firstCallAt || lead.updatedAt || lead.firstContactedAt || lead.createdAt,
    ).getTime();
    const latestTouchMs = acts.length
      ? Math.max(...acts.map((a) => new Date(a.createdAt).getTime()), updatedMs)
      : lastContactMs;
    const daysOld = Math.max(0, Math.floor((nowMs - createdMs) / 86_400_000));
    const daysInStage = Math.max(0, Math.round(((nowMs - updatedMs) / 86_400_000) * 10) / 10);
    const isStalled = isNegotiating && (nowMs - latestTouchMs) / 86_400_000 >= settings.negotiation_stall_days;
    const isOnboarded = lead.stage === 'Converted' || Boolean(effCustId);
    const isDead = lead.stage === 'Lost';
    const isUnresponsive = !isOnboarded && !isDead && streakInfo.isFlagged;

    return {
      lead,
      execName,
      sourceName,
      isBookedDistrict,
      isJunkOrDup,
      isDlQualified,
      isNegotiating,
      isStalled,
      daysOld,
      daysInStage,
      streak: streakInfo.streak,
      isUnresponsive,
      connectedCalls: streakInfo.connectedCalls,
      speedToLeadMins,
      lastConnectedAt: streakInfo.lastConnectedAt,
      lpiNumber: latestLpi ? latestLpi.proformaNumber : null,
      lpiTotal,
      isLpiShared,
      isLpiExpiring,
      latestLpiAt: latestLpi ? latestLpi.createdAt : null,
      isDead,
      isOnboarded,
      firstBillAmount: firstBill ? firstBill.amount : 0,
      firstBillSource: firstBill ? firstBill.source : isOnboarded ? 'none' : null,
      hasFirstBill: Boolean(firstBill),
      hasRepeat90d: Boolean(firstBill?.repeat90d),
      deadCategory: deadMeta?.category ?? null,
      deadCode: deadMeta?.code ?? null,
    };
  });

  // Rollup Executive rows
  const execMap = new Map<string, EnrichedLocal[]>();
  for (const row of enriched) {
    const arr = execMap.get(row.execName) || [];
    arr.push(row);
    execMap.set(row.execName, arr);
  }
  const by_executive: SuperAdminExecutiveRow[] = Array.from(execMap.entries())
    .map(([executive, list]) => {
      const assigned = list.length;
      const connectedCount = list.filter((x) => x.connectedCalls > 0).length;
      const qualBase = list.filter((x) => !x.isJunkOrDup && !x.isBookedDistrict).length;
      const onboarded = list.filter((x) => x.isOnboarded).length;
      const deadCount = list.filter((x) => x.isDead).length;
      const withBill = list.filter((x) => x.isOnboarded && x.hasFirstBill);
      const repeatCount = withBill.filter((x) => x.hasRepeat90d).length;
      const firstBillValue = list
        .filter((x) => x.isOnboarded)
        .reduce((acc, x) => acc + x.firstBillAmount, 0);
      const speeds = list.map((x) => x.speedToLeadMins).filter((x): x is number => x !== null);

      return {
        executive,
        assigned,
        connected_pct: assigned > 0 ? Math.round((connectedCount / assigned) * 1000) / 10 : 0,
        median_speed_to_lead_mins: speeds.length > 0 ? medianNumber(speeds) : null,
        negotiating: list.filter((x) => x.isNegotiating).length,
        lpi_shared_count: list.filter((x) => x.isLpiShared).length,
        lpi_quoted_value: list.filter((x) => x.isLpiShared).reduce((a, x) => a + x.lpiTotal, 0),
        unresponsive_7x: list.filter((x) => x.isUnresponsive).length,
        dead_count: deadCount,
        dead_pct: assigned > 0 ? Math.round((deadCount / assigned) * 1000) / 10 : 0,
        is_dead_outlier: false,
        onboarded_count: onboarded,
        first_bill_value: Math.round(firstBillValue * 100) / 100,
        raw_conv_pct: assigned > 0 ? Math.round((onboarded / assigned) * 10000) / 100 : 0,
        qual_conv_pct: qualBase > 0 ? Math.round((onboarded / qualBase) * 10000) / 100 : 0,
        repeat_90d_pct: withBill.length > 0 ? Math.round((repeatCount / withBill.length) * 1000) / 10 : 0,
        stall_alerts: list.filter((x) => x.isStalled).length,
      };
    })
    .sort((a, b) => b.first_bill_value - a.first_bill_value || b.onboarded_count - a.onboarded_count || b.assigned - a.assigned);

  // Dead Autopsy + Anomaly Flags
  const deadList = enriched.filter((x) => x.isDead);
  const deadGroupMap = new Map<string, { category: DeadReasonCategory; reason_code: DeadReasonCode; count: number; lost_lpi_value: number }>();
  for (const d of deadList) {
    const cat = d.deadCategory || 'legacy_uncategorized';
    const code = d.deadCode || 'legacy_uncategorized';
    const key = `${cat}::${code}`;
    const existing = deadGroupMap.get(key) || { category: cat, reason_code: code, count: 0, lost_lpi_value: 0 };
    existing.count += 1;
    existing.lost_lpi_value += d.lpiTotal;
    deadGroupMap.set(key, existing);
  }
  const deadReasons: SuperAdminDeadReasonRow[] = Array.from(deadGroupMap.values())
    .map((r) => ({
      ...r,
      pct: deadList.length > 0 ? Math.round((r.count / deadList.length) * 1000) / 10 : 0,
      lost_lpi_value: Math.round(r.lost_lpi_value * 100) / 100,
    }))
    .sort((a, b) => b.count - a.count);

  const anomalies = computeDeadAutopsyAnomalies(deadReasons, by_executive);
  const outlierSet = new Set(anomalies.outlierExecutives);
  for (const execRow of by_executive) {
    execRow.is_dead_outlier = outlierSet.has(execRow.executive);
  }

  // Rollup Source rows
  const spendLookup = input.adSpendBySource || {};
  const srcMap = new Map<string, EnrichedLocal[]>();
  for (const row of enriched) {
    const arr = srcMap.get(row.sourceName) || [];
    arr.push(row);
    srcMap.set(row.sourceName, arr);
  }
  const by_source: SuperAdminSourceRow[] = Array.from(srcMap.entries())
    .map(([source, list]) => {
      const rawLeads = list.length;
      const junkCount = list.filter((x) => x.isJunkOrDup).length;
      const bookedCount = list.filter((x) => x.isBookedDistrict).length;
      const qualPool = list.filter((x) => !x.isJunkOrDup && !x.isBookedDistrict).length;
      const dlQualCount = list.filter((x) => x.isDlQualified).length;
      const onboarded = list.filter((x) => x.isOnboarded).length;
      const deadCount = list.filter((x) => x.isDead).length;
      const firstBillValue = list.filter((x) => x.isOnboarded).reduce((a, x) => a + x.firstBillAmount, 0);
      const billedPartners = list.filter((x) => x.isOnboarded && x.firstBillAmount > 0);
      const adSpend = Number(spendLookup[source] ?? spendLookup[source.toLowerCase()] ?? 0) || 0;
      const speeds = list.map((x) => x.speedToLeadMins).filter((x): x is number => x !== null);

      return {
        source,
        raw_leads: rawLeads,
        junk_invalid_count: junkCount,
        junk_pct: rawLeads > 0 ? Math.round((junkCount / rawLeads) * 1000) / 10 : 0,
        booked_district_count: bookedCount,
        qualified_pool_count: qualPool,
        dl_qualified_pct: rawLeads > 0 ? Math.round((dlQualCount / rawLeads) * 1000) / 10 : 0,
        negotiating: list.filter((x) => x.isNegotiating).length,
        lpi_shared: list.filter((x) => x.isLpiShared).length,
        lpi_quoted_value: list.filter((x) => x.isLpiShared).reduce((a, x) => a + x.lpiTotal, 0),
        unresponsive_7x: list.filter((x) => x.isUnresponsive).length,
        dead_count: deadCount,
        dead_pct: rawLeads > 0 ? Math.round((deadCount / rawLeads) * 1000) / 10 : 0,
        onboarded_count: onboarded,
        raw_conv_pct: rawLeads > 0 ? Math.round((onboarded / rawLeads) * 10000) / 100 : 0,
        qual_conv_pct: qualPool > 0 ? Math.round((onboarded / qualPool) * 10000) / 100 : 0,
        first_bill_value: Math.round(firstBillValue * 100) / 100,
        avg_first_bill:
          billedPartners.length > 0
            ? Math.round((firstBillValue / billedPartners.length) * 100) / 100
            : 0,
        rev_per_100_leads: rawLeads > 0 ? Math.round(((firstBillValue * 100) / rawLeads) * 100) / 100 : 0,
        median_speed_to_lead_mins: speeds.length > 0 ? medianNumber(speeds) : null,
        ad_spend: adSpend,
        cost_per_lead: rawLeads > 0 ? Math.round((adSpend / rawLeads) * 100) / 100 : 0,
        cost_per_qualified: qualPool > 0 ? Math.round((adSpend / qualPool) * 100) / 100 : 0,
        cost_per_partner: onboarded > 0 ? Math.round((adSpend / onboarded) * 100) / 100 : 0,
        first_bill_roas: adSpend > 0 ? Math.round((firstBillValue / adSpend) * 100) / 100 : 0,
      };
    })
    .sort((a, b) => b.first_bill_value - a.first_bill_value || b.raw_leads - a.raw_leads);

  const stageWeights: Partial<Record<LeadStage, number>> = {
    Qualified: 0.15,
    'Price List / Sample Kit Sent': 0.3,
    'Pitching & Negotiation': 0.55,
    'Monopoly Reserved': 0.8,
  };
  const orderedStages: LeadStage[] = [
    'New',
    'Qualified',
    'Price List / Sample Kit Sent',
    'Pitching & Negotiation',
    'Monopoly Reserved',
    'Converted',
  ];
  const funnel_stages = orderedStages.map((st) => {
    const matches = enriched.filter((x) => x.lead.stage === st);
    return {
      stage: st,
      count: matches.length,
      median_days: medianNumber(matches.map((x) => x.daysInStage)),
      pipeline_value: Math.round(
        matches.reduce(
          (acc, x) => acc + (x.firstBillAmount > 0 ? x.firstBillAmount : x.lpiTotal > 0 ? x.lpiTotal : x.lead.expectedFirstOrderValue || 0),
          0,
        ),
      ),
    };
  });

  // District hotspots (>= 3 vacant inquiries)
  const distMap = new Map<string, { state: string; district: string; rows: EnrichedLocal[] }>();
  for (const x of enriched) {
    if (x.isBookedDistrict || !x.lead.district || !x.lead.state) continue;
    const key = `${x.lead.state.trim().toLowerCase()}::${x.lead.district.trim().toLowerCase()}`;
    const entry = distMap.get(key) || { state: x.lead.state.trim(), district: x.lead.district.trim(), rows: [] };
    entry.rows.push(x);
    distMap.set(key, entry);
  }
  const vacant_hotspots: SuperAdminVacantHotspotRow[] = Array.from(distMap.values())
    .filter((d) => d.rows.length >= 3)
    .map((d) => ({
      state: d.state,
      district: d.district,
      inquiry_count: d.rows.length,
      unique_firms: new Set(d.rows.map((r) => r.lead.phoneNormalized || r.lead.id)).size,
      top_source: d.rows[0].sourceName,
      pipeline_value: d.rows.reduce((a, r) => a + (r.lpiTotal > 0 ? r.lpiTotal : r.lead.expectedFirstOrderValue || 0), 0),
    }))
    .sort((a, b) => b.inquiry_count - a.inquiry_count)
    .slice(0, 25);

  const rawTotal = enriched.length;
  const junkTotal = enriched.filter((x) => x.isJunkOrDup).length;
  const bookedTotal = enriched.filter((x) => x.isBookedDistrict).length;
  const qualBaseTotal = enriched.filter((x) => !x.isJunkOrDup && !x.isBookedDistrict).length;
  const onboardedList = enriched.filter((x) => x.isOnboarded);
  const billedOnboarded = onboardedList.filter((x) => x.firstBillAmount > 0);
  const totalFirstBill = onboardedList.reduce((a, x) => a + x.firstBillAmount, 0);
  const totalAdSpend = by_source.reduce((a, s) => a + s.ad_spend, 0);
  const negList = enriched.filter((x) => x.isNegotiating);
  const lpiList = enriched.filter((x) => x.isLpiShared);
  const allSpeeds = enriched.map((x) => x.speedToLeadMins).filter((x): x is number => x !== null);
  const closedCount = deadList.length + onboardedList.length;

  const toAlertItem = (x: EnrichedLocal): SuperAdminCriticalAlertItem => ({
    id: x.lead.id,
    lead_code: x.lead.leadCode,
    firm_name: x.lead.firmName,
    state: x.lead.state ?? null,
    district: x.lead.district ?? null,
    executive: x.execName,
    phone_normalized: x.lead.phoneNormalized,
    consecutive_unanswered_streak: x.streak,
    days_in_stage: x.daysInStage,
    lpi_total: x.lpiTotal,
    expected_first_order_value: x.lead.expectedFirstOrderValue,
    latest_lpi_number: x.lpiNumber,
    latest_lpi_at: x.latestLpiAt,
    last_connected_at: x.lastConnectedAt,
  });

  const explorerRows: SuperAdminLeadExplorerRow[] = enriched
    .slice()
    .sort((a, b) => new Date(b.lead.createdAt).getTime() - new Date(a.lead.createdAt).getTime())
    .map((x) => ({
      id: x.lead.id,
      lead_code: x.lead.leadCode,
      firm_name: x.lead.firmName,
      contact_person: x.lead.contactPerson,
      phone_normalized: x.lead.phoneNormalized,
      state: x.lead.state ?? null,
      district: x.lead.district ?? null,
      city_town: x.lead.cityTown ?? null,
      source: x.sourceName,
      campaign_name: x.lead.campaignName ?? null,
      meta_campaign_name: x.lead.metaCampaignName ?? null,
      meta_ad_name: x.lead.metaAdName ?? null,
      executive: x.execName,
      license_readiness: x.lead.licenseReadiness,
      is_booked_district: x.isBookedDistrict,
      stage: x.lead.stage,
      days_old: x.daysOld,
      days_in_stage: x.daysInStage,
      consecutive_unanswered_streak: x.streak,
      last_connected_at: x.lastConnectedAt,
      last_call_disposition: x.lead.lastCallDisposition ?? null,
      speed_to_lead_mins: x.speedToLeadMins,
      lpi_number: x.lpiNumber,
      lpi_total: x.lpiTotal,
      first_bill_amount: x.firstBillAmount,
      first_bill_source: x.firstBillSource,
      dead_reason_category: x.deadCategory,
      dead_reason_code: x.deadCode,
      dead_note: x.lead.deadNote ?? null,
      lost_reason: x.lead.lostReason ?? null,
      demand_notes: x.lead.demandNotes ?? null,
      duplicate_of_lead_id: x.lead.duplicateOfLeadId ?? null,
      expected_first_order_value: x.lead.expectedFirstOrderValue,
      created_at: x.lead.createdAt,
    }));

  return {
    payload: {
      settings,
      summary: {
        raw_leads: rawTotal,
        unique_leads: enriched.filter((x) => !x.lead.duplicateOfLeadId).length,
        duplicate_junk_count: junkTotal,
        dl_qualified_count: enriched.filter((x) => x.isDlQualified).length,
        dl_qualified_pct: rawTotal > 0 ? Math.round((enriched.filter((x) => x.isDlQualified).length / rawTotal) * 1000) / 10 : 0,
        booked_district_count: bookedTotal,
        qualified_base_count: qualBaseTotal,
        unassigned_count: enriched.filter((x) => x.execName === 'Unassigned' && !x.isDead && !x.isOnboarded).length,
        negotiating_count: negList.length,
        negotiating_value: negList.reduce((a, x) => a + (x.lpiTotal > 0 ? x.lpiTotal : x.lead.expectedFirstOrderValue || 0), 0),
        negotiating_avg_days:
          negList.length > 0 ? Math.round((negList.reduce((a, x) => a + x.daysInStage, 0) / negList.length) * 10) / 10 : 0,
        negotiating_stalled_count: enriched.filter((x) => x.isStalled).length,
        lpi_shared_count: lpiList.length,
        lpi_quoted_value: lpiList.reduce((a, x) => a + x.lpiTotal, 0),
        lpi_expiring_count: enriched.filter((x) => x.isLpiExpiring).length,
        lpi_to_order_pct:
          lpiList.length > 0 ? Math.round((lpiList.filter((x) => x.isOnboarded).length / lpiList.length) * 1000) / 10 : 0,
        unresponsive_count: enriched.filter((x) => x.isUnresponsive).length,
        dead_count: deadList.length,
        dead_pct_of_closed: closedCount > 0 ? Math.round((deadList.length / closedCount) * 1000) / 10 : 0,
        dead_lost_lpi_value: deadList.reduce((a, x) => a + x.lpiTotal, 0),
        onboarded_count: onboardedList.length,
        total_first_bill_value: Math.round(totalFirstBill * 100) / 100,
        avg_first_bill: billedOnboarded.length > 0 ? Math.round((totalFirstBill / billedOnboarded.length) * 100) / 100 : 0,
        raw_conversion_pct: rawTotal > 0 ? Math.round((onboardedList.length / rawTotal) * 10000) / 100 : 0,
        qualified_conversion_pct: qualBaseTotal > 0 ? Math.round((onboardedList.length / qualBaseTotal) * 10000) / 100 : 0,
        median_speed_to_lead_mins: allSpeeds.length > 0 ? medianNumber(allSpeeds) : null,
        weighted_pipeline_forecast: Math.round(
          enriched
            .filter((x) => !x.isDead && !x.isOnboarded)
            .reduce(
              (acc, x) =>
                acc +
                (x.lpiTotal > 0 ? x.lpiTotal : x.lead.expectedFirstOrderValue || 0) *
                  (stageWeights[x.lead.stage] || 0),
              0,
            ),
        ),
        total_ad_spend: totalAdSpend,
        overall_roas: totalAdSpend > 0 ? Math.round((totalFirstBill / totalAdSpend) * 100) / 100 : 0,
        cost_per_partner: onboardedList.length > 0 ? Math.round((totalAdSpend / onboardedList.length) * 100) / 100 : 0,
        top_dead_reason_code: deadReasons[0]?.reason_code ?? null,
        price_skew_flag: anomalies.priceSkewFlag,
      },
      by_executive,
      by_source,
      funnel_stages,
      dead_autopsy: {
        total_dead: deadList.length,
        price_skew_flag: anomalies.priceSkewFlag,
        price_pct_of_commercial: anomalies.pricePctOfCommercial,
        reasons: deadReasons,
      },
      district_demand: {
        booked_inquiries: bookedTotal,
        vacant_inquiries: enriched.filter((x) => !x.isBookedDistrict && Boolean(x.lead.district)).length,
        vacant_hotspots,
      },
      critical_alerts: {
        unresponsive_7x: enriched
          .filter((x) => x.isUnresponsive)
          .sort((a, b) => b.streak - a.streak || b.lpiTotal - a.lpiTotal)
          .slice(0, 15)
          .map(toAlertItem),
        stalled_negotiations: enriched
          .filter((x) => x.isStalled)
          .sort((a, b) => b.daysInStage - a.daysInStage || b.lpiTotal - a.lpiTotal)
          .slice(0, 15)
          .map(toAlertItem),
        expiring_lpis: enriched
          .filter((x) => x.isLpiExpiring)
          .slice(0, 15)
          .map(toAlertItem),
      },
      filter_options: {
        executives: Array.from(new Set(enriched.map((x) => x.execName))).sort(),
        sources: Array.from(new Set(enriched.map((x) => x.sourceName))).sort(),
        states: Array.from(new Set(enriched.map((x) => x.lead.state).filter((s): s is string => Boolean(s && s.trim())))).sort(),
      },
    },
    explorerRows,
  };
}

export function exportLeadIntelligenceCsv(rows: SuperAdminLeadExplorerRow[], filename = 'madrosc-lead-intelligence.csv'): void {
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const header = [
    'Lead Code',
    'Firm Name',
    'Contact',
    'Territory',
    'Source',
    'Campaign',
    'Executive',
    'License Readiness',
    'District Status',
    'Stage',
    'Age (Days)',
    'Unanswered Streak',
    'LPI No.',
    'LPI Value (INR)',
    'First Bill Value (INR)',
    'First Bill Source',
    'Dead Category',
    'Dead Reason',
    'Notes',
  ];
  const lines = rows.map((r) => [
    r.lead_code,
    r.firm_name,
    r.contact_person,
    formatIndianLocationClean(r.city_town, r.district, r.state),
    r.source,
    r.meta_campaign_name || r.campaign_name || '',
    r.executive,
    r.license_readiness,
    r.is_booked_district ? 'Booked' : 'Vacant',
    r.stage === 'Lost' ? 'Dead / Lost' : r.stage,
    r.days_old,
    r.consecutive_unanswered_streak,
    r.lpi_number || '',
    r.lpi_total || 0,
    r.first_bill_amount || 0,
    r.first_bill_source || '',
    r.dead_reason_category || '',
    r.dead_reason_code ? getDeadReasonMeta(r.dead_reason_code, r.dead_reason_category).label : r.lost_reason || '',
    r.dead_note || r.demand_notes || '',
  ]);

  const csv = [header.map(esc).join(','), ...lines.map((row) => row.map(esc).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
