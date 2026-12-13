import { ArrowUpRight, ChartLine, CircleDot, type LucideIcon, Users, Wallet } from 'lucide-react'
import { cn } from '@/lib/utils'
import { formatLakh } from './format'
import type { KpiAgingSegment, KpiIcon, KpiMetric, KpiPartnerDot } from './types'

const KPI_ICONS: Record<KpiIcon, LucideIcon> = {
  sales: ChartLine,
  target: CircleDot,
  receivables: Wallet,
  partners: Users,
}

const AGING_SEGMENT_CLASSES: Record<KpiAgingSegment['tone'], string> = {
  current: 'bg-teal-600 dark:bg-teal-500',
  '31-60': 'bg-amber-500 dark:bg-amber-400',
  '61-90': 'bg-red-500 dark:bg-red-400',
  '90+': 'bg-red-700 dark:bg-red-600',
}

const KPI_CARD_TINTS: Record<KpiMetric['id'], string> = {
  'billed-sales':
    'bg-gradient-to-b from-blue-100/75 via-blue-50/80 to-white border-blue-200 hover:border-blue-300 dark:from-blue-950/35 dark:via-blue-950/15 dark:to-slate-900 dark:border-blue-800/45 dark:hover:border-blue-700/60',
  'target-attainment':
    'bg-gradient-to-b from-emerald-100/75 via-emerald-50/80 to-white border-emerald-200 hover:border-emerald-300 dark:from-emerald-950/35 dark:via-emerald-950/15 dark:to-slate-900 dark:border-emerald-800/45 dark:hover:border-emerald-700/60',
  'total-receivables':
    'bg-gradient-to-b from-amber-100/75 via-amber-50/80 to-white border-amber-200 hover:border-amber-300 dark:from-amber-950/35 dark:via-amber-950/15 dark:to-slate-900 dark:border-amber-800/45 dark:hover:border-amber-700/60',
  'active-partners':
    'bg-gradient-to-b from-indigo-100/75 via-indigo-50/80 to-white border-indigo-200 hover:border-indigo-300 dark:from-indigo-950/35 dark:via-indigo-950/15 dark:to-slate-900 dark:border-indigo-800/45 dark:hover:border-indigo-700/60',
}

const KPI_ICON_TINTS: Record<KpiMetric['id'], string> = {
  'billed-sales':
    'bg-blue-100/90 text-blue-700 ring-1 ring-blue-200/80 dark:bg-blue-900/50 dark:text-blue-300 dark:ring-blue-700/50',
  'target-attainment':
    'bg-emerald-100/90 text-emerald-700 ring-1 ring-emerald-200/80 dark:bg-emerald-900/50 dark:text-emerald-300 dark:ring-emerald-700/50',
  'total-receivables':
    'bg-amber-100/90 text-amber-700 ring-1 ring-amber-200/80 dark:bg-amber-900/50 dark:text-amber-300 dark:ring-amber-700/50',
  'active-partners':
    'bg-indigo-100/90 text-indigo-700 ring-1 ring-indigo-200/80 dark:bg-indigo-900/50 dark:text-indigo-300 dark:ring-indigo-700/50',
}

function formatKpiValue(metric: KpiMetric): string {
  switch (metric.format) {
    case 'inr-lakh':
      return formatLakh(metric.value)
    case 'percent':
      return `${Math.round(metric.value)}%`
    case 'fraction':
      return `${metric.value} of ${metric.total ?? 0}`
  }
}

function BilledSalesSparkline({ points }: { points: { label: string; value: number }[] }) {
  if (points.length < 2) return null

  const width = 180
  const height = 28
  const padX = 3
  const padTop = 3
  const padBottom = 2

  const values = points.map((p) => p.value)
  const maxVal = Math.max(...values, 1)
  const minVal = Math.min(...values, 0)
  const range = Math.max(maxVal - minVal, 1)

  const coords = points.map((pt, idx) => {
    const x = padX + (idx / (points.length - 1)) * (width - padX * 2)
    const y = padTop + (1 - (pt.value - minVal) / range) * (height - padTop - padBottom)
    return { x, y, ...pt }
  })

  const linePath = coords
    .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
    .join(' ')
  const last = coords[coords.length - 1]
  const first = coords[0]
  const areaPath = `${linePath} L ${last.x.toFixed(1)} ${height} L ${first.x.toFixed(1)} ${height} Z`

  return (
    <div
      className="w-full pt-1.5"
      title={points.map((p) => `${p.label}: ${formatLakh(p.value)}`).join(' · ')}
      aria-hidden="true"
    >
      <svg
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
        className="h-7 w-full overflow-visible"
      >
        <defs>
          <linearGradient id="billed-sales-sparkline-grad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--primary)" stopOpacity="0.24" />
            <stop offset="100%" stopColor="var(--primary)" stopOpacity="0.01" />
          </linearGradient>
        </defs>
        <path d={areaPath} fill="url(#billed-sales-sparkline-grad)" />
        <path
          d={linePath}
          fill="none"
          stroke="var(--primary)"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx={last.x} cy={last.y} r="2.4" fill="var(--primary)" />
      </svg>
    </div>
  )
}

function TargetProgressRing({ percent }: { percent: number }) {
  const clamped = Math.max(0, Math.min(100, percent))
  const size = 38
  const strokeWidth = 4
  const radius = (size - strokeWidth) / 2
  const circumference = 2 * Math.PI * radius
  const dashOffset = circumference * (1 - clamped / 100)
  const isAchieved = percent >= 100

  return (
    <svg
      viewBox={`0 0 ${size} ${size}`}
      className="size-[38px] shrink-0 -rotate-90"
      aria-hidden="true"
    >
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        className="text-muted"
      />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={radius}
        fill="none"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeDasharray={circumference}
        strokeDashoffset={dashOffset}
        className={cn(
          'transition-[stroke-dashoffset] duration-700',
          isAchieved ? 'text-emerald-600 dark:text-emerald-400' : 'text-primary',
        )}
      />
    </svg>
  )
}

function SafeVsOverdueBar({ segments }: { segments: KpiAgingSegment[] }) {
  const total = segments.reduce((sum, s) => sum + s.amount, 0)
  const safeAmt = segments.find((s) => s.tone === 'current')?.amount ?? 0
  const overdueAmt = total - safeAmt

  return (
    <div className="mt-2.5 flex flex-col gap-1">
      <div
        className="flex h-1.5 w-full overflow-hidden rounded-full bg-muted gap-px"
        role="img"
        aria-label={`Safe vs overdue receivables: ${formatLakh(safeAmt)} current, ${formatLakh(overdueAmt)} overdue`}
      >
        {total <= 0 ? (
          <div className="h-full w-full bg-emerald-600/35 dark:bg-emerald-500/35" />
        ) : (
          segments.map((seg) => {
            if (seg.amount <= 0) return null
            const pct = (seg.amount / total) * 100
            return (
              <div
                key={seg.label}
                title={`${seg.label}: ${formatLakh(seg.amount)} (${Math.round(pct)}%)`}
                className={cn(
                  'h-full transition-[width] duration-500 first:rounded-l-full last:rounded-r-full',
                  AGING_SEGMENT_CLASSES[seg.tone],
                )}
                style={{ width: `${Math.max(pct, 3)}%` }}
              />
            )
          })
        )}
      </div>
      <div className="flex items-center justify-between text-[10px] text-muted-foreground tabular-nums">
        <span>Safe {total > 0 ? `${Math.round((safeAmt / total) * 100)}%` : '100%'}</span>
        <span>Overdue {total > 0 ? `${Math.round((overdueAmt / total) * 100)}%` : '0%'}</span>
      </div>
    </div>
  )
}

function PartnerActivityDots({ dots }: { dots: KpiPartnerDot[] }) {
  if (dots.length === 0) return null
  return (
    <div
      className="mt-3 flex flex-wrap items-center gap-1.5"
      aria-label="Partner MTD activity indicator"
    >
      {dots.map((dot, idx) => (
        <span
          key={`${idx}-${dot.label}`}
          title={dot.label}
          className={cn(
            'size-2.5 rounded-full transition-colors',
            dot.active
              ? 'bg-blue-600 dark:bg-blue-400 shadow-[0_0_0_2px_rgba(37,99,235,0.14)]'
              : 'bg-slate-300 dark:bg-slate-700',
          )}
        />
      ))}
    </div>
  )
}

export function KpiCard({
  metric,
  onClick,
}: {
  metric: KpiMetric
  onClick?: (metric: KpiMetric) => void
}) {
  const Icon = KPI_ICONS[metric.icon]

  return (
    <button
      type="button"
      onClick={() => onClick?.(metric)}
      className={cn(
        'group flex flex-col justify-between gap-2.5 rounded-lg border p-4 text-left shadow-xs transition-all hover:shadow-sm focus-visible:outline-2 focus-visible:outline-primary cursor-pointer',
        KPI_CARD_TINTS[metric.id],
      )}
    >
      <div className="flex w-full items-start justify-between gap-2">
        <div className="flex flex-col gap-0.5">
          <h3 className="text-sm font-medium text-foreground/80">{metric.label}</h3>
          <span className="text-[11px] font-medium text-primary/90">{metric.periodScope}</span>
        </div>
        <span className={cn('flex size-7 shrink-0 items-center justify-center rounded-md', KPI_ICON_TINTS[metric.id])}>
          <Icon className="size-4" aria-hidden="true" />
        </span>
      </div>

      <div className="flex w-full flex-col">
        {metric.id === 'target-attainment' ? (
          <div className="flex items-center justify-between gap-3 py-0.5">
            <div className="flex items-center gap-3">
              <p className="text-2xl font-bold tracking-tight text-foreground tabular-nums md:text-[26px]">
                {formatKpiValue(metric)}
              </p>
              <TargetProgressRing percent={metric.value} />
            </div>
            <span
              className={cn(
                'rounded px-1.5 py-0.5 text-[11px] font-semibold tabular-nums',
                metric.value >= 100
                  ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                  : 'bg-info-soft text-primary',
              )}
            >
              {metric.value >= 100 ? 'On goal' : `${Math.max(0, Math.round(100 - metric.value))}% left`}
            </span>
          </div>
        ) : (
          <p className="text-2xl font-bold tracking-tight text-foreground tabular-nums md:text-[26px]">
            {formatKpiValue(metric)}
          </p>
        )}

        {metric.id === 'billed-sales' && metric.sparkline && (
          <BilledSalesSparkline points={metric.sparkline} />
        )}
        {metric.id === 'total-receivables' && metric.agingSegments && (
          <SafeVsOverdueBar segments={metric.agingSegments} />
        )}
        {metric.id === 'active-partners' && metric.partnerDots && (
          <PartnerActivityDots dots={metric.partnerDots} />
        )}
      </div>

      <div className="flex w-full items-end justify-between gap-2 pt-0.5">
        <p className="text-xs text-muted-foreground">{metric.caption}</p>
        <span className="inline-flex shrink-0 items-center gap-0.5 text-[11px] font-medium text-muted-foreground group-hover:text-primary transition-colors">
          Inspect
          <ArrowUpRight className="size-3" aria-hidden="true" />
        </span>
      </div>
    </button>
  )
}

export function KpiGrid({
  metrics,
  onMetricClick,
}: {
  metrics: KpiMetric[]
  onMetricClick?: (metric: KpiMetric) => void
}) {
  return (
    <section aria-label="Key metrics" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {metrics.map((metric) => (
        <KpiCard key={metric.id} metric={metric} onClick={onMetricClick} />
      ))}
    </section>
  )
}
