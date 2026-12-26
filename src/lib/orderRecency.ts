/**
 * Single source of truth for null-safe partner order recency parsing,
 * IST-aligned day calculation, formatting, sorting, and retention guards.
 *
 * CRITICAL INVARIANT:
 *   null  => partner has NO valid historical billed order date ("Never ordered").
 *   0     => partner's latest valid billed order was today.
 *   > 0   => exact whole calendar days elapsed since latest valid billed order.
 */

export type OrderRecencyStyle = 'short' | 'long' | 'plain' | 'silent';

/**
 * Safely converts an unknown DB/CSV value to non-negative integer days or null.
 * Never coerces null/undefined/""/invalid strings to 0.
 */
export function parseNullableDays(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || parsed < 0) return null;
    return Math.round(parsed);
  }
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw) || raw < 0) return null;
    return Math.round(raw);
  }
  return null;
}

function getIstCalendarDayMs(date: Date): number {
  const isoIst = date.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const [y, m, d] = isoIst.split('-').map(Number);
  return Date.UTC(y, (m || 1) - 1, d || 1);
}

/**
 * Computes whole IST calendar days since a validated order date string.
 * - Missing/empty/invalid date => null (NEVER 0 or 999).
 * - Today's date => 0.
 * - Future clock-skew date (when valid) => 0.
 */
export function computeDaysSinceOrderDate(
  lastOrderDate: string | null | undefined,
  now: Date = new Date(),
): number | null {
  if (!lastOrderDate || typeof lastOrderDate !== 'string') return null;
  const trimmed = lastOrderDate.trim();
  if (!trimmed) return null;

  let orderDate: Date;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    orderDate = new Date(`${trimmed}T00:00:00+05:30`);
  } else {
    orderDate = new Date(trimmed);
  }
  if (Number.isNaN(orderDate.getTime())) return null;

  const todayMs = getIstCalendarDayMs(now);
  const orderMs = getIstCalendarDayMs(orderDate);
  const diffDays = Math.round((todayMs - orderMs) / 86_400_000);
  return Math.max(0, diffDays);
}

/**
 * Human-readable order recency display helper.
 * - null/undefined/NaN => "Never ordered"
 * - 0 => "Ordered today"
 * - > 0 => "{days}d ago" (short) | "{days}d since order" (long) | "{days} days" (plain) | "{days}d silent" (silent)
 */
export function formatOrderRecency(
  days: number | null | undefined,
  style: OrderRecencyStyle = 'short',
): string {
  if (days === null || days === undefined || !Number.isFinite(days) || days < 0) {
    return 'Never ordered';
  }
  const whole = Math.round(days);
  if (whole === 0) return 'Ordered today';
  if (style === 'long') return `${whole}d since order`;
  if (style === 'plain') return `${whole} days`;
  if (style === 'silent') return `${whole}d silent`;
  return `${whole}d ago`;
}

/**
 * True ONLY when a real order exists within `maxDays`.
 * Accounts with null daysSinceLastOrder (never ordered) are NEVER counted as active/retained.
 */
export function isRecentlyActiveByOrder(
  days: number | null | undefined,
  maxDays: number,
): boolean {
  return typeof days === 'number' && Number.isFinite(days) && days >= 0 && days <= maxDays;
}

/**
 * Deterministic numeric sort comparator placing null recency values at the end.
 */
export function compareRecency(
  a: number | null | undefined,
  b: number | null | undefined,
  direction: 'asc' | 'desc' = 'desc',
): number {
  const aValid = typeof a === 'number' && Number.isFinite(a);
  const bValid = typeof b === 'number' && Number.isFinite(b);
  if (!aValid && !bValid) return 0;
  if (!aValid) return 1;
  if (!bValid) return -1;
  return direction === 'asc' ? (a as number) - (b as number) : (b as number) - (a as number);
}
