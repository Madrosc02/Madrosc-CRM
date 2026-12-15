import { formatLakh, formatLakhAxis } from './format'
import { Panel, StatusPill } from './panel'
import type { SalesTarget } from './types'

const TICK_COUNT = 4

export function SalesTargetCard({ target }: { target: SalesTarget }) {
  const progress = target.target > 0 ? Math.min(target.billed / target.target, 1) : 0
  const pacePct = target.target > 0 ? Math.min(target.targetToDate / target.target, 1) : 0
  const remaining = Math.max(target.target - target.billed, 0)
  const paceDelta = target.billed - target.targetToDate
  const isAhead = paceDelta >= 0
  const paceDeltaPct = target.targetToDate > 0 ? Math.round((paceDelta / target.targetToDate) * 100) : 0
  const ticks = Array.from({ length: TICK_COUNT + 1 }, (_, i) => (target.target / TICK_COUNT) * i)

  return (
    <Panel
      id="sales-target"
      className="h-full"
      title="Sales vs. target pace"
      subtitle={`${target.periodLabel} · ${target.cutoffLabel}`}
      headerClassName="rounded-t-lg border-b border-sky-200 bg-sky-50/90 pb-3.5 dark:border-sky-800/45 dark:bg-sky-950/35"
      action={
        <StatusPill tone={isAhead ? 'info' : 'warning'}>
          {isAhead
            ? `Ahead ${formatLakh(paceDelta)} (${paceDeltaPct >= 0 ? '+' : ''}${paceDeltaPct}%)`
            : `Behind ${formatLakh(Math.abs(paceDelta))} (${paceDeltaPct}%)`}
        </StatusPill>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-3 gap-3">
          <div className="flex flex-col gap-0.5">
            <span className="text-xs text-muted-foreground">Billed MTD</span>
            <span className="text-xl font-bold tracking-tight text-primary tabular-nums md:text-2xl">
              {formatLakh(target.billed)}
            </span>
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="text-xs text-muted-foreground">
              Seasonal target to date
              {target.seasonalSharePct !== undefined ? ` (${target.seasonalSharePct}%)` : ''}
            </span>
            <span className="text-xl font-bold tracking-tight text-foreground tabular-nums md:text-2xl">
              {formatLakh(target.targetToDate)}
            </span>
            {target.linearTargetToDate !== undefined && (
              <span className="text-[11px] text-muted-foreground tabular-nums">
                Linear ref: {formatLakh(target.linearTargetToDate)}
              </span>
            )}
          </div>
          <div className="flex flex-col items-end gap-0.5">
            <span className="text-xs text-muted-foreground">Monthly target</span>
            <span className="text-xl font-bold tracking-tight text-foreground tabular-nums md:text-2xl">
              {formatLakh(target.target)}
            </span>
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="relative">
            <div
              role="progressbar"
              aria-label="Billed sales against monthly target"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(progress * 100)}
              aria-valuetext={`${formatLakh(target.billed)} billed vs ${formatLakh(target.targetToDate)} target to date`}
              className="h-3 w-full overflow-hidden rounded-full bg-info-soft"
            >
              <div
                className="h-full rounded-full bg-primary transition-[width] duration-700"
                style={{ width: `${progress * 100}%` }}
              />
            </div>
            {/* Vertical marker showing expected pro-rata pace through cutoff day */}
            <div
              aria-hidden="true"
              title={`Expected through Day ${target.dayOfMonth}: ${formatLakh(target.targetToDate)}`}
              className="absolute -top-1 bottom-0 w-0.5 bg-foreground/80 rounded-full pointer-events-none"
              style={{ left: `${pacePct * 100}%`, height: 'calc(100% + 6px)' }}
            />
          </div>
          <div aria-hidden="true" className="flex justify-between text-[10px] text-muted-foreground pt-0.5">
            {ticks.map((tick, idx) => (
              <span key={`${idx}-${tick}`}>{formatLakhAxis(tick)}</span>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs">
          <span className="font-semibold text-foreground tabular-nums">
            {remaining > 0
              ? `${formatLakh(remaining)} left · Need ${formatLakh(target.requiredDailyRunRate)}/day (${target.remainingLabel})`
              : 'Monthly target achieved'}
          </span>
          <span className="text-muted-foreground">{target.pacingModeLabel || target.source}</span>
        </div>

        {target.note && <p className="text-xs leading-relaxed text-muted-foreground">{target.note}</p>}
      </div>
    </Panel>
  )
}
