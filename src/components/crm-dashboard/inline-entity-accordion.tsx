import { ArrowRight, TrendingDown, TrendingUp, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { formatLakh, formatLakhAxis, fromLakh, toLakh } from './format'
import { StatusPill } from './panel'
import type { SalesTrendSeries } from './types'

function niceMiniAxisMax(maxValue: number): number {
  const maxLakh = toLakh(maxValue)
  if (maxLakh <= 0) return fromLakh(2)
  const step = maxLakh <= 2 ? 0.5 : maxLakh <= 10 ? 2 : 5
  return fromLakh(Math.max(step, Math.ceil(maxLakh / step) * step))
}

interface InlineEntityAccordionProps {
  entityTitle: string
  entitySubtitle: string
  series: SalesTrendSeries
  actionLabel?: string
  onViewFullRecord?: () => void
  onClose: () => void
}

export function InlineEntityAccordion({
  entityTitle,
  entitySubtitle,
  series,
  actionLabel = 'View Full Record',
  onViewFullRecord,
  onClose,
}: InlineEntityAccordionProps) {
  const points = series.points
  const maxVal = Math.max(
    0,
    ...points.map((p) => p.value),
    ...points.map((p) => p.collections ?? 0),
    series.monthlyTarget ?? 0,
  )
  const axisMax = niceMiniAxisMax(maxVal)
  const comp = series.mtdComparison
  const collectionsTotal = points.reduce((sum, p) => sum + (p.collections ?? 0), 0)
  const billedTotal = points.reduce((sum, p) => sum + p.value, 0)

  const targetBottomPct =
    series.monthlyTarget && series.monthlyTarget > 0 && axisMax > 0
      ? Math.min(96, Math.max(4, (series.monthlyTarget / axisMax) * 100))
      : null

  const collectionsCoords =
    points.length > 0 && axisMax > 0
      ? points.map((pt, idx) => {
          const x = ((idx + 0.5) / points.length) * 100
          const val = pt.collections ?? 0
          const y = 100 - Math.min(100, Math.max(0, (val / axisMax) * 100))
          return { x, y, val, label: pt.label }
        })
      : []

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      className="rounded-lg border border-primary/25 bg-gradient-to-b from-blue-50/35 to-card p-3.5 shadow-xs dark:border-primary/30 dark:from-blue-950/20 dark:to-card animate-in fade-in duration-200"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-col gap-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="text-sm font-bold text-foreground">{entityTitle}</h4>
            <span className="text-[11px] text-muted-foreground">{entitySubtitle}</span>
          </div>
          {comp && (
            <div className="mt-1 flex flex-wrap items-center gap-3 text-xs">
              <span>
                <span className="text-muted-foreground">{comp.currentLabel}: </span>
                <strong className="text-foreground tabular-nums">{formatLakh(comp.currentValue)}</strong>
              </span>
              <span className="text-muted-foreground">vs.</span>
              <span>
                <span className="text-muted-foreground">{comp.previousLabel}: </span>
                <strong className="text-foreground tabular-nums">
                  {comp.hasPreviousLedger ? formatLakh(comp.previousValue) : 'No prior ledger'}
                </strong>
              </span>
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
                    {comp.deltaPct !== null ? ` (${comp.deltaPct >= 0 ? '+' : ''}${comp.deltaPct}%)` : ''}
                  </span>
                </StatusPill>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          {onViewFullRecord && (
            <button
              type="button"
              onClick={onViewFullRecord}
              className="inline-flex items-center gap-1 rounded-md bg-primary px-2.5 py-1 text-xs font-semibold text-primary-foreground shadow-xs hover:bg-primary/90 cursor-pointer"
            >
              {actionLabel}
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Collapse inline chart"
            className="inline-flex size-7 items-center justify-center rounded-md border border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
          >
            <X className="size-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* 12-Month Billed Sales vs Collections Inline Mini Chart */}
      <div className="mt-3 flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
          <div className="flex flex-wrap items-center gap-4">
            <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
              <span className="size-2 rounded-sm bg-primary" aria-hidden="true" />
              12M Billed ({formatLakh(billedTotal)})
            </span>
            <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700 dark:text-emerald-300">
              <span className="inline-block h-0.5 w-3.5 rounded-full bg-emerald-600 dark:bg-emerald-400" aria-hidden="true" />
              Collections ({formatLakh(collectionsTotal)})
            </span>
            {series.monthlyTarget && series.monthlyTarget > 0 && (
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 border-t-2 border-dashed border-slate-500 dark:border-slate-400" aria-hidden="true" />
                Target ({formatLakh(series.monthlyTarget)})
              </span>
            )}
          </div>
          <span className="tabular-nums">Axis max: {formatLakhAxis(axisMax)}</span>
        </div>

        <div className="relative h-28 w-full rounded-md border border-border/70 bg-card/80 px-2 pt-3 pb-1">
          {targetBottomPct !== null && (
            <div
              className="pointer-events-none absolute inset-x-2 z-10 border-t border-dashed border-slate-500/70 dark:border-slate-400/60"
              style={{ bottom: `${targetBottomPct}%` }}
            />
          )}

          <div className="relative z-20 flex h-full items-end justify-between gap-1.5">
            {points.map((pt) => {
              const hPct = axisMax > 0 ? Math.max(pt.value > 0 ? 4 : 0, (pt.value / axisMax) * 100) : 0
              const col = pt.collections ?? 0
              return (
                <div key={pt.label} className="flex h-full flex-1 items-end justify-center">
                  <div
                    title={`${pt.label} — Billed: ${formatLakh(pt.value)} · Collections: ${formatLakh(col)}`}
                    className={cn(
                      'w-full max-w-8 rounded-t transition-[height] duration-300',
                      pt.isPartial
                        ? 'border border-primary/40 bg-gradient-to-t from-chart-2/60 to-chart-2'
                        : 'bg-gradient-to-t from-primary/65 to-primary',
                    )}
                    style={{ height: `${hPct}%` }}
                  />
                </div>
              )
            })}
          </div>

          {collectionsCoords.length > 0 && (
            <div className="pointer-events-none absolute inset-x-2 top-3 bottom-1 z-30">
              <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="size-full overflow-visible">
                {collectionsCoords.length >= 2 && (
                  <polyline
                    fill="none"
                    stroke="#059669"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    vectorEffect="non-scaling-stroke"
                    points={collectionsCoords.map((c) => `${c.x.toFixed(2)},${c.y.toFixed(2)}`).join(' ')}
                  />
                )}
              </svg>
              {collectionsCoords.map((c) => (
                <div
                  key={`dot-${c.label}`}
                  title={`${c.label} Collections: ${formatLakh(c.val)}`}
                  className="pointer-events-auto absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full border border-card bg-emerald-600 dark:bg-emerald-400"
                  style={{ left: `${c.x}%`, top: `${c.y}%` }}
                />
              ))}
            </div>
          )}
        </div>

        <div className="flex justify-between gap-1.5 px-2 text-[10px] text-muted-foreground">
          {points.map((pt) => (
            <span
              key={`lbl-${pt.label}`}
              className={cn('flex-1 truncate text-center', pt.isPartial && 'font-semibold text-primary')}
            >
              {pt.label}
            </span>
          ))}
        </div>
      </div>
    </div>
  )
}
