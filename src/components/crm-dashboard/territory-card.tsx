import { useMemo, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import { formatLakh } from './format'
import { Panel } from './panel'
import type { TerritoryPerformance } from './types'

type SortKey = 'gap' | 'billed' | 'overdue'

interface TerritoryCardProps {
  territories: TerritoryPerformance[]
  onSelectTerritory?: (stateName: string) => void
}

export function TerritoryCard({ territories, onSelectTerritory }: TerritoryCardProps) {
  const [sortBy, setSortBy] = useState<SortKey>('gap')

  const sorted = useMemo(() => {
    const copy = [...territories]
    copy.sort((a, b) => {
      if (sortBy === 'gap') {
        // Most negative gap (largest shortfall to target) first
        return a.gap - b.gap
      }
      if (sortBy === 'overdue') {
        return b.overdueReceivables - a.overdueReceivables
      }
      return b.billed - a.billed
    })
    return copy
  }, [territories, sortBy])

  return (
    <Panel
      id="territory-performance"
      title="Territory performance"
      subtitle="Ranked by gap to target (state targets allocated proportionally from 6-mo baseline share)"
      bodyClassName="px-0 pb-0 md:px-0 md:pb-0"
      action={
        <div className="flex items-center gap-1 rounded-md border border-border bg-muted/60 p-0.5 text-xs">
          {(
            [
              { key: 'gap', label: 'Largest gap' },
              { key: 'overdue', label: 'Overdue' },
              { key: 'billed', label: 'Revenue' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.key}
              type="button"
              onClick={() => setSortBy(opt.key)}
              className={cn(
                'rounded px-2.5 py-1 font-medium transition-colors cursor-pointer',
                sortBy === opt.key ? 'bg-card text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {opt.label}
            </button>
          ))}
        </div>
      }
    >
      {sorted.length === 0 ? (
        <p className="px-5 py-8 text-center text-sm text-muted-foreground">No territory data for this period.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] text-left text-sm">
            <thead className="border-y border-border bg-muted/60 text-xs font-medium text-muted-foreground">
              <tr>
                <th scope="col" className="px-5 py-2.5 font-medium">Territory</th>
                <th scope="col" className="px-3 py-2.5 text-right font-medium">Billed sales</th>
                <th scope="col" className="px-3 py-2.5 text-right font-medium">State target</th>
                <th scope="col" className="px-3 py-2.5 text-right font-medium">% of target</th>
                <th scope="col" className="px-3 py-2.5 text-right font-medium">Gap to target</th>
                <th scope="col" className="px-3 py-2.5 text-right font-medium">Overdue receivables</th>
                <th scope="col" className="px-5 py-2.5 text-right font-medium">Accounts</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {sorted.map((t) => {
                const isBehind = t.gap < 0
                return (
                  <tr
                    key={t.state}
                    onClick={() => onSelectTerritory?.(t.state)}
                    className={cn(
                      'transition-colors hover:bg-muted/50',
                      onSelectTerritory ? 'cursor-pointer' : '',
                    )}
                  >
                    <td className="px-5 py-3 font-semibold text-foreground">
                      <span className="inline-flex items-center gap-1.5">
                        {t.state}
                        {onSelectTerritory && <ChevronRight className="size-3.5 text-muted-foreground" aria-hidden="true" />}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-right font-semibold tabular-nums text-foreground">
                      {formatLakh(t.billed)}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums text-muted-foreground">
                      {t.target > 0 ? formatLakh(t.target) : '—'}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      {t.targetPct !== null ? (
                        <span
                          className={cn(
                            'inline-flex rounded px-2 py-0.5 text-xs font-semibold',
                            t.targetPct >= 100
                              ? 'bg-info-soft text-primary'
                              : t.targetPct >= 60
                                ? 'bg-warning-soft text-warning'
                                : 'bg-destructive-soft text-destructive',
                          )}
                        >
                          {Math.round(t.targetPct)}%
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td
                      className={cn(
                        'px-3 py-3 text-right font-semibold tabular-nums',
                        isBehind ? 'text-destructive' : 'text-emerald-600 dark:text-emerald-400',
                      )}
                    >
                      {t.target > 0 ? `${t.gap >= 0 ? '+' : '-'}${formatLakh(Math.abs(t.gap))}` : '—'}
                    </td>
                    <td
                      className={cn(
                        'px-3 py-3 text-right font-medium tabular-nums',
                        t.overdueReceivables > 0 ? 'text-destructive' : 'text-muted-foreground',
                      )}
                    >
                      {t.overdueReceivables > 0 ? formatINRCompact(t.overdueReceivables) : '—'}
                    </td>
                    <td className="px-5 py-3 text-right tabular-nums text-muted-foreground">{t.accountCount}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  )
}

function formatINRCompact(val: number): string {
  return formatLakh(val)
}
