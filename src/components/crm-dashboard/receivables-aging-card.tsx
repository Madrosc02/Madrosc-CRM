import { useState } from 'react'
import { MessageCircle } from 'lucide-react'
import { cn } from '@/lib/utils'
import { buildWhatsAppUrl } from '../../utils'
import { formatINR, formatLakh } from './format'
import { Panel, StatusPill } from './panel'
import type { DebtorSummaryRow, ReceivablesAgingBucket } from './types'

const BUCKET_STYLES: Record<
  ReceivablesAgingBucket['key'],
  { barClass: string; dotClass: string; textClass: string; pillBg: string; tileClass: string }
> = {
  '0-30d': {
    barClass: 'bg-emerald-600 dark:bg-emerald-500',
    dotClass: 'bg-emerald-600 dark:bg-emerald-500',
    textClass: 'text-emerald-700 dark:text-emerald-300',
    pillBg: 'bg-emerald-500/12',
    tileClass: 'border-slate-200 bg-slate-50/60 dark:border-slate-700 dark:bg-slate-800/40',
  },
  '31-60d': {
    barClass: 'bg-amber-500 dark:bg-amber-500',
    dotClass: 'bg-amber-500 dark:bg-amber-400',
    textClass: 'text-amber-700 dark:text-amber-300',
    pillBg: 'bg-amber-500/12',
    tileClass: 'border-amber-200/80 bg-amber-50/45 dark:border-amber-800/40 dark:bg-amber-950/20',
  },
  '61-90d': {
    barClass: 'bg-orange-500 dark:bg-orange-500',
    dotClass: 'bg-orange-500 dark:bg-orange-400',
    textClass: 'text-orange-700 dark:text-orange-300',
    pillBg: 'bg-orange-500/12',
    tileClass: 'border-orange-200/80 bg-orange-50/45 dark:border-orange-800/40 dark:bg-orange-950/20',
  },
  '90d+': {
    barClass: 'bg-rose-600 dark:bg-rose-600',
    dotClass: 'bg-rose-600 dark:bg-rose-400',
    textClass: 'text-rose-800 dark:text-rose-300',
    pillBg: 'bg-rose-500/12',
    tileClass: 'border-rose-200/80 bg-rose-50/45 dark:border-rose-800/40 dark:bg-rose-950/20',
  },
}

interface ReceivablesAgingCardProps {
  buckets: ReceivablesAgingBucket[]
  totalOutstanding: number
  overdue31Plus: number
  dueIn7Days?: number
  dsoDays?: number | null
  collectionEfficiencyPct?: number | null
  weightedAvgAgeDays?: number | null
  chequeReturnAccounts?: number
  chequeReturnTotal?: number
  creditLimitUsedPct?: number | null
  creditLimitTotal?: number
  topDebtors?: DebtorSummaryRow[]
  scopeLabel: string
  embedded?: boolean
  activeBucketKey?: ReceivablesAgingBucket['key'] | null
  onBucketClick?: (bucketKey: ReceivablesAgingBucket['key']) => void
  onSelectDebtor?: (partnerId: string) => void
}

export function ReceivablesAgingCard({
  buckets,
  totalOutstanding,
  overdue31Plus,
  dueIn7Days = 0,
  dsoDays = null,
  collectionEfficiencyPct = null,
  weightedAvgAgeDays = null,
  chequeReturnAccounts = 0,
  chequeReturnTotal = 0,
  creditLimitUsedPct = null,
  creditLimitTotal = 0,
  topDebtors = [],
  scopeLabel,
  embedded = false,
  activeBucketKey = null,
  onBucketClick,
  onSelectDebtor,
}: ReceivablesAgingCardProps) {
  const [hoveredKey, setHoveredKey] = useState<ReceivablesAgingBucket['key'] | null>(null)
  const overduePct = totalOutstanding > 0 ? Math.round((overdue31Plus / totalOutstanding) * 100) : 0
  const hoveredBucket = hoveredKey ? buckets.find((b) => b.key === hoveredKey) ?? null : null

  const content = (
    <div className="flex flex-1 flex-col gap-3.5">
      {/* Top Summary + Working Capital KPI Pills */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-[13px] font-semibold text-slate-900 dark:text-white">
            Working Capital &amp; Invoice Aging · {scopeLabel}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            FIFO invoice-to-payment match · Click any bucket to filter the Action Queue
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 tabular-nums text-[10.5px]">
          <span className="rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-0.5 font-semibold text-slate-700 dark:text-slate-200">
            DSO: {dsoDays !== null ? `${dsoDays}d` : '—'}
          </span>
          <span className="rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-0.5 font-semibold text-slate-700 dark:text-slate-200">
            CEI: {collectionEfficiencyPct !== null ? `${collectionEfficiencyPct}%` : '—'}
          </span>
          <span className="rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-0.5 font-semibold text-slate-700 dark:text-slate-200">
            Avg Age: {weightedAvgAgeDays !== null ? `${weightedAvgAgeDays}d` : '—'}
          </span>
          <span className="rounded-md border border-amber-200 dark:border-amber-800/60 bg-amber-50 dark:bg-amber-950/35 px-2 py-0.5 font-semibold text-amber-800 dark:text-amber-300">
            Due 7d: {formatLakh(dueIn7Days)}
          </span>
          {creditLimitUsedPct !== null && (
            <span
              title={`Total outstanding ${formatLakh(totalOutstanding)} vs credit limits ${formatLakh(creditLimitTotal)}`}
              className={cn(
                'rounded-md border px-2 py-0.5 font-semibold',
                creditLimitUsedPct >= 85
                  ? 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300'
                  : 'border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200',
              )}
            >
              Credit Used: {creditLimitUsedPct}%
            </span>
          )}
          {chequeReturnAccounts > 0 && (
            <span className="rounded-md border border-rose-200 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/45 px-2 py-0.5 font-semibold text-rose-700 dark:text-rose-300">
              PDC Returns: {chequeReturnTotal} ({chequeReturnAccounts} accts)
            </span>
          )}
          <StatusPill tone={overduePct >= 40 ? 'critical' : overduePct > 0 ? 'warning' : 'success'}>
            {overdue31Plus > 0 ? `${overduePct}% overdue` : 'All current'}
          </StatusPill>
        </div>
      </div>

      {/* Stacked Aging Bar */}
      <div className="relative flex flex-col gap-1.5">
        {hoveredBucket && (
          <div className="pointer-events-none absolute -top-6 right-0 z-10 rounded-md border border-border bg-popover px-2 py-0.5 text-[10.5px] font-medium text-popover-foreground shadow-sm tabular-nums">
            {hoveredBucket.label} ({hoveredBucket.sublabel}):{' '}
            <strong>{formatLakh(hoveredBucket.amount)}</strong> · {hoveredBucket.sharePct}% ({hoveredBucket.accountCount})
          </div>
        )}

        <div
          className="flex h-6 w-full overflow-hidden rounded-lg border border-slate-200/80 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 p-0.5 gap-0.5"
          role="img"
          aria-label={`Receivables aging: ${buckets.map((b) => `${b.label} ${formatLakh(b.amount)}`).join(', ')}`}
        >
          {totalOutstanding <= 0 ? (
            <div className="flex h-full w-full items-center justify-center rounded-md bg-emerald-500/15 text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
              ₹0.00L outstanding — all accounts settled
            </div>
          ) : (
            buckets.map((bucket) => {
              if (bucket.amount <= 0) return null
              const widthPct = (bucket.amount / totalOutstanding) * 100
              const style = BUCKET_STYLES[bucket.key]
              const isSelected = activeBucketKey === bucket.key
              return (
                <button
                  type="button"
                  key={bucket.key}
                  onClick={() => onBucketClick?.(bucket.key)}
                  onMouseEnter={() => setHoveredKey(bucket.key)}
                  onMouseLeave={() => setHoveredKey(null)}
                  className={cn(
                    'flex h-full items-center justify-center rounded-[5px] text-[10px] font-semibold text-white transition-all cursor-pointer',
                    style.barClass,
                    (hoveredKey === bucket.key || isSelected) && 'ring-2 ring-slate-900/30 dark:ring-white/40 brightness-110',
                    hoveredKey !== null && hoveredKey !== bucket.key && 'opacity-45',
                  )}
                  style={{ width: `${Math.max(widthPct, 2.5)}%` }}
                >
                  {widthPct >= 11 ? `${bucket.sharePct}%` : null}
                </button>
              )
            })
          )}
        </div>
      </div>

      {/* 4 Clickable Bucket Tiles */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {buckets.map((bucket) => {
          const style = BUCKET_STYLES[bucket.key]
          const isSelected = activeBucketKey === bucket.key
          return (
            <button
              type="button"
              key={bucket.key}
              onClick={() => onBucketClick?.(bucket.key)}
              onMouseEnter={() => setHoveredKey(bucket.key)}
              onMouseLeave={() => setHoveredKey(null)}
              className={cn(
                'flex flex-col justify-between gap-1.5 rounded-lg border px-2.5 py-2 text-left transition-all cursor-pointer hover:shadow-xs',
                style.tileClass,
                (hoveredKey === bucket.key || isSelected) && 'ring-2 ring-[#1E3A8A]/40',
              )}
            >
              <div className="flex items-center justify-between gap-1 w-full">
                <span className="inline-flex items-center gap-1.5 text-[10.5px] font-semibold text-slate-800 dark:text-slate-200">
                  <span className={cn('size-2 rounded-full', style.dotClass)} />
                  {bucket.label}
                </span>
                <span className={cn('rounded px-1 py-0.5 text-[9.5px] font-semibold tabular-nums', style.pillBg, style.textClass)}>
                  {bucket.sharePct}%
                </span>
              </div>
              <div className="flex items-baseline justify-between gap-1 tabular-nums">
                <span className="text-[15px] font-bold text-slate-900 dark:text-white">{formatLakh(bucket.amount)}</span>
                <span className="text-[10px] text-slate-500 dark:text-slate-400">
                  {bucket.accountCount} {bucket.accountCount === 1 ? 'acct' : 'accts'}
                </span>
              </div>
            </button>
          )
        })}
      </div>

      {/* Top 5 Debtors (Pareto Concentration) + 1-Click WhatsApp Reminder */}
      {topDebtors.length > 0 && (
        <div className="rounded-lg border border-slate-200/90 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/25 overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-200/80 dark:border-slate-800 px-3 py-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            <span>Top 5 Debtors (Pareto Share of AR)</span>
            <span className="tabular-nums">
              {topDebtors.reduce((s, d) => s + d.shareOfTotalArPct, 0)}% of {formatLakh(totalOutstanding)}
            </span>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
            {topDebtors.map((d) => {
              const reminderText = `Namaste ${d.partnerName}, gentle payment reminder from Madrosc Pharma regarding your current outstanding balance of ${formatINR(d.outstanding)}${d.overdueAmount > 0 ? ` (${formatINR(d.overdueAmount)} past 30d)` : ''}. Please share UTR once processed. Thank you!`
              const waUrl = d.phone ? buildWhatsAppUrl(d.phone, reminderText) : null

              return (
                <div key={d.partnerId} className="flex items-center justify-between gap-2 px-3 py-1.5 text-xs hover:bg-white dark:hover:bg-slate-800/50">
                  <button
                    type="button"
                    onClick={() => onSelectDebtor?.(d.partnerId)}
                    className="min-w-0 flex-1 text-left cursor-pointer group"
                  >
                    <p className="truncate font-medium text-slate-800 dark:text-slate-200 group-hover:text-[#1E3A8A] dark:group-hover:text-blue-400">
                      {d.partnerName}
                    </p>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
                      {d.territory} · {d.ageDays}d max age · {d.shareOfTotalArPct}% of AR
                    </p>
                  </button>
                  <div className="flex items-center gap-2 shrink-0 tabular-nums">
                    <div className="text-right">
                      <span className="font-semibold text-slate-900 dark:text-white block">{formatINR(d.outstanding)}</span>
                      {d.overdueAmount > 0 && (
                        <span className="text-[9.5px] font-semibold text-rose-700 dark:text-rose-400">
                          {formatINR(d.overdueAmount)} od
                        </span>
                      )}
                    </div>
                    {waUrl && (
                      <a
                        href={waUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={`Send WhatsApp payment reminder to ${d.partnerName}`}
                        className="inline-flex size-6 items-center justify-center rounded border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-600 hover:text-white transition-colors"
                      >
                        <MessageCircle className="size-3" />
                      </a>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}
    </div>
  )

  if (embedded) return content

  return (
    <Panel
      id="receivables-aging"
      title="Receivables Aging Breakdown"
      subtitle={`Open balance by invoice age · ${scopeLabel}`}
      action={
        <div className="flex items-center gap-2">
          <span className="text-sm font-bold text-foreground tabular-nums">
            {formatLakh(totalOutstanding)}
          </span>
          <StatusPill tone={overduePct >= 40 ? 'critical' : overduePct > 0 ? 'warning' : 'success'}>
            {overdue31Plus > 0 ? `${overduePct}% overdue` : 'All current'}
          </StatusPill>
        </div>
      }
    >
      {content}
    </Panel>
  )
}
