import { Fragment, useMemo, useState } from 'react'
import {
  ArrowDownRight,
  ArrowUpDown,
  ArrowUpRight,
  BarChart3,
  Check,
  ChevronDown,
  ChevronRight,
  GitCompareArrows,
  Info,
  Pencil,
  RefreshCw,
  Sparkles,
  Table2,
  UserCheck,
  X,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { formatOrderRecency } from '@/lib/orderRecency'
import { filterActiveMatrixRows } from '@/lib/commercialCockpitHelpers'
import type { PartnerCohort } from '@/lib/partnerTrajectory'
import type { ExecutiveRole } from '@/lib/workspace'
import { ExecutiveMatrixView } from './executive-card'
import { formatLakh } from './format'
import { InlineEntityAccordion } from './inline-entity-accordion'
import { Panel, StatusPill } from './panel'
import type {
  DashboardSelection,
  ExecutivePerformance,
  FranchisePartner,
  SalesTrendSeries,
  TerritoryPerformance,
} from './types'

export type MatrixViewMode = 'territory' | 'partner' | 'executive'
type MatrixDisplayMode = 'table' | 'chart'
type SortKey = 'gap' | 'billed' | 'overdue' | 'state' | 'pct' | 'coll' | 'accounts'
type PartnerSortKey = 'r90' | 'name' | 'mom' | 'mtd' | 'tier'
type CohortFilter = 'all' | PartnerCohort

const COHORT_TONE: Record<PartnerCohort, 'info' | 'warning' | 'critical'> = {
  Scaling: 'info',
  Steady: 'info',
  Slipping: 'warning',
  'At-Risk': 'critical',
}

interface TerritoryCardProps {
  territories: TerritoryPerformance[]
  partners: FranchisePartner[]
  executivePartners?: FranchisePartner[]
  executives?: ExecutivePerformance[]
  selectedOwner?: string
  viewMode?: MatrixViewMode
  activeSelection?: DashboardSelection | null
  getEntityTrendSeries?: (selection: DashboardSelection) => SalesTrendSeries
  telemetrySource?: 'activity_events' | 'remarks_fallback'
  dayOfMonth?: number
  unassignedCount?: number
  unassignedOverdue?: number
  isRouting?: boolean
  allocationNote?: string
  isSyncingTiers?: boolean
  isSuperAdmin?: boolean
  embedded?: boolean
  onViewModeChange?: (mode: MatrixViewMode) => void
  onOpenTierSettings?: () => void
  onSelectEntity?: (selection: DashboardSelection | null) => void
  onViewFullRecord?: (selection: DashboardSelection) => void
  onSelectTerritory?: (stateName: string) => void
  onSelectPartner?: (partnerId: string) => void
  onOpenCompare?: (partnerIds: string[]) => void
  onSyncSuggestedTiers?: () => void
  onSelectOwner?: (owner: string) => void
  onAutoRouteUnassigned?: () => void
  onUpdateQuota?: (owner: string, quota: number | null) => void
  onUpdateStateQuota?: (stateName: string, quota: number | null) => void
  onUpdateRole?: (owner: string, role: ExecutiveRole) => void
}

export function TerritoryCard({
  territories,
  partners,
  executivePartners,
  executives = [],
  selectedOwner = 'all',
  viewMode: controlledViewMode,
  activeSelection = null,
  getEntityTrendSeries,
  telemetrySource = 'remarks_fallback',
  dayOfMonth = 1,
  unassignedCount = 0,
  unassignedOverdue = 0,
  isRouting = false,
  allocationNote,
  isSyncingTiers = false,
  isSuperAdmin = false,
  embedded = false,
  onViewModeChange,
  onOpenTierSettings,
  onSelectEntity,
  onViewFullRecord,
  onSelectTerritory,
  onSelectPartner,
  onOpenCompare,
  onSyncSuggestedTiers,
  onSelectOwner,
  onAutoRouteUnassigned,
  onUpdateQuota,
  onUpdateStateQuota,
  onUpdateRole,
}: TerritoryCardProps) {
  const [internalViewMode, setInternalViewMode] = useState<MatrixViewMode>('territory')
  const viewMode = controlledViewMode ?? internalViewMode
  const setViewMode = (next: MatrixViewMode) => {
    setInternalViewMode(next)
    onViewModeChange?.(next)
  }
  const [displayMode, setDisplayMode] = useState<MatrixDisplayMode>('table')
  const [sortBy, setSortBy] = useState<SortKey>('gap')
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc')
  const [partnerSortBy, setPartnerSortBy] = useState<PartnerSortKey>('r90')
  const [partnerSortDir, setPartnerSortDir] = useState<'asc' | 'desc'>('desc')
  const [editingState, setEditingState] = useState<string | null>(null)
  const [stateQuotaInput, setStateQuotaInput] = useState('')
  const [showMethod, setShowMethod] = useState(false)
  const [cohortFilter, setCohortFilter] = useState<CohortFilter>('all')
  const [selectedCompareIds, setSelectedCompareIds] = useState<string[]>([])
  const [hideZeroRows, setHideZeroRows] = useState<boolean>(true)

  const toggleTerritorySort = (key: SortKey) => {
    if (sortBy === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortBy(key)
      setSortDir(key === 'gap' || key === 'state' ? 'asc' : 'desc')
    }
  }

  const togglePartnerSort = (key: PartnerSortKey) => {
    if (partnerSortBy === key) {
      setPartnerSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))
    } else {
      setPartnerSortBy(key)
      setPartnerSortDir(key === 'name' ? 'asc' : 'desc')
    }
  }

  const territoryFilterResult = useMemo(() => {
    const dir = sortDir === 'asc' ? 1 : -1
    const copy = [...territories]
    copy.sort((a, b) => {
      if (sortBy === 'state') return a.state.localeCompare(b.state) * dir
      if (sortBy === 'gap') {
        if (a.gap === null && b.gap === null) return b.billed - a.billed
        if (a.gap === null) return 1
        if (b.gap === null) return -1
        return (a.gap - b.gap) * dir
      }
      if (sortBy === 'overdue') return (b.overdueReceivables - a.overdueReceivables) * -dir
      if (sortBy === 'pct') return ((a.targetPct ?? -1) - (b.targetPct ?? -1)) * dir
      if (sortBy === 'coll') return ((a.collectionRatioPct ?? -1) - (b.collectionRatioPct ?? -1)) * dir
      if (sortBy === 'accounts') return (a.accountCount - b.accountCount) * dir
      return (a.billed - b.billed) * dir
    })
    return filterActiveMatrixRows(
      copy,
      (t) => t.billed > 0 || (t.allocatedTarget !== null && t.allocatedTarget > 0) || t.overdueReceivables > 0,
      hideZeroRows,
    )
  }, [territories, sortBy, sortDir, hideZeroRows])
  const sortedTerritories = territoryFilterResult.visible

  const cohortCounts = useMemo(() => {
    const counts: Record<CohortFilter, number> = {
      all: partners.length,
      Scaling: 0,
      Steady: 0,
      Slipping: 0,
      'At-Risk': 0,
    }
    partners.forEach((p) => {
      counts[p.cohort] += 1
    })
    return counts
  }, [partners])

  const partnerFilterResult = useMemo(() => {
    const dir = partnerSortDir === 'asc' ? 1 : -1
    const tierOrder: Record<string, number> = { Platinum: 4, Gold: 3, Silver: 2, Bronze: 1, Dead: 0 }
    const list =
      cohortFilter === 'all' ? partners : partners.filter((p) => p.cohort === cohortFilter)
    const sorted = [...list].sort((a, b) => {
      if (partnerSortBy === 'name') return a.name.localeCompare(b.name) * dir
      if (partnerSortBy === 'mom') return ((a.momDeltaPct ?? -9999) - (b.momDeltaPct ?? -9999)) * dir
      if (partnerSortBy === 'mtd') return (a.billedThisMonth - b.billedThisMonth) * dir
      if (partnerSortBy === 'tier') return ((tierOrder[a.recommendedTier] ?? 0) - (tierOrder[b.recommendedTier] ?? 0)) * dir
      return (a.rolling90dRevenue - b.rolling90dRevenue) * dir || (b.billedThisMonth - a.billedThisMonth)
    })
    return filterActiveMatrixRows(
      sorted,
      (p) => p.billedThisMonth > 0 || p.rolling90dRevenue > 0 || p.overdueAmount > 0 || p.avg6MoSales > 0,
      hideZeroRows,
    )
  }, [partners, cohortFilter, hideZeroRows, partnerSortBy, partnerSortDir])
  const filteredPartners = partnerFilterResult.visible

  const activeHiddenCount =
    viewMode === 'territory'
      ? territoryFilterResult.hiddenCount
      : viewMode === 'partner'
        ? partnerFilterResult.hiddenCount
        : 0

  const tierMismatchCount = useMemo(
    () => partners.filter((p) => p.tierDelta !== 'match').length,
    [partners],
  )

  const toggleCompareId = (id: string, event: React.MouseEvent | React.ChangeEvent) => {
    event.stopPropagation()
    setSelectedCompareIds((prev) => {
      if (prev.includes(id)) return prev.filter((item) => item !== id)
      if (prev.length >= 4) return prev
      return [...prev, id]
    })
  }

  const controlsBar = (
        <div className="flex flex-wrap items-center gap-1.5">
          <div
            role="group"
            aria-label="Display mode"
            className="flex items-center gap-0.5 rounded-md border border-border bg-muted/60 p-0.5 text-[11px]"
          >
            <button
              type="button"
              aria-pressed={displayMode === 'table'}
              onClick={() => setDisplayMode('table')}
              className={cn(
                'inline-flex items-center gap-1 rounded px-2 py-0.5 font-medium transition-colors cursor-pointer',
                displayMode === 'table'
                  ? 'bg-card text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <Table2 className="size-3" aria-hidden="true" />
              Table
            </button>
            <button
              type="button"
              aria-pressed={displayMode === 'chart'}
              onClick={() => setDisplayMode('chart')}
              className={cn(
                'inline-flex items-center gap-1 rounded px-2 py-0.5 font-medium transition-colors cursor-pointer',
                displayMode === 'chart'
                  ? 'bg-card text-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <BarChart3 className="size-3" aria-hidden="true" />
              Chart
            </button>
          </div>

          <div
            role="tablist"
            aria-label="Matrix view mode"
            className="flex items-center gap-0.5 rounded-md border border-border bg-muted/60 p-0.5 text-[11px]"
          >
            {(
              [
                { key: 'territory', label: 'Territory' },
                { key: 'partner', label: 'Franchise Partner' },
                { key: 'executive', label: 'Executive' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={viewMode === tab.key}
                onClick={() => setViewMode(tab.key)}
                className={cn(
                  'rounded px-2 py-0.5 font-semibold transition-colors cursor-pointer',
                  viewMode === tab.key
                    ? 'bg-[#1E3A8A] text-white shadow-xs dark:bg-blue-600'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {(viewMode === 'territory' || viewMode === 'partner') && (
            <button
              type="button"
              role="switch"
              aria-checked={hideZeroRows}
              onClick={() => setHideZeroRows((v) => !v)}
              className={cn(
                'inline-flex h-7 items-center gap-1.5 rounded-md border px-2 text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap',
                hideZeroRows
                  ? 'border-emerald-600/40 bg-emerald-500/10 text-emerald-800 dark:border-emerald-500/40 dark:text-emerald-300'
                  : 'border-border bg-card text-muted-foreground hover:text-foreground',
              )}
            >
              <span>{hideZeroRows ? 'Hide ₹0 & No-Target' : 'Showing all rows'}</span>
              {activeHiddenCount > 0 && hideZeroRows && (
                <span className="rounded bg-emerald-600/15 px-1 text-[10px] tabular-nums">
                  +{activeHiddenCount} hidden
                </span>
              )}
            </button>
          )}

          {viewMode === 'territory' && (
            <>
              <button
                type="button"
                onClick={() => setShowMethod((prev) => !prev)}
                className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-card px-2 text-[11px] font-medium text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <Info className="size-3" aria-hidden="true" />
                Method
              </button>
              <div className="flex items-center gap-0.5 rounded-md border border-border bg-muted/60 p-0.5 text-[11px]">
                {(
                  [
                    { key: 'gap', label: 'Largest gap' },
                    { key: 'overdue', label: 'Overdue' },
                    { key: 'billed', label: 'Revenue' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setSortBy(opt.key)}
                    className={cn(
                      'rounded px-2 py-0.5 font-medium transition-colors cursor-pointer',
                      sortBy === opt.key ? 'bg-card text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </>
          )}

          {viewMode === 'partner' && (
            <>
              {isSuperAdmin && onOpenTierSettings && (
                <button
                  type="button"
                  onClick={onOpenTierSettings}
                  className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-card px-2 text-[11px] font-semibold text-foreground hover:bg-muted cursor-pointer"
                >
                  Edit Tiers
                </button>
              )}
              {onSyncSuggestedTiers && tierMismatchCount > 0 && (
                <button
                  type="button"
                  disabled={isSyncingTiers}
                  onClick={onSyncSuggestedTiers}
                  className="inline-flex h-7 items-center gap-1 rounded-md border border-border bg-card px-2 text-[11px] font-semibold text-foreground hover:bg-muted disabled:opacity-60 cursor-pointer"
                >
                  <RefreshCw className={cn('size-3', isSyncingTiers && 'animate-spin')} aria-hidden="true" />
                  Sync {tierMismatchCount} tier{tierMismatchCount === 1 ? '' : 's'}
                </button>
              )}
              {onOpenCompare && (
                <button
                  type="button"
                  disabled={selectedCompareIds.length < 2}
                  onClick={() => onOpenCompare(selectedCompareIds)}
                  className="inline-flex h-7 items-center gap-1 rounded-md bg-primary px-2 text-[11px] font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  <GitCompareArrows className="size-3" aria-hidden="true" />
                  Compare ({selectedCompareIds.length}/4)
                </button>
              )}
            </>
          )}
          {viewMode === 'executive' && (
            unassignedCount > 0 && onAutoRouteUnassigned ? (
              <button
                type="button"
                disabled={isRouting}
                onClick={onAutoRouteUnassigned}
                className="inline-flex h-7 items-center gap-1 rounded-md bg-destructive px-2 text-[11px] font-semibold text-white shadow-xs hover:bg-destructive/90 disabled:opacity-60 cursor-pointer"
              >
                <Sparkles className="size-3" aria-hidden="true" />
                {isRouting
                  ? 'Routing…'
                  : `Auto-route ${unassignedCount} unassigned${unassignedOverdue > 0 ? ` (${formatLakh(unassignedOverdue)} overdue)` : ''}`}
              </button>
            ) : (
              <span className="inline-flex h-7 items-center gap-1 rounded-md bg-info-soft px-2 text-[11px] font-medium text-primary">
                <UserCheck className="size-3" aria-hidden="true" />
                100% owned
              </span>
            )
          )}
        </div>
  )

  const matrixBody = (
    <>
      {embedded && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 px-4 py-2.5 md:px-5">
          {controlsBar}
          {(viewMode === 'territory' || viewMode === 'partner') && (
            <span className="text-[11px] font-medium text-muted-foreground tabular-nums">
              Showing {viewMode === 'territory' ? sortedTerritories.length : filteredPartners.length} active
              {activeHiddenCount > 0 ? ` · +${activeHiddenCount} zero-activity hidden` : ''}
            </span>
          )}
        </div>
      )}
      {/* VIEW 1: TERRITORY */}
      {viewMode === 'territory' && (
        <>
          {showMethod && (
            <div className="mx-4 mb-3 rounded-md border border-border bg-muted/40 px-3.5 py-2.5 text-xs text-muted-foreground md:mx-5">
              <strong className="text-foreground">How Allocated target is calculated:</strong>{' '}
              {allocationNote ||
                'Planning estimate only — total monthly target is allocated across territories proportionally by each state’s 6-month baseline sales share. States with no baseline show "No target" and rank after targeted territories.'}
            </div>
          )}

          {sortedTerritories.length === 0 ? (
            <p className="px-5 py-8 text-center text-sm text-muted-foreground">No territory data for this period.</p>
          ) : displayMode === 'chart' ? (
            <MatrixComparisonBarChart
              targetLabel="Allocated target"
              emptyLabel="No territory data for this period."
              activeSelection={activeSelection}
              getEntityTrendSeries={getEntityTrendSeries}
              onCloseAccordion={() => onSelectEntity?.(null)}
              items={sortedTerritories.map((t) => {
                const selectionObj: DashboardSelection = { type: 'territory', id: t.state, name: t.state }
                const isExpanded = activeSelection?.type === 'territory' && activeSelection.id === t.state
                return {
                  id: t.state,
                  label: t.state,
                  sublabel: `${t.accountCount} acct${t.accountCount === 1 ? '' : 's'}`,
                  billed: t.billed,
                  target: t.allocatedTarget,
                  targetPct: t.targetPct,
                  overdue: t.overdueReceivables,
                  selection: selectionObj,
                  isExpanded,
                  accordionActionLabel: 'Inspect Partners',
                  onViewFullRecord: onSelectTerritory ? () => onSelectTerritory(t.state) : undefined,
                  onClick: () => {
                    if (onSelectEntity) {
                      onSelectEntity(isExpanded ? null : selectionObj)
                    } else {
                      onSelectTerritory?.(t.state)
                    }
                  },
                }
              })}
            />
          ) : (
            <div className="relative overflow-x-auto">
              <table className="w-full min-w-[820px] text-left text-[13px]">
                <thead className="sticky top-0 z-10 border-y border-[#C7D9F2] bg-[#EBF2FC] text-[10.5px] font-semibold uppercase tracking-wider text-[#1E3A5F] dark:border-slate-700 dark:bg-slate-800/95 dark:text-slate-200">
                  <tr>
                    <th scope="col" className="px-4 py-2.5">
                      <button type="button" onClick={() => toggleTerritorySort('state')} className="inline-flex items-center gap-1 uppercase tracking-wider font-semibold cursor-pointer hover:text-primary">
                        Territory <ArrowUpDown className="size-2.5 opacity-60" />
                      </button>
                    </th>
                    <th scope="col" className="px-3 py-2.5 text-right">
                      <button type="button" onClick={() => toggleTerritorySort('billed')} className="inline-flex items-center justify-end gap-1 w-full uppercase tracking-wider font-semibold cursor-pointer hover:text-primary">
                        Billed sales <ArrowUpDown className="size-2.5 opacity-60" />
                      </button>
                    </th>
                    <th scope="col" className="px-3 py-2.5 text-right">Target</th>
                    <th scope="col" className="px-3 py-2.5 text-right">
                      <button type="button" onClick={() => toggleTerritorySort('pct')} className="inline-flex items-center justify-end gap-1 w-full uppercase tracking-wider font-semibold cursor-pointer hover:text-primary">
                        % of target <ArrowUpDown className="size-2.5 opacity-60" />
                      </button>
                    </th>
                    <th scope="col" className="px-3 py-2.5 text-right">
                      <button type="button" onClick={() => toggleTerritorySort('gap')} className="inline-flex items-center justify-end gap-1 w-full uppercase tracking-wider font-semibold cursor-pointer hover:text-primary">
                        Gap <ArrowUpDown className="size-2.5 opacity-60" />
                      </button>
                    </th>
                    <th scope="col" className="px-3 py-2.5 text-right">
                      <button type="button" onClick={() => toggleTerritorySort('coll')} className="inline-flex items-center justify-end gap-1 w-full uppercase tracking-wider font-semibold cursor-pointer hover:text-primary">
                        Coll. % <ArrowUpDown className="size-2.5 opacity-60" />
                      </button>
                    </th>
                    <th scope="col" className="px-3 py-2.5 text-right">
                      <button type="button" onClick={() => toggleTerritorySort('overdue')} className="inline-flex items-center justify-end gap-1 w-full uppercase tracking-wider font-semibold cursor-pointer hover:text-primary">
                        Overdue AR <ArrowUpDown className="size-2.5 opacity-60" />
                      </button>
                    </th>
                    <th scope="col" className="px-3 py-2.5 text-right">Mono / Vac</th>
                    <th scope="col" className="px-4 py-2.5 text-right">
                      <button type="button" onClick={() => toggleTerritorySort('accounts')} className="inline-flex items-center justify-end gap-1 w-full uppercase tracking-wider font-semibold cursor-pointer hover:text-primary">
                        Accts <ArrowUpDown className="size-2.5 opacity-60" />
                      </button>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {sortedTerritories.map((t) => {
                    const isBehind = t.gap !== null && t.gap < 0
                    const selectionObj: DashboardSelection = { type: 'territory', id: t.state, name: t.state }
                    const isExpanded = activeSelection?.type === 'territory' && activeSelection.id === t.state
                    const inlineSeries = isExpanded && getEntityTrendSeries ? getEntityTrendSeries(selectionObj) : null
                    return (
                      <Fragment key={t.state}>
                      <tr
                        onClick={() => {
                          if (onSelectEntity) {
                            onSelectEntity(isExpanded ? null : selectionObj)
                          } else {
                            onSelectTerritory?.(t.state)
                          }
                        }}
                        className={cn(
                          'transition-colors hover:bg-muted/50 cursor-pointer',
                          isExpanded && 'bg-primary/8 ring-1 ring-inset ring-primary/30',
                        )}
                      >
                        <td className="px-4 py-2.5 font-semibold text-foreground">
                          <span className="inline-flex items-center gap-1.5">
                            {t.state}
                            {isExpanded ? (
                              <ChevronDown className="size-3.5 text-primary" aria-hidden="true" />
                            ) : (
                              <ChevronRight className="size-3.5 text-muted-foreground" aria-hidden="true" />
                            )}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-foreground">
                          {formatLakh(t.billed)}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-muted-foreground" onClick={(e) => { if (editingState === t.state) e.stopPropagation() }}>
                          {editingState === t.state && onUpdateStateQuota ? (
                            <form
                              className="inline-flex items-center justify-end gap-1"
                              onSubmit={(e) => {
                                e.preventDefault()
                                e.stopPropagation()
                                const val = Number(stateQuotaInput)
                                onUpdateStateQuota(t.state, Number.isFinite(val) && val > 0 ? val : null)
                                setEditingState(null)
                              }}
                            >
                              <input
                                type="number"
                                min={0}
                                step={25000}
                                autoFocus
                                value={stateQuotaInput}
                                onChange={(e) => setStateQuotaInput(e.target.value)}
                                className="h-6 w-20 rounded border border-primary bg-card px-1 text-right text-xs text-foreground"
                              />
                              <button type="submit" className="text-emerald-600 hover:text-emerald-700 cursor-pointer" title="Save state target">
                                <Check className="size-3.5" />
                              </button>
                              <button type="button" onClick={() => setEditingState(null)} className="text-muted-foreground hover:text-foreground cursor-pointer" title="Cancel">
                                <X className="size-3.5" />
                              </button>
                            </form>
                          ) : (
                            <span className="inline-flex items-center justify-end gap-1">
                              <span className={t.quotaSource === 'custom' ? 'font-semibold text-foreground' : undefined}>
                                {t.allocatedTarget !== null ? formatLakh(t.allocatedTarget) : 'No target'}
                              </span>
                              {onUpdateStateQuota && (
                                <button
                                  type="button"
                                  title={`Edit custom monthly target for ${t.state}`}
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    setEditingState(t.state)
                                    setStateQuotaInput(t.allocatedTarget ? String(Math.round(t.allocatedTarget)) : '')
                                  }}
                                  className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
                                >
                                  <Pencil className="size-2.5" />
                                </button>
                              )}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums">
                          {t.targetPct !== null ? (
                            <div
                              className="relative ml-auto inline-flex w-24 items-center justify-end overflow-hidden rounded-md border border-border/60 bg-muted/40 px-2 py-0.5"
                              title={`${Math.round(t.targetPct)}% of allocated target`}
                            >
                              <div
                                aria-hidden="true"
                                className={cn(
                                  'absolute inset-y-0 left-0 transition-[width] duration-500',
                                  t.targetPct >= 80
                                    ? 'bg-emerald-500/18 dark:bg-emerald-400/22'
                                    : t.targetPct >= 60
                                      ? 'bg-primary/15 dark:bg-primary/22'
                                      : 'bg-amber-500/16 dark:bg-amber-400/20',
                                )}
                                style={{
                                  width: `${Math.min(100, Math.max(t.targetPct > 0 ? 4 : 0, t.targetPct))}%`,
                                }}
                              />
                              <span
                                className={cn(
                                  'relative z-10 text-xs font-semibold',
                                  t.targetPct >= 80
                                    ? 'text-emerald-700 dark:text-emerald-300 font-bold'
                                    : t.targetPct >= 60
                                      ? 'text-primary'
                                      : 'text-amber-700 dark:text-amber-300',
                                )}
                              >
                                {Math.round(t.targetPct)}%
                              </span>
                            </div>
                          ) : (
                            <span className="text-xs text-muted-foreground">—</span>
                          )}
                        </td>
                        <td
                          className={cn(
                            'px-3 py-2.5 text-right font-semibold tabular-nums',
                            t.gap === null
                              ? 'text-muted-foreground'
                              : isBehind
                                ? 'text-destructive'
                                : 'text-emerald-600 dark:text-emerald-400',
                          )}
                        >
                          {t.gap !== null ? `${t.gap >= 0 ? '+' : '-'}${formatLakh(Math.abs(t.gap))}` : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-xs text-muted-foreground">
                          {t.collectionRatioPct !== null && t.collectionRatioPct !== undefined
                            ? `${t.collectionRatioPct}%`
                            : '—'}
                        </td>
                        <td
                          className={cn(
                            'px-3 py-2.5 text-right font-medium tabular-nums',
                            t.overdueReceivables > 0 ? 'text-destructive' : 'text-muted-foreground',
                          )}
                        >
                          {t.overdueReceivables > 0 ? formatLakh(t.overdueReceivables) : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-xs text-muted-foreground">
                          {t.monopolyCount !== undefined ? (
                            <span>
                              <strong className="text-foreground">{t.monopolyCount}</strong> / {t.vacantCount ?? 0}
                            </span>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums text-muted-foreground">
                          {t.activeAccountCount !== undefined ? `${t.activeAccountCount}/${t.accountCount}` : t.accountCount}
                        </td>
                      </tr>
                      {isExpanded && inlineSeries && (
                        <tr className="bg-muted/20">
                          <td colSpan={9} className="px-4 py-3 md:px-5">
                            <InlineEntityAccordion
                              entityTitle={t.state}
                              entitySubtitle={`${t.accountCount} account${t.accountCount === 1 ? '' : 's'} · Allocated target ${t.allocatedTarget !== null ? formatLakh(t.allocatedTarget) : 'No target'}`}
                              series={inlineSeries}
                              actionLabel="Inspect Partners"
                              onViewFullRecord={onSelectTerritory ? () => onSelectTerritory(t.state) : undefined}
                              onClose={() => onSelectEntity?.(null)}
                            />
                          </td>
                        </tr>
                      )}
                      </Fragment>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {/* VIEW 2: FRANCHISE PARTNER TRAJECTORY & DYNAMIC TIER GOVERNANCE */}
      {viewMode === 'partner' && (
        <div className="flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 pb-3 md:px-5">
            <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Filter by RFM cohort">
              {(
                [
                  { key: 'all', label: 'All partners' },
                  { key: 'Scaling', label: 'Scaling (↑20%+)' },
                  { key: 'Steady', label: 'Steady' },
                  { key: 'Slipping', label: 'Slipping (↓25%+)' },
                  { key: 'At-Risk', label: 'At-Risk (>1.5× cycle)' },
                ] as const
              ).map((c) => (
                <button
                  key={c.key}
                  type="button"
                  role="tab"
                  aria-selected={cohortFilter === c.key}
                  onClick={() => setCohortFilter(c.key)}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer',
                    cohortFilter === c.key
                      ? 'bg-foreground text-card'
                      : 'text-muted-foreground hover:bg-muted hover:text-foreground',
                  )}
                >
                  <span>{c.label}</span>
                  <span
                    className={cn(
                      'rounded px-1 text-[10px] font-semibold tabular-nums',
                      cohortFilter === c.key ? 'bg-card/20 text-card' : 'bg-muted text-muted-foreground',
                    )}
                  >
                    {cohortCounts[c.key]}
                  </span>
                </button>
              ))}
            </div>
            {selectedCompareIds.length > 0 && (
              <button
                type="button"
                onClick={() => setSelectedCompareIds([])}
                className="text-xs font-medium text-muted-foreground hover:text-foreground cursor-pointer"
              >
                Clear selection ({selectedCompareIds.length})
              </button>
            )}
          </div>

          {filteredPartners.length === 0 ? (
            <p className="px-5 py-8 text-center text-sm text-muted-foreground">
              No franchise partners match this cohort filter.
            </p>
          ) : displayMode === 'chart' ? (
            <MatrixComparisonBarChart
              targetLabel="3M baseline"
              emptyLabel="No franchise partners match this cohort filter."
              activeSelection={activeSelection}
              getEntityTrendSeries={getEntityTrendSeries}
              onCloseAccordion={() => onSelectEntity?.(null)}
              items={filteredPartners.map((p) => {
                const baseline = p.rolling3mAvg > 0 ? p.rolling3mAvg : p.avg6MoSales
                const pct = baseline > 0 ? (p.billedThisMonth / baseline) * 100 : null
                const selectionObj: DashboardSelection = { type: 'partner', id: p.id, name: p.name }
                const isExpanded = activeSelection?.type === 'partner' && activeSelection.id === p.id
                return {
                  id: p.id,
                  label: p.name,
                  sublabel: `${p.territory} · ${p.owner ?? 'Unassigned'}`,
                  billed: p.billedThisMonth,
                  target: baseline > 0 ? baseline : null,
                  targetPct: pct,
                  overdue: p.overdueAmount,
                  selection: selectionObj,
                  isExpanded,
                  accordionActionLabel: 'View Full Record',
                  onViewFullRecord: onViewFullRecord
                    ? () => onViewFullRecord(selectionObj)
                    : onSelectPartner
                      ? () => onSelectPartner(p.id)
                      : undefined,
                  onClick: () => {
                    if (onSelectEntity) {
                      onSelectEntity(isExpanded ? null : selectionObj)
                    } else {
                      onSelectPartner?.(p.id)
                    }
                  },
                }
              })}
            />
          ) : (
            <div className="relative overflow-x-auto">
              <table className="w-full min-w-[920px] text-left text-[13px]">
                <thead className="sticky top-0 z-10 border-y border-[#C7D9F2] bg-[#EBF2FC] text-[11px] font-semibold uppercase tracking-wider text-[#1E3A5F] dark:border-slate-700 dark:bg-slate-800/95 dark:text-slate-200">
                  <tr>
                    <th scope="col" className="w-10 pl-5 pr-2 py-2.5">
                      <span className="sr-only">Compare</span>
                    </th>
                    <th scope="col" className="px-3 py-2.5">
                      <button type="button" onClick={() => togglePartnerSort('name')} className="inline-flex items-center gap-1 uppercase tracking-wider font-semibold cursor-pointer hover:text-primary">
                        Franchise partner <ArrowUpDown className="size-2.5 opacity-60" />
                      </button>
                    </th>
                    <th scope="col" className="px-3 py-2.5">
                      <button type="button" onClick={() => togglePartnerSort('mom')} className="inline-flex items-center gap-1 uppercase tracking-wider font-semibold cursor-pointer hover:text-primary">
                        6M order trend <ArrowUpDown className="size-2.5 opacity-60" />
                      </button>
                    </th>
                    <th scope="col" className="px-3 py-2.5">Cohort &amp; cycle</th>
                    <th scope="col" className="px-3 py-2.5 text-right">
                      <button type="button" onClick={() => togglePartnerSort('mtd')} className="inline-flex items-center justify-end gap-1 w-full uppercase tracking-wider font-semibold cursor-pointer hover:text-primary">
                        MTD vs. 3M avg <ArrowUpDown className="size-2.5 opacity-60" />
                      </button>
                    </th>
                    <th scope="col" className="px-3 py-2.5 text-right">
                      <button type="button" onClick={() => togglePartnerSort('r90')} className="inline-flex items-center justify-end gap-1 w-full uppercase tracking-wider font-semibold cursor-pointer hover:text-primary">
                        90D realized <ArrowUpDown className="size-2.5 opacity-60" />
                      </button>
                    </th>
                    <th scope="col" className="px-5 py-2.5">
                      <button type="button" onClick={() => togglePartnerSort('tier')} className="inline-flex items-center gap-1 uppercase tracking-wider font-semibold cursor-pointer hover:text-primary">
                        Tier governance <ArrowUpDown className="size-2.5 opacity-60" />
                      </button>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filteredPartners.map((p) => {
                    const isChecked = selectedCompareIds.includes(p.id)
                    const checkDisabled = !isChecked && selectedCompareIds.length >= 4
                    const maxBar = Math.max(1, ...p.monthlyTrajectory.map((m) => m.amount))
                    const selectionObj: DashboardSelection = { type: 'partner', id: p.id, name: p.name }
                    const isExpanded = activeSelection?.type === 'partner' && activeSelection.id === p.id
                    const inlineSeries = isExpanded && getEntityTrendSeries ? getEntityTrendSeries(selectionObj) : null

                    return (
                      <Fragment key={p.id}>
                      <tr
                        onClick={() => {
                          if (onSelectEntity) {
                            onSelectEntity(isExpanded ? null : selectionObj)
                          } else {
                            onSelectPartner?.(p.id)
                          }
                        }}
                        className={cn(
                          'transition-colors hover:bg-muted/50 cursor-pointer',
                          isChecked && 'bg-primary/5',
                          isExpanded && 'bg-primary/8 ring-1 ring-inset ring-primary/30',
                        )}
                      >
                        <td className="pl-5 pr-2 py-3" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            checked={isChecked}
                            disabled={checkDisabled}
                            onChange={(e) => toggleCompareId(p.id, e)}
                            aria-label={`Select ${p.name} for comparison`}
                            className="size-4 rounded border-border text-primary focus:ring-primary cursor-pointer disabled:opacity-40"
                          />
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex flex-col">
                            <span className="font-semibold text-foreground">{p.name}</span>
                            <span className="text-[11px] text-muted-foreground">
                              {p.territory} · {p.owner ?? 'Unassigned'}
                            </span>
                          </div>
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex items-center gap-2">
                            <div
                              className="flex h-7 items-end gap-0.5"
                              title={p.monthlyTrajectory.map((m) => `${m.label}: ${formatLakh(m.amount)}`).join(' · ')}
                            >
                              {p.monthlyTrajectory.map((pt) => {
                                const heightPct = Math.max(pt.amount > 0 ? 18 : 6, Math.round((pt.amount / maxBar) * 100))
                                return (
                                  <span
                                    key={pt.label}
                                    className={cn(
                                      'w-2 rounded-t-[2px]',
                                      pt.amount === 0
                                        ? 'bg-muted-foreground/25'
                                        : pt.isPartial
                                          ? 'bg-primary'
                                          : 'bg-chart-1/75',
                                    )}
                                    style={{ height: `${heightPct}%` }}
                                  />
                                )
                              })}
                            </div>
                            <span
                              className={cn(
                                'text-xs font-semibold tabular-nums',
                                p.momDeltaPct === null
                                  ? 'text-muted-foreground'
                                  : p.momDeltaPct >= 20
                                    ? 'text-primary'
                                    : p.momDeltaPct <= -25
                                      ? 'text-destructive'
                                      : 'text-foreground',
                              )}
                            >
                              {p.momDeltaPct !== null
                                ? `${p.momDeltaPct >= 0 ? '+' : ''}${p.momDeltaPct}%`
                                : '—'}
                            </span>
                          </div>
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex flex-col items-start gap-0.5">
                            <StatusPill tone={COHORT_TONE[p.cohort]}>{p.cohort}</StatusPill>
                            <span className="text-[11px] tabular-nums text-muted-foreground">
                              {p.daysSinceLastOrder === null ? 'Never ordered' : `${p.daysSinceLastOrder}d idle`} · {p.avgReorderCycleDays}d cycle ({p.reorderCycleRatio}×)
                            </span>
                          </div>
                        </td>
                        <td className="px-3 py-3 text-right tabular-nums">
                          <span className="font-semibold text-foreground block">
                            {formatLakh(p.billedThisMonth)}
                          </span>
                          <span className="text-[11px] text-muted-foreground">
                            3M avg: {formatLakh(p.rolling3mAvg)}
                          </span>
                        </td>
                        <td className="px-3 py-3 text-right font-semibold tabular-nums text-foreground">
                          {formatLakh(p.rolling90dRevenue)}
                        </td>
                        <td className="px-5 py-3">
                          {p.tierDelta === 'match' ? (
                            <span className="text-xs font-medium text-foreground">
                              {p.tier ?? 'Bronze'}
                            </span>
                          ) : (
                            <div className="flex items-center gap-1.5 text-xs">
                              <span className="text-muted-foreground">{p.tier ?? 'Bronze'}</span>
                              {p.tierDelta === 'upgrade' ? (
                                <span className="inline-flex items-center gap-0.5 rounded bg-info-soft px-1.5 py-0.5 text-[11px] font-semibold text-primary">
                                  <ArrowUpRight className="size-3" aria-hidden="true" />
                                  {p.recommendedTier}
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-0.5 rounded bg-warning-soft px-1.5 py-0.5 text-[11px] font-semibold text-warning">
                                  <ArrowDownRight className="size-3" aria-hidden="true" />
                                  {p.recommendedTier}
                                </span>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                      {isExpanded && inlineSeries && (
                        <tr className="bg-muted/20">
                          <td colSpan={7} className="px-4 py-3 md:px-5">
                            <InlineEntityAccordion
                              entityTitle={p.name}
                              entitySubtitle={`${p.territory} · ${p.tier ?? 'Bronze'} · Owner: ${p.owner ?? 'Unassigned'}`}
                              series={inlineSeries}
                              actionLabel="View Full Record"
                              onViewFullRecord={
                                onViewFullRecord
                                  ? () => onViewFullRecord(selectionObj)
                                  : onSelectPartner
                                    ? () => onSelectPartner(p.id)
                                    : undefined
                              }
                              onClose={() => onSelectEntity?.(null)}
                            />
                          </td>
                        </tr>
                      )}
                      </Fragment>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* VIEW 3: IN-DEPTH EXECUTIVE PERFORMANCE & QUOTA MATRIX */}
      {viewMode === 'executive' &&
        (displayMode === 'chart' ? (
          <MatrixComparisonBarChart
            targetLabel="Monthly quota"
            emptyLabel="No executive data matches the current filters."
            activeSelection={activeSelection}
            getEntityTrendSeries={getEntityTrendSeries}
            onCloseAccordion={() => onSelectEntity?.(null)}
            items={executives.map((exec) => {
              const filterKey = exec.isUnassigned ? 'unassigned' : exec.owner
              const selectionObj: DashboardSelection = { type: 'executive', id: filterKey, name: exec.owner }
              const isExpanded = activeSelection?.type === 'executive' && activeSelection.id === filterKey
              return {
                id: exec.owner,
                label: exec.owner,
                sublabel: `${exec.activeAccountCount}/${exec.accountCount} active`,
                billed: exec.billedMtd,
                target: exec.quota > 0 ? exec.quota : null,
                targetPct: exec.attainmentPct,
                overdue: exec.overdueReceivables,
                isWarningHighlight: exec.isUnassigned,
                selection: selectionObj,
                isExpanded,
                accordionActionLabel: 'View Full Record',
                onViewFullRecord: onViewFullRecord ? () => onViewFullRecord(selectionObj) : undefined,
                onClick: () => {
                  if (onSelectEntity) {
                    onSelectEntity(isExpanded ? null : selectionObj)
                  } else {
                    onSelectOwner?.(selectedOwner === filterKey ? 'all' : filterKey)
                  }
                },
              }
            })}
          />
        ) : (
          <ExecutiveMatrixView
            executives={executives}
            partners={executivePartners ?? partners}
            selectedOwner={selectedOwner}
            activeSelection={activeSelection}
            getEntityTrendSeries={getEntityTrendSeries}
            telemetrySource={telemetrySource}
            dayOfMonth={dayOfMonth}
            onSelectOwner={(owner) => onSelectOwner?.(owner)}
            onSelectEntity={onSelectEntity}
            onViewFullRecord={onViewFullRecord}
            onUpdateQuota={(owner, quota) => onUpdateQuota?.(owner, quota)}
            onUpdateRole={(owner, role) => onUpdateRole?.(owner, role)}
            onSelectPartner={(partnerId) => onSelectPartner?.(partnerId)}
          />
        ))}
    </>
  )

  if (embedded) return matrixBody

  return (
    <Panel
      id="territory-performance"
      title="Territory & Party Trajectory Matrix"
      subtitle={
        viewMode === 'territory'
          ? 'Ranked by gap against allocated baseline estimate (not a committed quota)'
          : viewMode === 'partner'
            ? '6-month rolling order trajectory, RFM behavioral cohorts & 90-day dynamic tier governance'
            : 'In-depth executive scorecard: quota pacing, collections vs. overdue, activity telemetry, AOV & 6M trend'
      }
      headerClassName="rounded-t-lg border-b border-emerald-200 bg-emerald-50/75 pb-3.5 dark:border-emerald-800/45 dark:bg-emerald-950/35"
      bodyClassName="px-0 pb-0 pt-3 md:px-0 md:pb-0"
      action={controlsBar}
    >
      {matrixBody}
    </Panel>
  )
}

interface ComparisonBarItem {
  id: string
  label: string
  sublabel: string
  billed: number
  target: number | null
  targetPct: number | null
  overdue: number
  isWarningHighlight?: boolean
  selection?: DashboardSelection
  isExpanded?: boolean
  accordionActionLabel?: string
  onViewFullRecord?: () => void
  onClick?: () => void
}

function MatrixComparisonBarChart({
  items,
  targetLabel,
  emptyLabel,
  getEntityTrendSeries,
  onCloseAccordion,
}: {
  items: ComparisonBarItem[]
  targetLabel: string
  emptyLabel: string
  activeSelection?: DashboardSelection | null
  getEntityTrendSeries?: (selection: DashboardSelection) => SalesTrendSeries
  onCloseAccordion?: () => void
}) {
  if (items.length === 0) {
    return <p className="px-5 py-8 text-center text-sm text-muted-foreground">{emptyLabel}</p>
  }

  const maxScale = Math.max(1, ...items.map((i) => Math.max(i.billed, i.target ?? 0)))

  return (
    <div className="flex flex-col gap-3 border-t border-border px-4 py-4 md:px-5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
        <div className="flex flex-wrap items-center gap-4">
          <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
            <span className="size-2.5 rounded-sm bg-blue-600 dark:bg-blue-500" aria-hidden="true" />
            Billed sales
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="size-2.5 rounded-sm bg-slate-200 dark:bg-slate-700" aria-hidden="true" />
            {targetLabel}
          </span>
        </div>
        <span className="text-[11px]">Click any bar to expand 12M inline chart</span>
      </div>

      <div className="flex flex-col gap-2">
        {items.map((item) => {
          const billedPct = (item.billed / maxScale) * 100
          const targetWidthPct = item.target !== null && item.target > 0 ? (item.target / maxScale) * 100 : 0
          const pct = item.targetPct
          const inlineSeries =
            item.isExpanded && item.selection && getEntityTrendSeries
              ? getEntityTrendSeries(item.selection)
              : null

          return (
            <div key={item.id} className="flex flex-col gap-2">
            <button
              type="button"
              onClick={item.onClick}
              disabled={!item.onClick}
              className={cn(
                'group grid grid-cols-1 items-center gap-2 rounded-lg border border-transparent px-2.5 py-2 text-left transition-colors sm:grid-cols-[170px_minmax(0,1fr)_auto] sm:gap-4',
                item.onClick && 'hover:border-border hover:bg-muted/40 cursor-pointer',
                item.isWarningHighlight && 'bg-destructive-soft/30',
                item.isExpanded && 'border-primary/30 bg-primary/8',
              )}
            >
              <div className="flex min-w-0 flex-col">
                <span className="truncate text-sm font-semibold text-foreground group-hover:text-primary transition-colors">
                  {item.label}
                </span>
                <span className="truncate text-[11px] text-muted-foreground">{item.sublabel}</span>
              </div>

              <div className="relative flex h-6 w-full items-center rounded-md bg-muted/35 px-0.5">
                {targetWidthPct > 0 && (
                  <div
                    aria-hidden="true"
                    title={`${targetLabel}: ${formatLakh(item.target ?? 0)}`}
                    className="absolute inset-y-0.5 left-0 rounded bg-slate-200/85 dark:bg-slate-700/65 transition-[width] duration-500"
                    style={{ width: `${Math.max(2, targetWidthPct)}%` }}
                  />
                )}
                <div
                  aria-hidden="true"
                  title={`Billed: ${formatLakh(item.billed)}`}
                  className="relative z-10 h-3 rounded bg-blue-600 shadow-xs transition-[width] duration-500 dark:bg-blue-500"
                  style={{ width: `${item.billed > 0 ? Math.max(1.5, billedPct) : 0}%` }}
                />
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 tabular-nums">
                <span className="text-xs font-semibold text-foreground">
                  {formatLakh(item.billed)}
                  <span className="font-normal text-muted-foreground">
                    {' '}
                    / {item.target !== null ? formatLakh(item.target) : 'No target'}
                  </span>
                </span>
                {pct !== null ? (
                  <span
                    className={cn(
                      'inline-flex min-w-[44px] justify-center rounded px-1.5 py-0.5 text-[11px] font-semibold',
                      pct >= 80
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                        : pct >= 60
                          ? 'bg-blue-500/12 text-blue-700 dark:text-blue-300'
                          : 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
                    )}
                  >
                    {Math.round(pct)}%
                  </span>
                ) : (
                  <span className="min-w-[44px] text-center text-[11px] text-muted-foreground">—</span>
                )}
                {item.overdue > 0 && (
                  <span className="inline-flex items-center rounded bg-rose-50 px-1.5 py-0.5 text-[11px] font-semibold text-rose-700 ring-1 ring-rose-200/70 dark:bg-rose-950/50 dark:text-rose-300 dark:ring-rose-800/50">
                    {formatLakh(item.overdue)} overdue
                  </span>
                )}
              </div>
            </button>
            {item.isExpanded && inlineSeries && (
              <div className="px-1">
                <InlineEntityAccordion
                  entityTitle={item.label}
                  entitySubtitle={item.sublabel}
                  series={inlineSeries}
                  actionLabel={item.accordionActionLabel}
                  onViewFullRecord={item.onViewFullRecord}
                  onClose={() => onCloseAccordion?.()}
                />
              </div>
            )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
