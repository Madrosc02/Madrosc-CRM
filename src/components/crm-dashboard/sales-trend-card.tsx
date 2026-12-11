import { Calendar, TrendingDown, TrendingUp } from 'lucide-react'
import { cn } from '@/lib/utils'
import { formatDisplayDate, formatLakh, formatLakhAxis, fromLakh, toLakh } from './format'
import { Panel, StatusPill } from './panel'
import type { FilterOption, SalesTrendSeries, TrendRange } from './types'

const RANGE_TABS: { value: TrendRange; label: string }[] = [
  { value: '7d', label: '7 Days' },
  { value: '1m', label: '1 Month' },
  { value: '3m', label: '3 Months' },
  { value: '6m', label: '6 Months' },
  { value: '1y', label: '1 Year' },
  { value: 'custom', label: 'Custom' },
]

const GRID_LINES = 5

function niceAxisMax(maxValue: number): number {
  const maxLakh = toLakh(maxValue)
  if (maxLakh <= 0) return fromLakh(5)
  const step = maxLakh <= 5 ? 1 : maxLakh <= 25 ? 5 : 10
  return fromLakh(Math.max(step, Math.ceil(maxLakh / step) * step))
}

interface SalesTrendCardProps {
  range: TrendRange
  series: SalesTrendSeries
  customStartDate?: string
  customEndDate?: string
  partnerOptions?: FilterOption[]
  selectedComparePartnerId?: string
  onSelectComparePartner?: (partnerId: string) => void
  onCustomDateChange?: (start: string, end: string) => void
  onRangeChange: (range: TrendRange) => void
}

export function SalesTrendCard({
  range,
  series,
  customStartDate,
  customEndDate,
  partnerOptions,
  selectedComparePartnerId = 'all',
  onSelectComparePartner,
  onCustomDateChange,
  onRangeChange,
}: SalesTrendCardProps) {
  const comparePoints = series.comparisonSeries?.points
  const maxValue = Math.max(
    0,
    ...series.points.map((p) => p.value),
    ...(comparePoints ? comparePoints.map((p) => p.value) : [0]),
  )
  const axisMax = niceAxisMax(maxValue)
  const gridValues = Array.from({ length: GRID_LINES + 1 }, (_, i) => (axisMax / GRID_LINES) * (GRID_LINES - i))
  const hasPartial = series.points.some((p) => p.isPartial)
  const comp = series.mtdComparison

  return (
    <Panel
      id="sales-trend"
      title="Sales Trend"
      subtitle={series.subtitle}
      action={
        <div className="flex flex-wrap items-center gap-2">
          {partnerOptions && onSelectComparePartner && (
            <select
              aria-label="Compare partner trajectory"
              value={selectedComparePartnerId}
              onChange={(e) => onSelectComparePartner(e.target.value)}
              className="h-8 max-w-52 rounded-md border border-border bg-card px-2.5 text-xs font-medium text-foreground focus:border-primary focus:outline-none cursor-pointer"
            >
              <option value="all">Portfolio aggregate (no overlay)</option>
              {partnerOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  Overlay: {opt.label}
                </option>
              ))}
            </select>
          )}
          <div
            role="tablist"
            aria-label="Trend range"
            className="flex max-w-full gap-0.5 overflow-x-auto rounded-md border border-border bg-muted/60 p-0.5"
          >
          {RANGE_TABS.map((tab) => {
            const isActive = tab.value === range
            return (
              <button
                key={tab.value}
                type="button"
                role="tab"
                aria-selected={isActive}
                aria-controls="sales-trend-chart"
                onClick={() => onRangeChange(tab.value)}
                className={cn(
                  'shrink-0 rounded px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer',
                  isActive ? 'bg-primary text-primary-foreground shadow-xs' : 'text-foreground/80 hover:bg-card',
                )}
              >
                {tab.label}
              </button>
            )
          })}
          </div>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        {/* Same-day MTD vs Previous Month Same-Day Apple-to-Apple Comparison */}
        {comp && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-muted/40 px-3.5 py-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-4">
              <div>
                <span className="text-muted-foreground">{comp.currentLabel}: </span>
                <span className="font-bold text-foreground tabular-nums">{formatLakh(comp.currentValue)}</span>
              </div>
              <span className="text-muted-foreground">vs.</span>
              <div>
                <span className="text-muted-foreground">{comp.previousLabel}: </span>
                <span className="font-bold text-foreground tabular-nums">
                  {comp.hasPreviousLedger ? formatLakh(comp.previousValue) : 'No prior daily ledger'}
                </span>
              </div>
            </div>
            {comp.hasPreviousLedger && (
              <StatusPill tone={comp.deltaAmount >= 0 ? 'info' : 'warning'}>
                <span className="inline-flex items-center gap-1 tabular-nums">
                  {comp.deltaAmount >= 0 ? (
                    <TrendingUp className="size-3" aria-hidden="true" />
                  ) : (
                    <TrendingDown className="size-3" aria-hidden="true" />
                  )}
                  {comp.deltaAmount >= 0 ? '+' : '-'}
                  {formatLakh(Math.abs(comp.deltaAmount))}
                  {comp.deltaPct !== null ? ` (${comp.deltaPct >= 0 ? '+' : ''}${comp.deltaPct}%)` : ''} same-day pace
                </span>
              </StatusPill>
            )}
          </div>
        )}

        {/* Partner Comparison Summary Strip */}
        {series.comparisonSeries && (() => {
          const pts = series.comparisonSeries.points
          const partnerTotal = pts.reduce((s, p) => s + p.value, 0)
          const portfolioTotal = series.points.reduce((s, p) => s + p.value, 0)
          const sharePct = portfolioTotal > 0 ? Math.round((partnerTotal / portfolioTotal) * 1000) / 10 : 0
          const prevBucket = pts.length >= 2 ? pts[pts.length - 2].value : 0
          const currBucket = pts.length >= 1 ? pts[pts.length - 1].value : 0
          const bucketDelta = prevBucket > 0 ? Math.round(((currBucket - prevBucket) / prevBucket) * 100) : null
          return (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-warning/35 bg-warning-soft/40 px-3.5 py-2 text-xs">
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-semibold text-foreground">{series.comparisonSeries.partnerName}</span>
                <span className="text-muted-foreground tabular-nums">
                  Window billed: <strong className="text-foreground">{formatLakh(partnerTotal)}</strong> ({sharePct}% of scope)
                </span>
              </div>
              {bucketDelta !== null && (
                <span className={cn('font-semibold tabular-nums', bucketDelta < 0 ? 'text-destructive' : 'text-primary')}>
                  Latest vs prior bucket: {bucketDelta >= 0 ? `+${bucketDelta}%` : `${bucketDelta}%`}
                </span>
              )}
            </div>
          )
        })()}

        <div className="flex flex-wrap items-center justify-between gap-3">
          {range === 'custom' && onCustomDateChange ? (
            <div className="flex flex-wrap items-center gap-2 text-xs text-foreground">
              <input
                type="date"
                aria-label="Start date"
                value={customStartDate || series.startDate}
                onChange={(e) => onCustomDateChange(e.target.value, customEndDate || series.endDate)}
                className="rounded-md border border-border bg-card px-2 py-1 text-xs text-foreground"
              />
              <span className="text-muted-foreground">to</span>
              <input
                type="date"
                aria-label="End date"
                value={customEndDate || series.endDate}
                onChange={(e) => onCustomDateChange(customStartDate || series.startDate, e.target.value)}
                className="rounded-md border border-border bg-card px-2 py-1 text-xs text-foreground"
              />
            </div>
          ) : (
            <div className="flex items-center gap-2 text-xs text-foreground">
              <DateChip isoDate={series.startDate} />
              <span className="text-muted-foreground">to</span>
              <DateChip isoDate={series.endDate} />
            </div>
          )}

          <ul className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground" aria-label="Legend">
            <li className="flex items-center gap-1.5">
              <span aria-hidden="true" className="size-2.5 rounded-sm bg-chart-1" />
              {series.comparisonSeries ? 'Portfolio' : 'Full months'}
            </li>
            {hasPartial && (
              <li className="flex items-center gap-1.5">
                <span aria-hidden="true" className="size-2.5 rounded-sm border border-chart-1/40 bg-chart-2" />
                Current MTD (partial)
              </li>
            )}
            {series.comparisonSeries && (
              <li className="flex items-center gap-1.5 font-medium text-foreground">
                <span aria-hidden="true" className="size-2.5 rounded-sm bg-warning" />
                {series.comparisonSeries.partnerName}
              </li>
            )}
          </ul>
        </div>

        <figure id="sales-trend-chart" role="tabpanel" className="flex flex-col">
          <figcaption className="sr-only">
            {`${series.subtitle}. ${series.points.map((p) => `${p.label}: ${formatLakh(p.value)}`).join(', ')}.`}
          </figcaption>
          <div aria-hidden="true" className="flex gap-2">
            <div className="flex h-56 w-10 shrink-0 flex-col justify-between text-right text-[10px] text-muted-foreground md:h-64">
              {gridValues.map((value, idx) => (
                <span key={`${idx}-${value}`} className="-translate-y-1/2 leading-none first:translate-y-0 last:-translate-y-full">
                  {formatLakhAxis(value)}
                </span>
              ))}
            </div>
            <div className="relative h-56 flex-1 md:h-64">
              <div className="absolute inset-0 flex flex-col justify-between">
                {gridValues.map((value, idx) => (
                  <div key={`${idx}-${value}`} className="border-t border-dashed border-border first:border-solid last:border-solid" />
                ))}
              </div>
              <div className="relative flex h-full items-end justify-around gap-1 px-1">
                {series.points.map((point, idx) => {
                  const partnerPoint = comparePoints?.[idx]
                  return (
                    <div key={point.label} className="flex h-full w-full max-w-14 items-end justify-center gap-1">
                      <div
                        title={`${point.label} (Portfolio): ${formatLakh(point.value)}${point.isPartial ? ' (partial month)' : ''}`}
                        className={cn(
                          'w-full rounded-t-sm transition-[height] duration-500',
                          point.isPartial ? 'border border-chart-1/40 bg-chart-2' : 'bg-chart-1',
                        )}
                        style={{ height: `${axisMax > 0 ? Math.max(point.value > 0 ? 3 : 0, (point.value / axisMax) * 100) : 0}%` }}
                      />
                      {partnerPoint && (
                        <div
                          title={`${point.label} (${series.comparisonSeries?.partnerName}): ${formatLakh(partnerPoint.value)}`}
                          className="w-full rounded-t-sm bg-warning transition-[height] duration-500"
                          style={{
                            height: `${axisMax > 0 ? Math.max(partnerPoint.value > 0 ? 3 : 0, (partnerPoint.value / axisMax) * 100) : 0}%`,
                          }}
                        />
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          </div>
          <div aria-hidden="true" className="flex gap-2">
            <div className="w-10 shrink-0" />
            <div className="flex flex-1 justify-around gap-1 px-1 pt-2">
              {series.points.map((point) => (
                <span
                  key={point.label}
                  className={cn(
                    'w-full max-w-14 truncate text-center text-[10px] md:text-xs',
                    point.isPartial ? 'font-medium text-primary' : 'text-muted-foreground',
                  )}
                >
                  {point.label}
                </span>
              ))}
            </div>
          </div>
        </figure>

        {(series.footnote || series.partialNote) && (
          <div className="flex flex-col justify-between gap-1 text-xs text-muted-foreground sm:flex-row">
            <span>{series.footnote}</span>
            <span>{series.partialNote}</span>
          </div>
        )}
      </div>
    </Panel>
  )
}

function DateChip({ isoDate }: { isoDate: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-md border border-border px-2 py-1.5">
      <Calendar className="size-3.5 text-muted-foreground" aria-hidden="true" />
      <time dateTime={isoDate}>{formatDisplayDate(isoDate)}</time>
    </span>
  )
}
