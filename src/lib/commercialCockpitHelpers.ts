import type { FranchisePartner, TerritoryPerformance } from '../components/crm-dashboard/types';

const SMALL_WORDS = new Set(['and', 'of', 'the']);
const UPPER_ACRONYMS = new Set(['UP', 'MP', 'HP', 'AP', 'JK', 'UK', 'UT', 'NCT', 'DL', 'TN', 'WB', 'MH', 'RJ', 'GJ', 'KA', 'KL', 'HR', 'PB', 'BR', 'JH', 'OD', 'CG', 'GA', 'AS', 'TR', 'ML', 'MN', 'MZ', 'NL', 'AR', 'SK']);
const STATE_ABBR_LOWER = new Set(['up', 'mp', 'hp', 'ap', 'jk', 'uk', 'ut', 'nct', 'wb', 'mh', 'rj', 'gj', 'ka', 'kl', 'hr', 'pb', 'br', 'jh', 'od', 'cg', 'ga', 'as', 'tr', 'ml', 'mn', 'mz', 'nl', 'ar', 'sk']);

function capitalizeWordPart(part: string, isFirstWord: boolean): string {
  if (!part) return '';
  const bare = part.replace(/[()]/g, '');
  const lower = bare.toLowerCase();
  const upper = bare.toUpperCase();
  if (!isFirstWord && SMALL_WORDS.has(lower)) {
    return part.toLowerCase();
  }
  if (bare.length === 2 && (STATE_ABBR_LOWER.has(lower) || (UPPER_ACRONYMS.has(upper) && part === part.toUpperCase()))) {
    return part.toUpperCase();
  }
  return part.charAt(0).toUpperCase() + part.slice(1).toLowerCase();
}

/**
 * Cleanly normalizes raw territory/state strings without mutating raw DB records.
 * Examples:
 *  - "Telangana." + "telangana " -> "Telangana"
 *  - "patna" -> "Patna"
 *  - "ujjain" -> "Ujjain"
 *  - "kota/jhalawar" -> "Kota/Jhalawar"
 *  - "Deoria up" -> "Deoria UP"
 *  - "baripura kolkata" -> "Baripura Kolkata"
 *  - "jammu  and kashmir," -> "Jammu and Kashmir"
 *  - "" / null -> "Unspecified"
 */
export function normalizeTerritoryName(raw: string | null | undefined): string {
  if (!raw) return 'Unspecified';
  const cleaned = String(raw)
    .replace(/\u00A0/g, ' ')
    .replace(/[,.;:/\\\-_]+$/g, '')
    .replace(/^[,.;:/\\\-_]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return 'Unspecified';

  return cleaned
    .split(' ')
    .map((word, idx) => {
      if (word.includes('/')) {
        return word
          .split('/')
          .map((part, pIdx) => capitalizeWordPart(part, idx === 0 && pIdx === 0))
          .join('/');
      }
      if (word.includes('&')) {
        return word
          .split('&')
          .map((part, pIdx) => capitalizeWordPart(part, idx === 0 && pIdx === 0))
          .join('&');
      }
      return capitalizeWordPart(word, idx === 0);
    })
    .join(' ');
}

/**
 * Computes projected End-of-Month (EOM) Run-Rate cleanly from MTD billed sales.
 * Safe against Day 0/1, month-end, zero/negative values.
 */
export function computeEomRunRate(
  billedMtd: number,
  dayOfMonth: number,
  daysInMonth: number,
): number {
  const safeBilled = Number.isFinite(billedMtd) && billedMtd > 0 ? billedMtd : 0;
  const safeTotalDays = Number.isFinite(daysInMonth) && daysInMonth > 0 ? Math.round(daysInMonth) : 30;
  const safeDay = Number.isFinite(dayOfMonth) && dayOfMonth > 0 ? Math.min(Math.round(dayOfMonth), safeTotalDays) : 1;
  if (safeBilled === 0) return 0;
  return Math.round((safeBilled / safeDay) * safeTotalDays);
}

/**
 * Filters out zero-activity / zero-target matrix rows while returning exact hidden count.
 */
export function filterActiveMatrixRows<T>(
  rows: T[],
  isActive: (row: T) => boolean,
  hideZeroRows: boolean,
): { visible: T[]; hiddenCount: number } {
  if (!hideZeroRows) {
    return { visible: rows, hiddenCount: 0 };
  }
  const visible: T[] = [];
  let hiddenCount = 0;
  for (const row of rows) {
    if (isActive(row)) visible.push(row);
    else hiddenCount += 1;
  }
  return { visible, hiddenCount };
}

/**
 * Groups franchise partners by normalized territory name so duplicates like
 * "Telangana" and "Telangana." merge accurately into a single row.
 */
export function aggregateNormalizedTerritories(
  partners: FranchisePartner[],
  scopedMonthlyTarget: number,
): TerritoryPerformance[] {
  const byKey = new Map<
    string,
    {
      displayName: string;
      rawSet: Set<string>;
      billed: number;
      baseline: number;
      overdue: number;
      count: number;
    }
  >();

  for (const p of partners) {
    const normalized = normalizeTerritoryName(p.territory);
    const key = normalized.toLowerCase();
    const existing = byKey.get(key) || {
      displayName: normalized,
      rawSet: new Set<string>(),
      billed: 0,
      baseline: 0,
      overdue: 0,
      count: 0,
    };
    if (p.territory) existing.rawSet.add(p.territory);
    existing.billed += Number(p.billedThisMonth) || 0;
    existing.baseline += Number(p.avg6MoSales) || 0;
    existing.overdue += Number(p.overdueAmount) || 0;
    existing.count += 1;
    byKey.set(key, existing);
  }

  const totalStateBaseline = Array.from(byKey.values()).reduce((s, e) => s + e.baseline, 0);

  return Array.from(byKey.values()).map((e) => {
    const hasTargetBasis = totalStateBaseline > 0 && e.baseline > 0;
    const allocatedTarget = hasTargetBasis
      ? Math.round(scopedMonthlyTarget * (e.baseline / totalStateBaseline))
      : null;
    const targetPct = allocatedTarget && allocatedTarget > 0 ? (e.billed / allocatedTarget) * 100 : null;
    const gap = allocatedTarget !== null ? e.billed - allocatedTarget : null;

    return {
      state: e.displayName,
      rawTerritories: Array.from(e.rawSet),
      billed: e.billed,
      allocatedTarget,
      targetPct,
      gap,
      overdueReceivables: e.overdue,
      accountCount: e.count,
    };
  });
}
