import { useState } from 'react'
import { cn } from '@/lib/utils'
import { formatLakh } from './format'
import { Panel, StatusPill } from './panel'
import type { ReceivablesAgingBucket } from './types'

const BUCKET_STYLES: Record<
  ReceivablesAgingBucket['key'],
  { barClass: string; dotClass: string; textClass: string; pillBg: string }
> = {
  '0-30d': {
    barClass: 'bg-teal-600 dark:bg-teal-500',
    dotClass: 'bg-teal-600 dark:bg-teal-500',
    textClass: 'text-teal-700 dark:text-teal-300',
    pillBg: 'bg-teal-500/12',
  },
  '31-60d': {
    barClass: 'bg-amber-600 dark:bg-amber-600',
    dotClass: 'bg-amber-500 dark:bg-amber-400',
    textClass: 'text-amber-700 dark:text-amber-300',
    pillBg: 'bg-amber-500/12',
  },
  '61-90d': {
    barClass: 'bg-red-500 dark:bg-red-500',
    dotClass: 'bg-red-500 dark:bg-red-400',
    textClass: 'text-red-700 dark:text-red-300',
    pillBg: 'bg-red-500/12',
  },
  '90d+': {
    barClass: 'bg-red-700 dark:bg-red-700',
    dotClass: 'bg-red-700 dark:bg-red-500',
    textClass: 'text-red-800 dark:text-red-300',
    pillBg: 'bg-destructive-soft',
  },
}

interface ReceivablesAgingCardProps {
  buckets: ReceivablesAgingBucket[]
  totalOutstanding: number
  overdue31Plus: number
  scopeLabel: string
}

export function ReceivablesAgingCard({
  buckets,
  totalOutstanding,
  overdue31Plus,
  scopeLabel,
}: ReceivablesAgingCardProps) {
  const [hoveredKey, setHoveredKey] = useState<ReceivablesAgingBucket['key'] | null>(null)
  const overduePct = totalOutstanding > 0 ? Math.round((overdue31Plus / totalOutstanding) * 100) : 0
  const hoveredBucket = hoveredKey ? buckets.find((b) => b.key === hoveredKey) ?? null : null

  return (
    <Panel
      id="receivables-aging"
      title="Receivables Aging Breakdown"
      subtitle={`Open balance by invoice age · ${scopeLabel}`}
      className="lg:max-h-[250px]"
      bodyClassName="pt-2.5 pb-3 md:pb-4 justify-between"
      action={
        <div className="flex items-center gap-2">
          <span className="text-sm font-bold text-foreground tabular-nums">
            {formatLakh(totalOutstanding)}
          </span>
          <StatusPill tone={overduePct >= 40 ? 'critical' : overduePct > 0 ? 'warning' : 'info'}>
            {overdue31Plus > 0 ? `${overduePct}% overdue` : 'All current'}
          </StatusPill>
        </div>
      }
    >
      <div className="flex flex-1 flex-col justify-between gap-3">
        <div className="relative flex flex-col gap-1.5">
          {hoveredBucket && (
            <div className="pointer-events-none absolute -top-7 right-0 z-10 rounded-md border border-border bg-popover px-2 py-0.5 text-[11px] font-medium text-popover-foreground shadow-sm tabular-nums">
              {hoveredBucket.label} ({hoveredBucket.sublabel}):{' '}
              <strong className="font-semibold">{formatLakh(hoveredBucket.amount)}</strong> ·{' '}
              {hoveredBucket.sharePct}% ({hoveredBucket.accountCount}{' '}
              {hoveredBucket.accountCount === 1 ? 'acct' : 'accts'})
            </div>
          )}

          <div
            className="flex h-8 w-full overflow-hidden rounded-lg border border-border/60 bg-muted p-0.5 gap-0.5"
            role="img"
            aria-label={`Receivables aging stacked bar: ${buckets.map((b) => `${b.label} ${formatLakh(b.amount)} (${b.sharePct}%)`).join(', ')}`}
          >
            {totalOutstanding <= 0 ? (
              <div className="flex h-full w-full items-center justify-center rounded-md bg-teal-500/15 text-xs font-medium text-teal-700 dark:text-teal-300">
                ₹0.00L outstanding — all accounts settled
              </div>
            ) : (
              buckets.map((bucket) => {
                if (bucket.amount <= 0) return null
                const widthPct = (bucket.amount / totalOutstanding) * 100
                const style = BUCKET_STYLES[bucket.key]
                const isHovered = hoveredKey === bucket.key
                const isDimmed = hoveredKey !== null && hoveredKey !== bucket.key
                return (
                  <div
                    key={bucket.key}
                    onMouseEnter={() => setHoveredKey(bucket.key)}
                    onMouseLeave={() => setHoveredKey(null)}
                    title={`${bucket.label} (${bucket.sublabel}): ${formatLakh(bucket.amount)} · ${bucket.sharePct}% · ${bucket.accountCount} acct${bucket.accountCount === 1 ? '' : 's'}`}
                    className={cn(
                      'flex h-full items-center justify-center rounded-[5px] text-[11px] font-semibold text-white transition-all duration-300 cursor-default select-none',
                      style.barClass,
                      isHovered && 'brightness-110 ring-2 ring-foreground/25',
                      isDimmed && 'opacity-45',
                    )}
                    style={{ width: `${Math.max(widthPct, 2.5)}%` }}
                  >
                    {widthPct >= 11 ? `${bucket.sharePct}%` : null}
                  </div>
                )
              })
            )}
          </div>
          <div className="flex items-center justify-between text-[11px] text-muted-foreground tabular-nums">
            <span>Safe (0–30d): {formatLakh(buckets[0]?.amount ?? 0)}</span>
            <span>Overdue (31d+): {formatLakh(overdue31Plus)}</span>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {buckets.map((bucket) => {
            const style = BUCKET_STYLES[bucket.key]
            const isHovered = hoveredKey === bucket.key
            const isDimmed = hoveredKey !== null && hoveredKey !== bucket.key
            return (
              <div
                key={bucket.key}
                onMouseEnter={() => setHoveredKey(bucket.key)}
                onMouseLeave={() => setHoveredKey(null)}
                className={cn(
                  'flex flex-col justify-between gap-1 rounded-md border border-border bg-muted/25 px-2.5 py-2 transition-all cursor-default',
                  isHovered && 'border-primary/40 bg-muted/60 shadow-xs',
                  isDimmed && 'opacity-55',
                )}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-foreground">
                    <span className={cn('size-2 rounded-full', style.dotClass)} aria-hidden="true" />
                    {bucket.label}
                  </span>
                  <span className={cn('rounded px-1 py-0.5 text-[10px] font-semibold tabular-nums', style.pillBg, style.textClass)}>
                    {bucket.sharePct}%
                  </span>
                </div>
                <div className="flex flex-col">
                  <span className="text-sm font-bold tracking-tight text-foreground tabular-nums">
                    {formatLakh(bucket.amount)}
                  </span>
                  <span className="text-[10px] text-muted-foreground tabular-nums">
                    {bucket.sublabel} · {bucket.accountCount} {bucket.accountCount === 1 ? 'acct' : 'accts'}
                  </span>
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </Panel>
  )
}
