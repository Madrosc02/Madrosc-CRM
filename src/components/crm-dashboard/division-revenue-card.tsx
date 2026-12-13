import { useState } from 'react'
import { cn } from '@/lib/utils'
import { formatLakh } from './format'
import { Panel, PanelBadge } from './panel'
import type { DivisionRevenueSlice } from './types'

const DIVISION_PALETTE: Record<
  DivisionRevenueSlice['colorKey'],
  { stroke: string; dotClass: string; badgeBg: string; textClass: string }
> = {
  indigo: {
    stroke: '#4f46e5',
    dotClass: 'bg-indigo-600 dark:bg-indigo-500',
    badgeBg: 'bg-indigo-500/12',
    textClass: 'text-indigo-700 dark:text-indigo-300',
  },
  teal: {
    stroke: '#0d9488',
    dotClass: 'bg-teal-600 dark:bg-teal-500',
    badgeBg: 'bg-teal-500/12',
    textClass: 'text-teal-700 dark:text-teal-300',
  },
  slate: {
    stroke: '#475569',
    dotClass: 'bg-slate-600 dark:bg-slate-400',
    badgeBg: 'bg-slate-500/12',
    textClass: 'text-slate-700 dark:text-slate-300',
  },
  violet: {
    stroke: '#7c3aed',
    dotClass: 'bg-violet-600 dark:bg-violet-500',
    badgeBg: 'bg-violet-500/12',
    textClass: 'text-violet-700 dark:text-violet-300',
  },
  other: {
    stroke: '#94a3b8',
    dotClass: 'bg-slate-400 dark:bg-slate-500',
    badgeBg: 'bg-slate-400/15',
    textClass: 'text-slate-600 dark:text-slate-300',
  },
}

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number) {
  const rad = ((angleDeg - 90) * Math.PI) / 180
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  }
}

function describeArc(cx: number, cy: number, r: number, startAngle: number, endAngle: number) {
  const start = polarToCartesian(cx, cy, r, endAngle)
  const end = polarToCartesian(cx, cy, r, startAngle)
  const largeArcFlag = endAngle - startAngle <= 180 ? '0' : '1'
  return `M ${start.x.toFixed(2)} ${start.y.toFixed(2)} A ${r} ${r} 0 ${largeArcFlag} 0 ${end.x.toFixed(2)} ${end.y.toFixed(2)}`
}

interface DivisionRevenueCardProps {
  slices: DivisionRevenueSlice[]
  totalRevenue: number
  periodLabel: string
  scopeLabel: string
}

export function DivisionRevenueCard({
  slices,
  totalRevenue,
  periodLabel,
  scopeLabel,
}: DivisionRevenueCardProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null)

  const size = 148
  const cx = size / 2
  const cy = size / 2
  const radius = 53
  const strokeWidth = 19
  const gapDeg = slices.length > 1 ? 3 : 0

  let cursorAngle = 0
  const arcs = slices.map((slice, idx) => {
    const rawSweep = totalRevenue > 0 ? (slice.amount / totalRevenue) * 360 : 0
    const pad = slices.length > 1 ? Math.min(gapDeg / 2, rawSweep * 0.2) : 0
    const startAngle = cursorAngle + pad
    const endAngle = cursorAngle + rawSweep - pad
    cursorAngle += rawSweep
    return {
      slice,
      idx,
      startAngle,
      endAngle,
      palette: DIVISION_PALETTE[slice.colorKey],
    }
  })

  const hoveredSlice = hoveredIdx !== null ? slices[hoveredIdx] ?? null : null

  return (
    <Panel
      id="division-revenue"
      title="Revenue by Division"
      subtitle={`${periodLabel} · ${scopeLabel}`}
      className="lg:max-h-[268px]"
      headerClassName="rounded-t-lg border-b border-violet-200 bg-violet-50/90 pb-3.5 dark:border-violet-800/45 dark:bg-violet-950/35"
      bodyClassName="pt-2.5 pb-3 md:pb-4 justify-center"
      action={<PanelBadge>{slices.length > 0 ? `${slices.length} segments` : 'No billing'}</PanelBadge>}
    >
      {slices.length === 0 || totalRevenue <= 0 ? (
        <div className="flex flex-1 items-center justify-center gap-4 py-3 text-center">
          <div className="relative flex size-28 items-center justify-center rounded-full border-[12px] border-muted">
            <span className="text-sm font-bold text-foreground tabular-nums">{formatLakh(0)}</span>
          </div>
          <p className="text-xs text-muted-foreground">No billed revenue in selected scope.</p>
        </div>
      ) : (
        <div className="flex flex-1 flex-col items-center gap-4 sm:flex-row sm:items-center">
          <div className="relative flex size-[148px] shrink-0 items-center justify-center">
            <svg
              viewBox={`0 0 ${size} ${size}`}
              className="size-full"
              role="img"
              aria-label={`Donut chart of revenue by therapeutic division totaling ${formatLakh(totalRevenue)}`}
            >
              <circle
                cx={cx}
                cy={cy}
                r={radius}
                fill="none"
                stroke="currentColor"
                strokeWidth={strokeWidth}
                className="text-muted/40"
              />
              {arcs.length === 1 ? (
                <circle
                  cx={cx}
                  cy={cy}
                  r={radius}
                  fill="none"
                  stroke={arcs[0].palette.stroke}
                  strokeWidth={hoveredIdx === 0 ? strokeWidth + 2.5 : strokeWidth}
                  className="transition-all duration-200 cursor-pointer"
                  onMouseEnter={() => setHoveredIdx(0)}
                  onMouseLeave={() => setHoveredIdx(null)}
                />
              ) : (
                arcs.map(({ slice, idx, startAngle, endAngle, palette }) => {
                  if (endAngle <= startAngle) return null
                  const isHovered = hoveredIdx === idx
                  const isDimmed = hoveredIdx !== null && hoveredIdx !== idx
                  return (
                    <path
                      key={slice.division}
                      d={describeArc(cx, cy, radius, startAngle, endAngle)}
                      fill="none"
                      stroke={palette.stroke}
                      strokeWidth={isHovered ? strokeWidth + 2.5 : strokeWidth}
                      strokeLinecap="butt"
                      opacity={isDimmed ? 0.35 : 1}
                      className="transition-all duration-200 cursor-pointer"
                      onMouseEnter={() => setHoveredIdx(idx)}
                      onMouseLeave={() => setHoveredIdx(null)}
                    >
                      <title>{`${slice.division}: ${formatLakh(slice.amount)} (${slice.sharePct}%)`}</title>
                    </path>
                  )
                })
              )}
            </svg>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-3 text-center">
              <span className="text-[17px] font-bold tracking-tight text-foreground tabular-nums leading-tight">
                {formatLakh(totalRevenue)}
              </span>
              <span className="mt-0.5 text-[10px] font-medium uppercase tracking-wider text-muted-foreground truncate max-w-[82px]">
                {hoveredSlice ? `${hoveredSlice.sharePct}% share` : 'MTD Billed'}
              </span>
            </div>
          </div>

          <ul className="flex w-full flex-1 flex-col gap-1" aria-label="Therapeutic division legend">
            {slices.map((slice, idx) => {
              const palette = DIVISION_PALETTE[slice.colorKey]
              const isHovered = hoveredIdx === idx
              const isDimmed = hoveredIdx !== null && hoveredIdx !== idx
              return (
                <li
                  key={slice.division}
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onMouseLeave={() => setHoveredIdx(null)}
                  className={cn(
                    'flex items-center justify-between gap-2 rounded-md px-2 py-1 transition-all cursor-default',
                    isHovered ? 'bg-muted/70' : 'hover:bg-muted/40',
                    isDimmed && 'opacity-55',
                  )}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span className={cn('size-2 shrink-0 rounded-full', palette.dotClass)} aria-hidden="true" />
                    <span className="truncate text-xs font-medium text-foreground">{slice.division}</span>
                  </div>
                  <div className="flex shrink-0 items-center gap-2 tabular-nums">
                    <span className={cn('rounded px-1.5 py-0.5 text-[10px] font-semibold', palette.badgeBg, palette.textClass)}>
                      {slice.sharePct}%
                    </span>
                    <span className="w-14 text-right text-xs font-semibold text-foreground">
                      {formatLakh(slice.amount)}
                    </span>
                  </div>
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </Panel>
  )
}
