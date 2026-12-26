import { useMemo, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  PhoneCall,
  RotateCcw,
  Search,
  SearchX,
  X,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { getOverdueFollowUpDays } from '@/lib/workspace'
import { formatDisplayDate, formatLakh } from './format'
import { OverlayDialog } from './overlay-dialog'
import type {
  AttentionBadge,
  AttentionFilterCategory,
  AttentionItem,
  AttentionTone,
} from './types'

export type ActionQueueTab = 'all' | AttentionFilterCategory

const TAB_CONFIG: { value: ActionQueueTab; label: string }[] = [
  { value: 'all', label: 'All Alerts' },
  { value: 'credit-hold-overdue', label: 'Credit Hold & Overdue' },
  { value: 'inactive', label: 'Inactive Partners' },
  { value: 'dl-expiry', label: 'DL 20B/21B Expiry' },
  { value: 'unassigned', label: 'Unassigned' },
]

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

const CARD_ACCENT_CLASSES: Record<AttentionTone, string> = {
  critical: 'border-l-[3px] border-l-destructive',
  warning: 'border-l-[3px] border-l-warning',
  info: 'border-l-[3px] border-l-info',
}

interface ActionQueueDrawerProps {
  open: boolean
  items: AttentionItem[]
  assignableOwners: string[]
  resolvedCount?: number
  onClose: () => void
  onSelectItem: (item: AttentionItem) => void
  onItemAction: (item: AttentionItem) => void
  onAssignOwner: (partnerId: string, ownerName: string) => void | Promise<void>
  onLaunchCallMode: (partnerId: string) => void
  onMarkResolved: (item: AttentionItem) => void | Promise<void>
  onRestoreResolved?: () => void
}

function matchesQueueSearch(item: AttentionItem, rawQuery: string): boolean {
  const q = rawQuery.trim().toLowerCase()
  if (!q) return true
  const badgeText = (item.badges || []).map((b) => b.label).join(' ')
  return [
    item.partnerName || '',
    item.title,
    item.detail,
    item.territory || '',
    item.district || '',
    item.owner || 'Unassigned',
    item.category,
    badgeText,
  ].some((field) => field.toLowerCase().includes(q))
}

function matchesTab(item: AttentionItem, tab: ActionQueueTab): boolean {
  if (tab === 'all') return true
  return Boolean(item.filterCategories?.includes(tab))
}

export function ActionQueueDrawer({
  open,
  items,
  assignableOwners,
  resolvedCount = 0,
  onClose,
  onSelectItem,
  onItemAction,
  onAssignOwner,
  onLaunchCallMode,
  onMarkResolved,
  onRestoreResolved,
}: ActionQueueDrawerProps) {
  const [activeTab, setActiveTab] = useState<ActionQueueTab>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [assigningPartnerId, setAssigningPartnerId] = useState<string | null>(null)
  const [resolvingItemId, setResolvingItemId] = useState<string | null>(null)

  const searchFiltered = useMemo(
    () => items.filter((item) => matchesQueueSearch(item, searchQuery)),
    [items, searchQuery],
  )

  const tabCounts = useMemo(() => {
    const counts: Record<ActionQueueTab, number> = {
      all: searchFiltered.length,
      'credit-hold-overdue': 0,
      inactive: 0,
      'dl-expiry': 0,
      unassigned: 0,
    }
    for (const item of searchFiltered) {
      for (const cat of item.filterCategories || []) {
        counts[cat] += 1
      }
    }
    return counts
  }, [searchFiltered])

  const visibleItems = useMemo(
    () => searchFiltered.filter((item) => matchesTab(item, activeTab)),
    [searchFiltered, activeTab],
  )

  const handleAssign = async (partnerId: string, nextOwner: string) => {
    setAssigningPartnerId(partnerId)
    try {
      await onAssignOwner(partnerId, nextOwner)
    } finally {
      setAssigningPartnerId((curr) => (curr === partnerId ? null : curr))
    }
  }

  const handleResolve = async (item: AttentionItem) => {
    setResolvingItemId(item.id)
    try {
      await onMarkResolved(item)
    } finally {
      setResolvingItemId((curr) => (curr === item.id ? null : curr))
    }
  }

  return (
    <OverlayDialog
      open={open}
      variant="drawer"
      size="2xl"
      title={`Action Queue (${items.length})`}
      description="Consolidated franchise partner alerts, executive routing, Call Mode & resolution"
      onClose={onClose}
      footer={
        <div className="flex w-full items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <span>
              Showing <strong className="text-foreground tabular-nums">{visibleItems.length}</strong> of{' '}
              <strong className="text-foreground tabular-nums">{items.length}</strong> partner alerts
            </span>
            {resolvedCount > 0 && onRestoreResolved && (
              <button
                type="button"
                onClick={onRestoreResolved}
                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-primary hover:bg-primary/10 cursor-pointer"
                title="Restore manually resolved alerts"
              >
                <RotateCcw className="size-3" aria-hidden="true" />
                Restore {resolvedCount} resolved
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted cursor-pointer"
          >
            Done
          </button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        {/* Search Input */}
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search partner, territory, owner, or alert badge..."
            aria-label="Search action queue alerts"
            className="h-9 w-full rounded-md border border-input bg-background pl-9 pr-8 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-ring"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        {/* Filter Tabs */}
        <div
          role="tablist"
          aria-label="Filter action queue categories"
          className="flex flex-wrap gap-1.5 border-b border-border pb-3"
        >
          {TAB_CONFIG.map((tab) => {
            const isActive = activeTab === tab.value
            return (
              <button
                key={tab.value}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setActiveTab(tab.value)}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors cursor-pointer',
                  isActive
                    ? 'bg-foreground text-card'
                    : 'bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground',
                )}
              >
                <span>{tab.label}</span>
                <span
                  className={cn(
                    'rounded px-1.5 py-0.2 text-[10px] font-semibold tabular-nums',
                    isActive ? 'bg-card/20 text-card' : 'bg-background text-muted-foreground',
                  )}
                >
                  {tabCounts[tab.value]}
                </span>
              </button>
            )
          })}
        </div>

        {/* Queue List */}
        {visibleItems.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-border py-12 text-center">
            <SearchX className="size-8 text-muted-foreground/70" aria-hidden="true" />
            <p className="text-sm font-semibold text-foreground">No matching alerts in this view</p>
            <p className="max-w-sm text-xs text-muted-foreground">
              {searchQuery
                ? `No alerts match "${searchQuery}" under ${TAB_CONFIG.find((t) => t.value === activeTab)?.label}.`
                : 'All franchise partner alerts in this category have been cleared or resolved.'}
            </p>
            {(searchQuery || activeTab !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('')
                  setActiveTab('all')
                }}
                className="mt-1 rounded-md border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted cursor-pointer"
              >
                Reset filters
              </button>
            )}
          </div>
        ) : (
          <div className="flex flex-col gap-2.5">
            {visibleItems.map((item) => {
              const overdueDays = getOverdueFollowUpDays(item.dueDate)
              const isFollowUpBreached = overdueDays > 0
              const badges: AttentionBadge[] =
                item.badges && item.badges.length > 0
                  ? item.badges
                  : [{ label: item.badgeLabel, tone: item.tone }]
              const isAssigning = Boolean(item.partnerId && assigningPartnerId === item.partnerId)
              const isResolving = resolvingItemId === item.id
              const ownerOptions =
                item.owner && !assignableOwners.includes(item.owner)
                  ? [item.owner, ...assignableOwners]
                  : assignableOwners

              return (
                <article
                  key={item.id}
                  className={cn(
                    'rounded-lg border border-border bg-card p-3.5 shadow-2xs transition-colors',
                    CARD_ACCENT_CLASSES[item.tone],
                    isFollowUpBreached && 'bg-destructive-soft/20',
                  )}
                >
                  <div className="flex flex-col gap-2.5">
                    {/* Header Row: Partner Name + Territory + Overdue Amount */}
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span
                            aria-hidden="true"
                            className={cn('size-2 shrink-0 rounded-full', DOT_CLASSES[item.tone])}
                          />
                          <button
                            type="button"
                            onClick={() => {
                              onClose()
                              onSelectItem(item)
                            }}
                            className="text-left text-sm font-semibold text-foreground hover:text-primary hover:underline cursor-pointer truncate"
                          >
                            {item.partnerName || item.title}
                          </button>
                        </div>
                        <p className="mt-0.5 pl-4 text-xs text-muted-foreground">
                          {[item.district, item.territory].filter(Boolean).join(', ') || 'Territory N/A'}
                          {item.overdueAmount && item.overdueAmount > 0
                            ? ` · ${formatLakh(item.overdueAmount)} overdue`
                            : ''}
                          {item.daysSinceLastOrder === null
                            ? ' · Never ordered'
                            : typeof item.daysSinceLastOrder === 'number' && item.daysSinceLastOrder >= 30
                              ? ` · ${item.daysSinceLastOrder}d since last order`
                              : ''}
                        </p>
                      </div>

                      {item.dueDate && (
                        <div className="shrink-0 text-right text-[11px]">
                          <span className="text-muted-foreground block">Follow-up due</span>
                          <span
                            className={cn(
                              'font-semibold tabular-nums',
                              isFollowUpBreached ? 'text-destructive' : 'text-foreground',
                            )}
                          >
                            {formatDisplayDate(item.dueDate.slice(0, 10))}
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Stacked Status Badges */}
                    <div className="flex flex-wrap items-center gap-1.5 pl-4">
                      {badges.map((badge, idx) => (
                        <span
                          key={`${item.id}-drawer-badge-${idx}-${badge.label}`}
                          className={cn(
                            'inline-flex items-center whitespace-nowrap rounded px-2 py-0.5 text-[11px] font-semibold',
                            BADGE_CLASSES[badge.tone],
                          )}
                        >
                          {badge.label}
                        </span>
                      ))}
                      {isFollowUpBreached && (
                        <span className="inline-flex items-center gap-1 rounded bg-destructive/15 px-2 py-0.5 text-[11px] font-bold text-destructive">
                          <AlertTriangle className="size-3 shrink-0" aria-hidden="true" />
                          {overdueDays}d overdue
                        </span>
                      )}
                    </div>

                    {/* Detail Description */}
                    <p className="pl-4 text-xs leading-relaxed text-muted-foreground">{item.detail}</p>

                    {/* Action Bar */}
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/80 pt-2.5 pl-4">
                      <div className="flex flex-wrap items-center gap-2">
                        {item.partnerId && (
                          <div className="flex items-center gap-1.5">
                            <label
                              htmlFor={`drawer-assign-${item.id}`}
                              className="text-[11px] font-medium text-muted-foreground"
                            >
                              Exec:
                            </label>
                            <select
                              id={`drawer-assign-${item.id}`}
                              value={item.owner ?? ''}
                              disabled={isAssigning}
                              onChange={(e) => handleAssign(item.partnerId!, e.target.value)}
                              className={cn(
                                'h-7 rounded-md border px-2 text-xs font-medium transition-colors cursor-pointer focus:outline-none focus:ring-1 focus:ring-ring disabled:opacity-60',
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
                          </div>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            onClose()
                            onItemAction(item)
                          }}
                          className="inline-flex h-7 items-center rounded-md border border-border bg-background px-2.5 text-xs font-medium text-foreground hover:bg-muted cursor-pointer"
                        >
                          {item.actionLabel}
                        </button>
                      </div>

                      <div className="flex items-center gap-1.5">
                        {item.partnerId && (
                          <button
                            type="button"
                            onClick={() => {
                              onClose()
                              onLaunchCallMode(item.partnerId!)
                            }}
                            className="inline-flex h-7 items-center gap-1.5 rounded-md border border-primary/30 bg-primary/10 px-2.5 text-xs font-semibold text-primary hover:bg-primary hover:text-primary-foreground transition-colors cursor-pointer"
                          >
                            <PhoneCall className="size-3.5 shrink-0" aria-hidden="true" />
                            Call Mode
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={isResolving}
                          onClick={() => handleResolve(item)}
                          className="inline-flex h-7 items-center gap-1.5 rounded-md border border-emerald-600/30 bg-emerald-50 px-2.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-600 hover:text-white dark:border-emerald-500/35 dark:bg-emerald-950/50 dark:text-emerald-300 dark:hover:bg-emerald-600 dark:hover:text-white transition-colors disabled:opacity-50 cursor-pointer"
                        >
                          <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />
                          {isResolving ? 'Resolving...' : 'Mark Resolved'}
                        </button>
                      </div>
                    </div>
                  </div>
                </article>
              )
            })}
          </div>
        )}
      </div>
    </OverlayDialog>
  )
}
