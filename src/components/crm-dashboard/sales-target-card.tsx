import { formatLakh, formatLakhAxis } from './format'
import { Panel, PanelBadge } from './panel'
import type { SalesTarget } from './types'

const TICK_COUNT = 4

export function SalesTargetCard({ target }: { target: SalesTarget }) {
  const progress = target.target > 0 ? Math.min(target.billed / target.target, 1) : 0
  const remaining = Math.max(target.target - target.billed, 0)
  const ticks = Array.from({ length: TICK_COUNT + 1 }, (_, i) => (target.target / TICK_COUNT) * i)

  return (
    <Panel
      id="sales-target"
      title="Sales vs. target"
      subtitle={target.periodLabel}
      action={<PanelBadge>{target.badgeLabel}</PanelBadge>}
    >
      <div className="flex flex-col gap-4">
        <div className="flex items-end justify-between gap-4">
          <div className="flex flex-col gap-1">
            <span className="text-xs text-muted-foreground">Billed sales</span>
            <span className="text-2xl font-bold tracking-tight text-primary tabular-nums md:text-3xl">
              {formatLakh(target.billed)}
            </span>
          </div>
          <div className="flex flex-col items-end gap-1">
            <span className="text-xs text-muted-foreground">Monthly target</span>
            <span className="text-2xl font-bold tracking-tight text-foreground tabular-nums md:text-3xl">
              {formatLakh(target.target)}
            </span>
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <div
            role="progressbar"
            aria-label="Billed sales against monthly target"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(progress * 100)}
            aria-valuetext={`${formatLakh(target.billed)} of ${formatLakh(target.target)}`}
            className="h-2.5 w-full overflow-hidden rounded-full bg-info-soft"
          >
            <div
              className="h-full rounded-full bg-primary transition-[width] duration-700"
              style={{ width: `${progress * 100}%` }}
            />
          </div>
          <div aria-hidden="true" className="flex justify-between text-[10px] text-muted-foreground">
            {ticks.map((tick, idx) => (
              <span key={`${idx}-${tick}`}>{formatLakhAxis(tick)}</span>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-semibold text-foreground">{formatLakh(remaining)} remaining to target</p>
          <p className="text-xs text-muted-foreground">{target.source}</p>
        </div>

        {target.note && <p className="text-xs leading-relaxed text-muted-foreground">{target.note}</p>}
      </div>
    </Panel>
  )
}
