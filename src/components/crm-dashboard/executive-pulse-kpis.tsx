import React from 'react'
import { Area, ComposedChart, Line, ResponsiveContainer } from 'recharts'
import { ArrowUpRight, Banknote, Clock, Target, TrendingUp, Users } from 'lucide-react'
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

  // Tasteful jewel-toned executive card shell (sapphire / emerald / teal / amber / indigo)
  const cardBase =
    'group relative flex min-w-0 flex-col justify-between overflow-hidden rounded-xl border border-slate-200/80 dark:border-slate-800 border-t-[3px] px-3.5 py-3 shadow-[0_1px_3px_rgba(15,23,42,0.05)] transition-all hover:-translate-y-0.5 hover:shadow-md min-h-[130px] text-left cursor-pointer'

  return (
    <section
      aria-label="Executive Pulse KPIs"
      className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5"
    >
      {/* 1. Billed Sales — Royal Sapphire */}
      <button
        type="button"
        onClick={onInspectSales}
        className={cn(
          cardBase,
          'border-t-[#1E3A8A] dark:border-t-blue-500 bg-gradient-to-b from-[#1E3A8A]/[0.07] via-white to-white dark:from-blue-500/[0.14] dark:via-[#0F172A] dark:to-[#0F172A]',
        )}
      >
        <div className="flex w-full items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-md bg-blue-100 text-[#1E3A8A] dark:bg-blue-950/70 dark:text-blue-300">
                <TrendingUp className="size-3" aria-hidden="true" />
              </span>
              <p className="truncate text-[10.5px] font-bold uppercase tracking-wider text-[#1E3A8A]/85 dark:text-blue-300">
                {periodLabel}
              </p>
            </div>
            <div className="mt-1.5 flex flex-wrap items-baseline gap-1.5">
              <span className="text-[23px] font-bold leading-none tracking-tight text-slate-900 dark:text-white tabular-nums">
                {formatLakh(billedMtd)}
              </span>
              {mtdDeltaPct !== null && (
                <span
                  className={cn(
                    'rounded px-1.5 py-0.5 text-[10px] font-bold tabular-nums whitespace-nowrap',
                    mtdDeltaPct >= 0
                      ? 'bg-emerald-100/90 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                      : 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300',
                  )}
                >
                  {mtdDeltaPct >= 0 ? `+${mtdDeltaPct}%` : `${mtdDeltaPct}%`} vs {prevMonthLabel}
                </span>
              )}
            </div>
          </div>

          {cumulativeSparkline.length >= 2 && (
            <div
              className="h-9 w-14 shrink-0"
              aria-hidden="true"
              title="Cumulative MTD billing (solid) vs expected seasonal pace (dashed)"
            >
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={cumulativeSparkline} margin={{ top: 2, right: 0, bottom: 2, left: 0 }}>
                  <defs>
                    <linearGradient id="cockpit-cum-spark" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#1E3A8A" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#1E3A8A" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <Area
                    type="monotone"
                    dataKey="value"
                    stroke="#1E3A8A"
                    strokeWidth={1.75}
                    fill="url(#cockpit-cum-spark)"
                    isAnimationActive={false}
                  />
                  <Line
                    type="monotone"
                    dataKey="pace"
                    stroke="#64748B"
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

        <div className="mt-2.5 flex w-full items-center justify-between gap-2 border-t border-blue-100/80 dark:border-slate-800 pt-2 text-[10.5px] tabular-nums">
          <span className="text-slate-600 dark:text-slate-400 truncate">
            {periodInvoiceCount} inv · <strong className="text-slate-900 dark:text-slate-100">EOM {formatLakh(eomRunRate)}</strong>
          </span>
          <span className="inline-flex shrink-0 items-center gap-0.5 font-bold text-[#1E3A8A] dark:text-blue-400 group-hover:underline">
            Inspect <ArrowUpRight className="size-3" />
          </span>
        </div>
      </button>

      {/* 2. Target & Pace — Executive Emerald */}
      <button
        type="button"
        onClick={onInspectTarget}
        className={cn(
          cardBase,
          'border-t-[#059669] dark:border-t-emerald-500 bg-gradient-to-b from-emerald-500/[0.08] via-white to-white dark:from-emerald-500/[0.14] dark:via-[#0F172A] dark:to-[#0F172A]',
        )}
      >
        <div className="w-full">
          <div className="flex items-center justify-between gap-1">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-md bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300">
                <Target className="size-3" aria-hidden="true" />
              </span>
              <p className="truncate text-[10.5px] font-bold uppercase tracking-wider text-emerald-800/85 dark:text-emerald-300">
                Target &amp; Pace
              </p>
            </div>
            <span
              className={cn(
                'shrink-0 rounded px-1.5 py-0.5 text-[9.5px] font-bold whitespace-nowrap',
                attainmentPct >= 100 || isAhead
                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                  : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
              )}
            >
              {attainmentPct >= 100 ? 'On goal' : isAhead ? 'Ahead' : 'Behind'}
            </span>
          </div>
          <div className="mt-1.5 flex flex-wrap items-baseline gap-1.5">
            <span className="text-[23px] font-bold leading-none tracking-tight text-slate-900 dark:text-white tabular-nums">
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
          <div className="h-2 w-full overflow-hidden rounded-full bg-emerald-100/80 dark:bg-slate-800">
            <div
              className={cn(
                'h-full rounded-full transition-[width] duration-500',
                isAhead ? 'bg-emerald-600 dark:bg-emerald-500' : 'bg-amber-500',
              )}
              style={{ width: `${fillPct}%` }}
            />
          </div>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-0.5 h-3 w-0.5 rounded-full bg-slate-900 dark:bg-white"
            style={{ left: `${paceMarkerPct}%` }}
          />
        </div>

        <div className="mt-2.5 flex w-full items-center justify-between gap-2 border-t border-emerald-100/80 dark:border-slate-800 pt-2 text-[10.5px] tabular-nums">
          <span className={cn('font-semibold truncate', isAhead ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400')}>
            {attainmentPct >= 100
              ? `+${formatLakh(surplusOverGoal)} above goal`
              : target.remainingDaysAfterToday > 0
                ? `Need ${formatLakh(target.requiredDailyRunRate)}/day (${target.remainingDaysAfterToday}d)`
                : `${paceDelta >= 0 ? '+' : ''}${paceDeltaPct}% vs pace`}
          </span>
          <span className="inline-flex shrink-0 items-center gap-0.5 font-bold text-emerald-700 dark:text-emerald-400 group-hover:underline">
            Detail <ArrowUpRight className="size-3" />
          </span>
        </div>
      </button>

      {/* 3. Cash Collected & CEI — Deep Teal */}
      <button
        type="button"
        onClick={onInspectCollections}
        className={cn(
          cardBase,
          'border-t-[#0D9488] dark:border-t-teal-500 bg-gradient-to-b from-teal-500/[0.08] via-white to-white dark:from-teal-500/[0.14] dark:via-[#0F172A] dark:to-[#0F172A]',
        )}
      >
        <div className="w-full">
          <div className="flex items-center justify-between gap-1">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-md bg-teal-100 text-teal-700 dark:bg-teal-950/70 dark:text-teal-300">
                <Banknote className="size-3" aria-hidden="true" />
              </span>
              <p className="truncate text-[10.5px] font-bold uppercase tracking-wider text-teal-800/85 dark:text-teal-300">
                Cash Collected
              </p>
            </div>
            {collectionEfficiencyPct !== null && (
              <span
                className={cn(
                  'shrink-0 rounded px-1.5 py-0.5 text-[9.5px] font-bold tabular-nums whitespace-nowrap',
                  collectionEfficiencyPct >= 80
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                    : collectionEfficiencyPct >= 50
                      ? 'bg-teal-100 text-teal-800 dark:bg-teal-950/60 dark:text-teal-300'
                      : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
                )}
              >
                CEI {collectionEfficiencyPct}%
              </span>
            )}
          </div>
          <div className="mt-1.5 flex flex-wrap items-baseline gap-1.5">
            <span className="text-[23px] font-bold leading-none tracking-tight text-slate-900 dark:text-white tabular-nums">
              {formatLakh(cashCollectedMtd)}
            </span>
            <span className="text-[10.5px] text-slate-500 dark:text-slate-400 tabular-nums">
              {paymentCountMtd} {paymentCountMtd === 1 ? 'receipt' : 'receipts'}
            </span>
          </div>
        </div>

        <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-teal-100/80 dark:bg-slate-800">
          <div
            className="h-full rounded-full bg-teal-600 dark:bg-teal-500 transition-[width] duration-500"
            style={{ width: `${Math.min(100, Math.max(paymentCountMtd > 0 ? 4 : 0, collectionEfficiencyPct ?? 0))}%` }}
          />
        </div>

        <div className="mt-2.5 flex w-full items-center justify-between gap-2 border-t border-teal-100/80 dark:border-slate-800 pt-2 text-[10.5px] tabular-nums">
          <span className="text-slate-600 dark:text-slate-400 truncate">
            {dueIn7Days > 0 ? `Due 7d: ${formatLakh(dueIn7Days)}` : 'Receipts vs billed MTD'}
          </span>
          <span className="inline-flex shrink-0 items-center gap-0.5 font-bold text-teal-700 dark:text-teal-400 group-hover:underline">
            Aging <ArrowUpRight className="size-3" />
          </span>
        </div>
      </button>

      {/* 4. Receivables & DSO — Warm Amber (shifts Rose when overdue >= 25%) */}
      <button
        type="button"
        onClick={onInspectReceivables}
        className={cn(
          cardBase,
          overduePct >= 25
            ? 'border-t-rose-600 dark:border-t-rose-500 bg-gradient-to-b from-rose-500/[0.08] via-white to-white dark:from-rose-500/[0.14] dark:via-[#0F172A] dark:to-[#0F172A]'
            : 'border-t-[#D97706] dark:border-t-amber-500 bg-gradient-to-b from-amber-500/[0.09] via-white to-white dark:from-amber-500/[0.14] dark:via-[#0F172A] dark:to-[#0F172A]',
        )}
      >
        <div className="w-full">
          <div className="flex items-center justify-between gap-1">
            <div className="flex items-center gap-1.5 min-w-0">
              <span
                className={cn(
                  'inline-flex size-5 shrink-0 items-center justify-center rounded-md',
                  overduePct >= 25
                    ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300'
                    : 'bg-amber-100 text-amber-700 dark:bg-amber-950/70 dark:text-amber-300',
                )}
              >
                <Clock className="size-3" aria-hidden="true" />
              </span>
              <p
                className={cn(
                  'truncate text-[10.5px] font-bold uppercase tracking-wider',
                  overduePct >= 25 ? 'text-rose-800/85 dark:text-rose-300' : 'text-amber-800/85 dark:text-amber-300',
                )}
              >
                Receivables &amp; DSO
              </p>
            </div>
            <span className="shrink-0 rounded bg-white/80 dark:bg-slate-800 ring-1 ring-amber-200/80 dark:ring-slate-700 px-1.5 py-0.5 text-[9.5px] font-bold text-slate-700 dark:text-slate-300 tabular-nums whitespace-nowrap">
              {dsoDays !== null ? `DSO ${dsoDays}d` : 'DSO —'}
            </span>
          </div>
          <div className="mt-1.5 flex flex-wrap items-baseline gap-1.5">
            <span className="text-[23px] font-bold leading-none tracking-tight text-slate-900 dark:text-white tabular-nums">
              {formatLakh(totalReceivables)}
            </span>
            <span className="text-[10.5px] font-bold tabular-nums">
              <span className="text-emerald-700 dark:text-emerald-400">{safePct}% safe</span>
              {overduePct > 0 ? (
                <span className="text-rose-700 dark:text-rose-400"> · {overduePct}% od</span>
              ) : null}
            </span>
          </div>
        </div>

        <div
          className="mt-2 flex h-2 w-full overflow-hidden rounded-full bg-amber-100/70 dark:bg-slate-800 gap-0.5"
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

        <div className="mt-2.5 flex w-full items-center justify-between gap-2 border-t border-amber-100/80 dark:border-slate-800 pt-2 text-[10.5px] tabular-nums">
          <span className={cn('truncate', totalOverdue > 0 ? 'font-bold text-rose-700 dark:text-rose-400' : 'text-slate-600 dark:text-slate-400')}>
            {formatLakh(totalOverdue)} od ({overdueCount}/{receivablesCount})
          </span>
          <span className="inline-flex shrink-0 items-center gap-0.5 font-bold text-amber-700 dark:text-amber-400 group-hover:underline">
            Aging <ArrowUpRight className="size-3" />
          </span>
        </div>
      </button>

      {/* 5. Active Partner Base (90D) — Rich Indigo */}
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
        className={cn(
          cardBase,
          'border-t-[#4F46E5] dark:border-t-indigo-500 bg-gradient-to-b from-indigo-500/[0.08] via-white to-white dark:from-indigo-500/[0.14] dark:via-[#0F172A] dark:to-[#0F172A]',
        )}
      >
        <div className="w-full">
          <div className="flex items-center justify-between gap-1">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-md bg-indigo-100 text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300">
                <Users className="size-3" aria-hidden="true" />
              </span>
              <p className="truncate text-[10.5px] font-bold uppercase tracking-wider text-indigo-800/85 dark:text-indigo-300">
                Active Base
              </p>
            </div>
            <span className="shrink-0 rounded bg-indigo-100 dark:bg-indigo-950/70 px-1.5 py-0.5 text-[9.5px] font-bold text-indigo-700 dark:text-indigo-300 tabular-nums whitespace-nowrap">
              {activePartnersMtd} MTD
            </span>
          </div>
          <div className="mt-1.5 flex flex-wrap items-baseline gap-1.5">
            <span className="text-[23px] font-bold leading-none tracking-tight text-slate-900 dark:text-white tabular-nums">
              {activePartners90d}
              <span className="text-sm font-medium text-slate-400"> / {totalPartners}</span>
            </span>
            <span className="text-[10.5px] font-semibold text-indigo-700 dark:text-indigo-300 tabular-nums">
              {activation90dPct}% · AOV {formatLakh(avgOrderValue, 1)}
            </span>
          </div>
        </div>

        <div className="mt-2 flex h-2 w-full overflow-hidden rounded-full bg-indigo-100/80 dark:bg-slate-800">
          <div
            className="h-full rounded-full bg-indigo-600 dark:bg-indigo-500 transition-[width] duration-500"
            style={{ width: `${activation90dPct}%` }}
          />
        </div>

        <div className="mt-2.5 flex w-full items-center justify-between gap-2 border-t border-indigo-100/80 dark:border-slate-800 pt-2 text-[10.5px] tabular-nums">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              onClickZeroBilled()
            }}
            className="rounded bg-amber-50 hover:bg-amber-100 text-amber-800 ring-1 ring-amber-200/80 dark:bg-amber-950/50 dark:text-amber-300 dark:ring-amber-800/50 px-1.5 py-0.5 font-semibold cursor-pointer truncate"
          >
            {zeroBilledCount} ₹0 MTD
          </button>
          <span className="inline-flex shrink-0 items-center gap-0.5 font-bold text-indigo-700 dark:text-indigo-400 group-hover:underline">
            Inspect <ArrowUpRight className="size-3" />
          </span>
        </div>
      </div>
    </section>
  )
}
