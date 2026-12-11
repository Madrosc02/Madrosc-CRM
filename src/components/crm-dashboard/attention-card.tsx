import { cn } from '@/lib/utils'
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
  footnote?: string
  onItemAction: (item: AttentionItem) => void
  onSelectItem?: (item: AttentionItem) => void
}

export function AttentionCard({ items, footnote, onItemAction, onSelectItem }: AttentionCardProps) {
  return (
    <Panel
      id="needs-attention"
      title="Needs attention"
      subtitle="Commercial blockers, PCD compliance & overdue actions"
      bodyClassName="pt-2"
    >
      {items.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">No active commercial blockers or overdue items.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border">
          {items.map((item) => (
            <li key={item.id} className="py-3 first:pt-1 last:pb-1">
              <div className="flex items-start justify-between gap-2">
                <button
                  type="button"
                  onClick={() => (onSelectItem ? onSelectItem(item) : onItemAction(item))}
                  className="flex min-w-0 flex-1 items-start gap-2.5 text-left group cursor-pointer"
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
                    <span className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                      <span>
                        Owner:{' '}
                        <strong className={item.owner ? 'text-foreground font-medium' : 'text-warning font-semibold'}>
                          {item.owner ?? 'Unassigned'}
                        </strong>
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        Due:{' '}
                        <strong className="text-foreground font-medium">
                          {item.dueDate ? formatDisplayDate(item.dueDate.slice(0, 10)) : 'No due date'}
                        </strong>
                      </span>
                    </span>
                  </span>
                </button>
                <div className="flex shrink-0 flex-col items-end gap-1.5">
                  <StatusPill tone={item.tone === 'critical' ? 'critical' : item.tone}>{item.badgeLabel}</StatusPill>
                  <button
                    type="button"
                    onClick={() => onItemAction(item)}
                    className="text-[11px] font-semibold text-primary hover:underline cursor-pointer"
                  >
                    {item.actionLabel}
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
      {footnote && <p className="mt-2 text-xs text-muted-foreground">{footnote}</p>}
    </Panel>
  )
}
