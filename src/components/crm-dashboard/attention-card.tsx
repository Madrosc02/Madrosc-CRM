import { AlertTriangle, ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import { getOverdueFollowUpDays } from '@/lib/workspace'
import { formatDisplayDate } from './format'
import { Panel, StatusPill } from './panel'
import type { AttentionItem, AttentionTone } from './types'

const DOT_CLASSES: Record<AttentionTone, string> = {
  critical: 'bg-destructive',
  warning: 'bg-warning',
  info: 'bg-info',
}

interface AttentionCardProps {
  items: AttentionItem[]
  totalAlertCount?: number
  onViewAll?: () => void
  onItemAction: (item: AttentionItem) => void
  onSelectItem?: (item: AttentionItem) => void
}

export function AttentionCard({
  items,
  totalAlertCount,
  onViewAll,
  onItemAction,
  onSelectItem,
}: AttentionCardProps) {
  const topItems = items.slice(0, 5)

  return (
    <Panel
      id="needs-attention"
      title="Needs attention"
      subtitle="Top urgent PCD blockers, SLA breaches & collections"
      headerClassName="rounded-t-lg border-b border-rose-200/50 bg-gradient-to-r from-rose-50/40 via-amber-50/25 to-transparent pb-3 dark:border-rose-900/30 dark:from-rose-950/20 dark:via-amber-950/10 dark:to-transparent"
      bodyClassName="pt-2.5 pb-3"
      action={
        onViewAll && (totalAlertCount ?? items.length) > 0 ? (
          <button
            type="button"
            onClick={onViewAll}
            className="inline-flex items-center gap-0.5 text-xs font-semibold text-primary hover:underline cursor-pointer"
          >
            View all ({totalAlertCount ?? items.length})
            <ChevronRight className="size-3.5" aria-hidden="true" />
          </button>
        ) : undefined
      }
    >
      {topItems.length === 0 ? (
        <p className="py-5 text-center text-sm text-muted-foreground">No active commercial blockers or overdue items.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border">
          {topItems.map((item) => {
            const overdueDays = getOverdueFollowUpDays(item.dueDate)
            const isFollowUpBreached = overdueDays > 0
            return (
              <li
                key={item.id}
                className={cn(
                  'py-2.5 first:pt-1 last:pb-1',
                  isFollowUpBreached && 'rounded-md bg-destructive-soft/35 px-2 -mx-2',
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => (onSelectItem ? onSelectItem(item) : onItemAction(item))}
                    className="flex min-w-0 flex-1 items-start gap-2 text-left group cursor-pointer"
                  >
                    <span
                      aria-hidden="true"
                      className={cn('mt-1.5 size-1.5 shrink-0 rounded-full', DOT_CLASSES[item.tone])}
                    />
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="text-sm font-semibold text-foreground group-hover:text-primary transition-colors truncate">
                        {item.title}
                      </span>
                      <span className="text-xs text-muted-foreground line-clamp-1">{item.detail}</span>
                      <span className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                        <span>
                          Owner:{' '}
                          <strong className={item.owner ? 'text-foreground font-medium' : 'text-destructive font-semibold'}>
                            {item.owner ?? 'Unassigned'}
                          </strong>
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className={cn('inline-flex items-center gap-1', isFollowUpBreached && 'text-destructive font-semibold')}>
                          {isFollowUpBreached && <AlertTriangle className="size-3 shrink-0" aria-hidden="true" />}
                          Follow-up due:{' '}
                          <strong className={isFollowUpBreached ? 'text-destructive font-semibold' : 'text-foreground font-medium'}>
                            {item.dueDate ? formatDisplayDate(item.dueDate.slice(0, 10)) : 'None'}
                          </strong>
                          {isFollowUpBreached && (
                            <span className="rounded bg-destructive/15 px-1 py-0.2 text-[10px] font-bold text-destructive">
                              {overdueDays}d overdue
                            </span>
                          )}
                        </span>
                      </span>
                    </span>
                  </button>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <StatusPill tone={item.tone === 'critical' ? 'critical' : item.tone}>{item.badgeLabel}</StatusPill>
                    <button
                      type="button"
                      onClick={() => onItemAction(item)}
                      className="text-[11px] font-semibold text-primary hover:underline cursor-pointer whitespace-nowrap"
                    >
                      {item.actionLabel}
                    </button>
                  </div>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </Panel>
  )
}
