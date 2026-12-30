import type { Invoice, Payment, Sale } from '@/types'
import type { FranchisePartner } from '@/components/crm-dashboard/types'

export type ComparisonPeriod = '7d' | '30d' | '3m' | '6m' | 'fy' | '12m' | 'custom'
export type ComparisonChartMode = 'combo' | 'bar' | 'line'
export type TargetViewPeriod = 'monthly' | 'quarterly' | 'yearly' | 'custom'

export interface SalesCollectionPoint {
  key: string
  label: string
  sales: number
  collections: number
  target: number
  gap: number
  collectionPct: number
}

export interface TargetAchievementSeriesPoint {
  key: string
  label: string
  target: number
  achieved: number
  collections: number
  attainmentPct: number
}

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

function inclusiveCalendarDays(a: Date, b: Date): number {
  const ua = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())
  const ub = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate())
  return Math.max(1, Math.round((ub - ua) / 86_400_000) + 1)
}

export function getLocalIsoDate(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}

export function parseDateSafe(iso: string | null | undefined): Date | null {
  if (!iso) return null
  const s = iso.trim()
  const ymd = /^(\d{4})-(\d{2})-(\d{2})/.exec(s)
  if (ymd) {
    const dt = new Date(Number(ymd[1]), Number(ymd[2]) - 1, Number(ymd[3]), 12, 0, 0, 0)
    return Number.isNaN(dt.getTime()) ? null : dt
  }
  const dt = new Date(s)
  return Number.isNaN(dt.getTime()) ? null : dt
}

/**
 * Indian Pharma Financial Year helper (Apr 1 -> Mar 31).
 */
export function getIndianFyInfo(date = new Date()): {
  fyStartYear: number
  fyLabel: string
  quarter: 1 | 2 | 3 | 4
  quarterLabel: string
} {
  const y = date.getFullYear()
  const m = date.getMonth() // 0-11
  const fyStartYear = m >= 3 ? y : y - 1
  const quarter: 1 | 2 | 3 | 4 = m >= 3 && m <= 5 ? 1 : m >= 6 && m <= 8 ? 2 : m >= 9 && m <= 11 ? 3 : 4
  const shortEnd = String(fyStartYear + 1).slice(-2)
  const fyLabel = `FY ${fyStartYear}–${shortEnd}`
  const qMap = { 1: 'Q1 (Apr–Jun)', 2: 'Q2 (Jul–Sep)', 3: 'Q3 (Oct–Dec)', 4: 'Q4 (Jan–Mar)' } as const
  return { fyStartYear, fyLabel, quarter, quarterLabel: qMap[quarter] }
}

export function getFyMonthKeys(fyStartYear: number): { key: string; label: string; quarter: 1 | 2 | 3 | 4 }[] {
  const months: { key: string; label: string; quarter: 1 | 2 | 3 | 4 }[] = []
  for (let i = 0; i < 12; i += 1) {
    const d = new Date(fyStartYear, 3 + i, 1)
    const key = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`
    const label = d.toLocaleDateString('en-IN', { month: 'short' })
    const quarter: 1 | 2 | 3 | 4 = i < 3 ? 1 : i < 6 ? 2 : i < 9 ? 3 : 4
    months.push({ key, label, quarter })
  }
  return months
}

export function getQuarterBounds(fyStartYear: number, quarter: 1 | 2 | 3 | 4): { start: Date; end: Date; label: string; monthKeys: { key: string; label: string }[] } {
  const startMonthOffset = (quarter - 1) * 3
  const start = new Date(fyStartYear, 3 + startMonthOffset, 1, 0, 0, 0, 0)
  const end = new Date(fyStartYear, 3 + startMonthOffset + 3, 0, 23, 59, 59, 999)
  const monthKeys = [0, 1, 2].map((idx) => {
    const d = new Date(fyStartYear, 3 + startMonthOffset + idx, 1)
    return {
      key: `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`,
      label: d.toLocaleDateString('en-IN', { month: 'short' }),
    }
  })
  const labels = {
    1: `Q1 (Apr–Jun ${fyStartYear})`,
    2: `Q2 (Jul–Sep ${fyStartYear})`,
    3: `Q3 (Oct–Dec ${fyStartYear})`,
    4: `Q4 (Jan–Mar ${fyStartYear + 1})`,
  } as const
  return { start, end, label: labels[quarter], monthKeys }
}

/**
 * Smart Title-Case for messy Indian medical firm names (e.g. "Maa punita pharmacy" -> "Maa Punita Pharmacy").
 */
export function smartCleanFirmName(raw: string | null | undefined): string {
  const cleaned = String(raw || '').replace(/\s+/g, ' ').trim()
  if (!cleaned) return 'Partner'
  const keepUpper = new Set(['M/S', 'M/S.', 'PVT', 'PVT.', 'LTD', 'LTD.', 'LLP', 'INC', 'CO', 'UP', 'MP', 'HP', 'JK', 'RJ', 'DL', 'HR', 'WB', 'AP', 'TN', 'UK', 'CG', 'JH', 'PB', 'OD', 'TS', 'SRR', 'SK', 'SV', 'RS', 'MS', 'MM', 'MD', 'DR', 'OM', 'JM', 'KM', 'SA', 'SP', 'VP', 'DM'])
  return cleaned
    .split(' ')
    .map((word) => {
      if (/^m\/s\.?$/i.test(word)) return 'M/s'
      const stripped = word.toUpperCase()
      if (keepUpper.has(stripped)) return stripped
      if (/^[A-Z]{2,4}$/.test(word) && word.length <= 3) return word
      if (word.includes('/')) {
        return word
          .split('/')
          .map((p) => (keepUpper.has(p.toUpperCase()) ? p.toUpperCase() : p.charAt(0).toUpperCase() + p.slice(1).toLowerCase()))
          .join('/')
      }
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase()
    })
    .join(' ')
}

/**
 * Clean messy display names when Auth only supplies an email prefix like "mirmehrajahmad31".
 */
export function friendlyExecName(raw: string | null | undefined): string {
  const clean = String(raw || '').trim()
  if (!clean) return 'Executive'
  const base = clean.includes('@') ? clean.split('@')[0] : clean
  if (/^[a-z]+([._-][a-z]+)*([._-]?\d{1,4})?$/i.test(base) && !/\s/.test(base)) {
    const noDigits = base.replace(/[._-]?\d+$/, '')
    return noDigits
      .split(/[._-]+/)
      .filter(Boolean)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
      .join(' ')
  }
  return base
}

/**
 * Reconciled Gross vs Advance Credits vs Net Receivables (fixes KPI vs Aging Chart mismatch!).
 */
export function computeReconciledReceivables(partners: FranchisePartner[]) {
  let grossReceivable = 0
  let advanceCredits = 0
  let holdCount = 0
  const map = { '0-30d': 0, '31-60d': 0, '61-90d': 0, '90d+': 0 }

  for (const p of partners) {
    if (p.hasCreditHold) holdCount += 1
    const bal = Number(p.outstanding) || 0
    if (bal < 0) {
      advanceCredits += Math.abs(bal)
      continue
    }
    if (bal === 0) continue
    grossReceivable += bal
    const key = p.agingBucketKey || (p.overdueAmount > 0 ? '31-60d' : '0-30d')
    if (key in map) map[key as keyof typeof map] += bal
    else map['0-30d'] += bal
  }

  return {
    grossReceivable: Math.round(grossReceivable),
    advanceCredits: Math.round(advanceCredits),
    netReceivable: Math.round(grossReceivable - advanceCredits),
    holdCount,
    bars: [
      { label: '0–30d', amount: Math.round(map['0-30d']), color: '#059669' },
      { label: '31–60d', amount: Math.round(map['31-60d']), color: '#f59e0b' },
      { label: '61–90d', amount: Math.round(map['61-90d']), color: '#f97316' },
      { label: '90d+', amount: Math.round(map['90d+']), color: '#e11d48' },
    ],
  }
}

/**
 * Smart Sales vs Collections time-series builder supporting 7D, 30D, 3M, 6M, FY (Apr–Mar), 12M, and Custom range!
 */
export function buildSalesVsCollectionsSeries(params: {
  sales: Sale[]
  payments: Payment[]
  period: ComparisonPeriod
  monthlyQuota: number
  customStart?: string
  customEnd?: string
  now?: Date
}): {
  points: SalesCollectionPoint[]
  totalSales: number
  totalCollections: number
  collectionRatioPct: number
  netGap: number
  priorSalesDeltaPct: number | null
  rangeLabel: string
} {
  const now = params.now || new Date()
  const activeSales = params.sales.filter((s) => !s.isSuperseded)
  const activePayments = params.payments.filter((p) => !p.isSuperseded)

  let start = new Date(now.getFullYear(), now.getMonth() - 5, 1, 0, 0, 0, 0)
  let end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999)
  let granularity: 'day' | 'month' = 'month'
  let rangeLabel = 'Last 6 Months'

  if (params.period === '7d') {
    start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6, 0, 0, 0, 0)
    granularity = 'day'
    rangeLabel = 'Last 7 Days'
  } else if (params.period === '30d') {
    start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29, 0, 0, 0, 0)
    granularity = 'day'
    rangeLabel = 'Last 30 Days'
  } else if (params.period === '3m') {
    start = new Date(now.getFullYear(), now.getMonth() - 2, 1, 0, 0, 0, 0)
    rangeLabel = 'Last 3 Months'
  } else if (params.period === '6m') {
    start = new Date(now.getFullYear(), now.getMonth() - 5, 1, 0, 0, 0, 0)
    rangeLabel = 'Last 6 Months'
  } else if (params.period === '12m') {
    start = new Date(now.getFullYear(), now.getMonth() - 11, 1, 0, 0, 0, 0)
    rangeLabel = 'Last 12 Months'
  } else if (params.period === 'fy') {
    const fy = getIndianFyInfo(now)
    start = new Date(fy.fyStartYear, 3, 1, 0, 0, 0, 0)
    end = new Date(fy.fyStartYear + 1, 2, 31, 23, 59, 59, 999)
    rangeLabel = fy.fyLabel
  } else if (params.period === 'custom') {
    const cs = parseDateSafe(params.customStart)
    const ce = parseDateSafe(params.customEnd)
    if (cs && ce && cs <= ce) {
      start = new Date(cs.getFullYear(), cs.getMonth(), cs.getDate(), 0, 0, 0, 0)
      end = new Date(ce.getFullYear(), ce.getMonth(), ce.getDate(), 23, 59, 59, 999)
      const diffDays = inclusiveCalendarDays(start, end)
      granularity = diffDays <= 45 ? 'day' : 'month'
      rangeLabel = `${start.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })} – ${end.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: '2-digit' })}`
    }
  }

  const buckets: { key: string; label: string; sales: number; collections: number; target: number }[] = []
  const byKey = new Map<string, { sales: number; collections: number; target: number }>()

  if (granularity === 'day') {
    const dailyTarget = params.monthlyQuota > 0 ? Math.round(params.monthlyQuota / 30) : 0
    const cur = new Date(start.getFullYear(), start.getMonth(), start.getDate())
    while (cur <= end) {
      const key = getLocalIsoDate(cur)
      const label = cur.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })
      byKey.set(key, { sales: 0, collections: 0, target: dailyTarget })
      buckets.push({ key, label, sales: 0, collections: 0, target: dailyTarget })
      cur.setDate(cur.getDate() + 1)
    }
  } else {
    const cur = new Date(start.getFullYear(), start.getMonth(), 1)
    const endMonth = new Date(end.getFullYear(), end.getMonth(), 1)
    while (cur <= endMonth) {
      const key = `${cur.getFullYear()}-${pad2(cur.getMonth() + 1)}`
      const label = cur.toLocaleDateString('en-IN', {
        month: 'short',
        ...(params.period === '12m' || params.period === 'fy' ? { year: '2-digit' } : {}),
      })
      byKey.set(key, { sales: 0, collections: 0, target: params.monthlyQuota })
      buckets.push({ key, label, sales: 0, collections: 0, target: params.monthlyQuota })
      cur.setMonth(cur.getMonth() + 1)
    }
  }

  const effectiveEndForPrior = new Date(Math.min(end.getTime(), now.getTime()))
  const durationMs = Math.max(86_400_000, effectiveEndForPrior.getTime() - start.getTime())
  const priorStartMs = start.getTime() - durationMs
  const priorEndMs = start.getTime() - 1
  let priorSales = 0

  for (const s of activeSales) {
    const dt = parseDateSafe(s.date)
    if (!dt) continue
    const ts = dt.getTime()
    if (ts >= priorStartMs && ts <= priorEndMs) priorSales += Number(s.amount) || 0
    if (ts < start.getTime() || ts > end.getTime()) continue
    const key = granularity === 'day' ? getLocalIsoDate(dt) : `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}`
    const b = byKey.get(key)
    if (b) b.sales += Number(s.amount) || 0
  }

  for (const p of activePayments) {
    const dt = parseDateSafe(p.date)
    if (!dt) continue
    const ts = dt.getTime()
    if (ts < start.getTime() || ts > end.getTime()) continue
    const key = granularity === 'day' ? getLocalIsoDate(dt) : `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}`
    const b = byKey.get(key)
    if (b) b.collections += Number(p.amount) || 0
  }

  const points: SalesCollectionPoint[] = buckets.map((b) => {
    const data = byKey.get(b.key)!
    const s = Math.round(data.sales)
    const c = Math.round(data.collections)
    return {
      key: b.key,
      label: b.label,
      sales: s,
      collections: c,
      target: Math.round(data.target),
      gap: s - c,
      collectionPct: s > 0 ? Math.round((c / s) * 100) : 0,
    }
  })

  const totalSales = points.reduce((acc, p) => acc + p.sales, 0)
  const totalCollections = points.reduce((acc, p) => acc + p.collections, 0)

  return {
    points,
    totalSales,
    totalCollections,
    collectionRatioPct: totalSales > 0 ? Math.round((totalCollections / totalSales) * 100) : 0,
    netGap: totalSales - totalCollections,
    priorSalesDeltaPct: priorSales > 0 ? Math.round(((totalSales - priorSales) / priorSales) * 100) : null,
    rangeLabel,
  }
}

/**
 * Monthly / Quarterly / Yearly (FY Apr–Mar) / Custom Target & Achievement Engine!
 */
export function computeTargetAchievement(params: {
  sales: Sale[]
  payments: Payment[]
  monthlyQuota: number
  mode: TargetViewPeriod
  selectedMonthKey: string // YYYY-MM
  selectedFyStartYear: number
  selectedQuarter: 1 | 2 | 3 | 4
  customStart?: string
  customEnd?: string
  now?: Date
}): {
  periodLabel: string
  target: number
  achieved: number
  collections: number
  gap: number
  attainmentPct: number
  collectionPct: number
  projectedFinish: number
  requiredPerDay: number
  elapsedDays: number
  totalDays: number
  remainingDays: number
  periodState: 'past' | 'current' | 'future'
  status: 'achieved' | 'ahead' | 'on_track' | 'behind' | 'no_target' | 'upcoming'
  breakdown: TargetAchievementSeriesPoint[]
} {
  const now = params.now || new Date()
  const activeSales = params.sales.filter((s) => !s.isSuperseded)
  const activePayments = params.payments.filter((p) => !p.isSuperseded)

  let start: Date
  let end: Date
  let periodLabel = ''
  let target = 0
  let breakdown: TargetAchievementSeriesPoint[] = []

  const sumRange = (list: { date: string; amount?: number }[], a: Date, b: Date) =>
    list.reduce((sum, row) => {
      const dt = parseDateSafe(row.date)
      if (!dt || dt < a || dt > b) return sum
      return sum + (Number(row.amount) || 0)
    }, 0)

  if (params.mode === 'monthly') {
    const [yy, mm] = params.selectedMonthKey.split('-').map(Number)
    const y = yy || now.getFullYear()
    const m = (mm || now.getMonth() + 1) - 1
    start = new Date(y, m, 1, 0, 0, 0, 0)
    end = new Date(y, m + 1, 0, 23, 59, 59, 999)
    periodLabel = start.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })
    target = Math.max(0, params.monthlyQuota)

    // 4-week breakdown inside the selected month
    const totalDaysInMo = end.getDate()
    const ranges = [
      { label: 'Wk 1', a: 1, b: 7 },
      { label: 'Wk 2', a: 8, b: 14 },
      { label: 'Wk 3', a: 15, b: 21 },
      { label: 'Wk 4', a: 22, b: totalDaysInMo },
    ]
    breakdown = ranges.map((rg) => {
      const ra = new Date(y, m, rg.a, 0, 0, 0, 0)
      const rb = new Date(y, m, rg.b, 23, 59, 59, 999)
      const ach = Math.round(sumRange(activeSales, ra, rb))
      const col = Math.round(sumRange(activePayments, ra, rb))
      const wkTarget = Math.round(target * ((rg.b - rg.a + 1) / totalDaysInMo))
      return {
        key: rg.label,
        label: rg.label,
        target: wkTarget,
        achieved: ach,
        collections: col,
        attainmentPct: wkTarget > 0 ? Math.round((ach / wkTarget) * 100) : 0,
      }
    })
  } else if (params.mode === 'quarterly') {
    const qInfo = getQuarterBounds(params.selectedFyStartYear, params.selectedQuarter)
    start = qInfo.start
    end = qInfo.end
    periodLabel = qInfo.label
    target = Math.max(0, params.monthlyQuota * 3)
    breakdown = qInfo.monthKeys.map((mk) => {
      const [yy, mm] = mk.key.split('-').map(Number)
      const ma = new Date(yy, mm - 1, 1, 0, 0, 0, 0)
      const mb = new Date(yy, mm, 0, 23, 59, 59, 999)
      const ach = Math.round(sumRange(activeSales, ma, mb))
      const col = Math.round(sumRange(activePayments, ma, mb))
      return {
        key: mk.key,
        label: mk.label,
        target: Math.round(params.monthlyQuota),
        achieved: ach,
        collections: col,
        attainmentPct: params.monthlyQuota > 0 ? Math.round((ach / params.monthlyQuota) * 100) : 0,
      }
    })
  } else if (params.mode === 'yearly') {
    start = new Date(params.selectedFyStartYear, 3, 1, 0, 0, 0, 0)
    end = new Date(params.selectedFyStartYear + 1, 2, 31, 23, 59, 59, 999)
    periodLabel = `FY ${params.selectedFyStartYear}–${String(params.selectedFyStartYear + 1).slice(-2)} (Apr–Mar)`
    target = Math.max(0, params.monthlyQuota * 12)
    breakdown = ([1, 2, 3, 4] as const).map((q) => {
      const qi = getQuarterBounds(params.selectedFyStartYear, q)
      const ach = Math.round(sumRange(activeSales, qi.start, qi.end))
      const col = Math.round(sumRange(activePayments, qi.start, qi.end))
      const qt = Math.round(params.monthlyQuota * 3)
      return {
        key: `Q${q}`,
        label: `Q${q}`,
        target: qt,
        achieved: ach,
        collections: col,
        attainmentPct: qt > 0 ? Math.round((ach / qt) * 100) : 0,
      }
    })
  } else {
    const cs = parseDateSafe(params.customStart) || new Date(now.getFullYear(), now.getMonth(), 1)
    const ce = parseDateSafe(params.customEnd) || now
    start = cs <= ce ? new Date(cs.getFullYear(), cs.getMonth(), cs.getDate(), 0, 0, 0, 0) : new Date(ce.getFullYear(), ce.getMonth(), ce.getDate(), 0, 0, 0, 0)
    end = ce >= cs ? new Date(ce.getFullYear(), ce.getMonth(), ce.getDate(), 23, 59, 59, 999) : new Date(cs.getFullYear(), cs.getMonth(), cs.getDate(), 23, 59, 59, 999)
    const days = inclusiveCalendarDays(start, end)
    target = Math.round(params.monthlyQuota * (days / 30))
    periodLabel = `${start.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })} – ${end.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: '2-digit' })} (${days}d)`
    const mid = new Date(Math.round((start.getTime() + end.getTime()) / 2))
    const halves = [
      { label: 'First Half', a: start, b: mid },
      { label: 'Second Half', a: new Date(mid.getTime() + 1), b: end },
    ]
    breakdown = halves.map((h) => {
      const ach = Math.round(sumRange(activeSales, h.a, h.b))
      const col = Math.round(sumRange(activePayments, h.a, h.b))
      const ht = Math.round(target / 2)
      return {
        key: h.label,
        label: h.label,
        target: ht,
        achieved: ach,
        collections: col,
        attainmentPct: ht > 0 ? Math.round((ach / ht) * 100) : 0,
      }
    })
  }

  const achieved = Math.round(sumRange(activeSales, start, end))
  const collections = Math.round(sumRange(activePayments, start, end))
  const gap = Math.max(0, target - achieved)
  const attainmentPct = target > 0 ? Math.round((achieved / target) * 100) : 0
  const collectionPct = achieved > 0 ? Math.round((collections / achieved) * 100) : 0

  const totalDays = inclusiveCalendarDays(start, end)
  const periodState: 'past' | 'current' | 'future' =
    now.getTime() > end.getTime() ? 'past' : now.getTime() < start.getTime() ? 'future' : 'current'
  const effectiveNow = now < start ? start : now > end ? end : now
  const elapsedDays =
    periodState === 'future'
      ? 0
      : Math.min(totalDays, inclusiveCalendarDays(start, effectiveNow))
  const remainingDays = periodState === 'future' ? totalDays : Math.max(0, totalDays - elapsedDays)
  const projectedFinish =
    periodState === 'future' ? 0 : Math.round((achieved / Math.max(1, elapsedDays)) * totalDays)
  const requiredPerDay = remainingDays > 0 ? Math.round(gap / remainingDays) : gap

  const expectedPacePct = periodState === 'future' ? 0 : Math.round((elapsedDays / totalDays) * 100)
  let status: 'achieved' | 'ahead' | 'on_track' | 'behind' | 'no_target' | 'upcoming' = 'on_track'
  if (target <= 0) status = 'no_target'
  else if (achieved >= target) status = 'achieved'
  else if (periodState === 'future') status = 'upcoming'
  else if (attainmentPct >= expectedPacePct + 5) status = 'ahead'
  else if (attainmentPct >= expectedPacePct - 10) status = 'on_track'
  else status = 'behind'

  return {
    periodLabel,
    target,
    achieved,
    collections,
    gap,
    attainmentPct,
    collectionPct,
    projectedFinish,
    requiredPerDay,
    elapsedDays,
    totalDays,
    remainingDays,
    periodState,
    status,
    breakdown,
  }
}

/**
 * Extract top selling brand/SKU revenue across the executive's invoices (NO Cost/Margin/PTS/PTR!).
 */
export interface ExecutiveTargetInput {
  owner: string
  isUnassigned?: boolean
  accountCount: number
  monthlyQuota: number
  quotaSource: 'custom' | 'baseline-share' | 'none'
  customerIds: string[]
}

export interface ExecutiveTargetComparisonRow {
  owner: string
  isUnassigned: boolean
  accountCount: number
  monthlyQuota: number
  quotaSource: 'custom' | 'baseline-share' | 'none'
  periodLabel: string
  target: number
  achieved: number
  collections: number
  gap: number
  surplus: number
  attainmentPct: number
  collectionPct: number
  projectedFinish: number
  requiredPerDay: number
  elapsedDays: number
  totalDays: number
  remainingDays: number
  periodState: 'past' | 'current' | 'future'
  status: 'achieved' | 'ahead' | 'on_track' | 'behind' | 'no_target' | 'upcoming'
}

export interface TeamTargetsComparisonResult {
  company: ReturnType<typeof computeTargetAchievement>
  rows: ExecutiveTargetComparisonRow[]
  unassignedRow: ExecutiveTargetComparisonRow | null
  assignedCustomQuotaSum: number
  assignedTotalQuotaSum: number
  unallocatedVsCompany: number
  assignedMonthlyCount: number
  customQuotaExecCount: number
}

/**
 * Compute Company + All-Executives Target vs. Achievement side-by-side for the exact same period
 * (Monthly, Quarterly Q1–Q4 Indian FY Apr–Mar, Yearly FY, or Custom date range).
 */
export function buildTeamTargetsComparison(params: {
  sales: Sale[]
  payments: Payment[]
  companyCustomerIds?: Set<string>
  companyMonthlyTarget: number
  executives: ExecutiveTargetInput[]
  mode: TargetViewPeriod
  selectedMonthKey: string
  selectedFyStartYear: number
  selectedQuarter: 1 | 2 | 3 | 4
  customStart?: string
  customEnd?: string
  now?: Date
}): TeamTargetsComparisonResult {
  const companySales = params.companyCustomerIds
    ? params.sales.filter((s) => params.companyCustomerIds!.has(s.customerId))
    : params.sales
  const companyPayments = params.companyCustomerIds
    ? params.payments.filter((p) => params.companyCustomerIds!.has(p.customerId))
    : params.payments

  const company = computeTargetAchievement({
    sales: companySales,
    payments: companyPayments,
    monthlyQuota: params.companyMonthlyTarget,
    mode: params.mode,
    selectedMonthKey: params.selectedMonthKey,
    selectedFyStartYear: params.selectedFyStartYear,
    selectedQuarter: params.selectedQuarter,
    customStart: params.customStart,
    customEnd: params.customEnd,
    now: params.now,
  })

  // Pre-bucket sales & payments by customerId once for O(E + N) speed even with 50k rows
  const salesByCustomer = new Map<string, Sale[]>()
  for (const s of companySales) {
    if (s.isSuperseded) continue
    const arr = salesByCustomer.get(s.customerId)
    if (arr) arr.push(s)
    else salesByCustomer.set(s.customerId, [s])
  }
  const paymentsByCustomer = new Map<string, Payment[]>()
  for (const p of companyPayments) {
    if (p.isSuperseded) continue
    const arr = paymentsByCustomer.get(p.customerId)
    if (arr) arr.push(p)
    else paymentsByCustomer.set(p.customerId, [p])
  }

  const rows: ExecutiveTargetComparisonRow[] = []
  let unassignedRow: ExecutiveTargetComparisonRow | null = null
  let assignedCustomQuotaSum = 0
  let assignedTotalQuotaSum = 0
  let customQuotaExecCount = 0

  for (const ex of params.executives) {
    const exSales: Sale[] = []
    const exPayments: Payment[] = []
    for (const cid of ex.customerIds) {
      const sList = salesByCustomer.get(cid)
      if (sList) exSales.push(...sList)
      const pList = paymentsByCustomer.get(cid)
      if (pList) exPayments.push(...pList)
    }

    const stats = computeTargetAchievement({
      sales: exSales,
      payments: exPayments,
      monthlyQuota: ex.isUnassigned ? 0 : ex.monthlyQuota,
      mode: params.mode,
      selectedMonthKey: params.selectedMonthKey,
      selectedFyStartYear: params.selectedFyStartYear,
      selectedQuarter: params.selectedQuarter,
      customStart: params.customStart,
      customEnd: params.customEnd,
      now: params.now,
    })

    const built: ExecutiveTargetComparisonRow = {
      owner: ex.owner,
      isUnassigned: Boolean(ex.isUnassigned),
      accountCount: ex.accountCount,
      monthlyQuota: ex.isUnassigned ? 0 : Math.max(0, Math.round(ex.monthlyQuota || 0)),
      quotaSource: ex.isUnassigned ? 'none' : ex.quotaSource,
      periodLabel: stats.periodLabel,
      target: stats.target,
      achieved: stats.achieved,
      collections: stats.collections,
      gap: stats.gap,
      surplus: Math.max(0, stats.achieved - stats.target),
      attainmentPct: stats.attainmentPct,
      collectionPct: stats.collectionPct,
      projectedFinish: stats.projectedFinish,
      requiredPerDay: stats.requiredPerDay,
      elapsedDays: stats.elapsedDays,
      totalDays: stats.totalDays,
      remainingDays: stats.remainingDays,
      periodState: stats.periodState,
      status: stats.status,
    }

    if (ex.isUnassigned) {
      unassignedRow = built
    } else {
      rows.push(built)
      assignedTotalQuotaSum += built.monthlyQuota
      if (built.quotaSource === 'custom') {
        assignedCustomQuotaSum += built.monthlyQuota
        customQuotaExecCount += 1
      }
    }
  }

  return {
    company,
    rows,
    unassignedRow,
    assignedCustomQuotaSum: Math.round(assignedCustomQuotaSum),
    assignedTotalQuotaSum: Math.round(assignedTotalQuotaSum),
    unallocatedVsCompany: Math.round(params.companyMonthlyTarget - assignedTotalQuotaSum),
    assignedMonthlyCount: rows.length,
    customQuotaExecCount,
  }
}

export function computeTopBrandsFromInvoices(invoices: Invoice[], limit = 5): { brand: string; revenue: number; qty: number }[] {
  const map = new Map<string, { brand: string; revenue: number; qty: number }>()
  for (const inv of invoices) {
    if (inv.isSuperseded) continue
    if (inv.lineItems && inv.lineItems.length > 0) {
      for (const li of inv.lineItems) {
        if (li.isSuperseded) continue
        const name = (li.brandName || '').trim()
        if (!name) continue
        const qty = Number(li.qty) || 0
        const rev = Number(li.lineTotal) || qty * (Number(li.rate) || 0)
        const cur = map.get(name) || { brand: name, revenue: 0, qty: 0 }
        cur.qty += qty
        cur.revenue += rev
        map.set(name, cur)
      }
      continue
    }
    for (const item of inv.items || []) {
      const name = (item.productName || '').trim()
      if (!name) continue
      const qty = Number(item.quantity) || 0
      const rev = Number(item.amount) || qty * (Number(item.rate) || 0)
      const cur = map.get(name) || { brand: name, revenue: 0, qty: 0 }
      cur.qty += qty
      cur.revenue += rev
      map.set(name, cur)
    }
  }
  return Array.from(map.values())
    .sort((a, b) => b.revenue - a.revenue || b.qty - a.qty)
    .slice(0, limit)
}
