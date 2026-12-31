import type { Customer, Invoice, Payment, Product, Sale } from '@/types'
import type {
  DebtorSummaryRow,
  DivisionRevenueSlice,
  KpiAgingSegment,
  KpiPartnerDot,
  ReceivablesAgingBucket,
  TopSkuMetric,
} from '@/components/crm-dashboard/types'

const DAY_MS = 1000 * 60 * 60 * 24

function parseLocalDate(dateStr: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr)
  if (match) {
    return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  }
  return new Date(dateStr)
}

function toLocalIsoDate(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

function normalizeTherapeuticDivision(raw?: string | null): string | null {
  if (!raw) return null
  const trimmed = raw.trim()
  if (!trimmed) return null
  const lower = trimmed.toLowerCase()
  if (lower.includes('cardio') || lower.includes('cardiac') || lower.includes('diab')) return 'Cardio-Diabetic'
  if (lower.includes('antibio') || lower.includes('anti-infect') || lower.includes('infect')) return 'Antibiotics'
  if (lower.includes('gastro') || lower.includes('ppi') || lower.includes('hepa')) return 'Gastroenterology'
  if (lower.includes('ortho') || lower.includes('neuro') || lower.includes('pain') || lower.includes('nsaid')) return 'Ortho-Neuro'
  if (lower.includes('pedi') || lower.includes('paed')) return 'Pediatrics'
  if (lower.includes('derm') || lower.includes('skin') || lower.includes('cosme')) return 'Dermatology'
  if (lower.includes('critical') || lower.includes('icu') || lower.includes('inject')) return 'Critical Care & Inject.'
  if (lower.includes('gyna') || lower.includes('gyne') || lower.includes('obs')) return 'Gynecology'
  if (lower.includes('resp') || lower.includes('pulmo') || lower.includes('ent') || lower.includes('cough')) return 'Respiratory / ENT'
  if (lower.includes('ophth') || lower.includes('eye')) return 'Ophthalmic'
  if (lower.includes('dent') || lower.includes('oral')) return 'Dental'
  if (lower.includes('urol') || lower.includes('nephro')) return 'Urology / Nephro'
  if (lower.includes('ayur') || lower.includes('herb') || lower.includes('unani')) return 'Ayurvedic / Herbal'
  if (lower.includes('vet')) return 'Veterinary'
  if (lower.includes('nutra') || lower.includes('vitamin') || lower.includes('general')) return 'General / Nutra'
  // Preserve genuine custom division/segment names instead of collapsing them into "Other"
  if (trimmed.length >= 3 && trimmed.length <= 28 && !/^(n\/?a|none|other|misc|-+)$/i.test(trimmed)) {
    return trimmed
  }
  return null
}

function extractTherapeuticDivisionsFromCustomer(customer: Customer): string[] {
  const found = new Set<string>()
  for (const div of customer.coveredDivisions || []) {
    const norm = normalizeTherapeuticDivision(div)
    if (norm && norm !== 'General') found.add(norm)
  }
  for (const tag of customer.tags || []) {
    if (
      /^(owner|city|pin|gstin|dlexp|dl20b|dl21b|dl20bno|dl21bno|agreement|monoexp|lockedpins|divs|potential|fieldmrs|promoytd|paymode|chqret|creditlimit|creditdays|transport|contact|gapreason):/i.test(
        tag,
      )
    ) {
      continue
    }
    const norm = normalizeTherapeuticDivision(tag)
    if (norm && norm !== 'General') found.add(norm)
  }
  return Array.from(found)
}

/**
 * Computes revenue grouped by product therapeutic division,
 * capped at top 4 therapeutic divisions + "Other", reconciled strictly to totalRevenue.
 */
export function computeDivisionRevenueMix(params: {
  scopedCustomers: Customer[]
  periodMatchingSales: Sale[]
  invoices: Invoice[]
  products: Product[]
  period: string
  totalRevenue: number
}): DivisionRevenueSlice[] {
  const { scopedCustomers, periodMatchingSales, invoices, products, period, totalRevenue } = params
  if (totalRevenue <= 0 || scopedCustomers.length === 0) return []

  const productByBrand = new Map<string, Product>()
  products.forEach((p) => {
    if (p.brandName) productByBrand.set(p.brandName.trim().toLowerCase(), p)
  })

  const invoicesByCustomer = new Map<string, Invoice[]>()
  invoices.forEach((inv) => {
    if (inv.isSuperseded || inv.reconciliationSource === 'SUPERSEDED_BY_MARG') return
    const list = invoicesByCustomer.get(inv.customerId) || []
    list.push(inv)
    invoicesByCustomer.set(inv.customerId, list)
  })

  const ledgerByCustomer = new Map<string, number>()
  periodMatchingSales.forEach((s) => {
    ledgerByCustomer.set(s.customerId, (ledgerByCustomer.get(s.customerId) ?? 0) + (Number(s.amount) || 0))
  })

  const useCustomerMtd =
    period === 'this-month' && scopedCustomers.some((c) => (Number(c.salesThisMonth) || 0) > 0)

  const divisionTotals = new Map<string, number>()

  for (const cust of scopedCustomers) {
    const custRev = useCustomerMtd
      ? Number(cust.salesThisMonth) || 0
      : ledgerByCustomer.get(cust.id) ?? 0
    if (custRev <= 0) continue

    const custInvoices = invoicesByCustomer.get(cust.id) || []
    const itemMix = new Map<string, number>()
    let itemSum = 0

    for (const inv of custInvoices) {
      if (inv.lineItems && inv.lineItems.length > 0) {
        for (const li of inv.lineItems) {
          if (li.isSuperseded) continue
          const prod = productByBrand.get((li.brandName || '').trim().toLowerCase())
          const div = normalizeTherapeuticDivision(prod?.segment) ?? 'General'
          const amt = Number(li.lineTotal) || (Number(li.qty) || 0) * (Number(li.rate) || 0)
          if (amt > 0) {
            itemMix.set(div, (itemMix.get(div) ?? 0) + amt)
            itemSum += amt
          }
        }
        continue
      }
      for (const item of inv.items || []) {
        const prod = productByBrand.get((item.productName || '').trim().toLowerCase())
        const div = normalizeTherapeuticDivision(prod?.segment) ?? 'General'
        const amt = Number(item.amount) || (Number(item.quantity) || 0) * (Number(item.rate) || 0)
        if (amt > 0) {
          itemMix.set(div, (itemMix.get(div) ?? 0) + amt)
          itemSum += amt
        }
      }
    }

    if (itemSum > 0) {
      itemMix.forEach((amt, div) => {
        const share = (amt / itemSum) * custRev
        divisionTotals.set(div, (divisionTotals.get(div) ?? 0) + share)
      })
    } else {
      const taggedDivs = extractTherapeuticDivisionsFromCustomer(cust)
      if (taggedDivs.length > 0) {
        const perDiv = custRev / taggedDivs.length
        taggedDivs.forEach((div) => {
          divisionTotals.set(div, (divisionTotals.get(div) ?? 0) + perDiv)
        })
      } else {
        divisionTotals.set('General', (divisionTotals.get('General') ?? 0) + custRev)
      }
    }
  }

  const rawEntries = Array.from(divisionTotals.entries()).filter(([, amt]) => amt > 0)
  if (rawEntries.length === 0) return []

  const rawSum = rawEntries.reduce((sum, [, amt]) => sum + amt, 0)
  const scale = rawSum > 0 ? totalRevenue / rawSum : 1

  const named = rawEntries
    .filter(([div]) => div !== 'General')
    .map(([div, amt]) => ({ division: div, amount: amt * scale }))
    .sort((a, b) => b.amount - a.amount)

  const generalAmt = (divisionTotals.get('General') ?? 0) * scale

  const topFour = named.slice(0, 4)
  const otherAmt = named.slice(4).reduce((sum, item) => sum + item.amount, 0) + generalAmt

  const slices: { division: string; amount: number; colorKey: DivisionRevenueSlice['colorKey'] }[] = []
  const topColors: DivisionRevenueSlice['colorKey'][] = ['indigo', 'teal', 'slate', 'violet']

  topFour.forEach((item, idx) => {
    slices.push({
      division: item.division,
      amount: item.amount,
      colorKey: topColors[idx],
    })
  })

  if (otherAmt > 0.01) {
    slices.push({
      division: 'Other',
      amount: otherAmt,
      colorKey: 'other',
    })
  }

  // Reconcile rounded amounts strictly to Math.round(totalRevenue)
  const targetTotal = Math.round(totalRevenue)
  const rounded = slices.map((s) => ({
    ...s,
    amount: Math.round(s.amount),
  }))
  const roundedSum = rounded.reduce((sum, s) => sum + s.amount, 0)
  if (rounded.length > 0 && targetTotal !== roundedSum) {
    rounded[0].amount = Math.max(0, rounded[0].amount + (targetTotal - roundedSum))
  }

  return rounded.map((s) => ({
    division: s.division,
    amount: s.amount,
    sharePct: targetTotal > 0 ? Math.round((s.amount / targetTotal) * 100) : 0,
    colorKey: s.colorKey,
  }))
}

export function computeReceivablesAgingBuckets(params: {
  scopedCustomers: Customer[]
  invoices: Invoice[]
  payments: Payment[]
  cutoffEnd: Date
}): {
  buckets: ReceivablesAgingBucket[]
  kpiSegments: KpiAgingSegment[]
  totalOutstanding: number
  overdue31Plus: number
  dueIn7Days: number
  bucketKeyByCustomerId: Record<string, ReceivablesAgingBucket['key']>
  topDebtors: DebtorSummaryRow[]
  weightedAvgAgeDays: number | null
} {
  const { scopedCustomers, invoices, payments, cutoffEnd } = params
  const nowMs = cutoffEnd.getTime()

  const invByCustomer = new Map<string, Invoice[]>()
  invoices.forEach((inv) => {
    if (inv.isSuperseded || inv.reconciliationSource === 'SUPERSEDED_BY_MARG') return
    const list = invByCustomer.get(inv.customerId) || []
    list.push(inv)
    invByCustomer.set(inv.customerId, list)
  })

  const payByCustomer = new Map<string, Payment[]>()
  payments.forEach((pay) => {
    if (pay.isSuperseded || pay.reconciliationSource === 'SUPERSEDED_BY_MARG') return
    const list = payByCustomer.get(pay.customerId) || []
    list.push(pay)
    payByCustomer.set(pay.customerId, list)
  })

  const bucketAmounts: Record<ReceivablesAgingBucket['key'], number> = {
    '0-30d': 0,
    '31-60d': 0,
    '61-90d': 0,
    '90d+': 0,
  }
  const bucketAccounts: Record<ReceivablesAgingBucket['key'], Set<string>> = {
    '0-30d': new Set(),
    '31-60d': new Set(),
    '61-90d': new Set(),
    '90d+': new Set(),
  }
  const bucketKeyByCustomerId: Record<string, ReceivablesAgingBucket['key']> = {}
  const debtorCandidates: Array<Omit<DebtorSummaryRow, 'shareOfTotalArPct'>> = []

  const pickBucket = (ageDays: number): ReceivablesAgingBucket['key'] => {
    if (ageDays > 90) return '90d+'
    if (ageDays > 60) return '61-90d'
    if (ageDays > 30) return '31-60d'
    return '0-30d'
  }

  let totalOutstanding = 0
  let dueIn7Days = 0
  let weightedAgeNumerator = 0

  for (const cust of scopedCustomers) {
    const outstanding = Math.max(0, Number(cust.outstandingBalance) || 0)
    if (outstanding <= 0) continue
    totalOutstanding += outstanding

    const custInvoices = (invByCustomer.get(cust.id) || [])
      .map((inv) => {
        const ms = parseLocalDate(inv.date).getTime()
        const explicitDueMs = inv.dueDate ? parseLocalDate(inv.dueDate).getTime() : NaN
        const creditDays = Number(inv.creditDays) || 30
        const dueMs = !Number.isNaN(explicitDueMs) ? explicitDueMs : ms + creditDays * DAY_MS
        return {
          ms,
          dueMs,
          rem: Number(inv.totalAmount) || 0,
        }
      })
      .filter((i) => !Number.isNaN(i.ms) && i.rem > 0)
      .sort((a, b) => a.ms - b.ms)

    const custPayments = (payByCustomer.get(cust.id) || [])
      .map((p) => ({
        ms: parseLocalDate(p.date).getTime(),
        amt: Number(p.amount) || 0,
      }))
      .filter((p) => !Number.isNaN(p.ms) && p.amt > 0)
      .sort((a, b) => a.ms - b.ms)

    let payIdx = 0
    let payRem = custPayments[0]?.amt ?? 0
    for (const inv of custInvoices) {
      while (inv.rem > 0 && payIdx < custPayments.length) {
        const applied = Math.min(inv.rem, payRem)
        inv.rem -= applied
        payRem -= applied
        if (payRem <= 0.01) {
          payIdx += 1
          payRem = custPayments[payIdx]?.amt ?? 0
        }
      }
    }

    const unpaidSlices = custInvoices.filter((i) => i.rem > 0)
    let toAllocate = outstanding
    let oldestAgeForCust = 0
    let custOverdueAmt = 0
    let worstBucket: ReceivablesAgingBucket['key'] = '0-30d'
    const bucketRank: Record<ReceivablesAgingBucket['key'], number> = {
      '0-30d': 0,
      '31-60d': 1,
      '61-90d': 2,
      '90d+': 3,
    }

    const sourceSlices =
      unpaidSlices.length > 0 ? unpaidSlices : custInvoices.map((i) => ({ ms: i.ms, dueMs: i.dueMs, rem: i.rem }))

    for (const slice of sourceSlices) {
      if (toAllocate <= 0) break
      const alloc = Math.min(toAllocate, slice.rem)
      if (alloc <= 0) continue
      const ageDays = Math.max(0, Math.floor((nowMs - slice.ms) / DAY_MS))
      const key = pickBucket(ageDays)
      bucketAmounts[key] += alloc
      bucketAccounts[key].add(cust.id)
      weightedAgeNumerator += alloc * ageDays
      if (ageDays > oldestAgeForCust) oldestAgeForCust = ageDays
      if (ageDays > 30) custOverdueAmt += alloc
      if (bucketRank[key] > bucketRank[worstBucket]) worstBucket = key
      const daysUntilDue = Math.ceil((slice.dueMs - nowMs) / DAY_MS)
      if (daysUntilDue >= 0 && daysUntilDue <= 7) {
        dueIn7Days += alloc
      }
      toAllocate -= alloc
    }

    if (toAllocate > 0) {
      const rawDays =
        cust.daysSinceLastOrder !== null && cust.daysSinceLastOrder !== undefined && Number.isFinite(cust.daysSinceLastOrder)
          ? Math.max(0, Number(cust.daysSinceLastOrder))
          : 0
      const key = pickBucket(rawDays)
      bucketAmounts[key] += toAllocate
      bucketAccounts[key].add(cust.id)
      weightedAgeNumerator += toAllocate * rawDays
      if (rawDays > oldestAgeForCust) oldestAgeForCust = rawDays
      if (rawDays > 30) custOverdueAmt += toAllocate
      if (bucketRank[key] > bucketRank[worstBucket]) worstBucket = key
    }

    bucketKeyByCustomerId[cust.id] = worstBucket
    debtorCandidates.push({
      partnerId: cust.id,
      partnerName: cust.firmName || cust.name,
      territory: cust.state || 'Unspecified',
      outstanding: Math.round(outstanding),
      overdueAmount: Math.round(custOverdueAmt),
      ageDays: oldestAgeForCust,
      bucketKey: worstBucket,
      phone: cust.contact,
      hasCreditHold: cust.flag === 'Red' || (cust.tags || []).some((t) => t.toLowerCase().includes('credit hold')),
    })
  }

  const meta: {
    key: ReceivablesAgingBucket['key']
    label: string
    sublabel: string
    tone: KpiAgingSegment['tone']
  }[] = [
    { key: '0-30d', label: '0–30d', sublabel: 'Current', tone: 'current' },
    { key: '31-60d', label: '31–60d', sublabel: 'Due soon', tone: '31-60' },
    { key: '61-90d', label: '61–90d', sublabel: 'Overdue', tone: '61-90' },
    { key: '90d+', label: '90d+', sublabel: 'Critical', tone: '90+' },
  ]

  const buckets: ReceivablesAgingBucket[] = meta.map((m) => {
    const amount = Math.round(bucketAmounts[m.key])
    return {
      key: m.key,
      label: m.label,
      sublabel: m.sublabel,
      amount,
      sharePct: totalOutstanding > 0 ? Math.round((amount / totalOutstanding) * 100) : 0,
      accountCount: bucketAccounts[m.key].size,
    }
  })

  const kpiSegments: KpiAgingSegment[] = meta.map((m, idx) => ({
    label: m.label,
    amount: buckets[idx].amount,
    tone: m.tone,
  }))

  const overdue31Plus = buckets[1].amount + buckets[2].amount + buckets[3].amount
  const roundedTotal = Math.round(totalOutstanding)
  const topDebtors: DebtorSummaryRow[] = debtorCandidates
    .sort((a, b) => b.overdueAmount - a.overdueAmount || b.outstanding - a.outstanding)
    .slice(0, 5)
    .map((d) => ({
      ...d,
      shareOfTotalArPct: roundedTotal > 0 ? Math.round((d.outstanding / roundedTotal) * 100) : 0,
    }))

  return {
    buckets,
    kpiSegments,
    totalOutstanding: roundedTotal,
    overdue31Plus,
    dueIn7Days: Math.round(dueIn7Days),
    bucketKeyByCustomerId,
    topDebtors,
    weightedAvgAgeDays: roundedTotal > 0 ? Math.round(weightedAgeNumerator / roundedTotal) : null,
  }
}

/**
 * Aggregates daily MTD billing points (Day 1 through today, e.g., 13-day sparkline)
 * or trailing 13 days for non-MTD filters.
 */
export function computeBilledSalesSparkline(params: {
  scopedSales: Sale[]
  authoritativeCurrentMtd: number
  cutoffEnd: Date
  period: string
}): { label: string; value: number }[] {
  const { scopedSales, authoritativeCurrentMtd, cutoffEnd, period } = params

  const daysToPlot = period === 'this-month' ? Math.max(2, cutoffEnd.getDate()) : 13
  const points: { key: string; label: string; value: number }[] = []
  const byDay = new Map<string, number>()

  if (period === 'this-month') {
    const year = cutoffEnd.getFullYear()
    const month = cutoffEnd.getMonth()
    const dayCount = cutoffEnd.getDate()
    if (dayCount === 1) {
      const prev = new Date(year, month, 0)
      points.push({
        key: toLocalIsoDate(prev),
        label: prev.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
        value: 0,
      })
    }
    for (let d = 1; d <= dayCount; d++) {
      const dt = new Date(year, month, d)
      const key = toLocalIsoDate(dt)
      const label = dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
      points.push({ key, label, value: 0 })
      byDay.set(key, 0)
    }
  } else {
    for (let offset = daysToPlot - 1; offset >= 0; offset--) {
      const dt = new Date(cutoffEnd.getFullYear(), cutoffEnd.getMonth(), cutoffEnd.getDate() - offset)
      const key = toLocalIsoDate(dt)
      const label = dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
      points.push({ key, label, value: 0 })
      byDay.set(key, 0)
    }
  }

  for (const s of scopedSales) {
    const sd = parseLocalDate(s.date)
    if (Number.isNaN(sd.getTime()) || sd > cutoffEnd) continue
    const key = toLocalIsoDate(sd)
    if (byDay.has(key)) {
      byDay.set(key, (byDay.get(key) ?? 0) + (Number(s.amount) || 0))
    }
  }

  const ledgerSum = Array.from(byDay.values()).reduce((sum, v) => sum + v, 0)
  if (period === 'this-month' && authoritativeCurrentMtd > 0 && ledgerSum === 0 && points.length > 0) {
    const lastKey = points[points.length - 1].key
    byDay.set(lastKey, authoritativeCurrentMtd)
  }

  return points.map((p) => ({
    label: p.label,
    value: byDay.get(p.key) ?? p.value,
  }))
}

/**
 * Converts daily MTD sales into a smooth cumulative curve vs. linear/seasonal pace reference
 * (replaces jagged single-spike EKG sparklines on KPI Card 1).
 */
export function computeCumulativeMtdSparkline(params: {
  dailySparkline: { label: string; value: number }[]
  targetToDate: number
}): { label: string; value: number; pace: number }[] {
  const { dailySparkline, targetToDate } = params
  if (dailySparkline.length === 0) return []
  let running = 0
  const n = dailySparkline.length
  return dailySparkline.map((pt, idx) => {
    running += Number(pt.value) || 0
    const pace = n > 0 ? Math.round((targetToDate * (idx + 1)) / n) : 0
    return {
      label: pt.label,
      value: Math.round(running),
      pace,
    }
  })
}

/**
 * Computes Top 5 selling SKUs & average distinct SKU basket breadth from invoice line items.
 * Super Admin margin % is computed ONLY when includeSuperAdminMargin === true.
 */
export function computeTopSellingSkus(params: {
  scopedCustomerIds: Set<string>
  invoices: Invoice[]
  products: Product[]
  cutoffEnd: Date
  period: string
  includeSuperAdminMargin?: boolean
}): {
  topSkus: TopSkuMetric[]
  avgSkusPerPartner: number
  singleSkuPartnerCount: number
  totalMatchedRevenue: number
} {
  const {
    scopedCustomerIds,
    invoices,
    products,
    cutoffEnd,
    period,
    includeSuperAdminMargin = false,
  } = params

  let cutoffStart: Date | null = null
  if (period === 'this-month') {
    cutoffStart = new Date(cutoffEnd.getFullYear(), cutoffEnd.getMonth(), 1, 0, 0, 0, 0)
  } else if (period === 'last-30d') {
    cutoffStart = new Date(cutoffEnd.getFullYear(), cutoffEnd.getMonth(), cutoffEnd.getDate() - 29, 0, 0, 0, 0)
  } else if (period === 'last-90d') {
    cutoffStart = new Date(cutoffEnd.getFullYear(), cutoffEnd.getMonth(), cutoffEnd.getDate() - 89, 0, 0, 0, 0)
  }

  const productByBrand = new Map<string, Product>()
  products.forEach((p) => {
    if (p.brandName) productByBrand.set(p.brandName.trim().toLowerCase(), p)
  })

  const skuAgg = new Map<
    string,
    {
      brandName: string
      division: string
      revenue: number
      units: number
      partners: Set<string>
      costSum: number
      matchedRevForMargin: number
    }
  >()
  const skusByPartner = new Map<string, Set<string>>()
  let totalMatchedRevenue = 0

  for (const inv of invoices) {
    if (inv.isSuperseded || inv.reconciliationSource === 'SUPERSEDED_BY_MARG') continue
    if (!scopedCustomerIds.has(inv.customerId)) continue
    const d = parseLocalDate(inv.date)
    if (Number.isNaN(d.getTime()) || d > cutoffEnd) continue
    if (cutoffStart && d < cutoffStart) continue

    const hasLineItems = Boolean(inv.lineItems && inv.lineItems.length > 0)
    const normalizedItems = hasLineItems
      ? (inv.lineItems || [])
          .filter((li) => !li.isSuperseded)
          .map((li) => ({
            rawName: (li.brandName || '').trim(),
            qty: Number(li.qty) || 0,
            rate: Number(li.rate) || 0,
            amt: Number(li.lineTotal) || (Number(li.qty) || 0) * (Number(li.rate) || 0),
          }))
      : (inv.items || []).map((item) => ({
          rawName: (item.productName || '').trim(),
          qty: Number(item.quantity) || 0,
          rate: Number(item.rate) || 0,
          amt: Number(item.amount) || (Number(item.quantity) || 0) * (Number(item.rate) || 0),
        }))

    for (const { rawName, qty, amt } of normalizedItems) {
      if (!rawName || amt <= 0) continue
      const key = rawName.toLowerCase()

      const prod = productByBrand.get(key)
      const div = normalizeTherapeuticDivision(prod?.segment) || 'General / Nutra'
      const entry = skuAgg.get(key) || {
        brandName: prod?.brandName || rawName,
        division: div,
        revenue: 0,
        units: 0,
        partners: new Set<string>(),
        costSum: 0,
        matchedRevForMargin: 0,
      }
      entry.revenue += amt
      entry.units += qty
      entry.partners.add(inv.customerId)
      if (includeSuperAdminMargin && prod && prod.purchaseRate > 0 && qty > 0) {
        entry.costSum += prod.purchaseRate * qty
        entry.matchedRevForMargin += amt
      }
      skuAgg.set(key, entry)
      totalMatchedRevenue += amt

      const pSet = skusByPartner.get(inv.customerId) || new Set<string>()
      pSet.add(key)
      skusByPartner.set(inv.customerId, pSet)
    }
  }

  const topSkus: TopSkuMetric[] = Array.from(skuAgg.values())
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 5)
    .map((s) => ({
      brandName: s.brandName,
      division: s.division,
      revenue: Math.round(s.revenue),
      units: Math.round(s.units),
      partnerCount: s.partners.size,
      sharePct: totalMatchedRevenue > 0 ? Math.round((s.revenue / totalMatchedRevenue) * 100) : 0,
      ...(includeSuperAdminMargin
        ? {
            grossMarginPct:
              s.matchedRevForMargin > 0
                ? Math.round(((s.matchedRevForMargin - s.costSum) / s.matchedRevForMargin) * 1000) / 10
                : null,
          }
        : {}),
    }))

  const partnerCounts = Array.from(skusByPartner.values()).map((set) => set.size)
  const avgSkusPerPartner =
    partnerCounts.length > 0
      ? Math.round((partnerCounts.reduce((a, b) => a + b, 0) / partnerCounts.length) * 10) / 10
      : 0
  const singleSkuPartnerCount = partnerCounts.filter((c) => c <= 2).length

  return {
    topSkus,
    avgSkusPerPartner,
    singleSkuPartnerCount,
    totalMatchedRevenue: Math.round(totalMatchedRevenue),
  }
}

/**
 * Builds a 12-dot partner activity indicator representing scoped partner MTD activity.
 */
export function computePartnerActivityDots(scopedCustomers: Customer[]): KpiPartnerDot[] {
  const total = scopedCustomers.length
  if (total === 0) return []

  const sorted = [...scopedCustomers].sort(
    (a, b) =>
      (Number(b.salesThisMonth) || 0) - (Number(a.salesThisMonth) || 0) ||
      (Number(b.avg6MoSales) || 0) - (Number(a.avg6MoSales) || 0),
  )

  if (total <= 12) {
    return sorted.map((c) => ({
      label: `${c.firmName || c.name}: ${(Number(c.salesThisMonth) || 0) > 0 ? 'Billed MTD' : '₹0 MTD'}`,
      active: (Number(c.salesThisMonth) || 0) > 0,
    }))
  }

  const activeCount = sorted.filter((c) => (Number(c.salesThisMonth) || 0) > 0).length
  const activeSlots = Math.round((activeCount / total) * 12)
  return Array.from({ length: 12 }, (_, idx) => {
    const isActive = idx < activeSlots
    return {
      label: isActive ? `${activeCount} of ${total} partners active MTD` : `${total - activeCount} of ${total} partners ₹0 MTD`,
      active: isActive,
    }
  })
}
