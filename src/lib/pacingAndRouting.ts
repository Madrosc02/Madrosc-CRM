import type { Customer, Sale } from '../types'
import { getEnterpriseSettings } from './workspace'

export interface SeasonalPacingResult {
  targetToDate: number
  linearTargetToDate: number
  seasonalSharePct: number
  pacingModeLabel: string
  note: string
}

function parseLocalDate(dateStr: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr)
  if (match) {
    return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  }
  return new Date(dateStr)
}

/**
 * Standard Indian PCD Pharma day-of-month cumulative share:
 * - Days 1–10: 40% (early-month stockist replenishment)
 * - Days 11–20: 22% (mid-month trough)
 * - Days 21–end: 38% (month-end scheme & target closing)
 */
export function getPcdBaselineCumulativeShare(dayOfMonth: number, daysInMonth: number): number {
  const safeDays = Math.max(28, daysInMonth)
  const d = Math.max(1, Math.min(dayOfMonth, safeDays))
  const weights = getEnterpriseSettings().targets.seasonalWeights
  const sum = weights.days1to10Pct + weights.days11to20Pct + weights.days21toEndPct
  const w1 = sum > 0 ? weights.days1to10Pct / sum : 0.4
  const w2 = sum > 0 ? weights.days11to20Pct / sum : 0.22
  const w3 = sum > 0 ? weights.days21toEndPct / sum : 0.38

  if (d <= 10) {
    return (w1 * d) / 10
  }
  if (d <= 20) {
    return w1 + (w2 * (d - 10)) / 10
  }
  const closingDays = Math.max(1, safeDays - 20)
  return w1 + w2 + (w3 * (d - 20)) / closingDays
}

export function computeSeasonalPacingTarget(
  sales: Sale[],
  monthlyTarget: number,
  cutoffEnd: Date,
): SeasonalPacingResult {
  const dayOfMonth = cutoffEnd.getDate()
  const daysInMonth = new Date(cutoffEnd.getFullYear(), cutoffEnd.getMonth() + 1, 0).getDate()
  const currentMonthStart = new Date(cutoffEnd.getFullYear(), cutoffEnd.getMonth(), 1, 0, 0, 0, 0)

  const linearShare = dayOfMonth / Math.max(daysInMonth, 1)
  const linearTargetToDate = Math.round(monthlyTarget * linearShare)
  const pcdShare = getPcdBaselineCumulativeShare(dayOfMonth, daysInMonth)

  // Inspect prior full months to blend empirical day-of-month buying behavior when sufficient ledger history exists
  const priorSales = sales.filter((s) => {
    const sd = parseLocalDate(s.date)
    return !Number.isNaN(sd.getTime()) && sd < currentMonthStart
  })

  let effectiveShare = pcdShare
  let pacingModeLabel = 'PCD Seasonality Curve'

  if (priorSales.length >= 15) {
    let totalPriorAmt = 0
    let priorAmtThroughDay = 0
    for (const s of priorSales) {
      const sd = parseLocalDate(s.date)
      const amt = Number(s.amount) || 0
      if (amt <= 0) continue
      totalPriorAmt += amt
      if (sd.getDate() <= dayOfMonth) {
        priorAmtThroughDay += amt
      }
    }
    if (totalPriorAmt > 0) {
      const empiricalShare = priorAmtThroughDay / totalPriorAmt
      // Blend 65% PCD baseline + 35% empirical ledger to keep the curve stable while adapting to actual history
      effectiveShare = pcdShare * 0.65 + empiricalShare * 0.35
      pacingModeLabel = 'PCD + Empirical Curve'
    }
  }

  const clampedShare = Math.max(0, Math.min(1, effectiveShare))
  const targetToDate = Math.round(monthlyTarget * clampedShare)
  const seasonalSharePct = Math.round(clampedShare * 1000) / 10
  const linearSharePct = Math.round(linearShare * 1000) / 10

  const weights = getEnterpriseSettings().targets.seasonalWeights
  const phaseLabel =
    dayOfMonth <= 10
      ? `Days 1–10 replenishment wave (${weights.days1to10Pct}% wt)`
      : dayOfMonth <= 20
        ? `Days 11–20 mid-month trough (${weights.days11to20Pct}% wt)`
        : `Days 21–end closing push (${weights.days21toEndPct}% wt)`

  return {
    targetToDate,
    linearTargetToDate,
    seasonalSharePct,
    pacingModeLabel,
    note: `${phaseLabel} · Day ${dayOfMonth} weighted at ${seasonalSharePct}% vs. flat linear ${linearSharePct}%.`,
  }
}

export function extractOwnerTag(tags?: string[]): string | null {
  if (!tags || tags.length === 0) return null
  const ownerTag = tags.find((t) => t.toLowerCase().startsWith('owner:'))
  if (!ownerTag) return null
  const value = ownerTag.slice(6).trim()
  return value || null
}

/**
 * Recommends an inside-sales executive for a territory using existing territory coverage,
 * falling back to load-balanced assignment across active executives.
 */
export function recommendOwnerForTerritory(
  territory: string,
  customers: Customer[],
  availableOwners: string[],
): string | null {
  if (availableOwners.length === 0) return null

  const ownerLoad = new Map<string, number>()
  const territoryCount = new Map<string, number>()

  for (const owner of availableOwners) {
    ownerLoad.set(owner, 0)
  }

  for (const c of customers) {
    const owner = extractOwnerTag(c.tags)
    if (!owner) continue
    ownerLoad.set(owner, (ownerLoad.get(owner) ?? 0) + 1)
    if (territory && c.state === territory) {
      territoryCount.set(owner, (territoryCount.get(owner) ?? 0) + 1)
    }
  }

  // Prefer executive who already manages accounts in this territory (tie-break by lowest total load)
  const territoryOwners = Array.from(territoryCount.entries())
  if (territoryOwners.length > 0) {
    territoryOwners.sort((a, b) => {
      if (b[1] !== a[1]) return b[1] - a[1]
      return (ownerLoad.get(a[0]) ?? 0) - (ownerLoad.get(b[0]) ?? 0)
    })
    return territoryOwners[0][0]
  }

  // Fallback: executive with the fewest assigned accounts
  const sortedByLoad = [...availableOwners].sort(
    (a, b) => (ownerLoad.get(a) ?? 0) - (ownerLoad.get(b) ?? 0),
  )
  return sortedByLoad[0] ?? null
}
