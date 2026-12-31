import type { Customer, Invoice, Payment, Product, Quote, Remark, Sale } from '../types'
import { getIndianFyBounds, selectUnmatchedSalesForInvoices } from './ledgerEngine'
import { extractPartnerMeta } from './partnerMetadata'
import { computePartnerTrajectory } from './partnerTrajectory'

export interface DivisionMixSlice {
  segment: string
  amount: number
  sharePct: number
  colorClass: string
}

export interface UnpaidBillDetail {
  id: string
  invoiceNo: string
  date: string
  ageDays: number
  unpaidAmount: number
  bucket: '0-30d' | '31-60d' | '60d+'
}

export interface PartnerLedgerSnapshot {
  lastOrderDateIso: string | null
  lastOrderAmount: number
  lastOrderInvoiceNo: string | null
  ytdSales: number
  avgOrderValue: number
  avgPaymentDays: number | null
  avgPaymentDaysLabel: string
  avgPaymentDaysTone: 'good' | 'warn' | 'bad' | 'neutral'
  avgReorderCycleDays: number
  creditLimit: number
  creditUsed: number
  availableCredit: number
  creditPct: number
  aging0_30: number
  aging31_60: number
  aging60Plus: number
  overdueTotal: number
  unpaidBills: UnpaidBillDetail[]
  autoFreeGoodsValueYtd: number
  totalInvoiced: number
  totalPaid: number
  divisionMix: DivisionMixSlice[]
  latestPaymentMode: string | null
  latestRemarkPaymentPromise: { amount: number | null; date: string; mode: string | null } | null
}

const DAY_MS = 1000 * 60 * 60 * 24

const SEGMENT_COLORS: Record<string, string> = {
  'Cardio-Diabetic': 'bg-blue-500',
  Cardiology: 'bg-blue-500',
  Diabetology: 'bg-cyan-500',
  Antibiotics: 'bg-emerald-500',
  Gastroenterology: 'bg-amber-500',
  'Ortho-Neuro': 'bg-violet-500',
  Orthopedics: 'bg-violet-500',
  Pediatrics: 'bg-pink-500',
  Derma: 'bg-rose-500',
  General: 'bg-slate-400',
}

function normalizeSegmentName(raw?: string | null): string {
  if (!raw) return 'General'
  const lower = raw.toLowerCase()
  if (lower.includes('cardio') || lower.includes('diab')) return 'Cardio-Diabetic'
  if (lower.includes('antibio')) return 'Antibiotics'
  if (lower.includes('gastro')) return 'Gastroenterology'
  if (lower.includes('ortho') || lower.includes('neuro')) return 'Ortho-Neuro'
  if (lower.includes('pedi')) return 'Pediatrics'
  if (lower.includes('derm')) return 'Derma'
  return raw
}

function parseDateMs(iso?: string | null): number {
  if (!iso) return NaN
  const normalized = iso.length === 10 ? `${iso}T00:00:00` : iso
  return new Date(normalized).getTime()
}

export function computePartnerLedger(params: {
  customer: Customer
  sales: Sale[]
  invoices: Invoice[]
  payments: Payment[]
  products: Product[]
  remarks?: Remark[]
  quotes?: Quote[]
  now?: Date
}): PartnerLedgerSnapshot {
  const { customer, sales, invoices, payments, products, remarks = [], quotes = [], now = new Date() } = params
  const nowMs = now.getTime()
  const curYear = now.getFullYear()
  const meta = extractPartnerMeta(customer)
  const trajectory = computePartnerTrajectory(customer, sales, now)

  const sortedInvoicesDesc = [...invoices]
    .filter(
      (i) =>
        !i.isSuperseded &&
        i.reconciliationSource !== 'SUPERSEDED_BY_MARG' &&
        Number(i.totalAmount) > 0 &&
        !Number.isNaN(parseDateMs(i.date)),
    )
    .sort((a, b) => parseDateMs(b.date) - parseDateMs(a.date))

  const sortedInvoicesAsc = [...sortedInvoicesDesc].reverse()

  const sortedSalesDesc = [...sales]
    .filter((s) => !s.isSuperseded && Number(s.amount) > 0 && !Number.isNaN(parseDateMs(s.date)))
    .sort((a, b) => parseDateMs(b.date) - parseDateMs(a.date))

  const sortedPaymentsAsc = [...payments]
    .filter(
      (p) =>
        !p.isSuperseded &&
        p.reconciliationSource !== 'SUPERSEDED_BY_MARG' &&
        Number(p.amount) > 0 &&
        !Number.isNaN(parseDateMs(p.date)),
    )
    .sort((a, b) => parseDateMs(a.date) - parseDateMs(b.date))

  // Build 1-to-1 reconciled order list (active invoices + unmatched Marg Sync / sales rows)
  const unmatchedSales = selectUnmatchedSalesForInvoices(sortedInvoicesAsc, sortedSalesDesc)
  const reconciledOrdersAsc = [
    ...sortedInvoicesAsc.map((inv) => ({
      id: inv.id,
      refNo: inv.invoiceNo || 'Invoice',
      date: inv.date.slice(0, 10),
      ms: parseDateMs(inv.date),
      amount: Number(inv.totalAmount) || 0,
      isInvoice: true,
    })),
    ...unmatchedSales
      .filter((s) => !Number.isNaN(parseDateMs(s.date)))
      .map((s) => ({
        id: s.id,
        refNo: `SYN-${String(s.id).replace(/[^a-zA-Z0-9]/g, '').slice(-6).toUpperCase()}`,
        date: s.date.slice(0, 10),
        ms: parseDateMs(s.date),
        amount: Number(s.amount) || 0,
        isInvoice: false,
      })),
  ].sort((a, b) => a.ms - b.ms)
  const reconciledOrdersDesc = [...reconciledOrdersAsc].reverse()

  // 1. Last Order Date & Amount (authoritative match across invoices + Marg Sync sales)
  let lastOrderDateIso: string | null = null
  let lastOrderAmount = 0
  let lastOrderInvoiceNo: string | null = null

  if (reconciledOrdersDesc[0]) {
    lastOrderDateIso = reconciledOrdersDesc[0].date
    lastOrderAmount = reconciledOrdersDesc[0].amount
    lastOrderInvoiceNo = reconciledOrdersDesc[0].refNo
  } else if (customer.lastOrderDate) {
    lastOrderDateIso = customer.lastOrderDate.slice(0, 10)
    lastOrderAmount = Number(customer.salesThisMonth) || 0
  }

  // 2. FY-YTD Sales (Indian Financial Year Apr 1 – Mar 31, matching Party Ledger & Gift Slabs)
  const fy = getIndianFyBounds(now)
  let ytdSales = reconciledOrdersAsc
    .filter((o) => o.date >= fy.from && o.date <= fy.to)
    .reduce((sum, o) => sum + o.amount, 0)
  if (ytdSales === 0 && (customer.salesThisMonth || 0) > 0) {
    ytdSales = Number(customer.salesThisMonth) || 0
  }

  // 3. AOV from reconciled order list (no double-counting, no dropped Marg Sync sales)
  const orderAmounts = reconciledOrdersAsc.map((o) => o.amount)

  const avgOrderValue =
    orderAmounts.length > 0
      ? Math.round(orderAmounts.reduce((a, b) => a + b, 0) / orderAmounts.length)
      : Math.round(customer.avg6MoSales || customer.salesThisMonth || 0)

  // 4. FIFO Order-to-Payment Matching for Avg Payment Days & Unpaid Aging (includes Marg Sync sales!)
  const totalInvoiced = reconciledOrdersAsc.reduce((s, o) => s + o.amount, 0)
  const totalPaid = sortedPaymentsAsc.reduce((s, p) => s + (Number(p.amount) || 0), 0)

  let weightedClearedDays = 0
  let clearedAmount = 0

  const invRemaining = reconciledOrdersAsc.map((ord) => ({
    inv: { id: ord.id, invoiceNo: ord.refNo, date: ord.date, totalAmount: ord.amount },
    ms: ord.ms,
    rem: ord.amount,
  }))

  let payIdx = 0
  let payRem = sortedPaymentsAsc[0] ? Number(sortedPaymentsAsc[0].amount) || 0 : 0

  for (const slice of invRemaining) {
    while (slice.rem > 0 && payIdx < sortedPaymentsAsc.length) {
      const p = sortedPaymentsAsc[payIdx]
      const pMs = parseDateMs(p.date)
      const applied = Math.min(slice.rem, payRem)
      if (applied > 0 && !Number.isNaN(slice.ms) && !Number.isNaN(pMs)) {
        const daysToClear = Math.max(0, Math.round((pMs - slice.ms) / DAY_MS))
        weightedClearedDays += daysToClear * applied
        clearedAmount += applied
      }
      slice.rem -= applied
      payRem -= applied
      if (payRem <= 0.01) {
        payIdx++
        payRem = sortedPaymentsAsc[payIdx] ? Number(sortedPaymentsAsc[payIdx].amount) || 0 : 0
      }
    }
  }

  // Open unpaid invoices contribute live aging days if not yet cleared
  const unpaidSlices = invRemaining.filter((s) => s.rem > 0)
  const unpaidBills: UnpaidBillDetail[] = unpaidSlices.map((s) => {
    const ageDays = Math.max(0, Math.floor((nowMs - s.ms) / DAY_MS))
    return {
      id: s.inv.id,
      invoiceNo: s.inv.invoiceNo || 'Invoice',
      date: s.inv.date.slice(0, 10),
      ageDays,
      unpaidAmount: Math.round(s.rem),
      bucket: ageDays > 60 ? '60d+' : ageDays > 30 ? '31-60d' : '0-30d',
    }
  })

  // Auto-calculate YTD free-goods scheme promo value from saved quotes
  const autoFreeGoodsValueYtd = Math.round(
    quotes
      .filter((q) => {
        if (q.customerId !== customer.id || q.status === 'Cancelled') return false
        const qYear = new Date(q.createdAt).getFullYear()
        return Number.isNaN(qYear) || qYear === curYear
      })
      .reduce(
        (sum, q) =>
          sum +
          (q.items || []).reduce(
            (iSum, item) => iSum + (Number(item.freeSchemeUnits) || 0) * (Number(item.ptrRate) || 0),
            0,
          ),
        0,
      ),
  )
  let openWeightedDays = 0
  let openUnpaidAmt = 0
  for (const s of unpaidSlices) {
    const ageDays = Math.max(0, Math.round((nowMs - s.ms) / DAY_MS))
    openWeightedDays += ageDays * s.rem
    openUnpaidAmt += s.rem
  }

  let avgPaymentDays: number | null = null
  let avgPaymentDaysLabel = 'No Receipts'
  let avgPaymentDaysTone: 'good' | 'warn' | 'bad' | 'neutral' = 'neutral'

  if (clearedAmount > 0) {
    avgPaymentDays = Math.round(weightedClearedDays / clearedAmount)
    avgPaymentDaysLabel = `${avgPaymentDays}d settled`
    avgPaymentDaysTone = avgPaymentDays > 45 ? 'bad' : avgPaymentDays > 30 ? 'warn' : 'good'
  } else if (openUnpaidAmt > 0) {
    avgPaymentDays = Math.round(openWeightedDays / openUnpaidAmt)
    avgPaymentDaysLabel = `${avgPaymentDays}d unpaid`
    avgPaymentDaysTone = avgPaymentDays > 45 ? 'bad' : avgPaymentDays > 21 ? 'warn' : 'good'
  } else if ((Number(customer.outstandingBalance) || 0) <= 0) {
    avgPaymentDays = 0
    avgPaymentDaysLabel = '0d (Clean)'
    avgPaymentDaysTone = 'good'
  }

  // 5. Overdue Aging & Credit Used — unified single source of truth
  // If outstandingBalance is explicitly maintained in CRM summary, reconcile aging directly to it;
  // allocate across oldest unpaid invoice slices first, then remainder to customer.daysSinceLastOrder.
  const creditUsed = Math.max(0, Number(customer.outstandingBalance) || 0)
  let d0_30 = 0
  let d31_60 = 0
  let d60Plus = 0

  if (creditUsed > 0) {
    let toAllocate = creditUsed
    const sourceSlices =
      unpaidSlices.length > 0
        ? unpaidSlices.map((s) => ({ ms: s.ms, amt: s.rem }))
        : sortedInvoicesAsc.map((i) => ({ ms: parseDateMs(i.date), amt: Number(i.totalAmount) || 0 }))

    for (const s of sourceSlices) {
      if (toAllocate <= 0) break
      const ageDays = Math.max(0, Math.floor((nowMs - s.ms) / DAY_MS))
      const alloc = Math.min(toAllocate, s.amt)
      if (ageDays > 60) d60Plus += alloc
      else if (ageDays > 30) d31_60 += alloc
      else d0_30 += alloc
      toAllocate -= alloc
    }

    if (toAllocate > 0) {
      const days = customer.daysSinceLastOrder || 0
      if (days > 60) d60Plus += toAllocate
      else if (days > 30) d31_60 += toAllocate
      else d0_30 += toAllocate
    }
  }

  const overdueTotal = d31_60 + d60Plus
  const baseLimit =
    meta.creditLimitOverride ||
    Math.max(300000, Math.ceil(((customer.avg6MoSales || 200000) * 0.5) / 50000) * 50000)
  const creditLimit = Math.max(baseLimit, creditUsed)
  const availableCredit = Math.max(0, creditLimit - creditUsed)
  const creditPct = creditLimit > 0 ? Math.min(100, Math.round((creditUsed / creditLimit) * 100)) : 0

  // 6. Product Division Mix from customerInvoices items
  const productLookup = new Map<string, Product>()
  products.forEach((p) => {
    if (p.brandName) productLookup.set(p.brandName.trim().toLowerCase(), p)
  })

  const segTotals = new Map<string, number>()
  let totalSegAmount = 0
  for (const inv of sortedInvoicesDesc) {
    if (inv.lineItems && inv.lineItems.length > 0) {
      for (const li of inv.lineItems) {
        if (li.isSuperseded) continue
        const p = productLookup.get((li.brandName || '').trim().toLowerCase())
        const seg = normalizeSegmentName(p?.segment)
        const amt = Number(li.lineTotal) || (Number(li.qty) || 0) * (Number(li.rate) || 0)
        if (amt > 0) {
          segTotals.set(seg, (segTotals.get(seg) ?? 0) + amt)
          totalSegAmount += amt
        }
      }
      continue
    }
    for (const item of inv.items || []) {
      const p = productLookup.get((item.productName || '').trim().toLowerCase())
      const seg = normalizeSegmentName(p?.segment)
      const amt = Number(item.amount) || (Number(item.quantity) || 0) * (Number(item.rate) || 0)
      if (amt > 0) {
        segTotals.set(seg, (segTotals.get(seg) ?? 0) + amt)
        totalSegAmount += amt
      }
    }
  }

  const divisionMix: DivisionMixSlice[] = Array.from(segTotals.entries())
    .map(([segment, amount]) => ({
      segment,
      amount,
      sharePct: totalSegAmount > 0 ? Math.round((amount / totalSegAmount) * 100) : 0,
      colorClass: SEGMENT_COLORS[segment] || 'bg-slate-500',
    }))
    .sort((a, b) => b.amount - a.amount)

  // Latest payment mode & any remark-based promise fallback
  const latestPaymentMode = sortedPaymentsAsc[sortedPaymentsAsc.length - 1]?.paymentMode || null
  let latestRemarkPaymentPromise: { amount: number | null; date: string; mode: string | null } | null = null
  for (const r of remarks) {
    if (/Outcome:PaymentPromised|promis|rtgs|neft|utr/i.test(r.remark)) {
      const lakhM = /(?:₹|rs\.?)?\s*(\d+(?:\.\d+)?)\s*(?:l|lac|lakh)/i.exec(r.remark)
      const kM = /(?:₹|rs\.?)?\s*(\d+(?:\.\d+)?)\s*k\b/i.exec(r.remark)
      const numM = /₹\s*([\d,]+)/.exec(r.remark)
      const amt = lakhM
        ? Math.round(Number(lakhM[1]) * 100000)
        : kM
          ? Math.round(Number(kM[1]) * 1000)
          : numM
            ? Math.round(Number(numM[1].replace(/,/g, '')))
            : null
      const modeM = /\b(NEFT|RTGS|UPI|IMPS|PDC|Cheque)\b/i.exec(r.remark)
      latestRemarkPaymentPromise = {
        amount: amt,
        date: r.timestamp.slice(0, 10),
        mode: modeM ? modeM[1].toUpperCase() : null,
      }
      break
    }
  }

  return {
    lastOrderDateIso,
    lastOrderAmount,
    lastOrderInvoiceNo,
    ytdSales,
    avgOrderValue,
    avgPaymentDays,
    avgPaymentDaysLabel,
    avgPaymentDaysTone,
    avgReorderCycleDays: trajectory.avgReorderCycleDays,
    creditLimit,
    creditUsed,
    availableCredit,
    creditPct,
    aging0_30: d0_30,
    aging31_60: d31_60,
    aging60Plus: d60Plus,
    overdueTotal,
    unpaidBills,
    autoFreeGoodsValueYtd,
    totalInvoiced,
    totalPaid,
    divisionMix,
    latestPaymentMode,
    latestRemarkPaymentPromise,
  }
}
