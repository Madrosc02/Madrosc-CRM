import { useState } from 'react'
import { ChevronRight, Download, SearchX } from 'lucide-react'
import { cn } from '@/lib/utils'
import { formatDisplayDate, formatINR } from './format'
import { Panel, StatusPill, type StatusTone } from './panel'
import type { FranchisePartner, PartnerActionType, PartnerStatus } from './types'

export type PartnerStatusFilter = 'all' | PartnerStatus

const STATUS_META: Record<PartnerStatus, { label: string; tone: StatusTone }> = {
  overdue: { label: 'Overdue', tone: 'critical' },
  reactivation: { label: 'Reactivation', tone: 'warning' },
  upsell: { label: 'Upsell ready', tone: 'info' },
}

const STATUS_TABS: { value: PartnerStatusFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'overdue', label: 'Overdue' },
  { value: 'reactivation', label: 'Reactivation' },
  { value: 'upsell', label: 'Upsell ready' },
]

interface FranchiseTableProps {
  partners: FranchisePartner[]
  totalCount: number
  subtitle?: string
  statusFilter: PartnerStatusFilter
  searchQuery: string
  footnote?: string
  onStatusFilterChange: (status: PartnerStatusFilter) => void
  onRowClick: (partner: FranchisePartner) => void
  onAction: (partner: FranchisePartner, action: PartnerActionType) => void
  onExportCsv: () => void
  onClearFilters: () => void
}

export function FranchiseTable({
  partners,
  totalCount,
  subtitle,
  statusFilter,
  searchQuery,
  footnote,
  onStatusFilterChange,
  onRowClick,
  onAction,
  onExportCsv,
  onClearFilters,
}: FranchiseTableProps) {
  const [showAll, setShowAll] = useState(false)
  const visibleRows = showAll ? partners : partners.slice(0, 12)

  return (
    <Panel
      id="franchise-follow-ups"
      title="Action Queue & Accounts"
      subtitle={subtitle ?? `${totalCount} franchise partners · Prioritized by overdue collectibles`}
      bodyClassName="px-0 pb-0 md:px-0 md:pb-0"
      action={
        <button
          type="button"
          onClick={onExportCsv}
          disabled={partners.length === 0}
          className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-2.5 py-1.5 text-xs font-medium text-foreground hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
        >
          <Download className="size-3.5" aria-hidden="true" />
          Export CSV
        </button>
      }
    >
      <div
        role="tablist"
        aria-label="Filter partners by status"
        className="flex gap-1 overflow-x-auto px-4 pb-3 md:px-5"
      >
        {STATUS_TABS.map((tab) => {
          const isActive = tab.value === statusFilter
          return (
            <button
              key={tab.value}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => {
                setShowAll(false)
                onStatusFilterChange(tab.value)
              }}
              className={cn(
                'shrink-0 rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer',
                isActive ? 'bg-foreground text-card' : 'text-muted-foreground hover:bg-muted hover:text-foreground',
              )}
            >
              {tab.label}
            </button>
          )
        })}
      </div>

      {partners.length === 0 ? (
        <EmptyState searchQuery={searchQuery} onClearFilters={onClearFilters} />
      ) : (
        <>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[920px] text-left text-sm">
              <thead className="border-y border-border bg-muted/60 text-xs font-medium text-muted-foreground">
                <tr>
                  <th scope="col" className="px-5 py-2.5 font-medium">Franchise partner</th>
                  <th scope="col" className="px-3 py-2.5 font-medium">Territory</th>
                  <th scope="col" className="px-3 py-2.5 text-right font-medium">Overdue now</th>
                  <th scope="col" className="px-3 py-2.5 font-medium">Oldest overdue</th>
                  <th scope="col" className="px-3 py-2.5 text-right font-medium">Total outstanding</th>
                  <th scope="col" className="px-3 py-2.5 font-medium">Owner</th>
                  <th scope="col" className="px-3 py-2.5 font-medium">Due</th>
                  <th scope="col" className="px-3 py-2.5 font-medium">Status</th>
                  <th scope="col" className="px-5 py-2.5 font-medium">Next action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {visibleRows.map((partner) => (
                  <tr
                    key={partner.id}
                    onClick={() => onRowClick(partner)}
                    className="cursor-pointer transition-colors hover:bg-muted/50"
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
                        <span className="text-xs text-muted-foreground">{partnerMeta(partner)}</span>
                      </button>
                    </td>
                    <td className="px-3 py-3 text-foreground/80">
                      <div className="flex flex-col">
                        <span>{partner.territory}</span>
                        <span className="text-[11px] text-muted-foreground">{partner.daysSinceLastOrder}d since order</span>
                      </div>
                    </td>
                    <td
                      className={cn(
                        'px-3 py-3 text-right font-semibold tabular-nums',
                        partner.overdueAmount > 0 ? 'text-destructive' : 'text-muted-foreground',
                      )}
                    >
                      {partner.overdueAmount > 0 ? formatINR(partner.overdueAmount) : '—'}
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
                        <span className="rounded bg-warning-soft px-1.5 py-0.5 text-[11px] font-medium text-warning">
                          Unassigned
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3 text-xs text-muted-foreground tabular-nums">
                      {partner.nextDueDate ? formatDisplayDate(partner.nextDueDate.slice(0, 10)) : '—'}
                    </td>
                    <td className="px-3 py-3">
                      <StatusPill tone={STATUS_META[partner.status].tone}>{STATUS_META[partner.status].label}</StatusPill>
                    </td>
                    <td className="px-5 py-3">
                      <ActionLink partner={partner} onAction={onAction} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ul className="flex flex-col divide-y divide-border border-t border-border md:hidden">
            {visibleRows.map((partner) => (
              <li key={partner.id} className="flex flex-col gap-3 px-4 py-4">
                <button
                  type="button"
                  onClick={() => onRowClick(partner)}
                  className="flex items-start justify-between gap-3 text-left"
                >
                  <span className="flex min-w-0 flex-col">
                    <span className="font-semibold text-foreground">{partner.name}</span>
                    <span className="text-xs text-muted-foreground">{partnerMeta(partner)}</span>
                  </span>
                  <StatusPill tone={STATUS_META[partner.status].tone}>{STATUS_META[partner.status].label}</StatusPill>
                </button>
                <dl className="grid grid-cols-3 gap-2 text-xs">
                  <div className="flex flex-col gap-0.5">
                    <dt className="text-muted-foreground">Overdue now</dt>
                    <dd className={cn('font-semibold tabular-nums', partner.overdueAmount > 0 ? 'text-destructive' : 'text-foreground')}>
                      {partner.overdueAmount > 0 ? formatINR(partner.overdueAmount) : '—'}
                    </dd>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <dt className="text-muted-foreground">Total outst.</dt>
                    <dd className="font-medium tabular-nums text-foreground">{formatINR(partner.outstanding)}</dd>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <dt className="text-muted-foreground">Owner</dt>
                    <dd className="font-medium text-foreground">{partner.owner ?? 'Unassigned'}</dd>
                  </div>
                </dl>
                <ActionLink partner={partner} onAction={onAction} />
              </li>
            ))}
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

function partnerMeta(partner: FranchisePartner) {
  return partner.tier ? `${partner.contactName || 'Primary'} · ${partner.tier}` : partner.contactName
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

function EmptyState({ searchQuery, onClearFilters }: { searchQuery: string; onClearFilters: () => void }) {
  return (
    <div className="flex flex-col items-center gap-3 border-t border-border px-4 py-12 text-center">
      <span className="flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <SearchX className="size-5" aria-hidden="true" />
      </span>
      <div className="flex flex-col gap-1">
        <p className="text-sm font-semibold text-foreground">No partners match these filters</p>
        <p className="text-pretty text-xs text-muted-foreground">
          {searchQuery ? `Nothing found for "${searchQuery}". ` : ''}Try a different territory, status or search term.
        </p>
      </div>
      <button
        type="button"
        onClick={onClearFilters}
        className="rounded-md border border-border px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted cursor-pointer"
      >
        Clear filters
      </button>
    </div>
  )
}
