import { ArrowUpRight, ChartLine, CircleDot, type LucideIcon, Users, Wallet } from 'lucide-react'
import { formatLakh } from './format'
import type { KpiIcon, KpiMetric } from './types'

const KPI_ICONS: Record<KpiIcon, LucideIcon> = {
  sales: ChartLine,
  target: CircleDot,
  receivables: Wallet,
  partners: Users,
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
      className="group flex flex-col gap-3 rounded-lg border border-border bg-card p-4 text-left shadow-xs transition-all hover:border-primary/40 hover:shadow-sm focus-visible:outline-2 focus-visible:outline-primary cursor-pointer"
    >
      <div className="flex w-full items-start justify-between gap-2">
        <div className="flex flex-col gap-0.5">
          <h3 className="text-sm font-medium text-foreground/80">{metric.label}</h3>
          <span className="text-[11px] font-medium text-primary/90">{metric.periodScope}</span>
        </div>
        <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-info-soft text-primary">
          <Icon className="size-4" aria-hidden="true" />
        </span>
      </div>
      <div className="flex w-full items-end justify-between gap-2">
        <div className="flex flex-col gap-1">
          <p className="text-2xl font-bold tracking-tight text-foreground tabular-nums md:text-[26px]">
            {formatKpiValue(metric)}
          </p>
          <p className="text-xs text-muted-foreground">{metric.caption}</p>
        </div>
        <span className="inline-flex items-center gap-0.5 text-[11px] font-medium text-muted-foreground group-hover:text-primary transition-colors">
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
