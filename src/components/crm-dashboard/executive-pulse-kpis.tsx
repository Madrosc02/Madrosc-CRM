import React from 'react'
import { Area, AreaChart, ResponsiveContainer } from 'recharts'
import { ArrowUpRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import { formatLakh } from './format'
import type { KpiAgingSegment, SalesTarget } from './types'

interface ExecutivePulseKpisProps {
  billedMtd: number
  invoiceCount: number
  eomRunRate: number
  mtdDeltaPct: number | null
  prevMonthLabel: string
  sparkline: { label: string; value: number }[]
  target: SalesTarget
  totalReceivables: number
  totalOverdue: number
  overdueCount: number
  receivablesCount: number
  agingSegments: KpiAgingSegment[]
  activePartners: number
  totalPartners: number
  onInspectSales: () => void
  onInspectTarget: () => void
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
  invoiceCount,
  eomRunRate,
  mtdDeltaPct,
  prevMonthLabel,
  sparkline,
  target,
  totalReceivables,
  totalOverdue,
  overdueCount,
  receivablesCount,
  agingSegments,
  activePartners,
  totalPartners,
  onInspectSales,
  onInspectTarget,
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

  const overduePct =
    totalReceivables > 0 ? Math.round((totalOverdue / totalReceivables) * 100) : 0
  const safePct = Math.max(0, 100 - overduePct)

  const activationPct =
    totalPartners > 0 ? Math.round((activePartners / totalPartners) * 100) : 0
  const zeroBilledCount = Math.max(0, totalPartners - activePartners)

  // Compact circular progress ring geometry (Target card)
  const ringR = 14
  const ringC = 2 * Math.PI * ringR
  const ringDashOffset = ringC * (1 - Math.min(1, fillPct / 100))

  const cardBase =
    'group relative flex flex-col justify-between rounded-xl border border-[#E2E8F0] dark:border-[#1E293B] bg-white dark:bg-[#0F172A] p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-all hover:shadow-md min-h-[128px] overflow-hidden'

  return (
    <section
      aria-label="Executive Pulse KPIs"
      className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4"
    >
      {/* 1. Billed Sales (MTD) + EOM Run-Rate */}
      <div className={cn(cardBase, 'border-t-[3px] border-t-[#1E3A8A] dark:border-t-blue-500 bg-gradient-to-b from-[#1E3A8A]/[0.03] to-white dark:from-blue-500/[0.06] dark:to-[#0F172A]')}>
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-slate-400">
              Billed Sales (MTD)
            </p>
            <div className="mt-1 flex flex-wrap items-baseline gap-1.5">
              <span className="text-[26px] font-bold leading-none tracking-tight text-slate-900 dark:text-white tabular-nums">
                {formatLakh(billedMtd)}
              </span>
              {mtdDeltaPct !== null && (
                <span
                  className={cn(
                    'rounded px-1.5 py-0.5 text-[10px] font-bold tabular-nums whitespace-nowrap',
                    mtdDeltaPct >= 0
                      ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                      : 'bg-rose-500/12 text-rose-700 dark:text-rose-300',
                  )}
                >
                  {mtdDeltaPct >= 0 ? `+${mtdDeltaPct}%` : `${mtdDeltaPct}%`} vs {prevMonthLabel}
                </span>
              )}
            </div>
          </div>

          {sparkline.length >= 2 && (
            <div
              className="h-10 w-20 shrink-0"
              aria-hidden="true"
              title={sparkline.map((p) => `${p.label}: ${formatLakh(p.value)}`).join(' · ')}
            >
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={sparkline} margin={{ top: 2, right: 0, bottom: 2, left: 0 }}>
                  <defs>
                    <linearGradient id="cockpit-sales-spark" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#1E3A8A" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#1E3A8A" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <Area
                    type="monotone"
                    dataKey="value"
                    stroke="#1E3A8A"
                    strokeWidth={1.75}
                    fill="url(#cockpit-sales-spark)"
                    isAnimationActive={false}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-100 dark:border-slate-800 pt-2 text-[11px] tabular-nums">
          <span className="text-slate-600 dark:text-slate-400 truncate" title="Projected end-of-month pace based on current MTD billing rate">
            {invoiceCount} inv · <strong className="text-slate-800 dark:text-slate-200">EOM: {formatLakh(eomRunRate)}</strong>
          </span>
          <button
            type="button"
            onClick={onInspectSales}
            className="inline-flex shrink-0 items-center gap-0.5 font-semibold text-[#1E3A8A] dark:text-blue-400 hover:underline cursor-pointer"
          >
            Inspect <ArrowUpRight className="size-3" />
          </button>
        </div>
      </div>

      {/* 2. Target Attainment & Empirical Pace (MERGED) */}
      <div className={cn(cardBase, 'border-t-[3px] border-t-[#059669] dark:border-t-emerald-500 bg-gradient-to-b from-[#059669]/[0.03] to-white dark:from-emerald-500/[0.06] dark:to-[#0F172A]')}>
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-slate-400">
              Target &amp; Empirical Pace
            </p>
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              <span className="text-[26px] font-bold leading-none tracking-tight text-slate-900 dark:text-white tabular-nums">
                {attainmentPct}%
              </span>
              <span
                className={cn(
                  'rounded px-1.5 py-0.5 text-[10px] font-bold whitespace-nowrap',
                  isAhead
                    ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                    : 'bg-amber-500/15 text-amber-800 dark:text-amber-300',
                )}
              >
                {attainmentPct >= 100 ? 'On goal' : isAhead ? 'Ahead pace' : 'Behind pace'}
              </span>
              <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                {formatLakh(target.billed)} / {formatLakh(target.target)}
              </span>
            </div>
          </div>

          <svg className="size-9 shrink-0 -rotate-90" viewBox="0 0 36 36" aria-hidden="true">
            <circle
              cx="18"
              cy="18"
              r={ringR}
              fill="none"
              stroke="currentColor"
              strokeWidth="3.5"
              className="text-slate-200 dark:text-slate-700"
            />
            <circle
              cx="18"
              cy="18"
              r={ringR}
              fill="none"
              stroke={isAhead ? '#059669' : '#D97706'}
              strokeWidth="3.5"
              strokeLinecap="round"
              strokeDasharray={ringC}
              strokeDashoffset={ringDashOffset}
            />
          </svg>
        </div>

        {/* Embedded Horizontal Pace Bar with Seasonal Target Marker */}
        <div
          className="relative mt-2.5"
          title={`Seasonal target to date (Day ${target.dayOfMonth}${target.seasonalSharePct !== undefined ? ` · ${target.seasonalSharePct}% weighted` : ''}): ${formatLakh(target.targetToDate)}${target.linearTargetToDate !== undefined ? ` · Linear ref: ${formatLakh(target.linearTargetToDate)}` : ''}${target.note ? ` · ${target.note}` : ''}`}
        >
          <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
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

        <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-slate-100 dark:border-slate-800 pt-2 text-[11px] tabular-nums">
          <span className={cn('font-semibold truncate', isAhead ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400')}>
            {isAhead
              ? `Ahead +${formatLakh(paceDelta)} (${paceDeltaPct >= 0 ? '+' : ''}${paceDeltaPct}%)`
              : `Behind ${formatLakh(Math.abs(paceDelta))} (${paceDeltaPct}%)`}
          </span>
          <button
            type="button"
            onClick={onInspectTarget}
            className="inline-flex shrink-0 items-center gap-0.5 font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
          >
            Inspect <ArrowUpRight className="size-3" />
          </button>
        </div>
      </div>

      {/* 3. Total Receivables & Aging Micro-Strip */}
      <div
        role="button"
        tabIndex={0}
        onClick={onInspectReceivables}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            onInspectReceivables()
          }
        }}
        className={cn(cardBase, 'cursor-pointer border-t-[3px] border-t-[#D97706] dark:border-t-amber-500 bg-gradient-to-b from-[#D97706]/[0.03] to-white dark:from-amber-500/[0.06] dark:to-[#0F172A]')}
      >
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-slate-400">
            Total Receivables
          </p>
          <div className="mt-1 flex flex-wrap items-baseline gap-2">
            <span className="text-[26px] font-bold leading-none tracking-tight text-slate-900 dark:text-white tabular-nums">
              {formatLakh(totalReceivables)}
            </span>
            <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
              <span className="text-emerald-700 dark:text-emerald-400">Safe {safePct}%</span> ·{' '}
              <span className={overduePct > 0 ? 'text-rose-700 dark:text-rose-400' : 'text-slate-500'}>
                Overdue {overduePct}%
              </span>
            </span>
          </div>
        </div>

        {/* 4-Segment Horizontal Aging Micro-Bar */}
        <div
          className="mt-2.5 flex h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800 gap-0.5"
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
                  style={{ width: `${Math.max(3, pct)}%` }}
                  title={`${seg.label}: ${formatLakh(seg.amount)}`}
                />
              )
            })
          )}
        </div>

        <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-slate-100 dark:border-slate-800 pt-2 text-[11px] tabular-nums">
          <span className={cn('truncate', totalOverdue > 0 ? 'font-semibold text-rose-700 dark:text-rose-400' : 'text-slate-600 dark:text-slate-400')}>
            {formatLakh(totalOverdue)} overdue ({overdueCount}/{receivablesCount} accts)
          </span>
          <span className="inline-flex shrink-0 items-center gap-0.5 font-semibold text-amber-700 dark:text-amber-400 group-hover:underline">
            Aging <ArrowUpRight className="size-3" />
          </span>
        </div>
      </div>

      {/* 4. Partner Activation Health */}
      <div className={cn(cardBase, 'border-t-[3px] border-t-[#4F46E5] dark:border-t-indigo-500 bg-gradient-to-b from-[#4F46E5]/[0.03] to-white dark:from-indigo-500/[0.06] dark:to-[#0F172A]')}>
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-slate-400">
            Partner Activation
          </p>
          <div className="mt-1 flex flex-wrap items-baseline gap-2">
            <span className="text-[26px] font-bold leading-none tracking-tight text-slate-900 dark:text-white tabular-nums">
              {activePartners} <span className="text-base font-medium text-slate-400">/ {totalPartners}</span>
            </span>
            <span className="rounded bg-indigo-500/12 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700 dark:text-indigo-300 tabular-nums">
              {activationPct}% Active
            </span>
          </div>
        </div>

        {/* Segmented Activation Progress Bar */}
        <div className="mt-2.5 flex h-2 w-full overflow-hidden rounded-full bg-slate-200/80 dark:bg-slate-800">
          <div
            className="h-full rounded-full bg-emerald-600 dark:bg-emerald-500 transition-[width] duration-500"
            style={{ width: `${activationPct}%` }}
          />
        </div>

        <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-slate-100 dark:border-slate-800 pt-2 text-[11px] tabular-nums">
          <button
            type="button"
            onClick={onClickZeroBilled}
            className="rounded bg-amber-50 px-1.5 py-0.5 font-semibold text-amber-800 ring-1 ring-amber-200/80 hover:bg-amber-100 dark:bg-amber-950/50 dark:text-amber-300 dark:ring-amber-800/50 cursor-pointer truncate"
          >
            {zeroBilledCount} zero-billed MTD
          </button>
          <button
            type="button"
            onClick={onInspectActivation}
            className="inline-flex shrink-0 items-center gap-0.5 font-semibold text-indigo-700 dark:text-indigo-400 hover:underline cursor-pointer"
          >
            Inspect <ArrowUpRight className="size-3" />
          </button>
        </div>
      </div>
    </section>
  )
}
