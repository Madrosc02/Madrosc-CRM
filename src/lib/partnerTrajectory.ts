import type { Customer, CustomerTier, Invoice, Payment, Product, Remark, Sale } from '../types'
import type { TierThresholds } from '../components/crm-dashboard/types'
import { parseActivityRemark, stripActivityPrefix, type ActivityChannel } from './activityTelemetry'
import { getPcdBaselineCumulativeShare } from './pacingAndRouting'

export const DEFAULT_PARTNER_TIER_THRESHOLDS: TierThresholds = {
  platinum90d: 300_000,
  gold90d: 150_000,
  silver90d: 50_000,
}

export type PartnerCohort = 'Scaling' | 'Steady' | 'Slipping' | 'At-Risk'
export type TierDelta = 'upgrade' | 'downgrade' | 'match'

export interface MonthlyPoint {
  key: string
  label: string
  amount: number
  isPartial?: boolean
}

export interface PartnerTrajectoryMetrics {
  monthlyTrajectory6m: MonthlyPoint[]
  rolling3mAvg: number
  currentVs3mAvgPct: number | null
  applesToApplesMomPct: number | null
  avgReorderCycleDays: number
  reorderCycleRatio: number
  cohort: PartnerCohort
  rolling90dRevenue: number
  recommendedTier: CustomerTier
  tierDelta: TierDelta
}

export interface PartnerComparisonNote {
  id: string
  date: string
  channel: ActivityChannel | 'Note'
  text: string
  execName: string
}

export interface PartnerComparisonData {
  partnerId: string
  name: string
  territory: string
  owner: string | null
  currentTier: CustomerTier
  recommendedTier: CustomerTier
  cohort: PartnerCohort
  monthly6m: MonthlyPoint[]
  rolling3mAvg: number
  rolling90dRevenue: number
  categoryMix: { segment: string; sharePct: number; amount: number }[]
  avgDaysToPay: number | null
  paymentDisciplineNote: string
  /** Non-sensitive average billed Rate as % of MRP (strictly Rate & MRP only). */
  mrpRealizationPct: number | null
  rateSummaryNote: string
  /** Populated ONLY when explicitly requested by Super Admin (mirmehrajahmad31@gmail.com). */
  superAdminGrossMarginPct?: number | null
  recentNotes: PartnerComparisonNote[]
}

const TIER_RANK: Record<CustomerTier, number> = {
  Platinum: 4,
  Gold: 3,
  Silver: 2,
  Bronze: 1,
  Dead: 0,
}

function parseLocalDate(dateStr: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr)
  if (match) {
    return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  }
  return new Date(dateStr)
}

/**
 * Dynamic 90-day realized revenue tier governance (configurable thresholds):
 * Defaults calibrated for growing Indian PCD Pharma portfolios:
 * - Platinum: >= ₹3.00L / 90d
 * - Gold: ₹1.50L – ₹2.99L / 90d
 * - Silver: ₹0.50L – ₹1.49L / 90d
 * - Bronze: > ₹0 (or active <= 90d)
 * - Dead: ₹0 in 90d AND > 90 days since last order
 */
export function computeRecommendedTier(
  rolling90dRevenue: number,
  daysSinceLastOrder: number | null,
  thresholds: TierThresholds = DEFAULT_PARTNER_TIER_THRESHOLDS,
): CustomerTier {
  if (rolling90dRevenue >= thresholds.platinum90d) return 'Platinum'
  if (rolling90dRevenue >= thresholds.gold90d) return 'Gold'
  if (rolling90dRevenue >= thresholds.silver90d) return 'Silver'
  if (rolling90dRevenue <= 0 && (daysSinceLastOrder === null || daysSinceLastOrder > 90)) return 'Dead'
  return 'Bronze'
}

export function computePartnerTrajectory(
  customer: Customer,
  customerSales: Sale[],
  cutoffEnd: Date,
  tierThresholds: TierThresholds = DEFAULT_PARTNER_TIER_THRESHOLDS,
): PartnerTrajectoryMetrics {
  const dayOfMonth = cutoffEnd.getDate()
  const daysInMonth = new Date(cutoffEnd.getFullYear(), cutoffEnd.getMonth() + 1, 0).getDate()
  const currentMonthStart = new Date(cutoffEnd.getFullYear(), cutoffEnd.getMonth(), 1, 0, 0, 0, 0)
  const prevMonthStart = new Date(cutoffEnd.getFullYear(), cutoffEnd.getMonth() - 1, 1, 0, 0, 0, 0)
  const prevMonthDays = new Date(prevMonthStart.getFullYear(), prevMonthStart.getMonth() + 1, 0).getDate()
  const prevSameDayEnd = new Date(
    prevMonthStart.getFullYear(),
    prevMonthStart.getMonth(),
    Math.min(dayOfMonth, prevMonthDays),
    23,
    59,
    59,
    999,
  )
  const rolling90dStart = new Date(cutoffEnd.getFullYear(), cutoffEnd.getMonth(), cutoffEnd.getDate() - 89, 0, 0, 0, 0)

  // Build 6 monthly buckets (5 prior full months + current partial month)
  const monthBuckets: MonthlyPoint[] = []
  const monthMap = new Map<string, MonthlyPoint>()
  for (let offset = 5; offset >= 0; offset--) {
    const mDate = new Date(cutoffEnd.getFullYear(), cutoffEnd.getMonth() - offset, 1)
    const key = `${mDate.getFullYear()}-${String(mDate.getMonth() + 1).padStart(2, '0')}`
    const label = mDate.toLocaleDateString('en-US', { month: 'short' })
    const pt: MonthlyPoint = { key, label, amount: 0, isPartial: offset === 0 }
    monthBuckets.push(pt)
    monthMap.set(key, pt)
  }

  let prevSameDayMtd = 0
  let currentMtdLedger = 0
  let rolling90dLedger = 0
  const sortedDates: number[] = []

  for (const s of customerSales) {
    const sd = parseLocalDate(s.date)
    if (Number.isNaN(sd.getTime()) || sd > cutoffEnd) continue
    const amt = Number(s.amount) || 0
    const key = `${sd.getFullYear()}-${String(sd.getMonth() + 1).padStart(2, '0')}`
    const bucket = monthMap.get(key)
    if (bucket) bucket.amount += amt
    if (sd >= currentMonthStart) currentMtdLedger += amt
    if (sd >= prevMonthStart && sd <= prevSameDayEnd) prevSameDayMtd += amt
    if (sd >= rolling90dStart) rolling90dLedger += amt
    if (amt > 0) sortedDates.push(sd.getTime())
  }

  const billedThisMonth = Number(customer.salesThisMonth) || 0
  const currentBucket = monthBuckets[monthBuckets.length - 1]
  if (currentBucket && billedThisMonth > 0 && currentBucket.amount === 0) {
    currentBucket.amount = billedThisMonth
  }

  const rolling90dRevenue =
    currentMtdLedger === 0 && billedThisMonth > 0 ? rolling90dLedger + billedThisMonth : rolling90dLedger

  // Trailing 3 completed months (indices 2, 3, 4) so mid-month days don't skew the baseline
  const prior3Months = monthBuckets.slice(2, 5).map((m) => m.amount)
  const nonZeroPrior3 = prior3Months.filter((v) => v > 0)
  const ledger3mAvg =
    nonZeroPrior3.length > 0 ? prior3Months.reduce((s, v) => s + v, 0) / 3 : 0
  const rolling3mAvg = Math.round(ledger3mAvg > 0 ? ledger3mAvg : Number(customer.avg6MoSales) || 0)

  // Fair mid-month comparison:
  // 1) If prior month has same-day MTD sales, compare Dec 1..d vs Nov 1..d.
  // 2) Otherwise compare Dec MTD vs seasonally expected share of rolling 3M avg (prevents Day-11 false drops).
  const seasonalShare = Math.max(0.1, getPcdBaselineCumulativeShare(dayOfMonth, daysInMonth))
  const expectedMtdFrom3m = rolling3mAvg * seasonalShare
  const effectiveCurrentMtd = billedThisMonth > 0 ? billedThisMonth : currentMtdLedger

  const rawDaysSince =
    customer.daysSinceLastOrder !== null && customer.daysSinceLastOrder !== undefined && Number.isFinite(customer.daysSinceLastOrder)
      ? customer.daysSinceLastOrder
      : null

  let applesToApplesMomPct: number | null = null
  if (prevSameDayMtd > 0 && effectiveCurrentMtd > 0) {
    applesToApplesMomPct = Math.round(((effectiveCurrentMtd - prevSameDayMtd) / prevSameDayMtd) * 100)
  } else if (rolling3mAvg > 0 && effectiveCurrentMtd > 0) {
    applesToApplesMomPct = Math.round(((effectiveCurrentMtd - expectedMtdFrom3m) / expectedMtdFrom3m) * 100)
  } else if (
    effectiveCurrentMtd === 0 &&
    nonZeroPrior3.length >= 2 &&
    rawDaysSince !== null &&
    rawDaysSince < 30
  ) {
    // Never show a positive prior-month growth arrow on accounts with ₹0 MTD and >=30d since last order!
    const prevFullMonth = monthBuckets[4]?.amount ?? 0
    if (rolling3mAvg > 0 && prevFullMonth > 0) {
      applesToApplesMomPct = Math.round(((prevFullMonth - rolling3mAvg) / rolling3mAvg) * 100)
    }
  }

  const currentVs3mAvgPct =
    rolling3mAvg > 0 ? Math.round(((effectiveCurrentMtd - expectedMtdFrom3m) / expectedMtdFrom3m) * 100) : null

  // Reorder cycle calculation from empirical order intervals (default 25d when <2 dated orders)
  sortedDates.sort((a, b) => a - b)
  let avgReorderCycleDays = 25
  if (sortedDates.length >= 2) {
    const gaps: number[] = []
    for (let i = 1; i < sortedDates.length; i++) {
      const diff = Math.round((sortedDates[i] - sortedDates[i - 1]) / (1000 * 60 * 60 * 24))
      if (diff >= 2 && diff <= 120) gaps.push(diff)
    }
    if (gaps.length > 0) {
      avgReorderCycleDays = Math.max(7, Math.round(gaps.reduce((s, g) => s + g, 0) / gaps.length))
    }
  }

  const daysSince = rawDaysSince ?? 0
  const reorderCycleRatio =
    rawDaysSince === null ? 0 : Math.round((rawDaysSince / Math.max(1, avgReorderCycleDays)) * 10) / 10

  // Behavioral RFM Cohort Segmentation (null recency = never ordered, never falsely flagged "Ordered today")
  let cohort: PartnerCohort = 'Steady'
  if (
    (rawDaysSince !== null && (reorderCycleRatio > 1.5 || (effectiveCurrentMtd === 0 && rawDaysSince >= 30))) ||
    (effectiveCurrentMtd === 0 && rolling3mAvg > 0 && dayOfMonth >= 20)
  ) {
    cohort = 'At-Risk'
  } else if (applesToApplesMomPct !== null && applesToApplesMomPct >= 20) {
    cohort = 'Scaling'
  } else if (
    (currentVs3mAvgPct !== null && currentVs3mAvgPct <= -25) ||
    (applesToApplesMomPct !== null && applesToApplesMomPct <= -25)
  ) {
    cohort = 'Slipping'
  }

  const currentTier: CustomerTier = customer.tier || 'Bronze'
  const recommendedTier = computeRecommendedTier(rolling90dRevenue, rawDaysSince, tierThresholds)
  const tierDelta: TierDelta =
    TIER_RANK[recommendedTier] > TIER_RANK[currentTier]
      ? 'upgrade'
      : TIER_RANK[recommendedTier] < TIER_RANK[currentTier]
        ? 'downgrade'
        : 'match'

  return {
    monthlyTrajectory6m: monthBuckets,
    rolling3mAvg,
    currentVs3mAvgPct,
    applesToApplesMomPct,
    avgReorderCycleDays,
    reorderCycleRatio,
    cohort,
    rolling90dRevenue,
    recommendedTier,
    tierDelta,
  }
}

export function buildPartnerComparisonProfile(params: {
  customer: Customer
  owner: string | null
  trajectory: PartnerTrajectoryMetrics
  invoices: Invoice[]
  payments: Payment[]
  products: Product[]
  remarks: Remark[]
  includeSuperAdminMargin?: boolean
}): PartnerComparisonData {
  const {
    customer,
    owner,
    trajectory,
    invoices,
    payments,
    products,
    remarks,
    includeSuperAdminMargin = false,
  } = params

  // 1. Product Category Mix (from InvoiceItem -> Product.segment; fallback to tags)
  const productByBrand = new Map<string, Product>()
  products.forEach((p) => {
    const key = (p.brandName || '').trim().toLowerCase()
    if (key) productByBrand.set(key, p)
  })

  const segmentTotals = new Map<string, number>()
  let totalItemAmount = 0
  let mrpMatchedSum = 0
  let billedForMrpSum = 0
  let purchaseMatchedSum = 0
  let billedForMarginSum = 0

  invoices.forEach((inv) => {
    ;(inv.items || []).forEach((item) => {
      const amt = Number(item.amount) || 0
      const prod = productByBrand.get((item.productName || '').trim().toLowerCase())
      const segment = prod?.segment || 'General Pharma'
      segmentTotals.set(segment, (segmentTotals.get(segment) ?? 0) + amt)
      totalItemAmount += amt

      const qty = Number(item.quantity) || 0
      const rate = Number(item.rate) || 0
      if (prod && prod.mrp > 0 && qty > 0 && rate > 0) {
        mrpMatchedSum += prod.mrp * qty
        billedForMrpSum += rate * qty
      }
      if (includeSuperAdminMargin && prod && prod.purchaseRate > 0 && qty > 0 && rate > 0) {
        purchaseMatchedSum += prod.purchaseRate * qty
        billedForMarginSum += rate * qty
      }
    })
  })

  let categoryMix = Array.from(segmentTotals.entries())
    .map(([segment, amount]) => ({
      segment,
      amount,
      sharePct: totalItemAmount > 0 ? Math.round((amount / totalItemAmount) * 100) : 0,
    }))
    .sort((a, b) => b.amount - a.amount)

  if (categoryMix.length === 0) {
    const tagCategories = (customer.tags || []).filter(
      (t) =>
        !t.toLowerCase().startsWith('owner:') &&
        !/(key account|monopoly|zero dues|overdue|credit hold|follow-up|zone|reactivation|churn|upsell|dl expiry)/i.test(
          t,
        ),
    )
    if (tagCategories.length > 0) {
      const equalShare = Math.round(100 / tagCategories.length)
      categoryMix = tagCategories.map((seg) => ({ segment: seg, sharePct: equalShare, amount: 0 }))
    }
  }

  // 2. Payment Discipline (FIFO invoice-to-payment matching since Payment has no invoice_id FK)
  const sortedInvoices = [...invoices]
    .map((i) => ({ dateMs: parseLocalDate(i.date).getTime(), amount: Number(i.totalAmount) || 0 }))
    .filter((i) => !Number.isNaN(i.dateMs) && i.amount > 0)
    .sort((a, b) => a.dateMs - b.dateMs)

  const sortedPayments = [...payments]
    .map((p) => ({ dateMs: parseLocalDate(p.date).getTime(), amount: Number(p.amount) || 0 }))
    .filter((p) => !Number.isNaN(p.dateMs) && p.amount > 0)
    .sort((a, b) => a.dateMs - b.dateMs)

  let avgDaysToPay: number | null = null
  let paymentDisciplineNote = 'No matched payment history'

  if (sortedInvoices.length > 0 && sortedPayments.length > 0) {
    const queue = sortedInvoices.map((i) => ({ ...i, remaining: i.amount }))
    let weightedDays = 0
    let matchedAmount = 0
    for (const pay of sortedPayments) {
      let remPay = pay.amount
      for (const inv of queue) {
        if (remPay <= 0) break
        if (inv.remaining <= 0) continue
        const take = Math.min(remPay, inv.remaining)
        const lagDays = Math.max(0, Math.round((pay.dateMs - inv.dateMs) / (1000 * 60 * 60 * 24)))
        weightedDays += lagDays * take
        matchedAmount += take
        inv.remaining -= take
        remPay -= take
      }
    }
    if (matchedAmount > 0) {
      avgDaysToPay = Math.round(weightedDays / matchedAmount)
      paymentDisciplineNote = `FIFO estimate across ${sortedPayments.length} payment(s)`
    }
  } else if (sortedInvoices.length > 0 && customer.outstandingBalance > 0) {
    const oldestAge = Math.max(0, Math.round((Date.now() - sortedInvoices[0].dateMs) / (1000 * 60 * 60 * 24)))
    paymentDisciplineNote = `Unpaid invoice aged ${oldestAge}d`
  }

  // 3. Strictly non-sensitive Rate vs. MRP realization (zero internal cost / PTR / PTS exposure)
  let mrpRealizationPct: number | null = null
  let rateSummaryNote = 'No MRP-matched invoice line items yet'
  if (mrpMatchedSum > 0) {
    mrpRealizationPct = Math.round((billedForMrpSum / mrpMatchedSum) * 1000) / 10
    rateSummaryNote = 'Avg billed Rate as % of catalog MRP'
  }

  let superAdminGrossMarginPct: number | null | undefined = undefined
  if (includeSuperAdminMargin && billedForMarginSum > 0) {
    superAdminGrossMarginPct =
      Math.round(((billedForMarginSum - purchaseMatchedSum) / billedForMarginSum) * 1000) / 10
  }

  // 4. Last 5 Call / WhatsApp / Email Notes
  const recentNotes: PartnerComparisonNote[] = [...remarks]
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
    .slice(0, 5)
    .map((r) => {
      const parsed = parseActivityRemark(r)
      return {
        id: r.id,
        date: r.timestamp.slice(0, 10),
        channel: parsed.channel,
        text: stripActivityPrefix(r.remark),
        execName: parsed.execName || r.user || owner || 'Sales Team',
      }
    })

  return {
    partnerId: customer.id,
    name: customer.firmName || customer.name,
    territory: customer.state || 'Unknown',
    owner,
    currentTier: customer.tier || 'Bronze',
    recommendedTier: trajectory.recommendedTier,
    cohort: trajectory.cohort,
    monthly6m: trajectory.monthlyTrajectory6m,
    rolling3mAvg: trajectory.rolling3mAvg,
    rolling90dRevenue: trajectory.rolling90dRevenue,
    categoryMix,
    avgDaysToPay,
    paymentDisciplineNote,
    mrpRealizationPct,
    rateSummaryNote,
    ...(includeSuperAdminMargin ? { superAdminGrossMarginPct: superAdminGrossMarginPct ?? null } : {}),
    recentNotes,
  }
}
