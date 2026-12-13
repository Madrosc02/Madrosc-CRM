import { useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ArrowUpRight,
  ExternalLink,
  FileText,
  Mail,
  MessageCircle,
  Package,
  Phone,
  ShieldAlert,
  ShieldCheck,
  Users,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { parseActivityRemark, stripActivityPrefix } from '@/lib/activityTelemetry'
import { computePartnerLedger } from '@/lib/partnerLedger'
import { extractPartnerMeta } from '@/lib/partnerMetadata'
import type { Customer, Invoice, Payment, Product, Remark, Sale } from '@/types'
import { formatDisplayDate, formatINR, formatLakh } from './format'
import { OverlayDialog } from './overlay-dialog'
import { StatusPill } from './panel'
import type { ExecutivePerformance, FranchisePartner } from './types'

export type FullRecordTarget =
  | { type: 'partner'; id: string }
  | { type: 'executive'; owner: string }
  | null

interface EntityRecordDrawerProps {
  target: FullRecordTarget
  customers: Customer[]
  partners: FranchisePartner[]
  executives: ExecutivePerformance[]
  sales: Sale[]
  invoices: Invoice[]
  payments: Payment[]
  products: Product[]
  remarks: Remark[]
  cutoffEnd: Date
  onClose: () => void
  onSelectPartnerRecord?: (partnerId: string) => void
  onOpenLegacyFullProfile?: (partnerId: string) => void
}

function getDlStatusSummary(customer: Customer, cutoffEnd: Date): {
  label: string
  detail: string
  tone: 'info' | 'warning' | 'critical'
} {
  const meta = extractPartnerMeta(customer)
  const dates = [meta.dl20bExpiry, meta.dl21bExpiry, meta.dlExpiryDate].filter(Boolean)
  if (dates.length === 0) {
    const hasDlTag = (customer.tags || []).some((t) => /dl expiry/i.test(t))
    return hasDlTag
      ? { label: 'Renewal due', detail: 'DL 20B/21B copy flagged', tone: 'warning' }
      : { label: 'On file', detail: 'DL 20B/21B active', tone: 'info' }
  }

  const parsed = dates
    .map((d) => ({ raw: d, ms: new Date(d).getTime() }))
    .filter((x) => !Number.isNaN(x.ms))
    .sort((a, b) => a.ms - b.ms)

  if (parsed.length === 0) {
    return { label: 'Recorded', detail: dates[0], tone: 'info' }
  }

  const earliest = parsed[0]
  const daysLeft = Math.ceil((earliest.ms - cutoffEnd.getTime()) / (1000 * 60 * 60 * 24))
  if (daysLeft < 0) {
    return {
      label: 'Expired',
      detail: `${Math.abs(daysLeft)}d past ${formatDisplayDate(earliest.raw.slice(0, 10))}`,
      tone: 'critical',
    }
  }
  if (daysLeft <= 45) {
    return {
      label: 'Expiring soon',
      detail: `${daysLeft}d left (${formatDisplayDate(earliest.raw.slice(0, 10))})`,
      tone: 'warning',
    }
  }
  return {
    label: 'Valid',
    detail: `Through ${formatDisplayDate(earliest.raw.slice(0, 10))}`,
    tone: 'info',
  }
}

export function EntityRecordDrawer({
  target,
  customers,
  partners,
  executives,
  sales,
  invoices,
  payments,
  products,
  remarks,
  cutoffEnd,
  onClose,
  onSelectPartnerRecord,
  onOpenLegacyFullProfile,
}: EntityRecordDrawerProps) {
  const navigate = useNavigate()

  const partner = useMemo(
    () => (target?.type === 'partner' ? partners.find((p) => p.id === target.id) ?? null : null),
    [target, partners],
  )
  const customer = useMemo(
    () => (target?.type === 'partner' ? customers.find((c) => c.id === target.id) ?? null : null),
    [target, customers],
  )
  const executive = useMemo(
    () =>
      target?.type === 'executive'
        ? executives.find((e) => (e.isUnassigned ? 'unassigned' : e.owner) === target.owner || e.owner === target.owner) ?? null
        : null,
    [target, executives],
  )

  const isOpen = (target?.type === 'partner' && partner !== null && customer !== null) || (target?.type === 'executive' && executive !== null)

  const title =
    target?.type === 'partner' && partner
      ? partner.name
      : target?.type === 'executive' && executive
        ? `${executive.owner} · Executive Record`
        : 'Record details'

  const description =
    target?.type === 'partner' && partner
      ? `${partner.territory}${partner.district ? ` · ${partner.district}` : ''} · ${partner.tier ?? 'No tier'} · Owner: ${partner.owner ?? 'Unassigned'}`
      : target?.type === 'executive' && executive
        ? `${executive.role} · ${executive.accountCount} assigned franchise partner${executive.accountCount === 1 ? '' : 's'}`
        : undefined

  return (
    <OverlayDialog
      open={isOpen}
      variant="drawer"
      size="2xl"
      title={title}
      description={description}
      onClose={onClose}
    >
      {target?.type === 'partner' && partner && customer && (
        <PartnerMasterDetail
          partner={partner}
          customer={customer}
          sales={sales.filter((s) => s.customerId === partner.id)}
          invoices={invoices.filter((i) => i.customerId === partner.id)}
          payments={payments.filter((p) => p.customerId === partner.id)}
          products={products}
          remarks={remarks.filter((r) => r.customerId === partner.id)}
          cutoffEnd={cutoffEnd}
          onOpenInCallMode={() => {
            onClose()
            navigate(`/call-mode?customerId=${encodeURIComponent(partner.id)}`)
          }}
          onOpenFullProfile={onOpenLegacyFullProfile ? () => onOpenLegacyFullProfile(partner.id) : undefined}
        />
      )}

      {target?.type === 'executive' && executive && (
        <ExecutiveMasterDetail
          executive={executive}
          assignedPartners={partners.filter((p) =>
            executive.isUnassigned ? !p.owner : p.owner === executive.owner,
          )}
          invoices={invoices}
          remarks={remarks}
          onInspectPartner={(partnerId) => onSelectPartnerRecord?.(partnerId)}
        />
      )}
    </OverlayDialog>
  )
}

function PartnerMasterDetail({
  partner,
  customer,
  sales,
  invoices,
  payments,
  products,
  remarks,
  cutoffEnd,
  onOpenInCallMode,
  onOpenFullProfile,
}: {
  partner: FranchisePartner
  customer: Customer
  sales: Sale[]
  invoices: Invoice[]
  payments: Payment[]
  products: Product[]
  remarks: Remark[]
  cutoffEnd: Date
  onOpenInCallMode: () => void
  onOpenFullProfile?: () => void
}) {
  const ledger = useMemo(
    () =>
      computePartnerLedger({
        customer,
        sales,
        invoices,
        payments,
        products,
        remarks,
        now: cutoffEnd,
      }),
    [customer, sales, invoices, payments, products, remarks, cutoffEnd],
  )

  const dlStatus = useMemo(() => getDlStatusSummary(customer, cutoffEnd), [customer, cutoffEnd])

  const itemizedInvoices = useMemo(() => {
    const unpaidById = new Map(ledger.unpaidBills.map((u) => [u.id, u]))
    const nowMs = cutoffEnd.getTime()
    return [...invoices]
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
      .map((inv) => {
        const unpaid = unpaidById.get(inv.id)
        const invMs = new Date(inv.date).getTime()
        const ageDays = Number.isNaN(invMs) ? 0 : Math.max(0, Math.floor((nowMs - invMs) / (1000 * 60 * 60 * 24)))
        const totalAmt = Number(inv.totalAmount) || 0
        const status: 'Paid' | 'Partial' | 'Overdue' | 'Current' = !unpaid
          ? 'Paid'
          : unpaid.unpaidAmount < totalAmt
            ? ageDays > 30
              ? 'Overdue'
              : 'Partial'
            : ageDays > 30
              ? 'Overdue'
              : 'Current'
        return {
          id: inv.id,
          invoiceNo: inv.invoiceNo,
          date: inv.date,
          amount: totalAmt,
          unpaidAmount: unpaid?.unpaidAmount ?? 0,
          status,
          daysOverdue: unpaid && ageDays > 30 ? ageDays : 0,
        }
      })
  }, [invoices, ledger.unpaidBills, cutoffEnd])

  const topSkus = useMemo(() => {
    const productByBrand = new Map<string, Product>()
    products.forEach((p) => {
      if (p.brandName) productByBrand.set(p.brandName.trim().toLowerCase(), p)
    })
    const skuMap = new Map<string, { name: string; segment: string; qty: number; amount: number }>()
    invoices.forEach((inv) => {
      ;(inv.items || []).forEach((item) => {
        const key = (item.productName || 'SKU').trim()
        const prod = productByBrand.get(key.toLowerCase())
        const amt = Number(item.amount) || (Number(item.quantity) || 0) * (Number(item.rate) || 0)
        const qty = Number(item.quantity) || 0
        const existing = skuMap.get(key) || {
          name: key,
          segment: prod?.segment || 'General',
          qty: 0,
          amount: 0,
        }
        existing.qty += qty
        existing.amount += amt
        skuMap.set(key, existing)
      })
    })
    return Array.from(skuMap.values())
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 6)
  }, [invoices, products])

  const sortedPayments = useMemo(
    () => [...payments].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()),
    [payments],
  )

  return (
    <div className="flex flex-col gap-5">
      {/* Shortcut Header Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/35 px-3.5 py-2.5">
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span>Contact: <strong className="text-foreground">{partner.contactName}</strong></span>
          {partner.phone && (
            <>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{partner.phone}</span>
            </>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {onOpenFullProfile && (
            <button
              type="button"
              onClick={onOpenFullProfile}
              className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2.5 py-1.5 text-xs font-medium text-foreground hover:bg-muted cursor-pointer"
            >
              <ExternalLink className="size-3.5" aria-hidden="true" />
              Full Profile
            </button>
          )}
          <button
            type="button"
            onClick={onOpenInCallMode}
            className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground shadow-xs hover:bg-primary/90 cursor-pointer"
          >
            <Phone className="size-3.5" aria-hidden="true" />
            Open in Call Mode
          </button>
        </div>
      </div>

      {/* 4-Card Summary */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-lg border border-blue-200/70 bg-gradient-to-b from-blue-50/50 to-white p-3 dark:border-blue-800/35 dark:from-blue-950/25 dark:to-slate-900">
          <span className="text-[11px] font-medium text-muted-foreground">Billed MTD</span>
          <p className="mt-0.5 text-lg font-bold tracking-tight text-foreground tabular-nums">
            {formatLakh(partner.billedThisMonth)}
          </p>
          <span className="text-[11px] text-muted-foreground tabular-nums">
            YTD: {formatLakh(ledger.ytdSales)}
          </span>
        </div>

        <div className="rounded-lg border border-emerald-200/70 bg-gradient-to-b from-emerald-50/50 to-white p-3 dark:border-emerald-800/35 dark:from-emerald-950/25 dark:to-slate-900">
          <span className="text-[11px] font-medium text-muted-foreground">Collected</span>
          <p className="mt-0.5 text-lg font-bold tracking-tight text-emerald-700 dark:text-emerald-300 tabular-nums">
            {formatLakh(ledger.totalPaid)}
          </p>
          <span className="text-[11px] text-muted-foreground tabular-nums">
            {ledger.avgPaymentDaysLabel}
          </span>
        </div>

        <div className="rounded-lg border border-rose-200/70 bg-gradient-to-b from-rose-50/50 to-white p-3 dark:border-rose-800/35 dark:from-rose-950/25 dark:to-slate-900">
          <span className="text-[11px] font-medium text-muted-foreground">Overdue</span>
          <p
            className={cn(
              'mt-0.5 text-lg font-bold tracking-tight tabular-nums',
              partner.overdueAmount > 0 ? 'text-rose-700 dark:text-rose-300' : 'text-foreground',
            )}
          >
            {formatLakh(partner.overdueAmount)}
          </p>
          <span className="text-[11px] text-muted-foreground tabular-nums">
            Open: {formatLakh(partner.outstanding)}
          </span>
        </div>

        <div className="rounded-lg border border-border bg-card p-3">
          <div className="flex items-center justify-between gap-1">
            <span className="text-[11px] font-medium text-muted-foreground">DL 20B / 21B</span>
            {dlStatus.tone === 'info' ? (
              <ShieldCheck className="size-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            ) : (
              <ShieldAlert className="size-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
            )}
          </div>
          <div className="mt-1">
            <StatusPill tone={dlStatus.tone}>{dlStatus.label}</StatusPill>
          </div>
          <span className="mt-1 block text-[10px] text-muted-foreground truncate">{dlStatus.detail}</span>
        </div>
      </div>

      {/* Itemized Invoices & Payments Ledger */}
      <section className="flex flex-col gap-2.5">
        <div className="flex items-center justify-between">
          <h3 className="inline-flex items-center gap-1.5 text-sm font-semibold text-foreground">
            <FileText className="size-4 text-primary" aria-hidden="true" />
            Itemized Invoices &amp; Payments Ledger
          </h3>
          <span className="text-xs text-muted-foreground tabular-nums">
            {itemizedInvoices.length} invoice{itemizedInvoices.length === 1 ? '' : 's'} · {sortedPayments.length} payment{sortedPayments.length === 1 ? '' : 's'}
          </span>
        </div>

        {itemizedInvoices.length === 0 ? (
          <p className="rounded-lg border border-border bg-muted/20 px-4 py-4 text-xs text-muted-foreground">
            No itemized invoices recorded for this partner yet.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border bg-muted/60 text-[11px] font-medium text-muted-foreground">
                <tr>
                  <th className="px-3 py-2">Invoice #</th>
                  <th className="px-3 py-2">Date</th>
                  <th className="px-3 py-2 text-right">Amount</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2 text-right">Days Overdue</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border bg-card">
                {itemizedInvoices.map((inv) => (
                  <tr key={inv.id} className="hover:bg-muted/30">
                    <td className="px-3 py-2 font-semibold text-foreground tabular-nums">{inv.invoiceNo}</td>
                    <td className="px-3 py-2 text-muted-foreground tabular-nums">
                      {formatDisplayDate(inv.date.slice(0, 10))}
                    </td>
                    <td className="px-3 py-2 text-right font-semibold text-foreground tabular-nums">
                      {formatINR(inv.amount)}
                    </td>
                    <td className="px-3 py-2">
                      <StatusPill
                        tone={
                          inv.status === 'Overdue'
                            ? 'critical'
                            : inv.status === 'Partial'
                              ? 'warning'
                              : 'info'
                        }
                      >
                        {inv.status}
                      </StatusPill>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">
                      {inv.daysOverdue > 0 ? (
                        <span className="inline-flex rounded bg-rose-50 px-1.5 py-0.5 text-[11px] font-semibold text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
                          {inv.daysOverdue}d overdue
                        </span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {sortedPayments.length > 0 && (
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border bg-muted/40 text-[11px] font-medium text-muted-foreground">
                <tr>
                  <th className="px-3 py-1.5">Payment Date</th>
                  <th className="px-3 py-1.5">Mode</th>
                  <th className="px-3 py-1.5">Reference</th>
                  <th className="px-3 py-1.5 text-right">Collected</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border bg-card">
                {sortedPayments.slice(0, 5).map((pay) => (
                  <tr key={pay.id}>
                    <td className="px-3 py-1.5 text-muted-foreground tabular-nums">
                      {formatDisplayDate(pay.date.slice(0, 10))}
                    </td>
                    <td className="px-3 py-1.5 font-medium text-foreground">{pay.paymentMode}</td>
                    <td className="px-3 py-1.5 text-muted-foreground tabular-nums">{pay.referenceNo || '—'}</td>
                    <td className="px-3 py-1.5 text-right font-semibold text-emerald-700 dark:text-emerald-300 tabular-nums">
                      {formatINR(pay.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Top Ordered SKUs */}
      <section className="flex flex-col gap-2">
        <h3 className="inline-flex items-center gap-1.5 text-sm font-semibold text-foreground">
          <Package className="size-4 text-primary" aria-hidden="true" />
          Top Ordered SKUs
        </h3>
        {topSkus.length === 0 ? (
          <p className="rounded-lg border border-border bg-muted/20 px-4 py-3 text-xs text-muted-foreground">
            No SKU line items available on recent invoices.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {topSkus.map((sku) => (
              <div
                key={sku.name}
                className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2"
              >
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-foreground">{sku.name}</p>
                  <p className="text-[11px] text-muted-foreground">
                    {sku.segment} · {sku.qty.toLocaleString('en-IN')} units
                  </p>
                </div>
                <span className="shrink-0 text-xs font-bold text-foreground tabular-nums">
                  {formatINR(sku.amount)}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}

function ExecutiveMasterDetail({
  executive,
  assignedPartners,
  invoices,
  remarks,
  onInspectPartner,
}: {
  executive: ExecutivePerformance
  assignedPartners: FranchisePartner[]
  invoices: Invoice[]
  remarks: Remark[]
  onInspectPartner: (partnerId: string) => void
}) {
  const partnerById = useMemo(
    () => new Map(assignedPartners.map((p) => [p.id, p])),
    [assignedPartners],
  )

  const recentInvoices = useMemo(() => {
    const ids = new Set(assignedPartners.map((p) => p.id))
    return invoices
      .filter((i) => ids.has(i.customerId))
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
      .slice(0, 6)
  }, [assignedPartners, invoices])

  const recentActivity = useMemo(() => {
    const ids = new Set(assignedPartners.map((p) => p.id))
    return remarks
      .filter((r) => ids.has(r.customerId))
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
      .slice(0, 6)
  }, [assignedPartners, remarks])

  const sortedPartners = useMemo(
    () =>
      [...assignedPartners].sort(
        (a, b) => b.billedThisMonth - a.billedThisMonth || b.overdueAmount - a.overdueAmount,
      ),
    [assignedPartners],
  )

  return (
    <div className="flex flex-col gap-5">
      {/* 4-Card Scorecard */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-lg border border-blue-200/70 bg-gradient-to-b from-blue-50/50 to-white p-3 dark:border-blue-800/35 dark:from-blue-950/25 dark:to-slate-900">
          <span className="text-[11px] font-medium text-muted-foreground">Target Attainment</span>
          <p className="mt-0.5 text-lg font-bold tracking-tight text-foreground tabular-nums">
            {executive.attainmentPct !== null ? `${Math.round(executive.attainmentPct)}%` : '—'}
          </p>
          <span className="text-[11px] text-muted-foreground tabular-nums">
            {formatLakh(executive.billedMtd)} / {formatLakh(executive.quota)}
          </span>
        </div>

        <div className="rounded-lg border border-emerald-200/70 bg-gradient-to-b from-emerald-50/50 to-white p-3 dark:border-emerald-800/35 dark:from-emerald-950/25 dark:to-slate-900">
          <span className="text-[11px] font-medium text-muted-foreground">Collection %</span>
          <p className="mt-0.5 text-lg font-bold tracking-tight text-emerald-700 dark:text-emerald-300 tabular-nums">
            {executive.collectionRatioPct !== null ? `${executive.collectionRatioPct}%` : '—'}
          </p>
          <span className="text-[11px] text-muted-foreground tabular-nums">
            {formatLakh(executive.collectedMtd)} MTD collected
          </span>
        </div>

        <div className="rounded-lg border border-border bg-card p-3">
          <span className="text-[11px] font-medium text-muted-foreground">AOV</span>
          <p className="mt-0.5 text-lg font-bold tracking-tight text-foreground tabular-nums">
            {executive.avgOrderValue > 0 ? formatLakh(executive.avgOrderValue) : '—'}
          </p>
          <span className="text-[11px] text-muted-foreground tabular-nums">
            {executive.callsLogged} calls · {executive.quotesSent} quotes
          </span>
        </div>

        <div className="rounded-lg border border-indigo-200/70 bg-gradient-to-b from-indigo-50/50 to-white p-3 dark:border-indigo-800/35 dark:from-indigo-950/25 dark:to-slate-900">
          <span className="text-[11px] font-medium text-muted-foreground">Active / Dormant</span>
          <p className="mt-0.5 text-lg font-bold tracking-tight text-foreground tabular-nums">
            {executive.activeAccountCount} / {executive.dormantAccountCount}
          </p>
          <span className="text-[11px] text-muted-foreground tabular-nums">
            {executive.accountCount} total partners
          </span>
        </div>
      </div>

      {/* Assigned Franchise Partners Table */}
      <section className="flex flex-col gap-2">
        <div className="flex items-center justify-between">
          <h3 className="inline-flex items-center gap-1.5 text-sm font-semibold text-foreground">
            <Users className="size-4 text-primary" aria-hidden="true" />
            Assigned Franchise Partners
          </h3>
          <span className="text-xs text-muted-foreground">Click a row to inspect partner ledger</span>
        </div>
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-border bg-muted/60 text-[11px] font-medium text-muted-foreground">
              <tr>
                <th className="px-3 py-2">Partner</th>
                <th className="px-3 py-2">Territory</th>
                <th className="px-3 py-2 text-right">MTD Sales</th>
                <th className="px-3 py-2 text-right">Overdue Balance</th>
                <th className="px-3 py-2 text-right">Inspect</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border bg-card">
              {sortedPartners.map((p) => (
                <tr
                  key={p.id}
                  onClick={() => onInspectPartner(p.id)}
                  className="cursor-pointer hover:bg-muted/40 transition-colors"
                >
                  <td className="px-3 py-2">
                    <div className="flex flex-col">
                      <span className="font-semibold text-foreground">{p.name}</span>
                      <span className="text-[10px] text-muted-foreground">{p.tier ?? 'Bronze'}</span>
                    </div>
                  </td>
                  <td className="px-3 py-2 text-muted-foreground">{p.territory}</td>
                  <td className="px-3 py-2 text-right font-semibold text-foreground tabular-nums">
                    {formatINR(p.billedThisMonth)}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {p.overdueAmount > 0 ? (
                      <span className="inline-flex rounded bg-rose-50 px-1.5 py-0.5 text-[11px] font-semibold text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
                        {formatINR(p.overdueAmount)}
                      </span>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </td>
                  <td className="px-3 py-2 text-right">
                    <ArrowUpRight className="ml-auto size-3.5 text-primary" aria-hidden="true" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Recent Invoices & Activity Log */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <section className="flex flex-col gap-2">
          <h3 className="inline-flex items-center gap-1.5 text-sm font-semibold text-foreground">
            <FileText className="size-4 text-primary" aria-hidden="true" />
            Recent Invoices
          </h3>
          {recentInvoices.length === 0 ? (
            <p className="rounded-lg border border-border bg-muted/20 p-3 text-xs text-muted-foreground">
              No recent invoices for this executive&apos;s accounts.
            </p>
          ) : (
            <ul className="divide-y divide-border rounded-lg border border-border bg-card">
              {recentInvoices.map((inv) => {
                const p = partnerById.get(inv.customerId)
                return (
                  <li key={inv.id} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-foreground">{inv.invoiceNo}</p>
                      <p className="truncate text-[11px] text-muted-foreground">
                        {p?.name || 'Partner'} · {formatDisplayDate(inv.date.slice(0, 10))}
                      </p>
                    </div>
                    <span className="shrink-0 font-semibold text-foreground tabular-nums">
                      {formatINR(inv.totalAmount)}
                    </span>
                  </li>
                )
              })}
            </ul>
          )}
        </section>

        <section className="flex flex-col gap-2">
          <h3 className="inline-flex items-center gap-1.5 text-sm font-semibold text-foreground">
            <MessageCircle className="size-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            Recent Activity Log
          </h3>
          {recentActivity.length === 0 ? (
            <p className="rounded-lg border border-border bg-muted/20 p-3 text-xs text-muted-foreground">
              No recent calls or messages logged.
            </p>
          ) : (
            <ul className="divide-y divide-border rounded-lg border border-border bg-card">
              {recentActivity.map((r) => {
                const parsed = parseActivityRemark(r)
                const p = partnerById.get(r.customerId)
                const Icon = parsed.channel === 'Email' ? Mail : parsed.channel === 'WhatsApp' ? MessageCircle : Phone
                return (
                  <li key={r.id} className="flex flex-col gap-1 px-3 py-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1 font-semibold text-foreground">
                        <Icon className="size-3 text-primary" aria-hidden="true" />
                        {p?.name || 'Partner'}
                      </span>
                      <span className="text-[10px] text-muted-foreground tabular-nums">
                        {formatDisplayDate(r.timestamp.slice(0, 10))}
                      </span>
                    </div>
                    <p className="line-clamp-2 text-[11px] text-muted-foreground">
                      {stripActivityPrefix(r.remark)}
                    </p>
                  </li>
                )
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  )
}
