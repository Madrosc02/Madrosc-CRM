import React from 'react'
import { Area, ComposedChart, Line, ResponsiveContainer } from 'recharts'
import { ArrowUpRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import { formatLakh } from './format'
import type { KpiAgingSegment, SalesTarget } from './types'

interface ExecutivePulseKpisProps {
  billedMtd: number
  periodLabel: string
  periodInvoiceCount: number
  eomRunRate: number
  mtdDeltaPct: number | null
  prevMonthLabel: string
  cumulativeSparkline: { label: string; value: number; pace: number }[]
  target: SalesTarget
  cashCollectedMtd: number
  paymentCountMtd: number
  collectionEfficiencyPct: number | null
  totalReceivables: number
  totalOverdue: number
  overdueCount: number
  receivablesCount: number
  dsoDays: number | null
  dueIn7Days: number
  agingSegments: KpiAgingSegment[]
  activePartnersMtd: number
  activePartners90d: number
  totalPartners: number
  avgOrderValue: number
  zeroBilledCount: number
  onInspectSales: () => void
  onInspectTarget: () => void
  onInspectCollections: () => void
  onInspectReceivables: () => void
  onInspectActivation: () => void
  onClickZeroBilled: () => void
}

const AGING_COLOR: Record<KpiAgingSegment['tone'], string> = {
  current: 'bg-emerald-500',
  '31-60': 'bg-amber-500',
  '61-90': 'bg-orange-500',
  '90+': 'bg-rose-600',
}

export const ExecutivePulseKpis: React.FC<ExecutivePulseKpisProps> = ({
  billedMtd,
  periodLabel,
  periodInvoiceCount,
  eomRunRate,
  mtdDeltaPct,
  prevMonthLabel,
  cumulativeSparkline,
  target,
  cashCollectedMtd,
  paymentCountMtd,
  collectionEfficiencyPct,
  totalReceivables,
  totalOverdue,
  overdueCount,
  receivablesCount,
  dsoDays,
  dueIn7Days,
  agingSegments,
  activePartnersMtd,
  activePartners90d,
  totalPartners,
  avgOrderValue,
  zeroBilledCount,
  onInspectSales,
  onInspectTarget,
  onInspectCollections,
  onInspectReceivables,
  onInspectActivation,
  onClickZeroBilled,
}) => {
  const attainmentPct = target.target > 0 ? Math.round((target.billed / target.target) * 100) : 0
  const fillPct = target.target > 0 ? Math.min(100, Math.max(0, (target.billed / target.target) * 100)) : 0
  const paceMarkerPct =
    target.target > 0 ? Math.min(98, Math.max(2, (target.targetToDate / target.target) * 100)) : 0
  const paceDelta = target.billed - target.targetToDate
  const isAhead = paceDelta >= 0
  const paceDeltaPct =
    target.targetToDate > 0 ? Math.round((paceDelta / target.targetToDate) * 100) : 0
  const surplusOverGoal = target.billed - target.target

  const overduePct =
    totalReceivables > 0 ? Math.round((totalOverdue / totalReceivables) * 100) : 0
  const safePct = Math.max(0, 100 - overduePct)

  const activation90dPct =
    totalPartners > 0 ? Math.round((activePartners90d / totalPartners) * 100) : 0

  // Calm MNC-grade monochrome precision card surface (equal click affordance across all 5 cards)
  const cardBase =
    'group relative flex flex-col justify-between rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#0F172A] px-3.5 py-3 shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-all hover:border-[#1E3A8A]/40 hover:shadow-sm min-h-[124px] text-left cursor-pointer'

  return (
    <section
      aria-label="Executive Pulse KPIs"
      className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5"
    >
      {/* 1. Billed Sales (Period-accurate invoice count + Cumulative curve vs pace) */}
      <button type="button" onClick={onInspectSales} className={cardBase}>
        <div className="flex w-full items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {periodLabel}
            </p>
            <div className="mt-1 flex flex-wrap items-baseline gap-1.5">
              <span className="text-[24px] font-bold leading-none tracking-tight text-slate-900 dark:text-white tabular-nums">
                {formatLakh(billedMtd)}
              </span>
              {mtdDeltaPct !== null && (
                <span
                  className={cn(
                    'rounded px-1.5 py-0.5 text-[10px] font-semibold tabular-nums whitespace-nowrap',
                    mtdDeltaPct >= 0
                      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                      : 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300',
                  )}
                >
                  {mtdDeltaPct >= 0 ? `+${mtdDeltaPct}%` : `${mtdDeltaPct}%`} vs {prevMonthLabel}
                </span>
              )}
            </div>
          </div>

          {cumulativeSparkline.length >= 2 && (
            <div
              className="h-9 w-16 shrink-0"
              aria-hidden="true"
              title="Cumulative MTD billing (solid) vs expected seasonal pace (dashed)"
            >
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={cumulativeSparkline} margin={{ top: 2, right: 0, bottom: 2, left: 0 }}>
                  <defs>
                    <linearGradient id="cockpit-cum-spark" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#0F1E3D" stopOpacity={0.18} />
                      <stop offset="95%" stopColor="#0F1E3D" stopOpacity={0.01} />
                    </linearGradient>
                  </defs>
                  <Area
                    type="monotone"
                    dataKey="value"
                    stroke="#0F1E3D"
                    strokeWidth={1.75}
                    fill="url(#cockpit-cum-spark)"
                    isAnimationActive={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="pace"
                    stroke="#94A3B8"
                    strokeWidth={1}
                    strokeDasharray="2 2"
                    dot={false}
                    isAnimationActive={false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="mt-2.5 flex w-full items-center justify-between gap-2 border-t border-slate-100 dark:border-slate-800 pt-2 text-[10.5px] tabular-nums">
          <span className="text-slate-500 dark:text-slate-400 truncate">
            {periodInvoiceCount} inv · <strong className="text-slate-800 dark:text-slate-200">EOM {formatLakh(eomRunRate)}</strong>
          </span>
          <span className="inline-flex shrink-0 items-center gap-0.5 font-semibold text-[#1E3A8A] dark:text-blue-400 group-hover:underline">
            Inspect <ArrowUpRight className="size-3" />
          </span>
        </div>
      </button>

      {/* 2. Target & Empirical Pace (Single clean bar + Required Daily Run Rate) */}
      <button type="button" onClick={onInspectTarget} className={cardBase}>
        <div className="w-full">
          <div className="flex items-center justify-between gap-1">
            <p className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Target &amp; Pace (MTD)
            </p>
            <span
              className={cn(
                'rounded px-1.5 py-0.5 text-[9.5px] font-semibold whitespace-nowrap',
                attainmentPct >= 100 || isAhead
                  ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                  : 'bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300',
              )}
            >
              {attainmentPct >= 100 ? 'On goal' : isAhead ? 'Ahead pace' : 'Behind'}
            </span>
          </div>
          <div className="mt-1 flex flex-wrap items-baseline gap-1.5">
            <span className="text-[24px] font-bold leading-none tracking-tight text-slate-900 dark:text-white tabular-nums">
              {attainmentPct}%
            </span>
            <span className="text-[10.5px] text-slate-500 dark:text-slate-400 tabular-nums">
              {formatLakh(target.billed)} / {formatLakh(target.target)}
            </span>
          </div>
        </div>

        <div
          className="relative mt-2 w-full"
          title={`Seasonal target to date (Day ${target.dayOfMonth} of ${target.daysInMonth}): ${formatLakh(target.targetToDate)}${target.note ? ` · ${target.note}` : ''}`}
        >
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
            <div
              className={cn(
                'h-full rounded-full transition-[width] duration-500',
                isAhead ? 'bg-[#0F1E3D] dark:bg-blue-500' : 'bg-amber-500',
              )}
              style={{ width: `${fillPct}%` }}
            />
          </div>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-0.5 h-2.5 w-0.5 rounded-full bg-slate-900 dark:bg-white"
            style={{ left: `${paceMarkerPct}%` }}
          />
        </div>

        <div className="mt-2.5 flex w-full items-center justify-between gap-2 border-t border-slate-100 dark:border-slate-800 pt-2 text-[10.5px] tabular-nums">
          <span className={cn('font-medium truncate', isAhead ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400')}>
            {attainmentPct >= 100
              ? `+${formatLakh(surplusOverGoal)} above goal`
              : target.remainingDaysAfterToday > 0
                ? `Need ${formatLakh(target.requiredDailyRunRate)}/day (${target.remainingDaysAfterToday}d)`
                : `${paceDelta >= 0 ? '+' : ''}${paceDeltaPct}% vs pace`}
          </span>
          <span className="inline-flex shrink-0 items-center gap-0.5 font-semibold text-[#1E3A8A] dark:text-blue-400 group-hover:underline">
            Detail <ArrowUpRight className="size-3" />
          </span>
        </div>
      </button>

      {/* 3. Cash Collected & CEI (New working capital tile) */}
      <button type="button" onClick={onInspectCollections} className={cardBase}>
        <div className="w-full">
          <div className="flex items-center justify-between gap-1">
            <p className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Cash Collected (MTD)
            </p>
            {collectionEfficiencyPct !== null && (
              <span
                className={cn(
                  'rounded px-1.5 py-0.5 text-[9.5px] font-semibold tabular-nums whitespace-nowrap',
                  collectionEfficiencyPct >= 80
                    ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                    : collectionEfficiencyPct >= 50
                      ? 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                      : 'bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300',
                )}
              >
                CEI {collectionEfficiencyPct}%
              </span>
            )}
          </div>
          <div className="mt-1 flex flex-wrap items-baseline gap-1.5">
            <span className="text-[24px] font-bold leading-none tracking-tight text-slate-900 dark:text-white tabular-nums">
              {formatLakh(cashCollectedMtd)}
            </span>
            <span className="text-[10.5px] text-slate-500 dark:text-slate-400 tabular-nums">
              {paymentCountMtd} {paymentCountMtd === 1 ? 'receipt' : 'receipts'}
            </span>
          </div>
        </div>

        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
          <div
            className="h-full rounded-full bg-emerald-600 dark:bg-emerald-500 transition-[width] duration-500"
            style={{ width: `${Math.min(100, Math.max(0, collectionEfficiencyPct ?? 0))}%` }}
          />
        </div>

        <div className="mt-2.5 flex w-full items-center justify-between gap-2 border-t border-slate-100 dark:border-slate-800 pt-2 text-[10.5px] tabular-nums">
          <span className="text-slate-500 dark:text-slate-400 truncate">
            {dueIn7Days > 0 ? `Due next 7d: ${formatLakh(dueIn7Days)}` : 'Receipts vs billed MTD'}
          </span>
          <span className="inline-flex shrink-0 items-center gap-0.5 font-semibold text-[#1E3A8A] dark:text-blue-400 group-hover:underline">
            Aging <ArrowUpRight className="size-3" />
          </span>
        </div>
      </button>

      {/* 4. Total Receivables & DSO */}
      <button type="button" onClick={onInspectReceivables} className={cardBase}>
        <div className="w-full">
          <div className="flex items-center justify-between gap-1">
            <p className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Receivables &amp; DSO
            </p>
            <span className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-[9.5px] font-semibold text-slate-600 dark:text-slate-300 tabular-nums whitespace-nowrap">
              {dsoDays !== null ? `DSO ${dsoDays}d` : 'DSO —'}
            </span>
          </div>
          <div className="mt-1 flex flex-wrap items-baseline gap-1.5">
            <span className="text-[24px] font-bold leading-none tracking-tight text-slate-900 dark:text-white tabular-nums">
              {formatLakh(totalReceivables)}
            </span>
            <span className="text-[10.5px] font-semibold tabular-nums">
              <span className="text-emerald-700 dark:text-emerald-400">{safePct}% safe</span>
              {overduePct > 0 ? (
                <span className="text-rose-700 dark:text-rose-400"> · {overduePct}% od</span>
              ) : null}
            </span>
          </div>
        </div>

        <div
          className="mt-2 flex h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800 gap-0.5"
          aria-hidden="true"
        >
          {totalReceivables <= 0 ? (
            <div className="h-full w-full bg-emerald-500/40" />
          ) : (
            agingSegments.map((seg) => {
              if (seg.amount <= 0) return null
              const pct = (seg.amount / totalReceivables) * 100
              return (
                <div
                  key={seg.label}
                  className={cn('h-full rounded-full', AGING_COLOR[seg.tone])}
                  style={{ width: `${Math.max(4, pct)}%` }}
                  title={`${seg.label}: ${formatLakh(seg.amount)}`}
                />
              )
            })
          )}
        </div>

        <div className="mt-2.5 flex w-full items-center justify-between gap-2 border-t border-slate-100 dark:border-slate-800 pt-2 text-[10.5px] tabular-nums">
          <span className={cn('truncate', totalOverdue > 0 ? 'font-semibold text-rose-700 dark:text-rose-400' : 'text-slate-500 dark:text-slate-400')}>
            {formatLakh(totalOverdue)} overdue ({overdueCount}/{receivablesCount})
          </span>
          <span className="inline-flex shrink-0 items-center gap-0.5 font-semibold text-[#1E3A8A] dark:text-blue-400 group-hover:underline">
            Aging <ArrowUpRight className="size-3" />
          </span>
        </div>
      </button>

      {/* 5. True Active Partner Base (90D vs MTD + AOV) */}
      <div
        role="button"
        tabIndex={0}
        onClick={onInspectActivation}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            onInspectActivation()
          }
        }}
        className={cardBase}
      >
        <div className="w-full">
          <div className="flex items-center justify-between gap-1">
            <p className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Active Base (90D)
            </p>
            <span className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-[9.5px] font-semibold text-slate-700 dark:text-slate-300 tabular-nums whitespace-nowrap">
              {activePartnersMtd} MTD
            </span>
          </div>
          <div className="mt-1 flex flex-wrap items-baseline gap-1.5">
            <span className="text-[24px] font-bold leading-none tracking-tight text-slate-900 dark:text-white tabular-nums">
              {activePartners90d}
              <span className="text-sm font-medium text-slate-400"> / {totalPartners}</span>
            </span>
            <span className="text-[10.5px] font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
              {activation90dPct}% · AOV {formatLakh(avgOrderValue, 1)}
            </span>
          </div>
        </div>

        <div className="mt-2 flex h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
          <div
            className="h-full rounded-full bg-[#0F1E3D] dark:bg-blue-500 transition-[width] duration-500"
            style={{ width: `${activation90dPct}%` }}
          />
        </div>

        <div className="mt-2.5 flex w-full items-center justify-between gap-2 border-t border-slate-100 dark:border-slate-800 pt-2 text-[10.5px] tabular-nums">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              onClickZeroBilled()
            }}
            className="rounded bg-slate-100 hover:bg-amber-50 hover:text-amber-800 dark:bg-slate-800 dark:text-slate-300 px-1.5 py-0.5 font-medium text-slate-600 cursor-pointer truncate"
          >
            {zeroBilledCount} ₹0 MTD
          </button>
          <span className="inline-flex shrink-0 items-center gap-0.5 font-semibold text-[#1E3A8A] dark:text-blue-400 group-hover:underline">
            Inspect <ArrowUpRight className="size-3" />
          </span>
        </div>
      </div>
    </section>
  )
}
