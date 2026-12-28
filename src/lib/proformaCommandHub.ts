/**
 * Pure domain helpers for Marg-Style Proforma Command Hub v2:
 * - Register date-window presets & validity/expiry status computation
 * - Party/Territory display deduplication ("BHAGALPUR BIHAR, BHAGALPUR BIHAR" -> "Bhagalpur, Bihar")
 * - Register search, status pill filtering & summary KPIs
 * - Cancellation reason validation & revision tracking
 * - Super-Admin-only deletion & strict trade-secret margin visibility guard
 * - SKU + Party Last 3 historical deals lookup (Alt+L popover)
 */

import type { Customer, Invoice, Lead, LeadProforma, ProformaStatus } from '../types';
import { normProductKey, resolveProformaWorkspace, type ProformaWorkspaceMode } from './partnerProforma';

export type ProformaDatePreset = 'today' | '7d' | 'this_month' | 'all' | 'custom';
export type ProformaRegisterStatusFilter =
  | 'All'
  | 'Draft'
  | 'Sent'
  | 'Accepted'
  | 'Converted'
  | 'Expiring'
  | 'Cancelled';

export interface RegisterDateBounds {
  preset: ProformaDatePreset;
  fromDate: string; // YYYY-MM-DD or ''
  toDate: string; // YYYY-MM-DD or ''
  fromMs: number | null;
  toMs: number | null;
  fromIso: string | null;
  toIso: string | null;
}

export interface ProformaValidityInfo {
  validUntilDateStr: string;
  validUntilMs: number;
  hoursRemaining: number;
  isExpired: boolean;
  isExpiringSoon: boolean;
  label: string;
}

export interface ProformaRegisterSummary {
  raisedCount: number;
  raisedValue: number;
  openCount: number;
  openValue: number;
  acceptedCount: number;
  acceptedValue: number;
  convertedCount: number;
  convertedValue: number;
  convertedWithMargBillCount: number;
  conversionRatePct: number;
  expiringSoonCount: number;
  expiredCount: number;
  cancelledCount: number;
}

export interface SkuHistoricalDeal {
  source: 'Invoice' | 'Proforma';
  refNo: string;
  date: string;
  rate: number;
  qty: number;
  mrp: number;
  discountPct: number;
  status?: string;
}

const INDIAN_STATES_CANONICAL = [
  'Andaman and Nicobar Islands',
  'Andhra Pradesh',
  'Arunachal Pradesh',
  'Assam',
  'Bihar',
  'Chandigarh',
  'Chhattisgarh',
  'Dadra and Nagar Haveli and Daman and Diu',
  'Delhi',
  'Goa',
  'Gujarat',
  'Haryana',
  'Himachal Pradesh',
  'Jammu and Kashmir',
  'Jammu & Kashmir',
  'Jharkhand',
  'Karnataka',
  'Kerala',
  'Ladakh',
  'Lakshadweep',
  'Madhya Pradesh',
  'Maharashtra',
  'Manipur',
  'Meghalaya',
  'Mizoram',
  'Nagaland',
  'Odisha',
  'Orissa',
  'Puducherry',
  'Pondicherry',
  'Punjab',
  'Rajasthan',
  'Sikkim',
  'Tamil Nadu',
  'Telangana',
  'Tripura',
  'Uttar Pradesh',
  'Uttarakhand',
  'West Bengal',
].sort((a, b) => b.length - a.length);

export const PROFORMA_INDIAN_STATES = [...INDIAN_STATES_CANONICAL].sort((a, b) =>
  a.localeCompare(b),
);

export interface UnlistedProspectDraft {
  firmName: string;
  city: string;
  state: string;
  phone: string;
  gstin?: string;
}

const SPELLING_FIXES: Record<string, string> = {
  'west godavri': 'West Godavari',
  'east godavri': 'East Godavari',
  vijaywada: 'Vijayawada',
  kolkatta: 'Kolkata',
  banglore: 'Bengaluru',
  hydrabad: 'Hyderabad',
  ahemdabad: 'Ahmedabad',
  gujrat: 'Gujarat',
  luckhnow: 'Lucknow',
  gaziabad: 'Ghaziabad',
  orissa: 'Odisha',
  pondicherry: 'Puducherry',
};

const INDIAN_STATE_ABBRS = new Set([
  'UP', 'MP', 'HP', 'UK', 'AP', 'TN', 'WB', 'JK', 'J&K',
  'HR', 'PB', 'RJ', 'GJ', 'MH', 'KA', 'KL', 'GA', 'BR',
  'JH', 'OD', 'OR', 'CG', 'TS', 'AS', 'DL', 'CH', 'PY',
  'LD', 'AN', 'SK', 'MN', 'ML', 'MZ', 'NL', 'TR', 'AR', 'DD',
]);

function toTitleCaseLocation(raw: string): string {
  const clean = raw.replace(/[.,;:\s]+$/g, '').replace(/\s+/g, ' ').trim();
  if (!clean || /^unknown$/i.test(clean) || /^location unset$/i.test(clean)) return '';
  const upperWhole = clean.toUpperCase();
  if (INDIAN_STATE_ABBRS.has(upperWhole)) return upperWhole;
  const fixed = SPELLING_FIXES[clean.toLowerCase()];
  if (fixed) return fixed;
  return clean
    .split(/\s+/)
    .map((w) => {
      if (w === '&') return '&';
      if (INDIAN_STATE_ABBRS.has(w.toUpperCase()) && w.length >= 2 && w === w.toUpperCase()) {
        return w.toUpperCase();
      }
      return w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
    })
    .join(' ');
}

function splitEmbeddedStateSuffix(token: string): [string, string] {
  const trimmed = token.replace(/[.,;:\s]+$/g, '').replace(/\s+/g, ' ').trim();
  const lower = trimmed.toLowerCase();
  for (const state of INDIAN_STATES_CANONICAL) {
    const sLow = state.toLowerCase();
    if (lower === sLow) {
      return ['', state];
    }
    if (lower.endsWith(` ${sLow}`)) {
      const prefix = trimmed.slice(0, trimmed.length - state.length).trim();
      if (prefix) {
        return [toTitleCaseLocation(prefix), state];
      }
    }
  }
  const tokens = trimmed.split(/\s+/);
  if (tokens.length >= 2) {
    const lastUpper = tokens[tokens.length - 1].toUpperCase();
    if (INDIAN_STATE_ABBRS.has(lastUpper)) {
      const prefix = tokens.slice(0, -1).join(' ').trim();
      if (prefix) {
        return [toTitleCaseLocation(prefix), lastUpper];
      }
    }
  }
  return [toTitleCaseLocation(trimmed), ''];
}

/**
 * Normalizes and deduplicates Partner Territory / Location strings cleanly.
 * Examples:
 * - ("BHAGALPUR BIHAR, BHAGALPUR BIHAR", "") => "Bhagalpur, Bihar"
 * - ("KOLKATA", "KOLKATA") => "Kolkata"
 * - ("Bhagalpur", "Bihar") => "Bhagalpur, Bihar"
 */
export function formatProformaTerritory(
  districtOrCity?: string | null,
  state?: string | null,
  extraCity?: string | null,
  firmName?: string | null,
): string {
  const firmLow = (firmName || '').replace(/\s+/g, ' ').trim().toLowerCase();
  const rawChunks = [extraCity, districtOrCity, state]
    .filter((v): v is string => Boolean(v && v.trim()))
    .flatMap((v) => v.split(/[,|]+/))
    .map((v) => v.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  const orderedParts: string[] = [];
  const seenKeys = new Set<string>();

  const pushUnique = (val: string) => {
    const titled = toTitleCaseLocation(val);
    if (!titled) return;
    const key = titled.toLowerCase();
    if (firmLow && key === firmLow) return;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    orderedParts.push(titled);
  };

  for (const chunk of rawChunks) {
    if (firmLow && chunk.toLowerCase() === firmLow) continue;
    const [primaryPart, embeddedState] = splitEmbeddedStateSuffix(chunk);
    if (primaryPart) pushUnique(primaryPart);
    if (embeddedState) pushUnique(embeddedState);
  }

  // Collapse adjacent / duplicate state-or-city strings after splitting
  if (orderedParts.length === 0) return 'Territory unset';
  if (orderedParts.length >= 2) {
    // Keep Primary City/District + State (drop redundant 3rd part identical or subset)
    return `${orderedParts[0]}, ${orderedParts[orderedParts.length - 1] === orderedParts[0] ? '' : orderedParts.slice(1, 2).join(', ')}`.replace(/,\s*$/, '');
  }
  return orderedParts[0];
}

export function getProformaTerritoryFromRecord(
  p: Pick<LeadProforma, 'billToDistrict' | 'billToState' | 'billToAddress' | 'billToFirm'>,
): string {
  return formatProformaTerritory(p.billToDistrict, p.billToState, undefined, p.billToFirm);
}

export function getCustomerTerritoryFromRecord(
  c: Pick<Customer, 'district' | 'state' | 'city' | 'firmName' | 'name'>,
): string {
  return formatProformaTerritory(c.district || c.city, c.state, c.city, c.firmName || c.name);
}

export function getLeadTerritoryFromRecord(
  l: Pick<Lead, 'district' | 'state' | 'cityTown' | 'firmName'>,
): string {
  return formatProformaTerritory(l.district || l.cityTown, l.state, l.cityTown, l.firmName);
}

function toLocalYmd(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function startOfDayLocalMs(ymd: string): number | null {
  const m = ymd.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 0, 0, 0, 0).getTime();
}

function endOfDayLocalMs(ymd: string): number | null {
  const m = ymd.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 23, 59, 59, 999).getTime();
}

export function getRegisterDateBounds(
  preset: ProformaDatePreset,
  customFrom = '',
  customTo = '',
  referenceDate: Date = new Date(),
): RegisterDateBounds {
  if (preset === 'all') {
    return {
      preset,
      fromDate: '',
      toDate: '',
      fromMs: null,
      toMs: null,
      fromIso: null,
      toIso: null,
    };
  }

  let fromDate = '';
  let toDate = '';

  if (preset === 'today') {
    const todayStr = toLocalYmd(referenceDate);
    fromDate = todayStr;
    toDate = todayStr;
  } else if (preset === '7d') {
    const start = new Date(
      referenceDate.getFullYear(),
      referenceDate.getMonth(),
      referenceDate.getDate() - 6,
    );
    fromDate = toLocalYmd(start);
    toDate = toLocalYmd(referenceDate);
  } else if (preset === 'this_month') {
    const monthStart = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), 1);
    const monthEnd = new Date(referenceDate.getFullYear(), referenceDate.getMonth() + 1, 0);
    fromDate = toLocalYmd(monthStart);
    toDate = toLocalYmd(monthEnd);
  } else {
    fromDate = customFrom.trim();
    toDate = customTo.trim();
  }

  const fromMs = fromDate ? startOfDayLocalMs(fromDate) : null;
  const toMs = toDate ? endOfDayLocalMs(toDate) : null;

  return {
    preset,
    fromDate,
    toDate,
    fromMs,
    toMs,
    fromIso: fromMs != null ? new Date(fromMs).toISOString() : null,
    toIso: toMs != null ? new Date(toMs).toISOString() : null,
  };
}

export function getProformaValidityInfo(
  p: Pick<LeadProforma, 'createdAt' | 'validityDays' | 'status'>,
  referenceDate: Date = new Date(),
): ProformaValidityInfo {
  const createdMs = new Date(p.createdAt).getTime();
  const baseMs = Number.isNaN(createdMs) ? referenceDate.getTime() : createdMs;
  const baseDate = new Date(baseMs);
  const validityDays = Math.max(1, Number(p.validityDays) || 7);
  const validUntil = new Date(
    baseDate.getFullYear(),
    baseDate.getMonth(),
    baseDate.getDate() + validityDays,
    23,
    59,
    59,
    999,
  );
  const validUntilMs = validUntil.getTime();
  const validUntilDateStr = toLocalYmd(validUntil);
  const hoursRemaining = (validUntilMs - referenceDate.getTime()) / (1000 * 60 * 60);

  if (p.status === 'Converted' || p.status === 'Cancelled') {
    return {
      validUntilDateStr,
      validUntilMs,
      hoursRemaining,
      isExpired: false,
      isExpiringSoon: false,
      label: p.status === 'Converted' ? 'Converted' : 'Cancelled',
    };
  }

  const isExpired = p.status === 'Expired' || hoursRemaining < 0;
  const isExpiringSoon = !isExpired && hoursRemaining <= 48;

  let label = `Valid ${Math.max(1, Math.ceil(hoursRemaining / 24))}d`;
  if (isExpired) {
    label = 'Expired';
  } else if (hoursRemaining <= 24) {
    label = 'Expires today';
  } else if (isExpiringSoon) {
    label = 'Expiring soon';
  }

  return {
    validUntilDateStr,
    validUntilMs,
    hoursRemaining,
    isExpired,
    isExpiringSoon,
    label,
  };
}

export function matchesRegisterDateBounds(
  p: Pick<LeadProforma, 'createdAt'>,
  bounds: RegisterDateBounds,
): boolean {
  if (bounds.preset === 'all') return true;
  const ts = new Date(p.createdAt).getTime();
  if (Number.isNaN(ts)) return false;
  if (bounds.fromMs != null && ts < bounds.fromMs) return false;
  if (bounds.toMs != null && ts > bounds.toMs) return false;
  return true;
}

export function matchesRegisterStatusFilter(
  p: LeadProforma,
  filter: ProformaRegisterStatusFilter,
  referenceDate: Date = new Date(),
): boolean {
  if (filter === 'All') return true;
  const val = getProformaValidityInfo(p, referenceDate);
  if (filter === 'Draft') {
    return p.status === 'Draft' || p.status === 'Pending Approval';
  }
  if (filter === 'Sent') {
    return p.status === 'Sent' || p.status === 'Shared';
  }
  if (filter === 'Accepted') {
    return p.status === 'Accepted' || p.status === 'Approved';
  }
  if (filter === 'Converted') {
    return p.status === 'Converted';
  }
  if (filter === 'Cancelled') {
    return p.status === 'Cancelled';
  }
  if (filter === 'Expiring') {
    return val.isExpiringSoon || val.isExpired;
  }
  return true;
}

export function matchesRegisterSearch(p: LeadProforma, rawQuery: string): boolean {
  const q = rawQuery.trim().toLowerCase();
  if (!q) return true;
  const territory = getProformaTerritoryFromRecord(p).toLowerCase();
  if (
    p.proformaNumber.toLowerCase().includes(q) ||
    (p.billToFirm || '').toLowerCase().includes(q) ||
    (p.billToPhone || '').toLowerCase().includes(q) ||
    (p.margBillNo || '').toLowerCase().includes(q) ||
    territory.includes(q)
  ) {
    return true;
  }
  return (p.items || []).some(
    (it) =>
      (it.brandName || '').toLowerCase().includes(q) ||
      (it.composition || '').toLowerCase().includes(q),
  );
}

export function filterProformasForRegister(params: {
  proformas: LeadProforma[];
  workspaceMode?: ProformaWorkspaceMode;
  bounds: RegisterDateBounds;
  statusFilter: ProformaRegisterStatusFilter;
  searchQuery: string;
  referenceDate?: Date;
}): LeadProforma[] {
  const ref = params.referenceDate || new Date();
  return params.proformas
    .filter((p) => !p.deletedAt)
    .filter((p) => !params.workspaceMode || resolveProformaWorkspace(p) === params.workspaceMode)
    .filter((p) => matchesRegisterDateBounds(p, params.bounds))
    .filter((p) => matchesRegisterStatusFilter(p, params.statusFilter, ref))
    .filter((p) => matchesRegisterSearch(p, params.searchQuery))
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

export function computeRegisterSummary(
  proformasInDateWindow: LeadProforma[],
  referenceDate: Date = new Date(),
): ProformaRegisterSummary {
  let raisedCount = 0;
  let raisedValue = 0;
  let openCount = 0;
  let openValue = 0;
  let acceptedCount = 0;
  let acceptedValue = 0;
  let convertedCount = 0;
  let convertedValue = 0;
  let convertedWithMargBillCount = 0;
  let expiringSoonCount = 0;
  let expiredCount = 0;
  let cancelledCount = 0;

  for (const p of proformasInDateWindow) {
    if (p.deletedAt) continue;
    const val = getProformaValidityInfo(p, referenceDate);
    const gt = Number(p.grandTotal) || 0;
    raisedCount += 1;
    raisedValue += gt;

    if (p.status === 'Cancelled') {
      cancelledCount += 1;
      continue;
    }

    if (p.status === 'Converted') {
      convertedCount += 1;
      convertedValue += gt;
      if (p.margBillNo && p.margBillNo.trim()) {
        convertedWithMargBillCount += 1;
      }
      continue;
    }

    if (p.status === 'Accepted' || p.status === 'Approved') {
      acceptedCount += 1;
      acceptedValue += gt;
    }

    if (val.isExpired) {
      expiredCount += 1;
      continue;
    }

    if (val.isExpiringSoon) {
      expiringSoonCount += 1;
    }

    // Open quotes: Draft / Sent / Pending Approval / Accepted / Approved / Shared (non-expired)
    openCount += 1;
    openValue += gt;
  }

  const denominator = Math.max(0, raisedCount - cancelledCount);
  const conversionRatePct =
    denominator > 0 ? Math.round((convertedCount / denominator) * 1000) / 10 : 0;

  return {
    raisedCount,
    raisedValue,
    openCount,
    openValue,
    acceptedCount,
    acceptedValue,
    convertedCount,
    convertedValue,
    convertedWithMargBillCount,
    conversionRatePct,
    expiringSoonCount,
    expiredCount,
    cancelledCount,
  };
}

export function validateCancellationReason(reason: string): {
  valid: boolean;
  cleaned: string;
  error?: string;
} {
  const cleaned = reason.replace(/\s+/g, ' ').trim();
  if (cleaned.length < 5) {
    return {
      valid: false,
      cleaned,
      error: 'Cancellation reason must be at least 5 characters.',
    };
  }
  return { valid: true, cleaned };
}

export function getNextRevisionNumber(currentRevision?: number | null): number {
  return Math.max(1, Number(currentRevision) || 1) + 1;
}

export function canDeleteProformaPerm(isSuperAdmin: boolean): boolean {
  return Boolean(isSuperAdmin);
}

export function shouldShowMarginGuardrails(
  isSuperAdmin: boolean,
  showAdminCost: boolean,
): boolean {
  return Boolean(isSuperAdmin && showAdminCost);
}

export function resolveEffectiveRegisterStatus(
  p: Pick<LeadProforma, 'status' | 'createdAt' | 'validityDays'>,
  referenceDate: Date = new Date(),
): ProformaStatus {
  const val = getProformaValidityInfo(p, referenceDate);
  if (val.isExpired && p.status !== 'Converted' && p.status !== 'Cancelled') {
    return 'Expired';
  }
  return p.status;
}

/**
 * Finds up to the last 3 historical rates, quantities, and dates for a given SKU + Party/Lead
 * (Alt+L Marg ERP Deal History popover).
 * Strictly isolated by workspaceMode: 'acquisition' never inspects Partner CRM invoices or partner proformas.
 */
export function getSkuDealHistoryForClient(params: {
  workspaceMode?: ProformaWorkspaceMode;
  customerId?: string | null;
  leadId?: string | null;
  firmName?: string | null;
  productId?: string | null;
  brandName: string;
  invoices: Invoice[];
  proformas: LeadProforma[];
  excludeProformaId?: string | null;
  limit?: number;
}): SkuHistoricalDeal[] {
  const mode: ProformaWorkspaceMode = params.workspaceMode || 'partner_crm';
  const targetBrandKey = normProductKey(params.brandName);
  const targetFirmKey = (params.firmName || '').replace(/\s+/g, ' ').trim().toLowerCase();
  const limit = Math.max(1, params.limit || 3);
  const deals: SkuHistoricalDeal[] = [];

  if (mode === 'partner_crm' && params.customerId) {
    for (const inv of params.invoices || []) {
      if (inv.customerId !== params.customerId) continue;
      if (inv.reconciliationSource === 'SUPERSEDED_BY_MARG') continue;
      if (Array.isArray(inv.lineItems) && inv.lineItems.length > 0) {
        for (const li of inv.lineItems) {
          const matchesId = Boolean(params.productId && li.productId === params.productId);
          const itemKey = normProductKey(li.brandName || '');
          const matchesName = Boolean(targetBrandKey && itemKey && itemKey === targetBrandKey);
          if (!matchesId && !matchesName) continue;
          const rate = Number(li.rate) || 0;
          if (rate <= 0) continue;
          deals.push({
            source: 'Invoice',
            refNo: inv.invoiceNo || 'Invoice',
            date: inv.date || '',
            rate,
            qty: Number(li.qty) || 0,
            mrp: 0,
            discountPct: Number(li.discountPct) || 0,
          });
        }
      } else {
        for (const item of inv.items || []) {
          const itemKey = normProductKey(item.productName || '');
          const matchesName = Boolean(targetBrandKey && itemKey && itemKey === targetBrandKey);
          if (!matchesName) continue;
          const rate = Number(item.rate) || 0;
          if (rate <= 0) continue;
          deals.push({
            source: 'Invoice',
            refNo: inv.invoiceNo || 'Invoice',
            date: inv.date || '',
            rate,
            qty: Number(item.quantity) || 0,
            mrp: 0,
            discountPct: 0,
          });
        }
      }
    }
  }

  for (const pf of params.proformas || []) {
    if (pf.deletedAt || pf.status === 'Cancelled') continue;
    if (resolveProformaWorkspace(pf) !== mode) continue;
    if (params.excludeProformaId && pf.id === params.excludeProformaId) continue;

    if (mode === 'acquisition') {
      const sameLead = Boolean(params.leadId && pf.leadId === params.leadId);
      const sameUnlistedFirm = Boolean(
        !params.leadId &&
          !pf.leadId &&
          targetFirmKey &&
          (pf.billToFirm || '').replace(/\s+/g, ' ').trim().toLowerCase() === targetFirmKey,
      );
      if (!sameLead && !sameUnlistedFirm) continue;
    } else {
      const sameCust = Boolean(params.customerId && pf.customerId === params.customerId);
      const sameFirm = Boolean(
        !params.customerId &&
          targetFirmKey &&
          (pf.billToFirm || '').replace(/\s+/g, ' ').trim().toLowerCase() === targetFirmKey,
      );
      if (!sameCust && !sameFirm) continue;
    }

    for (const item of pf.items || []) {
      const matchesId = Boolean(params.productId && item.productId === params.productId);
      const matchesName = Boolean(targetBrandKey && normProductKey(item.brandName) === targetBrandKey);
      if (!matchesId && !matchesName) continue;
      const rate = Number(item.appliedRate) || 0;
      if (rate <= 0) continue;
      deals.push({
        source: 'Proforma',
        refNo: pf.proformaNumber,
        date: pf.createdAt || '',
        rate,
        qty: Number(item.qty) || 0,
        mrp: Number(item.mrp) || 0,
        discountPct: Number(item.discountPct) || 0,
        status: pf.status,
      });
    }
  }

  return deals
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
    .slice(0, limit);
}
