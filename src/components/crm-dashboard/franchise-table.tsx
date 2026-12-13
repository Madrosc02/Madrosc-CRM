import { useState } from 'react'
import { AlertTriangle, ChevronRight, Download, SearchX, Sparkles, TrendingDown, TrendingUp } from 'lucide-react'
import { cn } from '@/lib/utils'
import { getOverdueFollowUpDays } from '@/lib/workspace'
import { formatDisplayDate, formatINR, formatLakh } from './format'
import { Panel, StatusPill, type StatusTone } from './panel'
import type { FranchisePartner, PartnerActionType, PartnerStatus, WorklistTab } from './types'

const STATUS_META: Record<PartnerStatus, { label: string; tone: StatusTone }> = {
  overdue: { label: 'Overdue', tone: 'critical' },
  reactivation: { label: 'Reactivation', tone: 'warning' },
  upsell: { label: 'Upsell ready', tone: 'info' },
}

const TIER_PILL_CLASSES: Record<string, string> = {
  Platinum: 'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200/70 dark:bg-indigo-950/50 dark:text-indigo-300 dark:ring-indigo-800/50',
  Gold: 'bg-amber-50 text-amber-700 ring-1 ring-amber-200/70 dark:bg-amber-950/50 dark:text-amber-300 dark:ring-amber-800/50',
  Silver: 'bg-slate-100 text-slate-700 ring-1 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700',
  Bronze: 'bg-orange-50 text-orange-700 ring-1 ring-orange-200/70 dark:bg-orange-950/40 dark:text-orange-300 dark:ring-orange-800/40',
  Dead: 'bg-rose-50 text-rose-700 ring-1 ring-rose-200/70 dark:bg-rose-950/40 dark:text-rose-300 dark:ring-rose-800/40',
}

function getRowAccentClass(partner: FranchisePartner, isFollowUpBreached: boolean): string {
  if (partner.status === 'overdue' || isFollowUpBreached) return 'border-l-[3px] border-l-rose-500'
  if (partner.status === 'reactivation') return 'border-l-[3px] border-l-amber-400'
  return 'border-l-[3px] border-l-emerald-500'
}

export interface WorklistCounts {
  'needs-action': number
  'my-work': number
  unassigned: number
  'past-due': number
  cooling: number
  all: number
}

interface FranchiseTableProps {
  partners: FranchisePartner[]
  counts: WorklistCounts
  activeTab: WorklistTab
  subtitle?: string
  searchQuery: string
  footnote?: string
  isRouting?: boolean
  onTabChange: (tab: WorklistTab) => void
  onRowClick: (partner: FranchisePartner) => void
  onAction: (partner: FranchisePartner, action: PartnerActionType) => void
  onAutoRouteUnassigned?: () => void
  onExportCsv: () => void
  onClearFilters: () => void
}

export function FranchiseTable({
  partners,
  counts,
  activeTab,
  subtitle,
  searchQuery,
  footnote,
  isRouting = false,
  onTabChange,
  onRowClick,
  onAction,
  onAutoRouteUnassigned,
  onExportCsv,
  onClearFilters,
}: FranchiseTableProps) {
  const [showAll, setShowAll] = useState(false)
  const visibleRows = showAll ? partners : partners.slice(0, 12)

  const tabs: { value: WorklistTab; label: string; count: number }[] = [
    { value: 'needs-action', label: 'Needs action', count: counts['needs-action'] },
    { value: 'my-work', label: 'My work', count: counts['my-work'] },
    { value: 'unassigned', label: 'Unassigned', count: counts.unassigned },
    { value: 'past-due', label: 'Past due', count: counts['past-due'] },
    { value: 'cooling', label: 'Silent churn', count: counts.cooling },
    { value: 'all', label: 'All accounts', count: counts.all },
  ]

  return (
    <Panel
      id="franchise-follow-ups"
      title="Action Queue"
      subtitle={subtitle ?? 'Prioritized by overdue collectibles & commercial blockers'}
      headerClassName="rounded-t-lg border-b border-amber-200 bg-amber-50/80 pb-3.5 dark:border-amber-800/45 dark:bg-amber-950/35"
      bodyClassName="px-0 pb-0 pt-3 md:px-0 md:pb-0"
      action={
        <div className="flex flex-wrap items-center gap-2">
          {onAutoRouteUnassigned && counts.unassigned > 0 && activeTab === 'unassigned' && (
            <button
              type="button"
              disabled={isRouting}
              onClick={onAutoRouteUnassigned}
              className="inline-flex items-center gap-1.5 rounded-md bg-primary px-2.5 py-1.5 text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-60 cursor-pointer"
            >
              <Sparkles className="size-3.5" aria-hidden="true" />
              {isRouting ? 'Routing…' : `Auto-route (${counts.unassigned})`}
            </button>
          )}
          <button
            type="button"
            onClick={onExportCsv}
            disabled={partners.length === 0}
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-2.5 py-1.5 text-xs font-medium text-foreground hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
          >
            <Download className="size-3.5" aria-hidden="true" />
            Export CSV
          </button>
        </div>
      }
    >
      <div
        role="tablist"
        aria-label="Filter action queue"
        className="flex gap-1.5 overflow-x-auto px-4 pb-3 md:px-5"
      >
        {tabs.map((tab) => {
          const isActive = tab.value === activeTab
          return (
            <button
              key={tab.value}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => {
                setShowAll(false)
                onTabChange(tab.value)
              }}
              className={cn(
                'inline-flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer',
                isActive ? 'bg-foreground text-card' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
              )}
            >
              <span>{tab.label}</span>
              <span
                className={cn(
                  'rounded px-1.5 py-0.2 text-[10px] font-semibold tabular-nums',
                  isActive ? 'bg-card/20 text-card' : 'bg-muted text-muted-foreground',
                )}
              >
                {tab.count}
              </span>
            </button>
          )
        })}
      </div>

      {partners.length === 0 ? (
        <EmptyState searchQuery={searchQuery} activeTab={activeTab} onClearFilters={onClearFilters} />
      ) : (
        <>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[920px] text-left text-sm">
              <thead className="border-y border-border bg-muted/60 text-xs font-medium text-muted-foreground">
                <tr>
                  <th scope="col" className="px-5 py-2.5 font-medium">Franchise partner</th>
                  <th scope="col" className="px-3 py-2.5 font-medium">Territory</th>
                  <th scope="col" className="px-3 py-2.5 font-medium">3M Trajectory</th>
                  <th scope="col" className="px-3 py-2.5 text-right font-medium">Overdue now</th>
                  <th scope="col" className="px-3 py-2.5 font-medium">Oldest overdue</th>
                  <th scope="col" className="px-3 py-2.5 text-right font-medium">Total outstanding</th>
                  <th scope="col" className="px-3 py-2.5 font-medium">Owner</th>
                  <th scope="col" className="px-3 py-2.5 font-medium">Follow-up due</th>
                  <th scope="col" className="px-3 py-2.5 font-medium">Status</th>
                  <th scope="col" className="px-5 py-2.5 font-medium">Next action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {visibleRows.map((partner) => {
                  const followUpOverdueDays = getOverdueFollowUpDays(partner.nextDueDate)
                  const isFollowUpBreached = followUpOverdueDays > 0
                  return (
                  <tr
                    key={partner.id}
                    onClick={() => onRowClick(partner)}
                    className={cn(
                      'cursor-pointer transition-colors hover:bg-muted/50',
                      getRowAccentClass(partner, isFollowUpBreached),
                    )}
                  >
                    <td className="px-5 py-3">
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation()
                          onRowClick(partner)
                        }}
                        className="flex flex-col text-left focus-visible:outline-2 focus-visible:outline-primary cursor-pointer"
                      >
                        <span className="font-semibold text-foreground">{partner.name}</span>
                        <PartnerMetaLine partner={partner} />
                      </button>
                    </td>
                    <td className="px-3 py-3 text-foreground/80">
                      <div className="flex flex-col">
                        <span>{partner.territory}</span>
                        <span className="text-[11px] text-muted-foreground">{partner.daysSinceLastOrder}d since order</span>
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      <TrajectorySparkline partner={partner} />
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      {partner.overdueAmount > 0 ? (
                        <span className="inline-flex items-center rounded-md bg-rose-50 px-2 py-0.5 text-xs font-semibold text-rose-700 ring-1 ring-rose-200/70 dark:bg-rose-950/50 dark:text-rose-300 dark:ring-rose-800/50">
                          {formatINR(partner.overdueAmount)}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-3 py-3 text-xs text-foreground/80 tabular-nums">
                      {partner.oldestOverdueInvoiceNo ? (
                        <div className="flex flex-col">
                          <span className="font-medium text-foreground">{partner.oldestOverdueInvoiceNo}</span>
                          <span className="text-[11px] text-destructive">{partner.oldestOverdueDays ?? 0}d overdue</span>
                        </div>
                      ) : partner.overdueAmount > 0 ? (
                        <span className="text-muted-foreground">Balance &gt;30d</span>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-3 py-3 text-right font-medium tabular-nums text-foreground">
                      {formatINR(partner.outstanding)}
                    </td>
                    <td className="px-3 py-3 text-xs">
                      {partner.owner ? (
                        <span className="font-medium text-foreground">{partner.owner}</span>
                      ) : (
                        <span className="rounded bg-destructive-soft px-1.5 py-0.5 text-[11px] font-semibold text-destructive">
                          Unassigned
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3 text-xs tabular-nums">
                      {partner.nextDueDate ? (
                        isFollowUpBreached ? (
                          <div className="flex flex-col gap-0.5">
                            <span className="inline-flex items-center gap-1 font-semibold text-destructive">
                              <AlertTriangle className="size-3 shrink-0" aria-hidden="true" />
                              {formatDisplayDate(partner.nextDueDate.slice(0, 10))}
                            </span>
                            <span className="text-[10px] font-bold uppercase tracking-wide text-destructive">
                              {followUpOverdueDays}d SLA breach
                            </span>
                          </div>
                        ) : (
                          <span className="text-muted-foreground">
                            {formatDisplayDate(partner.nextDueDate.slice(0, 10))}
                          </span>
                        )
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      <StatusPill tone={STATUS_META[partner.status].tone}>{STATUS_META[partner.status].label}</StatusPill>
                    </td>
                    <td className="px-5 py-3">
                      <ActionLink partner={partner} onAction={onAction} />
                    </td>
                  </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          <ul className="flex flex-col divide-y divide-border border-t border-border md:hidden">
            {visibleRows.map((partner) => {
              const followUpOverdueDays = getOverdueFollowUpDays(partner.nextDueDate)
              const isFollowUpBreached = followUpOverdueDays > 0
              return (
              <li
                key={partner.id}
                className={cn(
                  'flex flex-col gap-3 px-4 py-4',
                  getRowAccentClass(partner, isFollowUpBreached),
                )}
              >
                <button
                  type="button"
                  onClick={() => onRowClick(partner)}
                  className="flex items-start justify-between gap-3 text-left"
                >
                  <span className="flex min-w-0 flex-col">
                    <span className="font-semibold text-foreground">{partner.name}</span>
                    <PartnerMetaLine partner={partner} />
                  </span>
                  <StatusPill tone={STATUS_META[partner.status].tone}>{STATUS_META[partner.status].label}</StatusPill>
                </button>
                <dl className="grid grid-cols-3 gap-2 text-xs">
                  <div className="flex flex-col gap-0.5">
                    <dt className="text-muted-foreground">Overdue now</dt>
                    <dd className="tabular-nums">
                      {partner.overdueAmount > 0 ? (
                        <span className="inline-flex items-center rounded bg-rose-50 px-1.5 py-0.5 text-[11px] font-semibold text-rose-700 ring-1 ring-rose-200/70 dark:bg-rose-950/50 dark:text-rose-300 dark:ring-rose-800/50">
                          {formatINR(partner.overdueAmount)}
                        </span>
                      ) : (
                        <span className="font-semibold text-foreground">—</span>
                      )}
                    </dd>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <dt className="text-muted-foreground">Follow-up due</dt>
                    <dd className={cn('font-medium tabular-nums', isFollowUpBreached ? 'text-destructive font-semibold' : 'text-foreground')}>
                      {partner.nextDueDate ? (
                        <>
                          {formatDisplayDate(partner.nextDueDate.slice(0, 10))}
                          {isFollowUpBreached ? ` (${followUpOverdueDays}d late)` : ''}
                        </>
                      ) : (
                        '—'
                      )}
                    </dd>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <dt className="text-muted-foreground">Owner</dt>
                    <dd className={cn('font-medium', partner.owner ? 'text-foreground' : 'text-destructive font-semibold')}>
                      {partner.owner ?? 'Unassigned'}
                    </dd>
                  </div>
                </dl>
                <TrajectorySparkline partner={partner} />
                <ActionLink partner={partner} onAction={onAction} />
              </li>
              )
            })}
          </ul>

          {partners.length > 12 && (
            <div className="flex items-center justify-between border-t border-border px-4 py-2.5 md:px-5">
              <span className="text-xs text-muted-foreground">
                Showing {visibleRows.length} of {partners.length} matching partners
              </span>
              <button
                type="button"
                onClick={() => setShowAll((prev) => !prev)}
                className="text-xs font-semibold text-primary hover:underline cursor-pointer"
              >
                {showAll ? 'Show fewer' : `View all ${partners.length}`}
              </button>
            </div>
          )}
        </>
      )}

      {footnote && (
        <p className="border-t border-border px-4 py-3 text-xs text-muted-foreground md:px-5">{footnote}</p>
      )}
    </Panel>
  )
}

function TrajectorySparkline({ partner }: { partner: FranchisePartner }) {
  const pts = partner.monthlyTrajectory
  const maxVal = Math.max(1, ...pts.map((p) => p.amount))
  const delta = partner.momDeltaPct

  return (
    <div className="flex items-center gap-2.5">
      <div
        className="flex h-6 items-end gap-0.5"
        title={pts.map((p) => `${p.label}: ${formatLakh(p.amount)}`).join(' · ')}
      >
        {pts.map((pt) => {
          const pct = Math.max(pt.amount > 0 ? 18 : 6, Math.round((pt.amount / maxVal) * 100))
          return (
            <span
              key={pt.label}
              className={cn(
                'w-2 rounded-t-[2px] transition-all',
                pt.amount === 0
                  ? 'bg-muted-foreground/25'
                  : pt.isPartial
                    ? partner.isSilentChurnRisk
                      ? 'bg-destructive/80'
                      : 'bg-primary'
                    : 'bg-chart-1/75',
              )}
              style={{ height: `${pct}%` }}
            />
          )
        })}
      </div>
      <div className="flex flex-col leading-tight">
        {delta !== null ? (
          <span
            className={cn(
              'inline-flex items-center gap-0.5 text-[11px] font-semibold tabular-nums',
              delta <= -25 ? 'text-destructive' : delta < 0 ? 'text-warning' : 'text-primary',
            )}
          >
            {delta >= 0 ? (
              <TrendingUp className="size-3 shrink-0" aria-hidden="true" />
            ) : (
              <TrendingDown className="size-3 shrink-0" aria-hidden="true" />
            )}
            {delta >= 0 ? `+${delta}%` : `${delta}%`}
          </span>
        ) : (
          <span className="text-[11px] text-muted-foreground">No baseline</span>
        )}
        <span className="text-[10px] text-muted-foreground tabular-nums">
          {partner.isSilentChurnRisk ? 'Silent churn' : `Avg ${formatLakh(partner.avg6MoSales)}`}
        </span>
      </div>
    </div>
  )
}

function PartnerMetaLine({ partner }: { partner: FranchisePartner }) {
  const contact = partner.contactName || 'Primary'
  return (
    <span className="mt-0.5 inline-flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
      <span>{contact}</span>
      {partner.tier && (
        <span
          className={cn(
            'inline-flex items-center rounded px-1.5 py-0.2 text-[10px] font-semibold leading-4',
            TIER_PILL_CLASSES[partner.tier] ?? 'bg-muted text-muted-foreground',
          )}
        >
          {partner.tier}
        </span>
      )}
    </span>
  )
}

function ActionLink({
  partner,
  onAction,
}: {
  partner: FranchisePartner
  onAction: (partner: FranchisePartner, action: PartnerActionType) => void
}) {
  return (
    <button
      type="button"
      onClick={(event) => {
        event.stopPropagation()
        onAction(partner, partner.nextAction.type)
      }}
      className="inline-flex items-center gap-1 self-start text-sm font-semibold text-primary hover:underline focus-visible:outline-2 focus-visible:outline-primary cursor-pointer whitespace-nowrap"
    >
      {partner.nextAction.label}
      <ChevronRight className="size-3.5" aria-hidden="true" />
      <span className="sr-only">for {partner.name}</span>
    </button>
  )
}

function EmptyState({
  searchQuery,
  activeTab,
  onClearFilters,
}: {
  searchQuery: string
  activeTab: WorklistTab
  onClearFilters: () => void
}) {
  return (
    <div className="flex flex-col items-center gap-3 border-t border-border px-4 py-10 text-center">
      <span className="flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <SearchX className="size-5" aria-hidden="true" />
      </span>
      <div className="flex flex-col gap-1">
        <p className="text-sm font-semibold text-foreground">
          {activeTab === 'my-work'
            ? 'No accounts assigned to you in this scope'
            : activeTab === 'unassigned'
              ? 'No unassigned accounts'
              : activeTab === 'cooling'
                ? 'No cooling or silent-churn accounts detected'
                : 'No partners match this worklist filter'}
        </p>
        <p className="text-pretty text-xs text-muted-foreground">
          {searchQuery ? `Nothing found for "${searchQuery}". ` : ''}Switch to All accounts or clear filters to browse the full portfolio.
        </p>
      </div>
      <button
        type="button"
        onClick={onClearFilters}
        className="rounded-md border border-border px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted cursor-pointer"
      >
        Show All accounts
      </button>
    </div>
  )
}
