import type { FranchisePartner } from '../components/crm-dashboard/types';

export type ZeroBilledSegment =
  | 'all'
  | 'silent-30-89'
  | 'due-soon'
  | 'active-prev-month'
  | 'overdue-blocked'
  | 'dormant-90'
  | 'never-ordered';

export type ZeroBilledSortPreset = 'risk' | 'overdue' | 'silent' | 'followup';

export interface ZeroBilledCounts {
  all: number;
  'silent-30-89': number;
  'due-soon': number;
  'active-prev-month': number;
  'overdue-blocked': number;
  'dormant-90': number;
  'never-ordered': number;
}

export interface ZeroBilledSummary {
  counts: ZeroBilledCounts;
  baselineAtRiskMonthly: number;
  overdueBlockedValue: number;
  staleCachedMtdCount: number;
}

/**
 * Derive authoritative current-month billed total for a partner from reconciled dated orders.
 * Prevents stale cached `customers.sales_this_month` from leaking previous-month billing
 * into a new calendar month (e.g., Dec 2026 showing as Jan 2027 MTD on Jan 1).
 */
export function resolvePartnerCurrentMtd(params: {
  cachedSalesThisMonth: number;
  cachedLastOrderDate?: string | null;
  reconciledOrdersCount: number;
  ledgerCurrentMtd: number;
  monthStart: Date;
  cutoffEnd: Date;
}): {
  billedThisMonth: number;
  usedCachedFallback: boolean;
  staleCachedDiffers: boolean;
} {
  const cached = Math.max(0, Number(params.cachedSalesThisMonth) || 0);
  const ledger = Math.max(0, Math.round(Number(params.ledgerCurrentMtd) || 0));

  if (params.reconciledOrdersCount > 0) {
    return {
      billedThisMonth: ledger,
      usedCachedFallback: false,
      staleCachedDiffers: Math.abs(cached - ledger) > 1,
    };
  }

  // No dated sales/invoice rows for this partner: only trust cached salesThisMonth
  // if cachedLastOrderDate explicitly falls inside [monthStart, cutoffEnd].
  if (cached > 0 && params.cachedLastOrderDate) {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(params.cachedLastOrderDate.trim());
    const d = match
      ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
      : new Date(params.cachedLastOrderDate);
    if (!Number.isNaN(d.getTime()) && d >= params.monthStart && d <= params.cutoffEnd) {
      return {
        billedThisMonth: Math.round(cached),
        usedCachedFallback: true,
        staleCachedDiffers: false,
      };
    }
  }

  return {
    billedThisMonth: 0,
    usedCachedFallback: false,
    staleCachedDiffers: cached > 1,
  };
}

/**
 * Evaluate whether a non-Dead partner with real prior billing is a Silent Churn risk.
 * Removes the old hardcoded ₹50,000/month floor that hid Bronze/Silver churning accounts.
 */
export function isPartnerSilentChurnRisk(params: {
  tier?: string | null;
  cohort: 'Scaling' | 'Steady' | 'Slipping' | 'At-Risk';
  daysSinceLastOrder: number | null;
  rolling3mAvg: number;
  avg6MoSales: number;
  hasAnyDatedOrder: boolean;
}): boolean {
  if (params.tier === 'Dead') return false;
  const hasHistory =
    params.hasAnyDatedOrder || params.rolling3mAvg > 0 || params.avg6MoSales > 0;
  if (!hasHistory) return false;
  if (params.cohort === 'Slipping') return true;
  return (
    params.cohort === 'At-Risk' &&
    params.daysSinceLastOrder !== null &&
    params.daysSinceLastOrder >= 30
  );
}

export function getPartnerBaselineMonthly(p: FranchisePartner): number {
  return Math.max(0, Number(p.rolling3mAvg) || Number(p.avg6MoSales) || 0);
}

export function matchesZeroBilledSegment(
  p: FranchisePartner,
  segment: ZeroBilledSegment,
): boolean {
  if (p.billedThisMonth > 0) return false;
  const d = p.daysSinceLastOrder;
  switch (segment) {
    case 'all':
      return true;
    case 'silent-30-89':
      return d !== null && d >= 30 && d < 90;
    case 'due-soon':
      return d !== null && d < 30;
    case 'active-prev-month':
      return (p.prevMonthBilled ?? 0) > 0;
    case 'overdue-blocked':
      return p.overdueAmount > 0 || Boolean(p.hasCreditHold);
    case 'dormant-90':
      return d !== null && d >= 90;
    case 'never-ordered':
      return d === null;
    default:
      return true;
  }
}

export function computeZeroBilledSummary(partners: FranchisePartner[]): ZeroBilledSummary {
  const zeroList = partners.filter((p) => p.billedThisMonth <= 0);
  const counts: ZeroBilledCounts = {
    all: zeroList.length,
    'silent-30-89': 0,
    'due-soon': 0,
    'active-prev-month': 0,
    'overdue-blocked': 0,
    'dormant-90': 0,
    'never-ordered': 0,
  };
  let baselineAtRiskMonthly = 0;
  let overdueBlockedValue = 0;
  let staleCachedMtdCount = 0;

  for (const p of partners) {
    if ((p.staleCachedMtdAmount ?? 0) > 1 && Math.abs((p.staleCachedMtdAmount ?? 0) - p.billedThisMonth) > 1) {
      staleCachedMtdCount += 1;
    }
  }

  for (const p of zeroList) {
    baselineAtRiskMonthly += getPartnerBaselineMonthly(p);
    if (p.overdueAmount > 0 || p.hasCreditHold) {
      counts['overdue-blocked'] += 1;
      overdueBlockedValue += Math.max(0, p.overdueAmount);
    }
    if ((p.prevMonthBilled ?? 0) > 0) counts['active-prev-month'] += 1;
    if (p.daysSinceLastOrder === null) counts['never-ordered'] += 1;
    else if (p.daysSinceLastOrder < 30) counts['due-soon'] += 1;
    else if (p.daysSinceLastOrder < 90) counts['silent-30-89'] += 1;
    else counts['dormant-90'] += 1;
  }

  return {
    counts,
    baselineAtRiskMonthly: Math.round(baselineAtRiskMonthly),
    overdueBlockedValue: Math.round(overdueBlockedValue),
    staleCachedMtdCount,
  };
}

export function sortZeroBilledPartners(
  partners: FranchisePartner[],
  preset: ZeroBilledSortPreset,
): FranchisePartner[] {
  return [...partners].sort((a, b) => {
    if (preset === 'risk') {
      return (
        getPartnerBaselineMonthly(b) - getPartnerBaselineMonthly(a) ||
        b.overdueAmount - a.overdueAmount ||
        (b.daysSinceLastOrder ?? -1) - (a.daysSinceLastOrder ?? -1)
      );
    }
    if (preset === 'overdue') {
      return b.overdueAmount - a.overdueAmount || b.outstanding - a.outstanding;
    }
    if (preset === 'silent') {
      const ad = a.daysSinceLastOrder ?? -1;
      const bd = b.daysSinceLastOrder ?? -1;
      return bd - ad || getPartnerBaselineMonthly(b) - getPartnerBaselineMonthly(a);
    }
    // followup (earliest overdue callback first)
    const at = a.nextDueDate ? new Date(a.nextDueDate).getTime() : Number.MAX_SAFE_INTEGER;
    const bt = b.nextDueDate ? new Date(b.nextDueDate).getTime() : Number.MAX_SAFE_INTEGER;
    return at - bt || b.overdueAmount - a.overdueAmount;
  });
}

export function formatShortMonthYear(dateStr: string | null | undefined): string | null {
  if (!dateStr) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr.trim());
  const d = match
    ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
    : new Date(dateStr);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
}

export function formatCleanTerritoryLabel(state?: string | null, district?: string | null): string {
  const s = (state || '').trim();
  const d = (district || '').trim();
  const cleanS = s && !/^unknown$/i.test(s) ? s : '';
  const cleanD = d && !/^unknown$/i.test(d) ? d : '';
  if (cleanD && cleanS) {
    if (cleanS.toLowerCase().includes(cleanD.toLowerCase())) return cleanS;
    if (cleanD.toLowerCase().includes(cleanS.toLowerCase())) return cleanD;
    return `${cleanD}, ${cleanS}`;
  }
  return cleanD || cleanS || 'Unspecified';
}
