import { formatLakh } from './format'
import { Panel, PanelBadge } from './panel'
import type { TerritoryPerformance } from './types'

export function TerritoryCard({ territories }: { territories: TerritoryPerformance[] }) {
  const withAmounts = territories
    .filter((t) => t.amount !== null && t.amount > 0)
    .sort((a, b) => (b.amount ?? 0) - (a.amount ?? 0))
  const withoutAmounts = territories.filter((t) => t.amount === null || t.amount <= 0)

  return (
    <Panel
      id="territory-performance"
      title="Territory performance"
      subtitle="Sales volume by state · Amounts shown where available"
      action={<PanelBadge>Regional sales</PanelBadge>}
    >
      {territories.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">No territory data for this period.</p>
      ) : (
        <div className="flex flex-col gap-4">
          {withAmounts.length > 0 && (
            <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {withAmounts.map((territory) => (
                <li
                  key={territory.state}
                  className="flex items-center justify-between rounded-md bg-info-soft px-3 py-2.5 text-sm"
                >
                  <span className="font-semibold text-foreground">{territory.state}</span>
                  <span className="font-semibold tabular-nums text-primary">{formatLakh(territory.amount ?? 0)}</span>
                </li>
              ))}
            </ul>
          )}
          {withoutAmounts.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-muted-foreground">Also represented:</span>
              <ul className="flex flex-wrap gap-1.5">
                {withoutAmounts.map((territory) => (
                  <li
                    key={territory.state}
                    className="rounded-md border border-border px-2 py-1 text-xs font-medium text-foreground"
                  >
                    {territory.state}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </Panel>
  )
}
