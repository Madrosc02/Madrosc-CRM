import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowRight,
  BarChart3,
  Building2,
  Calendar,
  Check,
  ChevronDown,
  MapPin,
  Search,
  TrendingDown,
  TrendingUp,
  UserCheck,
  Users,
  X,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { formatDisplayDate, formatLakh, formatLakhAxis, fromLakh, toLakh } from './format'
import { Panel, StatusPill } from './panel'
import type {
  DashboardSelection,
  ExecutivePerformance,
  FranchisePartner,
  SalesTrendSeries,
  TerritoryPerformance,
  TrendRange,
} from './types'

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

function buildMonotoneSplinePath(coords: { x: number; y: number }[], maxY: number): {
  linePath: string
  areaPath: string
} {
  if (coords.length === 0) return { linePath: '', areaPath: '' }
  if (coords.length === 1) {
    const p = coords[0]
    return {
      linePath: `M ${p.x.toFixed(2)} ${p.y.toFixed(2)}`,
      areaPath: `M ${p.x.toFixed(2)} ${maxY} L ${p.x.toFixed(2)} ${p.y.toFixed(2)} L ${p.x.toFixed(2)} ${maxY} Z`,
    }
  }

  const n = coords.length
  const dxs: number[] = []
  const dys: number[] = []
  const slopes: number[] = []

  for (let i = 0; i < n - 1; i++) {
    const dx = coords[i + 1].x - coords[i].x
    const dy = coords[i + 1].y - coords[i].y
    dxs.push(dx)
    dys.push(dy)
    slopes.push(dx !== 0 ? dy / dx : 0)
  }

  const tangents: number[] = [slopes[0]]
  for (let i = 1; i < n - 1; i++) {
    if (slopes[i - 1] * slopes[i] <= 0) {
      tangents.push(0)
    } else {
      const w1 = 2 * dxs[i] + dxs[i - 1]
      const w2 = dxs[i] + 2 * dxs[i - 1]
      tangents.push((w1 + w2) / (w1 / slopes[i - 1] + w2 / slopes[i]))
    }
  }
  tangents.push(slopes[n - 2])

  let linePath = `M ${coords[0].x.toFixed(2)} ${coords[0].y.toFixed(2)}`
  for (let i = 0; i < n - 1; i++) {
    const dx = dxs[i] / 3
    const p0 = coords[i]
    const p1 = coords[i + 1]
    const cp1x = p0.x + dx
    const cp1y = Math.max(0, Math.min(maxY, p0.y + tangents[i] * dx))
    const cp2x = p1.x - dx
    const cp2y = Math.max(0, Math.min(maxY, p1.y - tangents[i + 1] * dx))
    linePath += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`
  }

  const first = coords[0]
  const last = coords[n - 1]
  const areaPath = `${linePath} L ${last.x.toFixed(2)} ${maxY} L ${first.x.toFixed(2)} ${maxY} Z`
  return { linePath, areaPath }
}

const SELECTION_TYPE_LABEL: Record<DashboardSelection['type'], string> = {
  executive: 'Executive',
  partner: 'Partner',
  territory: 'Territory',
}

interface SalesTrendCardProps {
  range: TrendRange
  series: SalesTrendSeries
  customStartDate?: string
  customEndDate?: string
  activeSelection: DashboardSelection | null
  executives: ExecutivePerformance[]
  partners: FranchisePartner[]
  territories: TerritoryPerformance[]
  embedded?: boolean
  onSelectEntity: (selection: DashboardSelection | null) => void
  onViewFullRecord: () => void
  onCustomDateChange?: (start: string, end: string) => void
  onRangeChange: (range: TrendRange) => void
}

export function SalesTrendCard({
  range,
  series,
  customStartDate,
  customEndDate,
  activeSelection,
  executives,
  partners,
  territories,
  embedded = false,
  onSelectEntity,
  onViewFullRecord,
  onCustomDateChange,
  onRangeChange,
}: SalesTrendCardProps) {
  const [chartType, setChartType] = useState<'bar' | 'line'>('bar')
  const [showCollections, setShowCollections] = useState(false)

  const comparePoints = series.comparisonSeries?.points
  const showTargetLine = Boolean(series.isMonthly && series.monthlyTarget && series.monthlyTarget > 0)
  const collectionsTotal = series.points.reduce((sum, p) => sum + (p.collections ?? 0), 0)

  const maxValue = Math.max(
    0,
    ...series.points.map((p) => p.value),
    ...(showCollections ? series.points.map((p) => p.collections ?? 0) : [0]),
    ...(comparePoints ? comparePoints.map((p) => p.value) : [0]),
    ...(showTargetLine && series.monthlyTarget ? [series.monthlyTarget] : [0]),
  )
  const axisMax = niceAxisMax(maxValue)
  const gridValues = Array.from({ length: GRID_LINES + 1 }, (_, i) => (axisMax / GRID_LINES) * (GRID_LINES - i))
  const hasPartial = series.points.some((p) => p.isPartial)
  const comp = series.mtdComparison
  const targetBottomPct =
    showTargetLine && series.monthlyTarget && axisMax > 0
      ? Math.min(98, Math.max(2, (series.monthlyTarget / axisMax) * 100))
      : null

  const canInspectRecord =
    activeSelection !== null && (activeSelection.type === 'executive' || activeSelection.type === 'partner')

  const svgW = 1000
  const svgH = 240

  const salesLineCoords =
    series.points.length > 0 && axisMax > 0
      ? series.points.map((pt, idx) => {
          const x = ((idx + 0.5) / series.points.length) * 100
          const yPct = 100 - Math.min(100, Math.max(0, (pt.value / axisMax) * 100))
          return {
            x,
            y: yPct,
            svgX: (x / 100) * svgW,
            svgY: (yPct / 100) * svgH,
            val: pt.value,
            label: pt.label,
            isPartial: pt.isPartial,
            collectionsVal: pt.collections ?? 0,
          }
        })
      : []

  const salesSpline = buildMonotoneSplinePath(
    salesLineCoords.map((c) => ({ x: c.svgX, y: c.svgY })),
    svgH,
  )

  const collectionsLineCoords =
    showCollections && series.points.length > 0 && axisMax > 0
      ? series.points.map((pt, idx) => {
          const x = ((idx + 0.5) / series.points.length) * 100
          const val = pt.collections ?? 0
          const yPct = 100 - Math.min(100, Math.max(0, (val / axisMax) * 100))
          return {
            x,
            y: yPct,
            svgX: (x / 100) * svgW,
            svgY: (yPct / 100) * svgH,
            val,
            label: pt.label,
          }
        })
      : []

  const collectionsSpline = buildMonotoneSplinePath(
    collectionsLineCoords.map((c) => ({ x: c.svgX, y: c.svgY })),
    svgH,
  )

  const toolbarControls = (
    <div className="flex flex-wrap items-center gap-1.5">
      <div
        role="group"
        aria-label="Chart type"
        className="flex items-center gap-0.5 rounded-md border border-border bg-muted/60 p-0.5 text-[11px]"
      >
        <button
          type="button"
          aria-pressed={chartType === 'bar'}
          onClick={() => setChartType('bar')}
          className={cn(
            'inline-flex items-center gap-1 rounded px-2 py-0.5 font-medium transition-colors cursor-pointer',
            chartType === 'bar'
              ? 'bg-card text-foreground shadow-xs'
              : 'text-muted-foreground hover:text-foreground',
          )}
        >
          <BarChart3 className="size-3" aria-hidden="true" />
          Bar
        </button>
        <button
          type="button"
          aria-pressed={chartType === 'line'}
          onClick={() => setChartType('line')}
          className={cn(
            'inline-flex items-center gap-1 rounded px-2 py-0.5 font-medium transition-colors cursor-pointer',
            chartType === 'line'
              ? 'bg-card text-foreground shadow-xs'
              : 'text-muted-foreground hover:text-foreground',
          )}
        >
          <TrendingUp className="size-3" aria-hidden="true" />
          Line
        </button>
      </div>

      <button
        type="button"
        role="switch"
        aria-checked={showCollections}
        onClick={() => setShowCollections((prev) => !prev)}
        className={cn(
          'inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap',
          showCollections
            ? 'border-emerald-600/50 bg-emerald-500/12 text-emerald-700 dark:border-emerald-400/50 dark:text-emerald-300'
            : 'border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground',
        )}
      >
        <span
          aria-hidden="true"
          className={cn(
            'flex size-3 items-center justify-center rounded-full border transition-colors',
            showCollections
              ? 'border-emerald-600 bg-emerald-600 text-white dark:border-emerald-400 dark:bg-emerald-500'
              : 'border-muted-foreground/40 bg-transparent',
          )}
        >
          {showCollections && <Check className="size-2 stroke-[3]" />}
        </span>
        Collections
      </button>

      <SearchableScopeCombobox
        activeSelection={activeSelection}
        executives={executives}
        partners={partners}
        territories={territories}
        onSelect={onSelectEntity}
      />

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
                'shrink-0 rounded px-2 py-0.5 text-[11px] font-medium transition-colors cursor-pointer',
                isActive ? 'bg-[#1E3A8A] text-white shadow-xs dark:bg-blue-600' : 'text-foreground/80 hover:bg-card',
              )}
            >
              {tab.value === 'custom' ? 'Custom' : tab.value.toUpperCase()}
            </button>
          )
        })}
      </div>
    </div>
  )

  const chartBody = (
      <div className={cn('flex flex-col', embedded ? 'gap-2.5 h-full min-h-0' : 'gap-4')}>
        {embedded && (
          <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
            {toolbarControls}
          </div>
        )}
        {/* Same-day MTD vs Previous Month Same-Day Summary + Persistent Scope Indicator Pill */}
        {comp && (
          <div className={cn('flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-muted/40 px-3 text-[11px]', embedded ? 'py-1.5 shrink-0' : 'py-2.5 text-xs gap-3')}>
            <div className="flex flex-wrap items-center gap-3">
              {activeSelection === null ? (
                <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-border bg-card px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                  <Building2 className="size-3 shrink-0 text-primary" aria-hidden="true" />
                  <span>
                    Scope: <strong className="text-foreground">Madrosc Pharma (Overall Company)</strong>
                  </span>
                </span>
              ) : (
                <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-blue-600/12 px-2.5 py-0.5 text-[11px] font-semibold text-blue-700 ring-1 ring-blue-600/25 dark:bg-blue-500/20 dark:text-blue-300 dark:ring-blue-400/30">
                  <span>
                    Filtered by {SELECTION_TYPE_LABEL[activeSelection.type]}: {activeSelection.name}
                  </span>
                  <button
                    type="button"
                    onClick={() => onSelectEntity(null)}
                    className="ml-1 inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.2 text-[10px] font-semibold text-blue-800 hover:bg-blue-600/15 dark:text-blue-200 dark:hover:bg-blue-400/20 cursor-pointer"
                  >
                    <X className="size-2.5" aria-hidden="true" />
                    Reset to Company
                  </button>
                </span>
              )}

              <div className="flex flex-wrap items-center gap-2">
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
            </div>

            <div className="flex flex-wrap items-center gap-2">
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

              {canInspectRecord && (
                <button
                  type="button"
                  onClick={onViewFullRecord}
                  className="inline-flex items-center gap-1 rounded-md bg-primary px-2.5 py-1 text-[11px] font-semibold text-primary-foreground shadow-xs hover:bg-primary/90 cursor-pointer"
                >
                  View Full Record
                  <ArrowRight className="size-3" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        )}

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
              <span
                aria-hidden="true"
                className={cn(
                  chartType === 'line'
                    ? 'inline-block h-0.5 w-4 rounded-full bg-primary'
                    : 'size-2.5 rounded-sm bg-gradient-to-t from-primary/65 to-primary',
                )}
              />
              {activeSelection ? `${activeSelection.name} sales` : 'Billed sales'}
            </li>
            {hasPartial && chartType === 'bar' && (
              <li className="flex items-center gap-1.5">
                <span aria-hidden="true" className="size-2.5 rounded-sm border border-primary/40 bg-gradient-to-t from-chart-2/60 to-chart-2" />
                Current MTD (partial)
              </li>
            )}
            {showCollections && (
              <li className="flex items-center gap-1.5 font-medium text-emerald-700 dark:text-emerald-300">
                <span aria-hidden="true" className="inline-block h-0.5 w-4 rounded-full bg-emerald-600 dark:bg-emerald-400" />
                Collections ({formatLakh(collectionsTotal)})
              </li>
            )}
            {showTargetLine && series.monthlyTarget && (
              <li className="flex items-center gap-1.5 font-medium text-slate-600 dark:text-slate-300">
                <span aria-hidden="true" className="w-3.5 border-t-2 border-dashed border-slate-500 dark:border-slate-400" />
                Target ({formatLakh(series.monthlyTarget)})
              </li>
            )}
          </ul>
        </div>

        <figure id="sales-trend-chart" role="tabpanel" className={cn('flex flex-col', embedded && 'flex-1 min-h-0 justify-end')}>
          <figcaption className="sr-only">
            {`${series.subtitle}. ${series.points.map((p) => `${p.label}: ${formatLakh(p.value)}`).join(', ')}.`}
          </figcaption>
          <div aria-hidden="true" className="flex gap-2">
            <div className={cn('flex w-10 shrink-0 flex-col justify-between text-right text-[10px] text-muted-foreground tabular-nums', embedded ? 'h-48' : 'h-56 md:h-64')}>
              {gridValues.map((value, idx) => (
                <span key={`${idx}-${value}`} className="-translate-y-1/2 leading-none first:translate-y-0 last:-translate-y-full">
                  {formatLakhAxis(value)}
                </span>
              ))}
            </div>
            <div className={cn('relative flex-1', embedded ? 'h-48' : 'h-56 md:h-64')}>
              <div className="absolute inset-0 flex flex-col justify-between">
                {gridValues.map((value, idx) => (
                  <div key={`${idx}-${value}`} className="border-t border-dashed border-border first:border-solid last:border-solid" />
                ))}
              </div>

              {targetBottomPct !== null && series.monthlyTarget && (
                <div
                  className="pointer-events-none absolute inset-x-0 z-10 border-t-2 border-dashed border-slate-500/75 dark:border-slate-400/70"
                  style={{ bottom: `${targetBottomPct}%` }}
                >
                  <span
                    className={cn(
                      'absolute left-1.5 rounded bg-card/95 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700 shadow-xs ring-1 ring-border dark:text-slate-200 tabular-nums',
                      targetBottomPct > 86 ? 'top-1' : '-translate-y-full -mt-0.5',
                    )}
                  >
                    Target {formatLakh(series.monthlyTarget)}
                  </span>
                </div>
              )}

              {chartType === 'bar' ? (
                <div className="relative z-20 flex h-full items-end justify-around gap-1 px-1">
                  {series.points.map((point) => {
                    const collectionsVal = point.collections ?? 0
                    const tooltipParts = [
                      `${point.label} Sales: ${formatLakh(point.value)}${point.isPartial ? ' (partial MTD)' : ''}`,
                      ...(showCollections ? [`Collections: ${formatLakh(collectionsVal)}`] : []),
                      ...(showTargetLine && series.monthlyTarget ? [`Target: ${formatLakh(series.monthlyTarget)}`] : []),
                      ...(canInspectRecord ? ['Click to view full record'] : []),
                    ]

                    return (
                      <div key={point.label} className="flex h-full w-full max-w-14 items-end justify-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            if (canInspectRecord) onViewFullRecord()
                          }}
                          title={tooltipParts.join(' · ')}
                          className={cn(
                            'w-full rounded-t-md transition-[height,filter] duration-500 hover:brightness-110',
                            canInspectRecord ? 'cursor-pointer' : 'cursor-default',
                            point.isPartial
                              ? 'border border-primary/40 bg-gradient-to-t from-chart-2/55 to-chart-2'
                              : 'bg-gradient-to-t from-primary/65 via-primary/90 to-primary',
                          )}
                          style={{
                            height: `${axisMax > 0 ? Math.max(point.value > 0 ? 3 : 0, (point.value / axisMax) * 100) : 0}%`,
                          }}
                        />
                      </div>
                    )
                  })}
                </div>
              ) : (
                <div className="relative z-20 h-full px-1">
                  <svg
                    viewBox={`0 0 ${svgW} ${svgH}`}
                    preserveAspectRatio="none"
                    className="size-full overflow-visible"
                  >
                    <defs>
                      <linearGradient id="sales-trend-area-grad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="var(--primary)" stopOpacity="0.26" />
                        <stop offset="100%" stopColor="var(--primary)" stopOpacity="0.02" />
                      </linearGradient>
                    </defs>
                    {salesSpline.areaPath && (
                      <path d={salesSpline.areaPath} fill="url(#sales-trend-area-grad)" />
                    )}
                    {salesSpline.linePath && (
                      <path
                        d={salesSpline.linePath}
                        fill="none"
                        stroke="var(--primary)"
                        strokeWidth="2.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        vectorEffect="non-scaling-stroke"
                      />
                    )}
                  </svg>
                  {salesLineCoords.map((pt) => {
                    const tooltipParts = [
                      `${pt.label} Sales: ${formatLakh(pt.val)}${pt.isPartial ? ' (partial MTD)' : ''}`,
                      ...(showCollections ? [`Collections: ${formatLakh(pt.collectionsVal)}`] : []),
                      ...(showTargetLine && series.monthlyTarget ? [`Target: ${formatLakh(series.monthlyTarget)}`] : []),
                      ...(canInspectRecord ? ['Click to view full record'] : []),
                    ]
                    return (
                      <button
                        key={pt.label}
                        type="button"
                        onClick={() => {
                          if (canInspectRecord) onViewFullRecord()
                        }}
                        title={tooltipParts.join(' · ')}
                        className={cn(
                          'absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-card shadow-xs transition-transform hover:scale-125',
                          canInspectRecord ? 'cursor-pointer' : 'cursor-default',
                          pt.isPartial ? 'bg-primary ring-2 ring-primary/25' : 'bg-primary',
                        )}
                        style={{
                          left: `${pt.x}%`,
                          top: `${pt.y}%`,
                        }}
                      />
                    )
                  })}
                </div>
              )}

              {showCollections && collectionsLineCoords.length > 0 && (
                <div className="pointer-events-none absolute inset-0 z-30 px-1">
                  <svg
                    viewBox={`0 0 ${svgW} ${svgH}`}
                    preserveAspectRatio="none"
                    className="size-full overflow-visible"
                  >
                    {collectionsSpline.linePath && (
                      <path
                        d={collectionsSpline.linePath}
                        fill="none"
                        stroke="#059669"
                        strokeWidth="2.25"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        vectorEffect="non-scaling-stroke"
                      />
                    )}
                  </svg>
                  {collectionsLineCoords.map((pt) => (
                    <div
                      key={`col-${pt.label}`}
                      title={`${pt.label} Collections: ${formatLakh(pt.val)}`}
                      className="pointer-events-auto absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-card bg-emerald-600 shadow-xs transition-transform hover:scale-125 dark:bg-emerald-400"
                      style={{
                        left: `${pt.x}%`,
                        top: `${pt.y}%`,
                      }}
                    />
                  ))}
                </div>
              )}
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

        {(series.footnote || series.partialNote) && !embedded && (
          <div className="flex flex-col justify-between gap-1 text-xs text-muted-foreground sm:flex-row">
            <span>
              {series.footnote}
              {showCollections ? ` · Collections in window: ${formatLakh(collectionsTotal)}` : ''}
            </span>
            <span>{series.partialNote}</span>
          </div>
        )}
      </div>
  )

  if (embedded) return chartBody

  return (
    <Panel
      id="sales-trend"
      title="Sales Trend"
      subtitle={series.subtitle}
      headerClassName="rounded-t-lg border-b border-blue-200 bg-blue-50/85 pb-3.5 dark:border-blue-800/45 dark:bg-blue-950/35"
      action={toolbarControls}
    >
      {chartBody}
    </Panel>
  )
}

type ScopeTab = 'clients' | 'executives' | 'territories' | 'all'

type VirtualScopeRow =
  | { kind: 'header'; key: string; label: string; height: number }
  | { kind: 'exec'; key: string; exec: ExecutivePerformance; id: string; height: number }
  | { kind: 'partner'; key: string; partner: FranchisePartner; height: number }
  | { kind: 'territory'; key: string; territory: TerritoryPerformance; height: number }

const LIST_VIEWPORT_HEIGHT = 260
const HEADER_ROW_HEIGHT = 26
const ITEM_ROW_HEIGHT = 36
const OVERSCAN_COUNT = 6

function SearchableScopeCombobox({
  activeSelection,
  executives,
  partners,
  territories,
  onSelect,
}: {
  activeSelection: DashboardSelection | null
  executives: ExecutivePerformance[]
  partners: FranchisePartner[]
  territories: TerritoryPerformance[]
  onSelect: (selection: DashboardSelection | null) => void
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [activeTab, setActiveTab] = useState<ScopeTab>('clients')
  const [scrollTop, setScrollTop] = useState(0)
  const containerRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const timer = window.setTimeout(() => inputRef.current?.focus(), 10)
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false)
      }
    }
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', handleClickOutside)
    document.addEventListener('keydown', handleKey)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('mousedown', handleClickOutside)
      document.removeEventListener('keydown', handleKey)
    }
  }, [open])

  const q = query.trim().toLowerCase()

  const sortedPartners = useMemo(
    () =>
      partners
        .slice()
        .sort((a, b) => b.billedThisMonth - a.billedThisMonth || b.avg6MoSales - a.avg6MoSales),
    [partners],
  )

  const sortedTerritories = useMemo(
    () => territories.slice().sort((a, b) => b.billed - a.billed),
    [territories],
  )

  const filteredExecs = useMemo(
    () =>
      executives.filter(
        (e) =>
          !q ||
          e.owner.toLowerCase().includes(q) ||
          e.role.toLowerCase().includes(q),
      ),
    [executives, q],
  )

  const filteredPartners = useMemo(
    () =>
      sortedPartners.filter(
        (p) =>
          !q ||
          p.name.toLowerCase().includes(q) ||
          p.territory.toLowerCase().includes(q) ||
          (p.owner || '').toLowerCase().includes(q),
      ),
    [sortedPartners, q],
  )

  const filteredTerritories = useMemo(
    () => sortedTerritories.filter((t) => !q || t.state.toLowerCase().includes(q)),
    [sortedTerritories, q],
  )

  const totalAllCount =
    filteredPartners.length + filteredExecs.length + filteredTerritories.length

  const virtualRows = useMemo<VirtualScopeRow[]>(() => {
    const rows: VirtualScopeRow[] = []

    if (activeTab === 'clients' || activeTab === 'all') {
      if (activeTab === 'all' && filteredPartners.length > 0) {
        rows.push({
          kind: 'header',
          key: 'hdr-clients',
          label: `Clients (${filteredPartners.length})`,
          height: HEADER_ROW_HEIGHT,
        })
      }
      for (const partner of filteredPartners) {
        rows.push({
          kind: 'partner',
          key: `partner-${partner.id}`,
          partner,
          height: ITEM_ROW_HEIGHT,
        })
      }
    }

    if (activeTab === 'executives' || activeTab === 'all') {
      if (activeTab === 'all' && filteredExecs.length > 0) {
        rows.push({
          kind: 'header',
          key: 'hdr-execs',
          label: `Executives (${filteredExecs.length})`,
          height: HEADER_ROW_HEIGHT,
        })
      }
      for (const exec of filteredExecs) {
        const id = exec.isUnassigned ? 'unassigned' : exec.owner
        rows.push({
          kind: 'exec',
          key: `exec-${id}`,
          exec,
          id,
          height: ITEM_ROW_HEIGHT,
        })
      }
    }

    if (activeTab === 'territories' || activeTab === 'all') {
      if (activeTab === 'all' && filteredTerritories.length > 0) {
        rows.push({
          kind: 'header',
          key: 'hdr-territories',
          label: `Territories (${filteredTerritories.length})`,
          height: HEADER_ROW_HEIGHT,
        })
      }
      for (const territory of filteredTerritories) {
        rows.push({
          kind: 'territory',
          key: `terr-${territory.state}`,
          territory,
          height: ITEM_ROW_HEIGHT,
        })
      }
    }

    return rows
  }, [activeTab, filteredPartners, filteredExecs, filteredTerritories])

  // Reset scroll offset when tab, query, or open state changes
  useEffect(() => {
    setScrollTop(0)
    if (listRef.current) {
      listRef.current.scrollTop = 0
    }
  }, [activeTab, q, open])

  const { offsets, totalHeight, visibleStart, visibleEnd } = useMemo(() => {
    const offs = new Array<number>(virtualRows.length + 1)
    offs[0] = 0
    for (let i = 0; i < virtualRows.length; i++) {
      offs[i + 1] = offs[i] + virtualRows[i].height
    }
    const tot = offs[virtualRows.length]

    let start = 0
    while (start < virtualRows.length && offs[start + 1] <= scrollTop) {
      start++
    }
    let end = start
    const maxBottom = scrollTop + LIST_VIEWPORT_HEIGHT
    while (end < virtualRows.length && offs[end] < maxBottom) {
      end++
    }

    return {
      offsets: offs,
      totalHeight: tot,
      visibleStart: Math.max(0, start - OVERSCAN_COUNT),
      visibleEnd: Math.min(virtualRows.length, end + OVERSCAN_COUNT),
    }
  }, [virtualRows, scrollTop])

  const triggerLabel = activeSelection
    ? `${SELECTION_TYPE_LABEL[activeSelection.type]}: ${activeSelection.name}`
    : 'Madrosc Pharma (Overall Company)'

  const pick = (sel: DashboardSelection | null) => {
    onSelect(sel)
    setOpen(false)
    setQuery('')
  }

  const tabs: { key: ScopeTab; label: string; count: number }[] = [
    { key: 'clients', label: 'Clients', count: filteredPartners.length },
    { key: 'executives', label: 'Executives', count: filteredExecs.length },
    { key: 'territories', label: 'Territories', count: filteredTerritories.length },
    { key: 'all', label: 'All', count: totalAllCount },
  ]

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className={cn(
          'inline-flex h-8 min-w-[260px] max-w-full sm:max-w-[320px] items-center justify-between gap-2 rounded-md border px-2.5 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer',
          activeSelection
            ? 'border-blue-600/50 bg-blue-50/70 text-blue-800 dark:border-blue-400/50 dark:bg-blue-950/40 dark:text-blue-200'
            : 'border-border bg-card text-foreground hover:bg-muted/50',
        )}
      >
        <span className="inline-flex min-w-0 items-center gap-1.5 truncate">
          <Building2 className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
          <span className="truncate">{triggerLabel}</span>
        </span>
        <ChevronDown className={cn('size-3.5 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')} aria-hidden="true" />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label="Filter Sales Trend by Company, Executive, Partner, or Territory"
          className="absolute right-0 z-50 mt-1.5 w-[360px] sm:w-[400px] max-w-[92vw] overflow-hidden rounded-lg border border-border bg-popover text-popover-foreground shadow-xl"
        >
          {/* Pinned Top Reset Option */}
          <div className="border-b border-border bg-muted/30 p-1.5">
            <button
              type="button"
              onClick={() => pick(null)}
              className={cn(
                'flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs transition-colors cursor-pointer',
                activeSelection === null
                  ? 'bg-primary/12 font-semibold text-primary'
                  : 'text-foreground hover:bg-muted',
              )}
            >
              <span className="inline-flex min-w-0 items-center gap-2 truncate">
                <Building2 className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                <span className="truncate">Madrosc Pharma (Overall Company)</span>
              </span>
              {activeSelection === null && <Check className="size-3.5 shrink-0 text-primary" />}
            </button>
          </div>

          {/* Search Input */}
          <div className="flex items-center gap-2 border-b border-border px-3 py-2">
            <Search className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search partner, executive, or state..."
              className="w-full bg-transparent text-xs text-foreground placeholder:text-muted-foreground focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="text-muted-foreground hover:text-foreground cursor-pointer"
                aria-label="Clear search"
              >
                <X className="size-3.5" />
              </button>
            )}
          </div>

          {/* Segmented Tabs with Live Counts */}
          <div
            role="tablist"
            aria-label="Filter scope category"
            className="grid grid-cols-4 gap-1 border-b border-border bg-muted/35 p-1.5"
          >
            {tabs.map((tab) => {
              const isTabActive = activeTab === tab.key
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={isTabActive}
                  onClick={() => setActiveTab(tab.key)}
                  className={cn(
                    'inline-flex items-center justify-center gap-1 rounded-md px-1.5 py-1 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap',
                    isTabActive
                      ? 'bg-card text-foreground shadow-xs ring-1 ring-border/70 font-semibold'
                      : 'text-muted-foreground hover:text-foreground hover:bg-muted/60',
                  )}
                >
                  <span>{tab.label}</span>
                  <span
                    className={cn(
                      'rounded px-1 py-0.2 text-[10px] font-semibold tabular-nums',
                      isTabActive
                        ? 'bg-primary/12 text-primary'
                        : 'bg-muted text-muted-foreground',
                    )}
                  >
                    {tab.count}
                  </span>
                </button>
              )
            })}
          </div>

          {/* Virtualized / Windowed Scrollable List Body */}
          <div
            ref={listRef}
            onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
            className="max-h-[260px] overflow-y-auto p-1.5 custom-scrollbar"
          >
            {virtualRows.length === 0 ? (
              <p className="px-3 py-6 text-center text-xs text-muted-foreground">
                No {activeTab === 'all' ? 'clients, executives, or territories' : activeTab} match &ldquo;{query}&rdquo;.
              </p>
            ) : (
              <div style={{ height: totalHeight, position: 'relative' }}>
                <div style={{ transform: `translateY(${offsets[visibleStart]}px)` }}>
                  {virtualRows.slice(visibleStart, visibleEnd).map((row) => {
                    if (row.kind === 'header') {
                      return (
                        <div
                          key={row.key}
                          style={{ height: row.height }}
                          className="flex items-center px-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground"
                        >
                          {row.label}
                        </div>
                      )
                    }

                    if (row.kind === 'partner') {
                      const partner = row.partner
                      const isSelected =
                        activeSelection?.type === 'partner' && activeSelection.id === partner.id
                      return (
                        <button
                          key={row.key}
                          type="button"
                          style={{ height: row.height }}
                          onClick={() => pick({ type: 'partner', id: partner.id, name: partner.name })}
                          className={cn(
                            'flex w-full items-center justify-between gap-2 rounded-md px-2.5 text-left text-xs transition-colors cursor-pointer',
                            isSelected
                              ? 'bg-primary/10 font-semibold text-primary'
                              : 'text-foreground hover:bg-muted',
                          )}
                        >
                          <span className="inline-flex min-w-0 items-center gap-2 truncate">
                            <Users className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                            <span className="truncate">{partner.name}</span>
                          </span>
                          <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground max-w-[120px] truncate">
                            {partner.territory}
                            {partner.owner ? ` · ${partner.owner}` : ''}
                          </span>
                        </button>
                      )
                    }

                    if (row.kind === 'exec') {
                      const exec = row.exec
                      const isSelected =
                        activeSelection?.type === 'executive' && activeSelection.id === row.id
                      return (
                        <button
                          key={row.key}
                          type="button"
                          style={{ height: row.height }}
                          onClick={() => pick({ type: 'executive', id: row.id, name: exec.owner })}
                          className={cn(
                            'flex w-full items-center justify-between gap-2 rounded-md px-2.5 text-left text-xs transition-colors cursor-pointer',
                            isSelected
                              ? 'bg-primary/10 font-semibold text-primary'
                              : 'text-foreground hover:bg-muted',
                          )}
                        >
                          <span className="inline-flex min-w-0 items-center gap-2 truncate">
                            <UserCheck className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                            <span className="truncate">{exec.owner}</span>
                          </span>
                          <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold text-foreground tabular-nums">
                            {formatLakh(exec.billedMtd)} MTD
                          </span>
                        </button>
                      )
                    }

                    const terr = row.territory
                    const isSelected =
                      activeSelection?.type === 'territory' && activeSelection.id === terr.state
                    return (
                      <button
                        key={row.key}
                        type="button"
                        style={{ height: row.height }}
                        onClick={() => pick({ type: 'territory', id: terr.state, name: terr.state })}
                        className={cn(
                          'flex w-full items-center justify-between gap-2 rounded-md px-2.5 text-left text-xs transition-colors cursor-pointer',
                          isSelected
                            ? 'bg-primary/10 font-semibold text-primary'
                            : 'text-foreground hover:bg-muted',
                        )}
                      >
                        <span className="inline-flex min-w-0 items-center gap-2 truncate">
                          <MapPin className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                          <span className="truncate">{terr.state}</span>
                        </span>
                        <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold text-foreground tabular-nums">
                          {formatLakh(terr.billed)}
                        </span>
                      </button>
                    )
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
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
