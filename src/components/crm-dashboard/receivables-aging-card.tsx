import { useState } from 'react'
import { cn } from '@/lib/utils'
import { formatLakh } from './format'
import { Panel, StatusPill } from './panel'
import type { ReceivablesAgingBucket } from './types'

const BUCKET_STYLES: Record<
  ReceivablesAgingBucket['key'],
  { barClass: string; dotClass: string; textClass: string; pillBg: string; tileClass: string }
> = {
  '0-30d': {
    barClass: 'bg-emerald-600 dark:bg-emerald-500',
    dotClass: 'bg-emerald-600 dark:bg-emerald-500',
    textClass: 'text-emerald-700 dark:text-emerald-300',
    pillBg: 'bg-emerald-500/12',
    tileClass: 'border-emerald-200/80 bg-emerald-50/75 dark:border-emerald-800/40 dark:bg-emerald-950/25',
  },
  '31-60d': {
    barClass: 'bg-amber-500 dark:bg-amber-500',
    dotClass: 'bg-amber-500 dark:bg-amber-400',
    textClass: 'text-amber-700 dark:text-amber-300',
    pillBg: 'bg-amber-500/12',
    tileClass: 'border-amber-200/80 bg-amber-50/75 dark:border-amber-800/40 dark:bg-amber-950/25',
  },
  '61-90d': {
    barClass: 'bg-orange-500 dark:bg-orange-500',
    dotClass: 'bg-orange-500 dark:bg-orange-400',
    textClass: 'text-orange-700 dark:text-orange-300',
    pillBg: 'bg-orange-500/12',
    tileClass: 'border-orange-200/80 bg-orange-50/75 dark:border-orange-800/40 dark:bg-orange-950/25',
  },
  '90d+': {
    barClass: 'bg-rose-600 dark:bg-rose-600',
    dotClass: 'bg-rose-600 dark:bg-rose-400',
    textClass: 'text-rose-800 dark:text-rose-300',
    pillBg: 'bg-rose-500/12',
    tileClass: 'border-rose-200/80 bg-rose-50/75 dark:border-rose-800/40 dark:bg-rose-950/25',
  },
}

interface ReceivablesAgingCardProps {
  buckets: ReceivablesAgingBucket[]
  totalOutstanding: number
  overdue31Plus: number
  scopeLabel: string
  embedded?: boolean
  activeBucketKey?: ReceivablesAgingBucket['key'] | null
  onBucketClick?: (bucketKey: ReceivablesAgingBucket['key']) => void
}

export function ReceivablesAgingCard({
  buckets,
  totalOutstanding,
  overdue31Plus,
  scopeLabel,
  embedded = false,
  activeBucketKey = null,
  onBucketClick,
}: ReceivablesAgingCardProps) {
  const [hoveredKey, setHoveredKey] = useState<ReceivablesAgingBucket['key'] | null>(null)
  const overduePct = totalOutstanding > 0 ? Math.round((overdue31Plus / totalOutstanding) * 100) : 0
  const hoveredBucket = hoveredKey ? buckets.find((b) => b.key === hoveredKey) ?? null : null

  const content = (
      <div className="flex flex-1 flex-col justify-between gap-4">
        {embedded && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-semibold text-foreground">Open Balance by Invoice Age · {scopeLabel}</p>
              <p className="text-[11px] text-muted-foreground">Click any aging bucket below to filter the Action Queue ledger</p>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-base font-bold text-foreground tabular-nums">{formatLakh(totalOutstanding)}</span>
              <StatusPill tone={overduePct >= 40 ? 'critical' : overduePct > 0 ? 'warning' : 'info'}>
                {overdue31Plus > 0 ? `${overduePct}% overdue` : 'All current'}
              </StatusPill>
            </div>
          </div>
        )}
        <div className="relative flex flex-col gap-2">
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
                  <button
                    type="button"
                    key={bucket.key}
                    onClick={() => onBucketClick?.(bucket.key)}
                    onMouseEnter={() => setHoveredKey(bucket.key)}
                    onMouseLeave={() => setHoveredKey(null)}
                    title={`${bucket.label} (${bucket.sublabel}): ${formatLakh(bucket.amount)} · ${bucket.sharePct}% · ${bucket.accountCount} acct${bucket.accountCount === 1 ? '' : 's'}${onBucketClick ? ' — Click to filter Action Queue' : ''}`}
                    className={cn(
                      'flex h-full items-center justify-center rounded-[5px] text-[11px] font-semibold text-white transition-all duration-300 select-none',
                      onBucketClick ? 'cursor-pointer' : 'cursor-default',
                      style.barClass,
                      (isHovered || activeBucketKey === bucket.key) && 'brightness-110 ring-2 ring-foreground/30',
                      isDimmed && 'opacity-45',
                    )}
                    style={{ width: `${Math.max(widthPct, 2.5)}%` }}
                  >
                    {widthPct >= 11 ? `${bucket.sharePct}%` : null}
                  </button>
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
            const isSelected = activeBucketKey === bucket.key
            return (
              <button
                type="button"
                key={bucket.key}
                onClick={() => onBucketClick?.(bucket.key)}
                onMouseEnter={() => setHoveredKey(bucket.key)}
                onMouseLeave={() => setHoveredKey(null)}
                className={cn(
                  'flex flex-col justify-between gap-2 rounded-lg border px-3 py-3 text-left transition-all',
                  onBucketClick ? 'cursor-pointer hover:shadow-sm' : 'cursor-default',
                  style.tileClass,
                  (isHovered || isSelected) && 'ring-2 ring-primary/40 shadow-xs',
                  isDimmed && 'opacity-55',
                )}
              >
                <div className="flex items-center justify-between gap-1 w-full">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-foreground">
                    <span className={cn('size-2 rounded-full', style.dotClass)} aria-hidden="true" />
                    {bucket.label}
                  </span>
                  <span className={cn('rounded px-1.5 py-0.5 text-[10px] font-semibold tabular-nums', style.pillBg, style.textClass)}>
                    {bucket.sharePct}%
                  </span>
                </div>
                <div className="flex flex-col">
                  <span className="text-lg font-bold tracking-tight text-foreground tabular-nums">
                    {formatLakh(bucket.amount)}
                  </span>
                  <span className="text-[11px] text-muted-foreground tabular-nums">
                    {bucket.sublabel} · {bucket.accountCount} {bucket.accountCount === 1 ? 'acct' : 'accts'}
                  </span>
                </div>
              </button>
            )
          })}
        </div>
      </div>
  )

  if (embedded) return content

  return (
    <Panel
      id="receivables-aging"
      title="Receivables Aging Breakdown"
      subtitle={`Open balance by invoice age · ${scopeLabel}`}
      className="lg:max-h-[268px]"
      headerClassName="rounded-t-lg border-b border-teal-200 bg-teal-50/90 pb-3.5 dark:border-teal-800/45 dark:bg-teal-950/35"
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
      {content}
    </Panel>
  )
}
