import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  LabelList,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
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
import { formatDisplayDate, formatLakh, formatLakhAxis } from './format'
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
  { value: '7d', label: '7D' },
  { value: '1m', label: '1M' },
  { value: '3m', label: '3M' },
  { value: '6m', label: '6M' },
  { value: '1y', label: '1Y' },
  { value: 'custom', label: 'Custom' },
]

const SELECTION_TYPE_LABEL: Record<DashboardSelection['type'], string> = {
  executive: 'Executive',
  partner: 'Partner',
  territory: 'Territory',
}

interface SalesTrendCardProps {
  range: TrendRange
  series: SalesTrendSeries
  eomRunRate?: number
  customStartDate?: string
  customEndDate?: string
  activeSelection: DashboardSelection | null
  executives: ExecutivePerformance[]
  partners: FranchisePartner[]
  territories: TerritoryPerformance[]
  embedded?: boolean
  onSelectEntity: (selection: DashboardSelection | null) => void
  onViewFullRecord: () => void
  onInspectBucket?: (bucketLabel: string) => void
  onCustomDateChange?: (start: string, end: string) => void
  onRangeChange: (range: TrendRange) => void
}

interface ChartDatum {
  label: string
  value: number
  forecastExtra: number
  forecastTotal: number
  collections: number
  rollingAvg: number | null
  isPartial: boolean
}

function CustomTooltip({
  active,
  payload,
  showCollections,
  showRollingAvg,
  monthlyTarget,
}: {
  active?: boolean
  payload?: Array<{ payload: ChartDatum }>
  showCollections: boolean
  showRollingAvg: boolean
  monthlyTarget?: number
}) {
  if (!active || !payload || payload.length === 0) return null
  const d = payload[0].payload
  const varPct =
    monthlyTarget && monthlyTarget > 0
      ? Math.round(((d.value - monthlyTarget) / monthlyTarget) * 100)
      : null

  return (
    <div className="min-w-[180px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white/98 dark:bg-slate-900/98 p-2.5 text-[11px] shadow-lg backdrop-blur-xs">
      <div className="mb-1.5 flex items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-1">
        <span className="font-bold text-slate-900 dark:text-white">{d.label}</span>
        {d.isPartial && (
          <span className="rounded bg-blue-50 dark:bg-blue-950/60 px-1.5 py-0.5 text-[9.5px] font-semibold text-[#1E3A8A] dark:text-blue-300">
            MTD Partial
          </span>
        )}
      </div>
      <div className="space-y-1 tabular-nums">
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
            <span className="size-2 rounded-xs bg-[#1E3A8A] dark:bg-blue-500" />
            Billed
          </span>
          <strong className="text-slate-900 dark:text-white">{formatLakh(d.value)}</strong>
        </div>
        {d.isPartial && d.forecastExtra > 0 && (
          <div className="flex items-center justify-between gap-4">
            <span className="inline-flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
              <span className="size-2 rounded-xs border border-dashed border-[#1E3A8A] bg-blue-100 dark:bg-blue-900/40" />
              EOM Forecast
            </span>
            <span className="font-semibold text-[#1E3A8A] dark:text-blue-300">{formatLakh(d.forecastTotal)}</span>
          </div>
        )}
        {showCollections && (
          <div className="flex items-center justify-between gap-4">
            <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
              <span className="h-0.5 w-2.5 rounded-full bg-emerald-600" />
              Collected
            </span>
            <strong className="text-emerald-700 dark:text-emerald-400">{formatLakh(d.collections)}</strong>
          </div>
        )}
        {showRollingAvg && d.rollingAvg !== null && (
          <div className="flex items-center justify-between gap-4">
            <span className="inline-flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
              <span className="h-0.5 w-2.5 border-t border-dashed border-amber-500" />
              3M Avg
            </span>
            <span className="font-medium text-amber-700 dark:text-amber-300">{formatLakh(d.rollingAvg)}</span>
          </div>
        )}
        {monthlyTarget && monthlyTarget > 0 && (
          <div className="mt-1 flex items-center justify-between gap-4 border-t border-slate-100 dark:border-slate-800 pt-1">
            <span className="text-slate-500 dark:text-slate-400">vs Target ({formatLakh(monthlyTarget)})</span>
            <span className={cn('font-semibold', varPct !== null && varPct >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400')}>
              {varPct !== null ? `${varPct >= 0 ? '+' : ''}${varPct}%` : '—'}
            </span>
          </div>
        )}
      </div>
      <p className="mt-1.5 text-[9.5px] text-slate-400 dark:text-slate-500">Click bar to drill into details</p>
    </div>
  )
}

export function SalesTrendCard({
  range,
  series,
  eomRunRate,
  customStartDate,
  customEndDate,
  activeSelection,
  executives,
  partners,
  territories,
  embedded = false,
  onSelectEntity,
  onViewFullRecord,
  onInspectBucket,
  onCustomDateChange,
  onRangeChange,
}: SalesTrendCardProps) {
  const [chartType, setChartType] = useState<'bar' | 'line'>('bar')
  const [showCollections, setShowCollections] = useState(false)
  const [showRollingAvg, setShowRollingAvg] = useState(false)
  const [trimLeadingZeros, setTrimLeadingZeros] = useState(true)

  const showTargetLine = Boolean(series.isMonthly && series.monthlyTarget && series.monthlyTarget > 0)
  const collectionsTotal = series.points.reduce((sum, p) => sum + (p.collections ?? 0), 0)
  const comp = series.mtdComparison

  const leadingZeroCount = useMemo(() => {
    if (!series.isMonthly || series.points.length <= 4) return 0
    let count = 0
    for (const p of series.points) {
      if (p.value <= 0 && (p.collections ?? 0) <= 0 && !p.isPartial) count += 1
      else break
    }
    return count < series.points.length - 3 ? count : 0
  }, [series.points, series.isMonthly])

  const chartData = useMemo<ChartDatum[]>(() => {
    const basePoints =
      trimLeadingZeros && leadingZeroCount > 0
        ? series.points.slice(leadingZeroCount)
        : series.points

    return basePoints.map((pt, idx) => {
      const windowStart = Math.max(0, idx - 2)
      const slice = basePoints.slice(windowStart, idx + 1)
      const avg = slice.length > 0 ? Math.round(slice.reduce((s, p) => s + p.value, 0) / slice.length) : null
      const forecastTotal =
        pt.isPartial && series.isMonthly && eomRunRate && eomRunRate > pt.value && !activeSelection
          ? eomRunRate
          : pt.value
      const forecastExtra = Math.max(0, forecastTotal - pt.value)

      return {
        label: pt.label,
        value: Math.round(pt.value),
        forecastExtra: Math.round(forecastExtra),
        forecastTotal: Math.round(forecastTotal),
        collections: Math.round(pt.collections ?? 0),
        rollingAvg: avg,
        isPartial: Boolean(pt.isPartial),
      }
    })
  }, [series.points, trimLeadingZeros, leadingZeroCount, series.isMonthly, eomRunRate, activeSelection])

  const canInspectRecord =
    activeSelection !== null && (activeSelection.type === 'executive' || activeSelection.type === 'partner')

  const handleBarSelect = (datum?: ChartDatum) => {
    if (!datum) return
    if (canInspectRecord) {
      onViewFullRecord()
    } else if (onInspectBucket) {
      onInspectBucket(datum.label)
    }
  }

  const toolbarControls = (
    <div className="flex flex-wrap items-center gap-1.5">
      <div
        role="group"
        aria-label="Chart type"
        className="flex items-center gap-0.5 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-0.5 text-[11px]"
      >
        <button
          type="button"
          aria-pressed={chartType === 'bar'}
          onClick={() => setChartType('bar')}
          className={cn(
            'inline-flex items-center gap-1 rounded px-2 py-0.5 font-medium transition-colors cursor-pointer',
            chartType === 'bar'
              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
              : 'text-slate-500 hover:text-slate-800 dark:text-slate-400',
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
              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
              : 'text-slate-500 hover:text-slate-800 dark:text-slate-400',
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
          'inline-flex h-7 items-center gap-1.5 rounded-md border px-2 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap',
          showCollections
            ? 'border-emerald-500/50 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
            : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50',
        )}
      >
        <span className={cn('size-2 rounded-full', showCollections ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-600')} />
        Collections
      </button>

      <button
        type="button"
        role="switch"
        aria-checked={showRollingAvg}
        onClick={() => setShowRollingAvg((prev) => !prev)}
        className={cn(
          'inline-flex h-7 items-center gap-1.5 rounded-md border px-2 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap',
          showRollingAvg
            ? 'border-amber-400 bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
            : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50',
        )}
      >
        3M Avg
      </button>

      {leadingZeroCount > 0 && (
        <button
          type="button"
          onClick={() => setTrimLeadingZeros((v) => !v)}
          className="inline-flex h-7 items-center rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 text-[10.5px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
          title="Hide or show empty months before your first recorded invoice"
        >
          {trimLeadingZeros ? `Full ${series.points.length}M` : 'Trim empty'}
        </button>
      )}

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
        className="flex max-w-full gap-0.5 overflow-x-auto rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-0.5"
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
                'shrink-0 rounded px-2 py-0.5 text-[11px] font-semibold transition-colors cursor-pointer',
                isActive ? 'bg-[#0F1E3D] text-white dark:bg-blue-600' : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-700',
              )}
            >
              {tab.label}
            </button>
          )
        })}
      </div>
    </div>
  )

  const chartBody = (
    <div className={cn('isolate flex flex-col', embedded ? 'gap-2 h-full min-h-0' : 'gap-4')}>
      {embedded && (
        <div className="flex flex-wrap items-center justify-between gap-2 shrink-0">
          {toolbarControls}
        </div>
      )}

      {/* Compact Same-Day Pace Strip */}
      {comp && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200/80 dark:border-slate-800 bg-slate-50/75 dark:bg-slate-800/40 px-3 py-1.5 text-[11px] shrink-0">
          <div className="flex flex-wrap items-center gap-2.5 min-w-0">
            {activeSelection === null ? (
              <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap font-medium text-slate-600 dark:text-slate-300">
                <Building2 className="size-3 shrink-0 text-[#1E3A8A] dark:text-blue-400" aria-hidden="true" />
                <strong className="text-slate-900 dark:text-white">Overall Company</strong>
              </span>
            ) : (
              <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-blue-50 px-2 py-0.5 text-[10.5px] font-semibold text-[#1E3A8A] ring-1 ring-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:ring-blue-800/60">
                {SELECTION_TYPE_LABEL[activeSelection.type]}: {activeSelection.name}
                <button
                  type="button"
                  onClick={() => onSelectEntity(null)}
                  className="inline-flex items-center hover:text-rose-600 cursor-pointer"
                  aria-label="Reset scope to Overall Company"
                >
                  <X className="size-2.5" />
                </button>
              </span>
            )}
            <span className="text-slate-300 dark:text-slate-700">|</span>
            <span className="tabular-nums text-slate-600 dark:text-slate-300">
              {comp.currentLabel}: <strong className="text-slate-900 dark:text-white">{formatLakh(comp.currentValue)}</strong> vs. {comp.previousLabel}:{' '}
              <strong className="text-slate-900 dark:text-white">
                {comp.hasPreviousLedger ? formatLakh(comp.previousValue) : 'No prior ledger'}
              </strong>
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {comp.hasPreviousLedger && (
              <StatusPill tone={comp.deltaAmount >= 0 ? 'success' : 'warning'}>
                <span className="inline-flex items-center gap-1 tabular-nums text-[10.5px]">
                  {comp.deltaAmount >= 0 ? <TrendingUp className="size-3" /> : <TrendingDown className="size-3" />}
                  {comp.deltaAmount >= 0 ? '+' : '-'}
                  {formatLakh(Math.abs(comp.deltaAmount))}
                  {comp.deltaPct !== null ? ` (${comp.deltaPct >= 0 ? '+' : ''}${comp.deltaPct}%)` : ''}
                </span>
              </StatusPill>
            )}
            {canInspectRecord && (
              <button
                type="button"
                onClick={onViewFullRecord}
                className="inline-flex items-center gap-1 rounded-md bg-[#0F1E3D] px-2 py-0.5 text-[10.5px] font-semibold text-white hover:bg-[#1E3A8A] cursor-pointer"
              >
                Record <ArrowRight className="size-3" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Date Range + Legend */}
      <div className="flex flex-wrap items-center justify-between gap-2 shrink-0 text-[11px]">
        {range === 'custom' && onCustomDateChange ? (
          <div className="flex flex-wrap items-center gap-1.5 text-foreground">
            <input
              type="date"
              aria-label="Start date"
              value={customStartDate || series.startDate}
              onChange={(e) => onCustomDateChange(e.target.value, customEndDate || series.endDate)}
              className="h-7 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 text-[11px]"
            />
            <span className="text-slate-400">to</span>
            <input
              type="date"
              aria-label="End date"
              value={customEndDate || series.endDate}
              onChange={(e) => onCustomDateChange(customStartDate || series.startDate, e.target.value)}
              className="h-7 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 text-[11px]"
            />
          </div>
        ) : (
          <div className="flex items-center gap-1.5 text-slate-600 dark:text-slate-400">
            <DateChip isoDate={series.startDate} />
            <span>to</span>
            <DateChip isoDate={series.endDate} />
          </div>
        )}

        <ul className="flex flex-wrap items-center gap-3 text-[10.5px] text-slate-500 dark:text-slate-400" aria-label="Legend">
          <li className="flex items-center gap-1.5">
            <span className="size-2 rounded-xs bg-[#1E3A8A] dark:bg-blue-500" />
            {activeSelection ? `${activeSelection.name}` : 'Billed sales'}
          </li>
          {!activeSelection && chartData.some((d) => d.forecastExtra > 0) && chartType === 'bar' && (
            <li className="flex items-center gap-1.5">
              <span className="size-2 rounded-xs border border-dashed border-[#1E3A8A] bg-blue-100 dark:bg-blue-900/50" />
              EOM forecast
            </li>
          )}
          {showCollections && (
            <li className="flex items-center gap-1.5 font-medium text-emerald-700 dark:text-emerald-400">
              <span className="h-0.5 w-3 rounded-full bg-emerald-600" />
              Collected ({formatLakh(collectionsTotal)})
            </li>
          )}
          {showRollingAvg && (
            <li className="flex items-center gap-1.5 text-amber-700 dark:text-amber-400">
              <span className="w-3 border-t-2 border-dashed border-amber-500" />
              3M avg
            </li>
          )}
          {showTargetLine && series.monthlyTarget && (
            <li className="flex items-center gap-1.5 font-medium text-slate-600 dark:text-slate-300">
              <span className="w-3 border-t-2 border-dashed border-slate-500" />
              Target ({formatLakh(series.monthlyTarget)})
            </li>
          )}
        </ul>
      </div>

      {/* Recharts Isolated Container — ZERO z-index bleed over sticky header! */}
      <div
        id="sales-trend-chart"
        role="tabpanel"
        className={cn('relative w-full min-w-0 flex-1', embedded ? 'min-h-[255px]' : 'h-72 md:h-80')}
      >
        <ResponsiveContainer width="100%" height="100%">
          {chartType === 'bar' ? (
            <ComposedChart data={chartData} margin={{ top: 22, right: 12, left: -4, bottom: 2 }}>
              <defs>
                <linearGradient id="madroscBarSolid" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#1E3A8A" stopOpacity={0.95} />
                  <stop offset="100%" stopColor="#1E3A8A" stopOpacity={0.72} />
                </linearGradient>
                <linearGradient id="madroscBarPartial" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#3B82F6" stopOpacity={0.78} />
                  <stop offset="100%" stopColor="#60A5FA" stopOpacity={0.55} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 11, fill: '#64748B' }}
                axisLine={{ stroke: '#E2E8F0' }}
                tickLine={false}
              />
              <YAxis
                tickFormatter={formatLakhAxis}
                tick={{ fontSize: 10.5, fill: '#64748B' }}
                axisLine={false}
                tickLine={false}
                width={48}
              />
              <Tooltip
                cursor={{ fill: 'rgba(15, 30, 61, 0.04)' }}
                content={
                  <CustomTooltip
                    showCollections={showCollections}
                    showRollingAvg={showRollingAvg}
                    monthlyTarget={showTargetLine ? series.monthlyTarget : undefined}
                  />
                }
              />
              {showTargetLine && series.monthlyTarget && (
                <ReferenceLine
                  y={series.monthlyTarget}
                  stroke="#475569"
                  strokeDasharray="5 4"
                  strokeWidth={1.5}
                  label={{
                    value: `Target ${formatLakh(series.monthlyTarget)}`,
                    position: 'insideTopLeft',
                    fontSize: 10,
                    fontWeight: 600,
                    fill: '#475569',
                  }}
                />
              )}
              <Bar
                dataKey="value"
                stackId="sales"
                radius={[4, 4, 0, 0]}
                maxBarSize={46}
                isAnimationActive={false}
                className="cursor-pointer"
                onClick={(barData: unknown) => {
                  const rec = barData as { payload?: ChartDatum } | undefined
                  handleBarSelect(rec?.payload)
                }}
              >
                {chartData.map((entry) => (
                  <Cell
                    key={entry.label}
                    fill={entry.isPartial ? 'url(#madroscBarPartial)' : 'url(#madroscBarSolid)'}
                  />
                ))}
                <LabelList
                  dataKey="value"
                  position="top"
                  formatter={(v: unknown) => {
                    const num = Number(v) || 0
                    if (num <= 0 || chartData.length > 14) return ''
                    return formatLakhAxis(num)
                  }}
                  style={{ fontSize: 10, fontWeight: 600, fill: '#334155' }}
                />
              </Bar>
              <Bar
                dataKey="forecastExtra"
                stackId="sales"
                radius={[4, 4, 0, 0]}
                maxBarSize={46}
                fill="rgba(59, 130, 246, 0.16)"
                stroke="#3B82F6"
                strokeDasharray="3 3"
                strokeWidth={1}
                isAnimationActive={false}
              />
              {showCollections && (
                <Line
                  type="monotone"
                  dataKey="collections"
                  stroke="#059669"
                  strokeWidth={2.25}
                  dot={{ r: 3, fill: '#059669', strokeWidth: 0 }}
                  activeDot={{ r: 5 }}
                  isAnimationActive={false}
                />
              )}
              {showRollingAvg && (
                <Line
                  type="monotone"
                  dataKey="rollingAvg"
                  stroke="#D97706"
                  strokeWidth={1.75}
                  strokeDasharray="4 4"
                  dot={false}
                  isAnimationActive={false}
                />
              )}
            </ComposedChart>
          ) : (
            <ComposedChart data={chartData} margin={{ top: 20, right: 12, left: -4, bottom: 2 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 11, fill: '#64748B' }}
                axisLine={{ stroke: '#E2E8F0' }}
                tickLine={false}
              />
              <YAxis
                tickFormatter={formatLakhAxis}
                tick={{ fontSize: 10.5, fill: '#64748B' }}
                axisLine={false}
                tickLine={false}
                width={48}
              />
              <Tooltip
                content={
                  <CustomTooltip
                    showCollections={showCollections}
                    showRollingAvg={showRollingAvg}
                    monthlyTarget={showTargetLine ? series.monthlyTarget : undefined}
                  />
                }
              />
              {showTargetLine && series.monthlyTarget && (
                <ReferenceLine
                  y={series.monthlyTarget}
                  stroke="#475569"
                  strokeDasharray="5 4"
                  strokeWidth={1.5}
                />
              )}
              <Line
                type="monotone"
                dataKey="value"
                stroke="#1E3A8A"
                strokeWidth={2.5}
                dot={{ r: 3.5, fill: '#1E3A8A', stroke: '#FFFFFF', strokeWidth: 1.5 }}
                activeDot={{ r: 5.5 }}
                isAnimationActive={false}
              />
              {showCollections && (
                <Line
                  type="monotone"
                  dataKey="collections"
                  stroke="#059669"
                  strokeWidth={2.2}
                  dot={{ r: 3, fill: '#059669', strokeWidth: 0 }}
                  isAnimationActive={false}
                />
              )}
              {showRollingAvg && (
                <Line
                  type="monotone"
                  dataKey="rollingAvg"
                  stroke="#D97706"
                  strokeWidth={1.75}
                  strokeDasharray="4 4"
                  dot={false}
                  isAnimationActive={false}
                />
              )}
            </ComposedChart>
          )}
        </ResponsiveContainer>
      </div>
    </div>
  )

  if (embedded) return chartBody

  return (
    <Panel
      id="sales-trend"
      title="Sales Trend"
      subtitle={series.subtitle}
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
          String(e.owner ?? '').toLowerCase().includes(q) ||
          String(e.role ?? '').toLowerCase().includes(q),
      ),
    [executives, q],
  )

  const filteredPartners = useMemo(
    () =>
      sortedPartners.filter(
        (p) =>
          !q ||
          String(p.name ?? '').toLowerCase().includes(q) ||
          String(p.territory ?? '').toLowerCase().includes(q) ||
          String(p.owner ?? '').toLowerCase().includes(q),
      ),
    [sortedPartners, q],
  )

  const filteredTerritories = useMemo(
    () => sortedTerritories.filter((t) => !q || String(t.state ?? '').toLowerCase().includes(q)),
    [sortedTerritories, q],
  )

  const totalAllCount =
    filteredPartners.length + filteredExecs.length + filteredTerritories.length

  const virtualRows = useMemo<VirtualScopeRow[]>(() => {
    const rows: VirtualScopeRow[] = []

    if (activeTab === 'clients' || activeTab === 'all') {
      if (activeTab === 'all' && filteredPartners.length > 0) {
        rows.push({ kind: 'header', key: 'hdr-clients', label: `Clients (${filteredPartners.length})`, height: HEADER_ROW_HEIGHT })
      }
      for (const partner of filteredPartners) {
        rows.push({ kind: 'partner', key: `partner-${partner.id}`, partner, height: ITEM_ROW_HEIGHT })
      }
    }

    if (activeTab === 'executives' || activeTab === 'all') {
      if (activeTab === 'all' && filteredExecs.length > 0) {
        rows.push({ kind: 'header', key: 'hdr-execs', label: `Executives (${filteredExecs.length})`, height: HEADER_ROW_HEIGHT })
      }
      for (const exec of filteredExecs) {
        const id = exec.isUnassigned ? 'unassigned' : exec.owner
        rows.push({ kind: 'exec', key: `exec-${id}`, exec, id, height: ITEM_ROW_HEIGHT })
      }
    }

    if (activeTab === 'territories' || activeTab === 'all') {
      if (activeTab === 'all' && filteredTerritories.length > 0) {
        rows.push({ kind: 'header', key: 'hdr-territories', label: `Territories (${filteredTerritories.length})`, height: HEADER_ROW_HEIGHT })
      }
      for (const territory of filteredTerritories) {
        rows.push({ kind: 'territory', key: `terr-${territory.state}`, territory, height: ITEM_ROW_HEIGHT })
      }
    }

    return rows
  }, [activeTab, filteredPartners, filteredExecs, filteredTerritories])

  useEffect(() => {
    setScrollTop(0)
    if (listRef.current) listRef.current.scrollTop = 0
  }, [activeTab, q, open])

  const { offsets, totalHeight, visibleStart, visibleEnd } = useMemo(() => {
    const offs = new Array<number>(virtualRows.length + 1)
    offs[0] = 0
    for (let i = 0; i < virtualRows.length; i++) {
      offs[i + 1] = offs[i] + virtualRows[i].height
    }
    const tot = offs[virtualRows.length]

    let start = 0
    while (start < virtualRows.length && offs[start + 1] <= scrollTop) start++
    let end = start
    const maxBottom = scrollTop + LIST_VIEWPORT_HEIGHT
    while (end < virtualRows.length && offs[end] < maxBottom) end++

    return {
      offsets: offs,
      totalHeight: tot,
      visibleStart: Math.max(0, start - OVERSCAN_COUNT),
      visibleEnd: Math.min(virtualRows.length, end + OVERSCAN_COUNT),
    }
  }, [virtualRows, scrollTop])

  const triggerLabel = activeSelection
    ? `${SELECTION_TYPE_LABEL[activeSelection.type]}: ${activeSelection.name}`
    : 'Overall Company'

  const pick = (sel: DashboardSelection | null) => {
    onSelect(sel)
    setOpen(false)
    setQuery('')
  }

  const tabs: { key: ScopeTab; label: string; count: number }[] = [
    { key: 'clients', label: 'Clients', count: filteredPartners.length },
    { key: 'executives', label: 'Execs', count: filteredExecs.length },
    { key: 'territories', label: 'States', count: filteredTerritories.length },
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
          'inline-flex h-7 min-w-[140px] max-w-[230px] items-center justify-between gap-1.5 rounded-md border px-2 text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer',
          activeSelection
            ? 'border-blue-600/50 bg-blue-50/70 text-[#1E3A8A] dark:border-blue-400/50 dark:bg-blue-950/40 dark:text-blue-200'
            : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50',
        )}
      >
        <span className="inline-flex min-w-0 items-center gap-1 truncate">
          <Building2 className="size-3 shrink-0 text-[#1E3A8A] dark:text-blue-400" aria-hidden="true" />
          <span className="truncate">{triggerLabel}</span>
        </span>
        <ChevronDown className={cn('size-3 shrink-0 text-slate-400 transition-transform', open && 'rotate-180')} />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label="Filter Sales Trend scope"
          className="absolute right-0 z-50 mt-1.5 w-[340px] max-w-[92vw] overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-foreground shadow-xl"
        >
          <div className="border-b border-border bg-muted/30 p-1.5">
            <button
              type="button"
              onClick={() => pick(null)}
              className={cn(
                'flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs transition-colors cursor-pointer',
                activeSelection === null ? 'bg-primary/12 font-semibold text-primary' : 'text-foreground hover:bg-muted',
              )}
            >
              <span className="inline-flex min-w-0 items-center gap-2 truncate">
                <Building2 className="size-3.5 shrink-0 text-primary" />
                <span className="truncate">Madrosc Pharma (Overall Company)</span>
              </span>
              {activeSelection === null && <Check className="size-3.5 shrink-0 text-primary" />}
            </button>
          </div>

          <div className="flex items-center gap-2 border-b border-border px-3 py-2">
            <Search className="size-3.5 shrink-0 text-muted-foreground" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search partner, executive, or state..."
              className="w-full bg-transparent text-xs text-foreground placeholder:text-muted-foreground focus:outline-none"
            />
            {query && (
              <button type="button" onClick={() => setQuery('')} className="text-muted-foreground hover:text-foreground cursor-pointer">
                <X className="size-3.5" />
              </button>
            )}
          </div>

          <div role="tablist" className="grid grid-cols-4 gap-1 border-b border-border bg-muted/35 p-1.5">
            {tabs.map((tab) => (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={activeTab === tab.key}
                onClick={() => setActiveTab(tab.key)}
                className={cn(
                  'inline-flex items-center justify-center gap-1 rounded-md px-1 py-1 text-[10.5px] font-medium cursor-pointer',
                  activeTab === tab.key ? 'bg-card text-foreground shadow-xs font-semibold' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                <span>{tab.label}</span>
                <span className="text-[9.5px] tabular-nums opacity-75">{tab.count}</span>
              </button>
            ))}
          </div>

          <div
            ref={listRef}
            onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
            className="max-h-[260px] overflow-y-auto p-1.5"
          >
            {virtualRows.length === 0 ? (
              <p className="px-3 py-6 text-center text-xs text-muted-foreground">No matches found.</p>
            ) : (
              <div style={{ height: totalHeight, position: 'relative' }}>
                <div style={{ transform: `translateY(${offsets[visibleStart]}px)` }}>
                  {virtualRows.slice(visibleStart, visibleEnd).map((row) => {
                    if (row.kind === 'header') {
                      return (
                        <div key={row.key} style={{ height: row.height }} className="flex items-center px-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                          {row.label}
                        </div>
                      )
                    }
                    if (row.kind === 'partner') {
                      const p = row.partner
                      return (
                        <button
                          key={row.key}
                          type="button"
                          style={{ height: row.height }}
                          onClick={() => pick({ type: 'partner', id: p.id, name: p.name })}
                          className="flex w-full items-center justify-between gap-2 rounded-md px-2.5 text-left text-xs hover:bg-muted cursor-pointer"
                        >
                          <span className="inline-flex min-w-0 items-center gap-2 truncate">
                            <Users className="size-3.5 shrink-0 text-muted-foreground" />
                            <span className="truncate">{p.name}</span>
                          </span>
                          <span className="shrink-0 text-[10px] text-muted-foreground truncate max-w-[100px]">{p.territory}</span>
                        </button>
                      )
                    }
                    if (row.kind === 'exec') {
                      const exec = row.exec
                      return (
                        <button
                          key={row.key}
                          type="button"
                          style={{ height: row.height }}
                          onClick={() => pick({ type: 'executive', id: row.id, name: exec.owner })}
                          className="flex w-full items-center justify-between gap-2 rounded-md px-2.5 text-left text-xs hover:bg-muted cursor-pointer"
                        >
                          <span className="inline-flex min-w-0 items-center gap-2 truncate">
                            <UserCheck className="size-3.5 shrink-0 text-muted-foreground" />
                            <span className="truncate">{exec.owner}</span>
                          </span>
                          <span className="shrink-0 text-[10px] font-semibold tabular-nums">{formatLakh(exec.billedMtd)}</span>
                        </button>
                      )
                    }
                    const terr = row.territory
                    return (
                      <button
                        key={row.key}
                        type="button"
                        style={{ height: row.height }}
                        onClick={() => pick({ type: 'territory', id: terr.state, name: terr.state })}
                        className="flex w-full items-center justify-between gap-2 rounded-md px-2.5 text-left text-xs hover:bg-muted cursor-pointer"
                      >
                        <span className="inline-flex min-w-0 items-center gap-2 truncate">
                          <MapPin className="size-3.5 shrink-0 text-muted-foreground" />
                          <span className="truncate">{terr.state}</span>
                        </span>
                        <span className="shrink-0 text-[10px] font-semibold tabular-nums">{formatLakh(terr.billed)}</span>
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
    <span className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 px-1.5 py-0.5 text-[10.5px] tabular-nums">
      <Calendar className="size-3 text-slate-400" aria-hidden="true" />
      <time dateTime={isoDate}>{formatDisplayDate(isoDate)}</time>
    </span>
  )
}
