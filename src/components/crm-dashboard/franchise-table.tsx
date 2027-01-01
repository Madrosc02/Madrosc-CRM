import { useMemo, useState } from 'react'
import {
  AlertTriangle,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Download,
  MessageCircle,
  PhoneCall,
  SearchX,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { formatOrderRecency } from '@/lib/orderRecency'
import { getOverdueFollowUpDays } from '@/lib/workspace'
import {
  formatCleanTerritoryLabel,
  type ZeroBilledSegment,
  type ZeroBilledSortPreset,
  type ZeroBilledSummary,
} from '@/lib/zeroBilledHelpers'
import { buildWhatsAppUrl } from '../../utils'
import { formatDisplayDate, formatINR, formatLakh } from './format'
import { Panel, StatusPill, type StatusTone } from './panel'
import type { FranchisePartner, PartnerActionType, PartnerStatus, WorklistTab } from './types'

const STATUS_META: Record<PartnerStatus, { label: string; tone: StatusTone }> = {
  overdue: { label: 'Overdue', tone: 'critical' },
  reactivation: { label: 'Reactivation', tone: 'warning' },
  cooling: { label: 'Slipping', tone: 'warning' },
  onboarding: { label: 'Onboarding', tone: 'neutral' },
  active: { label: 'Active', tone: 'success' },
  upsell: { label: 'Upsell ready', tone: 'info' },
}

const TIER_PILL_CLASSES: Record<string, string> = {
  Platinum: 'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200/70 dark:bg-indigo-950/50 dark:text-indigo-300 dark:ring-indigo-800/50',
  Gold: 'bg-amber-50 text-amber-700 ring-1 ring-amber-200/70 dark:bg-amber-950/50 dark:text-amber-300 dark:ring-amber-800/50',
  Silver: 'bg-slate-100 text-slate-700 ring-1 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700',
  Bronze: 'bg-orange-50 text-orange-700 ring-1 ring-orange-200/70 dark:bg-orange-950/40 dark:text-orange-300 dark:ring-orange-800/40',
  Dead: 'bg-rose-50 text-rose-700 ring-1 ring-rose-200/70 dark:bg-rose-950/40 dark:text-rose-300 dark:ring-rose-800/40',
}

type SortField = 'default' | 'name' | 'trend' | 'overdue' | 'outstanding' | 'followup'

function getRowAccentClass(partner: FranchisePartner, isFollowUpBreached: boolean): string {
  if (partner.status === 'overdue' || isFollowUpBreached) return 'border-l-[3px] border-l-rose-500'
  if (partner.status === 'reactivation' || partner.status === 'cooling') return 'border-l-[3px] border-l-amber-400'
  if (partner.status === 'onboarding') return 'border-l-[3px] border-l-slate-300 dark:border-l-slate-700'
  return 'border-l-[3px] border-l-emerald-500'
}

export interface WorklistCounts {
  'needs-action': number
  'my-work': number
  unassigned: number
  'overdue-ar': number
  'past-due': number
  cooling: number
  'zero-billed': number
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
  embedded?: boolean
  assignableOwners?: string[]
  zeroBilledSummary?: ZeroBilledSummary
  zeroBilledSegment?: ZeroBilledSegment
  onZeroBilledSegmentChange?: (seg: ZeroBilledSegment) => void
  zeroBilledSort?: ZeroBilledSortPreset
  onZeroBilledSortChange?: (sort: ZeroBilledSortPreset) => void
  currentMonthLabel?: string
  prevMonthLabel?: string
  dayOfMonth?: number
  onBulkAssignOwner?: (partnerIds: string[], ownerName: string) => Promise<void>
  onTabChange: (tab: WorklistTab) => void
  onRowClick: (partner: FranchisePartner) => void
  onAction: (partner: FranchisePartner, action: PartnerActionType) => void
  onLaunchCallMode?: (partnerId: string) => void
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
  embedded = false,
  assignableOwners = [],
  zeroBilledSummary,
  zeroBilledSegment = 'all',
  onZeroBilledSegmentChange,
  zeroBilledSort = 'risk',
  onZeroBilledSortChange,
  currentMonthLabel = 'This Month',
  prevMonthLabel = 'Last Month',
  dayOfMonth = 15,
  onBulkAssignOwner,
  onTabChange,
  onRowClick,
  onAction,
  onLaunchCallMode,
  onAutoRouteUnassigned,
  onExportCsv,
  onClearFilters,
}: FranchiseTableProps) {
  const [sortField, setSortField] = useState<SortField>('default')
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc')
  const [pageSize, setPageSize] = useState<number>(25)
  const [page, setPage] = useState<number>(1)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [bulkOwner, setBulkOwner] = useState<string>('')
  const [isBulkApplying, setIsBulkApplying] = useState(false)

  const handleSort = (field: SortField) => {
    setPage(1)
    if (sortField === field) {
      setSortDir((prev) => (prev === 'desc' ? 'asc' : 'desc'))
    } else {
      setSortField(field)
      setSortDir(field === 'name' || field === 'followup' ? 'asc' : 'desc')
    }
  }

  const sortedPartners = useMemo(() => {
    if (sortField === 'default') return partners
    const dir = sortDir === 'asc' ? 1 : -1
    return [...partners].sort((a, b) => {
      if (sortField === 'name') return a.name.localeCompare(b.name) * dir
      if (sortField === 'overdue') return (a.overdueAmount - b.overdueAmount) * dir
      if (sortField === 'outstanding') return (a.outstanding - b.outstanding) * dir
      if (sortField === 'trend') {
        const av = a.momDeltaPct ?? -9999
        const bv = b.momDeltaPct ?? -9999
        return (av - bv) * dir
      }
      if (sortField === 'followup') {
        const at = a.nextDueDate ? new Date(a.nextDueDate).getTime() : Number.MAX_SAFE_INTEGER
        const bt = b.nextDueDate ? new Date(b.nextDueDate).getTime() : Number.MAX_SAFE_INTEGER
        return (at - bt) * dir
      }
      return 0
    })
  }, [partners, sortField, sortDir])

  const totalPages = pageSize === 0 ? 1 : Math.max(1, Math.ceil(sortedPartners.length / pageSize))
  const safePage = Math.min(page, totalPages)
  const visibleRows = useMemo(() => {
    if (pageSize === 0) return sortedPartners
    const start = (safePage - 1) * pageSize
    return sortedPartners.slice(start, start + pageSize)
  }, [sortedPartners, safePage, pageSize])

  const allVisibleSelected =
    visibleRows.length > 0 && visibleRows.every((r) => selectedIds.includes(r.id))
  const showOwnerColumn = assignableOwners.length > 1 || counts.unassigned > 0

  const toggleSelectAll = () => {
    if (allVisibleSelected) {
      setSelectedIds([])
    } else {
      setSelectedIds(visibleRows.map((r) => r.id))
    }
  }

  const toggleRowSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  const handleBulkApply = async () => {
    if (!onBulkAssignOwner || !bulkOwner || selectedIds.length === 0) return
    setIsBulkApplying(true)
    try {
      await onBulkAssignOwner(selectedIds, bulkOwner)
      setSelectedIds([])
      setBulkOwner('')
    } finally {
      setIsBulkApplying(false)
    }
  }

  const tabs: { value: WorklistTab; label: string; count: number }[] = [
    { value: 'needs-action', label: 'Needs action', count: counts['needs-action'] },
    { value: 'overdue-ar', label: 'Overdue ₹', count: counts['overdue-ar'] },
    { value: 'past-due', label: 'Late calls', count: counts['past-due'] },
    { value: 'cooling', label: 'Silent churn', count: counts.cooling },
    { value: 'zero-billed', label: 'Zero-billed MTD', count: counts['zero-billed'] },
    { value: 'my-work', label: 'My work', count: counts['my-work'] },
    { value: 'unassigned', label: 'Unassigned', count: counts.unassigned },
    { value: 'all', label: 'All accounts', count: counts.all },
  ]

  const SortHeader = ({ field, label, align = 'left' }: { field: SortField; label: string; align?: 'left' | 'right' }) => {
    const active = sortField === field
    return (
      <button
        type="button"
        onClick={() => handleSort(field)}
        className={cn(
          'inline-flex items-center gap-1 uppercase tracking-wider font-semibold cursor-pointer hover:text-[#0F1E3D] dark:hover:text-white',
          align === 'right' && 'justify-end w-full',
          active && 'text-[#1E3A8A] dark:text-blue-400',
        )}
      >
        <span>{label}</span>
        <ArrowUpDown className={cn('size-2.5 shrink-0', active ? 'opacity-100' : 'opacity-45')} />
      </button>
    )
  }

  const bodyContent = (
    <>
      <div className={cn('flex flex-wrap items-center justify-between gap-2 px-4 pb-2.5 pt-2.5 md:px-5', embedded && 'border-b border-slate-200/80 dark:border-slate-800')}>
        <div role="tablist" aria-label="Filter action queue" className="flex gap-1 overflow-x-auto">
          {tabs.map((tab) => {
            const isActive = tab.value === activeTab
            return (
              <button
                key={tab.value}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => {
                  setPage(1)
                  setSelectedIds([])
                  onTabChange(tab.value)
                }}
                className={cn(
                  'inline-flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer',
                  isActive
                    ? 'bg-[#0F1E3D] text-white dark:bg-blue-600'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800',
                )}
              >
                <span>{tab.label}</span>
                <span
                  className={cn(
                    'rounded px-1 py-0.2 text-[10px] font-semibold tabular-nums',
                    isActive ? 'bg-white/20 text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400',
                  )}
                >
                  {tab.count}
                </span>
              </button>
            )
          })}
        </div>

        {onAutoRouteUnassigned && counts.unassigned > 0 && activeTab === 'unassigned' && (
          <button
            type="button"
            disabled={isRouting}
            onClick={onAutoRouteUnassigned}
            className="inline-flex items-center gap-1.5 rounded-md bg-primary px-2.5 py-1 text-[11px] font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-60 cursor-pointer"
          >
            <Sparkles className="size-3" aria-hidden="true" />
            {isRouting ? 'Routing…' : `Auto-route (${counts.unassigned})`}
          </button>
        )}
      </div>

      {/* Smart Zero-billed MTD Intelligence & Sub-Filter Strip */}
      {activeTab === 'zero-billed' && zeroBilledSummary && onZeroBilledSegmentChange && (
        <div className="border-b border-slate-200/80 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/50 px-4 py-2.5 space-y-2 md:px-5">
          {/* Actionable Executive Summary Line */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 tabular-nums">
              <span className="font-semibold text-slate-800 dark:text-slate-100">
                ₹0 Billed in {currentMonthLabel}
              </span>
              <span className="text-slate-500 dark:text-slate-400">
                At-risk baseline:{' '}
                <strong className="text-amber-700 dark:text-amber-300">
                  {formatLakh(zeroBilledSummary.baselineAtRiskMonthly)}/mo
                </strong>
              </span>
              <span className="text-slate-500 dark:text-slate-400">
                Overdue blocked:{' '}
                <strong className="text-rose-700 dark:text-rose-300">
                  {zeroBilledSummary.counts['overdue-blocked']} ({formatINR(zeroBilledSummary.overdueBlockedValue)})
                </strong>
              </span>
              {dayOfMonth <= 7 && (
                <span className="inline-flex items-center rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-sky-800 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-200">
                  Early month (Day {dayOfMonth}) · {zeroBilledSummary.counts['active-prev-month']} bought in {prevMonthLabel}
                </span>
              )}
              {zeroBilledSummary.staleCachedMtdCount > 0 && (
                <span
                  title="Some customers still hold older cached sales_this_month values in Supabase; live MTD uses reconciled dated sales & invoices."
                  className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-200"
                >
                  <AlertTriangle className="size-2.5 shrink-0" />
                  Synced from live dated orders ({zeroBilledSummary.staleCachedMtdCount} stale cache ignored)
                </span>
              )}
            </div>

            {onZeroBilledSortChange && (
              <div className="flex items-center gap-1.5">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Sort:
                </span>
                <select
                  aria-label="Sort zero-billed partners"
                  value={zeroBilledSort}
                  onChange={(e) => {
                    setPage(1)
                    onZeroBilledSortChange(e.target.value as ZeroBilledSortPreset)
                  }}
                  className="h-6 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-1.5 text-[10.5px] font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  <option value="risk">Highest Avg ₹/mo</option>
                  <option value="overdue">Highest Overdue ₹</option>
                  <option value="silent">Longest Silent</option>
                  <option value="followup">Callback Due First</option>
                </select>
              </div>
            )}
          </div>

          {/* 1-Click Smart Segmentation Pills */}
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: 'All ₹0 MTD', count: zeroBilledSummary.counts.all, tone: 'slate' },
                { id: 'silent-30-89', label: '30–89d Silent', count: zeroBilledSummary.counts['silent-30-89'], tone: 'amber' },
                { id: 'overdue-blocked', label: 'Overdue Blocked', count: zeroBilledSummary.counts['overdue-blocked'], tone: 'rose' },
                { id: 'active-prev-month', label: `Bought ${prevMonthLabel}`, count: zeroBilledSummary.counts['active-prev-month'], tone: 'sky' },
                { id: 'due-soon', label: 'Active <30d', count: zeroBilledSummary.counts['due-soon'], tone: 'emerald' },
                { id: 'dormant-90', label: '90d+ Dormant', count: zeroBilledSummary.counts['dormant-90'], tone: 'rose' },
                { id: 'never-ordered', label: 'Never Ordered', count: zeroBilledSummary.counts['never-ordered'], tone: 'slate' },
              ] as const
            ).map((pill) => {
              const selected = zeroBilledSegment === pill.id
              return (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => {
                    setPage(1)
                    setSelectedIds([])
                    onZeroBilledSegmentChange(pill.id)
                  }}
                  className={cn(
                    'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10.5px] font-semibold transition-colors cursor-pointer tabular-nums',
                    selected
                      ? pill.tone === 'rose'
                        ? 'border-rose-600 bg-rose-600 text-white'
                        : pill.tone === 'amber'
                          ? 'border-amber-600 bg-amber-600 text-white'
                          : pill.tone === 'sky'
                            ? 'border-sky-600 bg-sky-600 text-white'
                            : pill.tone === 'emerald'
                              ? 'border-emerald-600 bg-emerald-600 text-white'
                              : 'border-[#0F1E3D] bg-[#0F1E3D] text-white dark:border-blue-600 dark:bg-blue-600'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700',
                  )}
                >
                  <span>{pill.label}</span>
                  <span
                    className={cn(
                      'rounded px-1 py-0.2 text-[9.5px] font-bold',
                      selected ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-500 dark:bg-slate-700 dark:text-slate-300',
                    )}
                  >
                    {pill.count}
                  </span>
                </button>
              )
            })}
          </div>
        </div>
      )}

      {/* Bulk Assign Floating Action Bar */}
      {selectedIds.length > 0 && onBulkAssignOwner && (
        <div className="mx-4 my-2 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[#0F1E3D] px-3.5 py-2 text-xs text-white shadow-md md:mx-5">
          <div className="flex items-center gap-2 font-semibold tabular-nums">
            <span className="inline-flex size-5 items-center justify-center rounded-full bg-emerald-500 text-[11px] font-bold text-slate-950">
              {selectedIds.length}
            </span>
            <span>{selectedIds.length === 1 ? 'partner' : 'partners'} selected</span>
          </div>
          <div className="relative flex flex-wrap items-center gap-2">
            <select
              aria-label="Select executive to assign"
              value={bulkOwner}
              onChange={(e) => setBulkOwner(e.target.value)}
              className="h-7 rounded-md border border-white/25 bg-white/10 px-2 text-xs font-medium text-white focus:outline-none"
            >
              <option value="" className="text-slate-900">Select Executive…</option>
              {assignableOwners.map((owner) => (
                <option key={owner} value={owner} className="text-slate-900">{owner}</option>
              ))}
            </select>
            <button
              type="button"
              disabled={!bulkOwner || isBulkApplying}
              onClick={() => void handleBulkApply()}
              className="h-7 rounded-md bg-emerald-500 px-3 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50 cursor-pointer"
            >
              {isBulkApplying ? 'Applying…' : 'Apply'}
            </button>
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="h-7 rounded-md border border-white/25 px-2 text-[11px] font-medium text-white/85 hover:bg-white/10 cursor-pointer"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {partners.length === 0 ? (
        <EmptyState searchQuery={searchQuery} activeTab={activeTab} onClearFilters={onClearFilters} />
      ) : (
        <>
          {/* No nested inner scroll trap — natural page scrolling with sticky soft steel-blue header */}
          <div className="relative hidden overflow-x-auto md:block">
            <table className="w-full min-w-[820px] xl:min-w-0 text-left text-[12.5px]">
              <thead className="sticky top-0 z-10 border-y border-[#C7D9F2] bg-[#EBF2FC] text-[10px] font-semibold uppercase tracking-wider text-[#1E3A5F] dark:border-slate-700 dark:bg-slate-800/95 dark:text-slate-200">
                <tr>
                  {onBulkAssignOwner && (
                    <th scope="col" className="w-8 pl-3 pr-1.5 py-2.5">
                      <input
                        type="checkbox"
                        checked={allVisibleSelected}
                        onChange={toggleSelectAll}
                        aria-label="Select all visible partners"
                        className="size-3.5 rounded border-slate-400 text-primary focus:ring-primary cursor-pointer"
                      />
                    </th>
                  )}
                  <th scope="col" className="px-2.5 py-2.5">
                    <SortHeader field="name" label="Franchise partner" />
                  </th>
                  <th scope="col" className="px-2 py-2.5">Territory &amp; recency</th>
                  <th scope="col" className="px-2 py-2.5">
                    <SortHeader field="trend" label="6M trend" />
                  </th>
                  <th scope="col" className="px-2 py-2.5 text-right">
                    <SortHeader field="overdue" label="Overdue ₹" align="right" />
                  </th>
                  <th scope="col" className="px-2 py-2.5 text-right">
                    <SortHeader field="outstanding" label="Outstanding" align="right" />
                  </th>
                  {showOwnerColumn && <th scope="col" className="px-2 py-2.5">Owner</th>}
                  <th scope="col" className="px-2 py-2.5">
                    <SortHeader field="followup" label="Callback due" />
                  </th>
                  <th scope="col" className="px-2 py-2.5">Status</th>
                  <th scope="col" className="pl-2 pr-3 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {visibleRows.map((partner) => {
                  const followUpOverdueDays = getOverdueFollowUpDays(partner.nextDueDate)
                  const isFollowUpBreached = followUpOverdueDays > 0
                  const isChecked = selectedIds.includes(partner.id)
                  const cleanTerritory = formatCleanTerritoryLabel(partner.territory, partner.district)
                  const waUrl = partner.phone
                    ? buildWhatsAppUrl(
                        partner.phone,
                        partner.overdueAmount > 0 && partner.billedThisMonth <= 0
                          ? `Namaste ${partner.name}, checking in from Madrosc Pharma. Pending balance is ${formatINR(partner.overdueAmount)}. Please share UTR so we can dispatch your ${currentMonthLabel} order.`
                          : `Namaste ${partner.name}, checking in from Madrosc Pharma regarding your ${currentMonthLabel} order and latest Rate List.`,
                      )
                    : null

                  return (
                    <tr
                      key={partner.id}
                      onClick={() => onRowClick(partner)}
                      className={cn(
                        'cursor-pointer transition-colors hover:bg-blue-50/40 dark:hover:bg-slate-800/40',
                        isChecked && 'bg-blue-50/75 dark:bg-blue-950/35',
                        getRowAccentClass(partner, isFollowUpBreached),
                      )}
                    >
                      {onBulkAssignOwner && (
                        <td className="w-8 pl-3 pr-1.5 py-2" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            checked={isChecked}
                            onChange={() => toggleRowSelect(partner.id)}
                            aria-label={`Select ${partner.name}`}
                            className="size-3.5 rounded border-slate-300 text-primary focus:ring-primary cursor-pointer"
                          />
                        </td>
                      )}
                      <td className="max-w-[190px] px-2.5 py-2">
                        <button
                          type="button"
                          onClick={(event) => {
                            event.stopPropagation()
                            onRowClick(partner)
                          }}
                          title={`${partner.name}${partner.contactName ? ` · ${partner.contactName}` : ''}`}
                          className="flex w-full min-w-0 flex-col text-left cursor-pointer"
                        >
                          <span className="truncate font-semibold text-slate-900 dark:text-white leading-tight">{partner.name}</span>
                          <PartnerMetaLine partner={partner} />
                        </button>
                      </td>
                      <td className="max-w-[135px] px-2 py-2 text-slate-700 dark:text-slate-300">
                        <div className="flex min-w-0 flex-col leading-tight">
                          <span className="truncate" title={cleanTerritory}>{cleanTerritory}</span>
                          <span
                            className={cn(
                              'text-[10.5px] tabular-nums',
                              partner.daysSinceLastOrder === null
                                ? 'text-slate-400 dark:text-slate-500 italic'
                                : 'text-slate-500 dark:text-slate-400',
                            )}
                          >
                            {formatOrderRecency(partner.daysSinceLastOrder)}
                          </span>
                        </div>
                      </td>
                      <td className="px-2 py-2">
                        <TrajectorySparkline partner={partner} />
                      </td>
                      <td className="px-2 py-2 text-right tabular-nums whitespace-nowrap">
                        {partner.overdueAmount > 0 ? (
                          <div className="flex flex-col items-end gap-0.5 leading-tight">
                            <span className="inline-flex items-center rounded bg-rose-50 px-1.5 py-0.5 text-[11px] font-semibold text-rose-700 ring-1 ring-rose-200/70 dark:bg-rose-950/50 dark:text-rose-300 dark:ring-rose-800/50">
                              {formatINR(partner.overdueAmount)}
                            </span>
                            <span className="text-[10px] text-rose-600 dark:text-rose-400">
                              {partner.oldestOverdueInvoiceNo
                                ? `${partner.oldestOverdueInvoiceNo} · ${partner.oldestOverdueDays ?? 0}d`
                                : partner.daysSinceLastOrder !== null && partner.daysSinceLastOrder >= 30
                                  ? `${partner.daysSinceLastOrder}d idle`
                                  : '31d+'}
                            </span>
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-2 py-2 text-right font-medium tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {formatINR(partner.outstanding)}
                      </td>
                      {showOwnerColumn && (
                        <td className="max-w-[96px] px-2 py-2 text-xs">
                          {partner.owner ? (
                            <span className="block truncate font-medium text-slate-700 dark:text-slate-300" title={partner.owner}>
                              {partner.owner}
                            </span>
                          ) : (
                            <span className="inline-block rounded bg-rose-50 px-1.5 py-0.5 text-[10.5px] font-semibold text-rose-700 dark:bg-rose-950/50 dark:text-rose-300 whitespace-nowrap">
                              Unassigned
                            </span>
                          )}
                        </td>
                      )}
                      <td className="px-2 py-2 text-[11.5px] tabular-nums whitespace-nowrap">
                        {partner.nextDueDate ? (
                          isFollowUpBreached ? (
                            <div className="flex flex-col gap-0.5 leading-tight">
                              <span className="inline-flex items-center gap-1 font-semibold text-rose-700 dark:text-rose-400">
                                <AlertTriangle className="size-3 shrink-0" aria-hidden="true" />
                                {formatDisplayDate(partner.nextDueDate.slice(0, 10))}
                              </span>
                              <span className="text-[9.5px] font-semibold text-rose-600 dark:text-rose-400">
                                {followUpOverdueDays}d overdue
                              </span>
                            </div>
                          ) : (
                            <span className="text-slate-500 dark:text-slate-400">
                              {formatDisplayDate(partner.nextDueDate.slice(0, 10))}
                            </span>
                          )
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-2 py-2 whitespace-nowrap">
                        <StatusPill tone={STATUS_META[partner.status].tone}>
                          {STATUS_META[partner.status].label}
                        </StatusPill>
                      </td>
                      <td className="pl-2 pr-3 py-2 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                        <div className="inline-flex items-center gap-1">
                          {waUrl && (
                            <a
                              href={waUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              title={`WhatsApp ${partner.name}`}
                              className="inline-flex size-6 items-center justify-center rounded border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-600 hover:text-white"
                            >
                              <MessageCircle className="size-3" />
                            </a>
                          )}
                          {onLaunchCallMode && (
                            <button
                              type="button"
                              onClick={() => onLaunchCallMode(partner.id)}
                              title={`Call ${partner.name}`}
                              className="inline-flex size-6 items-center justify-center rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[#1E3A8A] dark:text-blue-300 hover:bg-[#0F1E3D] hover:text-white cursor-pointer"
                            >
                              <PhoneCall className="size-3" />
                            </button>
                          )}
                          <ActionLink partner={partner} onAction={onAction} />
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile Card List */}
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
                    <StatusPill tone={STATUS_META[partner.status].tone}>
                      {STATUS_META[partner.status].label}
                    </StatusPill>
                  </button>
                  <dl className="grid grid-cols-3 gap-2 text-xs">
                    <div className="flex flex-col gap-0.5">
                      <dt className="text-muted-foreground">Overdue</dt>
                      <dd className="tabular-nums font-semibold">
                        {partner.overdueAmount > 0 ? (
                          <span className="text-rose-700 dark:text-rose-400">{formatINR(partner.overdueAmount)}</span>
                        ) : '—'}
                      </dd>
                    </div>
                    <div className="flex flex-col gap-0.5">
                      <dt className="text-muted-foreground">Follow-up</dt>
                      <dd className={cn('font-medium tabular-nums', isFollowUpBreached ? 'text-rose-700 font-semibold' : 'text-foreground')}>
                        {partner.nextDueDate ? (
                          <>
                            {formatDisplayDate(partner.nextDueDate.slice(0, 10))}
                            {isFollowUpBreached ? ` (${followUpOverdueDays}d overdue)` : ''}
                          </>
                        ) : '—'}
                      </dd>
                    </div>
                    <div className="flex flex-col gap-0.5">
                      <dt className="text-muted-foreground">Owner</dt>
                      <dd className={cn('font-medium truncate', partner.owner ? 'text-foreground' : 'text-rose-700 font-semibold')}>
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

          {/* Clean Pagination Footer */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 dark:border-slate-800 px-4 py-2.5 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
            <div className="flex items-center gap-2">
              <span>
                Showing <strong className="text-slate-800 dark:text-slate-200">{visibleRows.length}</strong> of{' '}
                <strong className="text-slate-800 dark:text-slate-200">{sortedPartners.length}</strong> partners
              </span>
              <select
                aria-label="Rows per page"
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value))
                  setPage(1)
                }}
                className="h-6 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-1.5 text-[10.5px] font-medium text-slate-700 dark:text-slate-200"
              >
                <option value={25}>25 / page</option>
                <option value={50}>50 / page</option>
                <option value={0}>Show all</option>
              </select>
            </div>

            {pageSize > 0 && totalPages > 1 && (
              <div className="inline-flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="inline-flex h-6 items-center gap-0.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 font-medium text-slate-700 dark:text-slate-200 disabled:opacity-40 cursor-pointer"
                >
                  <ChevronLeft className="size-3" /> Prev
                </button>
                <span className="px-1 font-medium text-slate-700 dark:text-slate-200">
                  {safePage} / {totalPages}
                </span>
                <button
                  type="button"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="inline-flex h-6 items-center gap-0.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 font-medium text-slate-700 dark:text-slate-200 disabled:opacity-40 cursor-pointer"
                >
                  Next <ChevronRight className="size-3" />
                </button>
              </div>
            )}
          </div>
        </>
      )}

      {footnote && !embedded && (
        <p className="border-t border-border px-4 py-3 text-xs text-muted-foreground md:px-5">{footnote}</p>
      )}
    </>
  )

  if (embedded) return bodyContent

  return (
    <Panel
      id="franchise-follow-ups"
      title="Action Queue"
      subtitle={subtitle ?? 'Prioritized by overdue collectibles & commercial blockers'}
      bodyClassName="px-0 pb-0 pt-3 md:px-0 md:pb-0"
      action={
        <button
          type="button"
          onClick={onExportCsv}
          disabled={partners.length === 0}
          className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-2.5 py-1.5 text-xs font-medium text-foreground hover:bg-muted disabled:opacity-50 cursor-pointer"
        >
          <Download className="size-3.5" aria-hidden="true" />
          Export CSV
        </button>
      }
    >
      {bodyContent}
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
                'w-1.5 rounded-t-[2px] transition-all',
                pt.amount === 0
                  ? 'bg-slate-200 dark:bg-slate-700'
                  : pt.isPartial
                    ? partner.isSilentChurnRisk
                      ? 'bg-rose-500'
                      : 'bg-[#1E3A8A] dark:bg-blue-400'
                    : 'bg-slate-400 dark:bg-slate-500',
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
              delta <= -25 ? 'text-rose-700 dark:text-rose-400' : delta < 0 ? 'text-amber-700 dark:text-amber-400' : 'text-emerald-700 dark:text-emerald-400',
            )}
          >
            {delta >= 0 ? (
              <TrendingUp className="size-3 shrink-0" aria-hidden="true" />
            ) : (
              <TrendingDown className="size-3 shrink-0" aria-hidden="true" />
            )}
            {delta >= 0 ? `+${delta}%` : `${delta}%`}
          </span>
        ) : partner.billedThisMonth <= 0 && partner.daysSinceLastOrder !== null && partner.daysSinceLastOrder >= 30 ? (
          <span className="text-[10.5px] font-semibold text-amber-700 dark:text-amber-400">₹0 MTD</span>
        ) : (
          <span className="text-[10.5px] text-slate-400">No baseline</span>
        )}
        <span className="text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
          {partner.daysSinceLastOrder === null
            ? 'No orders'
            : partner.isSilentChurnRisk
              ? `Avg ${formatLakh(partner.avg6MoSales)} · Silent churn`
              : partner.billedThisMonth <= 0 && partner.lastOrderMonthLabel
                ? `Last: ${partner.lastOrderMonthLabel} · Avg ${formatLakh(partner.avg6MoSales)}`
                : `Avg ${formatLakh(partner.avg6MoSales)}`}
        </span>
      </div>
    </div>
  )
}

function PartnerMetaLine({ partner }: { partner: FranchisePartner }) {
  const contact = partner.contactName || 'Primary'
  return (
    <span className="mt-0.5 inline-flex max-w-full items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
      <span className="truncate">{contact}</span>
      {partner.tier && (
        <span
          className={cn(
            'inline-flex shrink-0 items-center rounded px-1 py-0 text-[9.5px] font-semibold leading-4',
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
  const compactLabel =
    partner.nextAction.type === 'open-overdue-invoices'
      ? 'Invoices'
      : partner.nextAction.type === 'assign-owner'
        ? 'Assign'
        : partner.status === 'onboarding'
          ? 'Onboard'
          : partner.status === 'reactivation' || partner.status === 'cooling'
            ? 'Revive'
            : 'Follow-up'
  return (
    <button
      type="button"
      title={partner.nextAction.label}
      onClick={(event) => {
        event.stopPropagation()
        onAction(partner, partner.nextAction.type)
      }}
      className="relative inline-flex items-center gap-0.5 pl-1 text-[11.5px] font-semibold text-[#1E3A8A] dark:text-blue-400 hover:underline cursor-pointer whitespace-nowrap"
    >
      {compactLabel}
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
