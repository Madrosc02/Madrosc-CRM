import { cn } from '@/lib/utils'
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
  onItemClick: (item: AttentionItem) => void
}

export function AttentionCard({ items, footnote, onItemClick }: AttentionCardProps) {
  return (
    <Panel id="needs-attention" title="Needs attention" subtitle="Collections and partner follow-ups" bodyClassName="pt-2">
      {items.length === 0 ? (
        <p className="py-6 text-center text-sm text-muted-foreground">Nothing needs attention right now.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-border">
          {items.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => onItemClick(item)}
                className="-mx-2 flex w-[calc(100%+1rem)] items-start gap-3 rounded-md px-2 py-3 text-left transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-primary cursor-pointer"
              >
                <span aria-hidden="true" className={cn('mt-1.5 size-1.5 shrink-0 rounded-full', DOT_CLASSES[item.tone])} />
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="text-sm font-semibold text-foreground">{item.title}</span>
                  <span className="truncate text-xs text-muted-foreground">{item.detail}</span>
                </span>
                <StatusPill tone={item.tone === 'critical' ? 'critical' : item.tone}>{item.badgeLabel}</StatusPill>
              </button>
            </li>
          ))}
        </ul>
      )}
      {footnote && <p className="mt-2 text-xs text-muted-foreground">{footnote}</p>}
    </Panel>
  )
}
