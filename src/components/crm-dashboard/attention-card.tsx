import { useState } from 'react'
import { AlertTriangle, ChevronRight, PhoneCall } from 'lucide-react'
import { cn } from '@/lib/utils'
import { getOverdueFollowUpDays } from '@/lib/workspace'
import { formatDisplayDate } from './format'
import { Panel } from './panel'
import type { AttentionBadge, AttentionItem, AttentionTone } from './types'

const DOT_CLASSES: Record<AttentionTone, string> = {
  critical: 'bg-destructive',
  warning: 'bg-warning',
  info: 'bg-info',
}

const BADGE_CLASSES: Record<AttentionTone, string> = {
  critical: 'bg-destructive-soft text-destructive',
  warning: 'bg-warning-soft text-warning',
  info: 'bg-info-soft text-info',
}

interface AttentionCardProps {
  items: AttentionItem[]
  totalAlertCount?: number
  assignableOwners: string[]
  onViewAll?: () => void
  onItemAction: (item: AttentionItem) => void
  onSelectItem?: (item: AttentionItem) => void
  onAssignOwner: (partnerId: string, ownerName: string) => void | Promise<void>
  onLaunchCallMode: (partnerId: string) => void
}

export function AttentionCard({
  items,
  totalAlertCount,
  assignableOwners,
  onViewAll,
  onItemAction,
  onSelectItem,
  onAssignOwner,
  onLaunchCallMode,
}: AttentionCardProps) {
  const [assigningPartnerId, setAssigningPartnerId] = useState<string | null>(null)
  const effectiveCount = totalAlertCount ?? items.length

  const handleInlineAssign = async (partnerId: string, nextOwner: string) => {
    setAssigningPartnerId(partnerId)
    try {
      await onAssignOwner(partnerId, nextOwner)
    } finally {
      setAssigningPartnerId((curr) => (curr === partnerId ? null : curr))
    }
  }

  return (
    <Panel
      id="needs-attention"
      title="Needs attention"
      subtitle="Prioritized unique partners · Scroll for more"
      className="h-full lg:absolute lg:inset-0"
      headerClassName="shrink-0 rounded-t-lg border-b border-rose-200 bg-rose-100/70 pb-3.5 dark:border-rose-800/45 dark:bg-rose-950/35"
      bodyClassName="flex-1 min-h-0 overflow-hidden pt-2 pb-2.5"
      action={
        onViewAll ? (
          <button
            type="button"
            onClick={onViewAll}
            className="inline-flex items-center gap-0.5 text-xs font-semibold text-primary hover:underline cursor-pointer shrink-0"
          >
            View all ({effectiveCount})
            <ChevronRight className="size-3.5" aria-hidden="true" />
          </button>
        ) : undefined
      }
    >
      {items.length === 0 ? (
        <div className="flex flex-1 items-center justify-center py-6">
          <p className="text-center text-sm text-muted-foreground">No active commercial blockers or overdue items.</p>
        </div>
      ) : (
        <ul
          aria-label="Needs attention partner queue"
          className="relative flex-1 min-h-0 max-h-[300px] lg:max-h-none divide-y divide-border overflow-y-auto overscroll-contain scroll-smooth pr-1"
        >
          {items.map((item) => {
            const overdueDays = getOverdueFollowUpDays(item.dueDate)
            const isFollowUpBreached = overdueDays > 0
            const badges: AttentionBadge[] =
              item.badges && item.badges.length > 0
                ? item.badges
                : [{ label: item.badgeLabel, tone: item.tone }]
            const visibleBadges = badges.slice(0, 3)
            const extraBadgeCount = Math.max(0, badges.length - visibleBadges.length)
            const isAssigning = Boolean(item.partnerId && assigningPartnerId === item.partnerId)
            const ownerOptions =
              item.owner && !assignableOwners.includes(item.owner)
                ? [item.owner, ...assignableOwners]
                : assignableOwners

            return (
              <li
                key={item.id}
                className={cn(
                  'py-2 first:pt-1 last:pb-1 transition-colors',
                  isFollowUpBreached && 'rounded-md bg-destructive-soft/30 px-2',
                )}
              >
                <div className="flex flex-col gap-1">
                  {/* Top Row: Partner Name + Inline Executive Assignment + Call Mode */}
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => (onSelectItem ? onSelectItem(item) : onItemAction(item))}
                      className="flex min-w-0 flex-1 items-center gap-1.5 text-left group cursor-pointer"
                    >
                      <span
                        aria-hidden="true"
                        className={cn('size-1.5 shrink-0 rounded-full', DOT_CLASSES[item.tone])}
                      />
                      <span className="text-[13px] font-semibold text-foreground group-hover:text-primary transition-colors truncate">
                        {item.partnerName || item.title}
                      </span>
                    </button>

                    {item.partnerId && (
                      <div
                        className="flex shrink-0 items-center gap-1"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <label className="sr-only" htmlFor={`assign-${item.id}`}>
                          Assign executive for {item.partnerName || item.title}
                        </label>
                        <select
                          id={`assign-${item.id}`}
                          value={item.owner ?? ''}
                          disabled={isAssigning}
                          onChange={(e) => handleInlineAssign(item.partnerId!, e.target.value)}
                          title="Assign executive owner"
                          className={cn(
                            'h-6 max-w-[104px] rounded border px-1.5 text-[11px] font-medium transition-colors cursor-pointer focus:outline-none focus:ring-1 focus:ring-ring disabled:opacity-60',
                            item.owner
                              ? 'border-border bg-background text-foreground hover:bg-muted/60'
                              : 'border-destructive/40 bg-destructive-soft/60 text-destructive font-semibold hover:bg-destructive-soft',
                          )}
                        >
                          <option value="">Unassigned</option>
                          {ownerOptions.map((exec) => (
                            <option key={exec} value={exec}>
                              {exec}
                            </option>
                          ))}
                        </select>

                        <button
                          type="button"
                          onClick={() => onLaunchCallMode(item.partnerId!)}
                          title="Launch Call Mode with this partner"
                          className="inline-flex h-6 items-center gap-1 rounded border border-primary/25 bg-primary/10 px-1.5 text-[11px] font-semibold text-primary hover:bg-primary hover:text-primary-foreground transition-colors cursor-pointer"
                        >
                          <PhoneCall className="size-3 shrink-0" aria-hidden="true" />
                          <span className="hidden sm:inline">Call</span>
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Middle Row: Stacked Status Badges + SLA Breach Chip */}
                  <div className="flex flex-wrap items-center gap-1 pl-3">
                    {visibleBadges.map((badge, idx) => (
                      <span
                        key={`${item.id}-badge-${idx}-${badge.label}`}
                        className={cn(
                          'inline-flex items-center whitespace-nowrap rounded px-1.5 py-0.5 text-[10px] font-semibold leading-none',
                          BADGE_CLASSES[badge.tone],
                        )}
                      >
                        {badge.label}
                      </span>
                    ))}
                    {extraBadgeCount > 0 && (
                      <span className="inline-flex items-center rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold leading-none text-muted-foreground">
                        +{extraBadgeCount}
                      </span>
                    )}
                    {isFollowUpBreached && (
                      <span className="inline-flex items-center gap-0.5 rounded bg-destructive/15 px-1.5 py-0.5 text-[10px] font-bold leading-none text-destructive">
                        <AlertTriangle className="size-2.5 shrink-0" aria-hidden="true" />
                        {overdueDays}d overdue
                      </span>
                    )}
                  </div>

                  {/* Bottom Row: Detail + Quick Action / Due Date */}
                  <div className="flex items-center justify-between gap-2 pl-3 text-[11px] text-muted-foreground">
                    <span className="min-w-0 flex-1 truncate" title={item.detail}>
                      {item.detail}
                      {item.dueDate ? ` · Due ${formatDisplayDate(item.dueDate.slice(0, 10))}` : ''}
                    </span>
                    <button
                      type="button"
                      onClick={() => onItemAction(item)}
                      className="shrink-0 font-semibold text-primary hover:underline cursor-pointer whitespace-nowrap"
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
