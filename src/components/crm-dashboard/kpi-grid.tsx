import { ChartLine, CircleDot, type LucideIcon, Users, Wallet } from 'lucide-react'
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

export function KpiCard({ metric }: { metric: KpiMetric }) {
  const Icon = KPI_ICONS[metric.icon]
  return (
    <article className="flex flex-col gap-3 rounded-lg border border-border bg-card p-4 shadow-xs">
      <div className="flex items-start justify-between gap-2">
        <h3 className="text-sm font-medium text-foreground/80">{metric.label}</h3>
        <span className="flex size-7 items-center justify-center rounded-md bg-info-soft text-primary">
          <Icon className="size-4" aria-hidden="true" />
        </span>
      </div>
      <div className="flex flex-col gap-1">
        <p className="text-2xl font-bold tracking-tight text-foreground tabular-nums md:text-[26px]">
          {formatKpiValue(metric)}
        </p>
        <p className="text-xs text-muted-foreground">{metric.caption}</p>
      </div>
    </article>
  )
}

export function KpiGrid({ metrics }: { metrics: KpiMetric[] }) {
  return (
    <section aria-label="Key metrics" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {metrics.map((metric) => (
        <KpiCard key={metric.id} metric={metric} />
      ))}
    </section>
  )
}
