import { useMemo, useState } from 'react'
import {
  ArrowDownRight,
  ArrowUpRight,
  ChevronRight,
  GitCompareArrows,
  Info,
  RefreshCw,
  Sparkles,
  UserCheck,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import type { PartnerCohort } from '@/lib/partnerTrajectory'
import type { ExecutiveRole } from '@/lib/workspace'
import { ExecutiveMatrixView } from './executive-card'
import { formatLakh } from './format'
import { Panel, StatusPill } from './panel'
import type { ExecutivePerformance, FranchisePartner, TerritoryPerformance } from './types'

type MatrixViewMode = 'territory' | 'partner' | 'executive'
type SortKey = 'gap' | 'billed' | 'overdue'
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
  dayOfMonth?: number
  unassignedCount?: number
  unassignedOverdue?: number
  isRouting?: boolean
  allocationNote?: string
  isSyncingTiers?: boolean
  onSelectTerritory?: (stateName: string) => void
  onSelectPartner?: (partnerId: string) => void
  onOpenCompare?: (partnerIds: string[]) => void
  onSyncSuggestedTiers?: () => void
  onSelectOwner?: (owner: string) => void
  onAutoRouteUnassigned?: () => void
  onUpdateQuota?: (owner: string, quota: number | null) => void
  onUpdateRole?: (owner: string, role: ExecutiveRole) => void
}

export function TerritoryCard({
  territories,
  partners,
  executivePartners,
  executives = [],
  selectedOwner = 'all',
  dayOfMonth = 1,
  unassignedCount = 0,
  unassignedOverdue = 0,
  isRouting = false,
  allocationNote,
  isSyncingTiers = false,
  onSelectTerritory,
  onSelectPartner,
  onOpenCompare,
  onSyncSuggestedTiers,
  onSelectOwner,
  onAutoRouteUnassigned,
  onUpdateQuota,
  onUpdateRole,
}: TerritoryCardProps) {
  const [viewMode, setViewMode] = useState<MatrixViewMode>('territory')
  const [sortBy, setSortBy] = useState<SortKey>('gap')
  const [showMethod, setShowMethod] = useState(false)
  const [cohortFilter, setCohortFilter] = useState<CohortFilter>('all')
  const [selectedCompareIds, setSelectedCompareIds] = useState<string[]>([])

  const sortedTerritories = useMemo(() => {
    const copy = [...territories]
    copy.sort((a, b) => {
      if (sortBy === 'gap') {
        if (a.gap === null && b.gap === null) return b.billed - a.billed
        if (a.gap === null) return 1
        if (b.gap === null) return -1
        return a.gap - b.gap
      }
      if (sortBy === 'overdue') {
        return b.overdueReceivables - a.overdueReceivables
      }
      return b.billed - a.billed
    })
    return copy
  }, [territories, sortBy])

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

  const filteredPartners = useMemo(() => {
    const list =
      cohortFilter === 'all' ? partners : partners.filter((p) => p.cohort === cohortFilter)
    return [...list].sort((a, b) => b.rolling90dRevenue - a.rolling90dRevenue || b.billedThisMonth - a.billedThisMonth)
  }, [partners, cohortFilter])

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
      bodyClassName="px-0 pb-0 md:px-0 md:pb-0"
      action={
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="tablist"
            aria-label="Matrix view mode"
            className="flex items-center gap-0.5 rounded-md border border-border bg-muted/60 p-0.5 text-xs"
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
                  'rounded px-2.5 py-1 font-medium transition-colors cursor-pointer',
                  viewMode === tab.key ? 'bg-primary text-primary-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {viewMode === 'territory' && (
            <>
              <button
                type="button"
                onClick={() => setShowMethod((prev) => !prev)}
                className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2 py-1 text-[11px] font-medium text-muted-foreground hover:text-foreground cursor-pointer"
              >
                <Info className="size-3" aria-hidden="true" />
                {showMethod ? 'Hide method' : 'Allocation method'}
              </button>
              <div className="flex items-center gap-1 rounded-md border border-border bg-muted/60 p-0.5 text-xs">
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
                      'rounded px-2.5 py-1 font-medium transition-colors cursor-pointer',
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
              {onSyncSuggestedTiers && tierMismatchCount > 0 && (
                <button
                  type="button"
                  disabled={isSyncingTiers}
                  onClick={onSyncSuggestedTiers}
                  className="inline-flex items-center gap-1.5 rounded-md border border-border bg-card px-2.5 py-1 text-xs font-semibold text-foreground hover:bg-muted disabled:opacity-60 cursor-pointer"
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
                  className="inline-flex items-center gap-1.5 rounded-md bg-primary px-2.5 py-1 text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  <GitCompareArrows className="size-3.5" aria-hidden="true" />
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
                className="inline-flex items-center gap-1.5 rounded-md bg-destructive px-2.5 py-1 text-xs font-semibold text-white shadow-xs hover:bg-destructive/90 disabled:opacity-60 cursor-pointer"
              >
                <Sparkles className="size-3.5" aria-hidden="true" />
                {isRouting
                  ? 'Routing…'
                  : `Auto-route ${unassignedCount} unassigned${unassignedOverdue > 0 ? ` (${formatLakh(unassignedOverdue)} overdue)` : ''}`}
              </button>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-md bg-info-soft px-2.5 py-1 text-xs font-medium text-primary">
                <UserCheck className="size-3.5" aria-hidden="true" />
                100% accounts owned
              </span>
            )
          )}
        </div>
      }
    >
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
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[700px] text-left text-sm">
                <thead className="border-y border-border bg-muted/60 text-xs font-medium text-muted-foreground">
                  <tr>
                    <th scope="col" className="px-5 py-2.5 font-medium">Territory</th>
                    <th scope="col" className="px-3 py-2.5 text-right font-medium">Billed sales</th>
                    <th scope="col" className="px-3 py-2.5 text-right font-medium">Allocated target</th>
                    <th scope="col" className="px-3 py-2.5 text-right font-medium">% of target</th>
                    <th scope="col" className="px-3 py-2.5 text-right font-medium">Gap to target</th>
                    <th scope="col" className="px-3 py-2.5 text-right font-medium">Overdue receivables</th>
                    <th scope="col" className="px-5 py-2.5 text-right font-medium">Accounts</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {sortedTerritories.map((t) => {
                    const isBehind = t.gap !== null && t.gap < 0
                    return (
                      <tr
                        key={t.state}
                        onClick={() => onSelectTerritory?.(t.state)}
                        className={cn(
                          'transition-colors hover:bg-muted/50',
                          onSelectTerritory ? 'cursor-pointer' : '',
                        )}
                      >
                        <td className="px-5 py-3 font-semibold text-foreground">
                          <span className="inline-flex items-center gap-1.5">
                            {t.state}
                            {onSelectTerritory && <ChevronRight className="size-3.5 text-muted-foreground" aria-hidden="true" />}
                          </span>
                        </td>
                        <td className="px-3 py-3 text-right font-semibold tabular-nums text-foreground">
                          {formatLakh(t.billed)}
                        </td>
                        <td className="px-3 py-3 text-right tabular-nums text-muted-foreground">
                          {t.allocatedTarget !== null ? formatLakh(t.allocatedTarget) : 'No target'}
                        </td>
                        <td className="px-3 py-3 text-right tabular-nums">
                          {t.targetPct !== null ? (
                            <div
                              className="relative ml-auto inline-flex w-28 items-center justify-end overflow-hidden rounded-md border border-border/60 bg-muted/40 px-2.5 py-1"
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
                            'px-3 py-3 text-right font-semibold tabular-nums',
                            t.gap === null
                              ? 'text-muted-foreground'
                              : isBehind
                                ? 'text-destructive'
                                : 'text-emerald-600 dark:text-emerald-400',
                          )}
                        >
                          {t.gap !== null ? `${t.gap >= 0 ? '+' : '-'}${formatLakh(Math.abs(t.gap))}` : '—'}
                        </td>
                        <td
                          className={cn(
                            'px-3 py-3 text-right font-medium tabular-nums',
                            t.overdueReceivables > 0 ? 'text-destructive' : 'text-muted-foreground',
                          )}
                        >
                          {t.overdueReceivables > 0 ? formatLakh(t.overdueReceivables) : '—'}
                        </td>
                        <td className="px-5 py-3 text-right tabular-nums text-muted-foreground">{t.accountCount}</td>
                      </tr>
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
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[920px] text-left text-sm">
                <thead className="border-y border-border bg-muted/60 text-xs font-medium text-muted-foreground">
                  <tr>
                    <th scope="col" className="w-10 pl-5 pr-2 py-2.5">
                      <span className="sr-only">Compare</span>
                    </th>
                    <th scope="col" className="px-3 py-2.5 font-medium">Franchise partner</th>
                    <th scope="col" className="px-3 py-2.5 font-medium">6M order trend</th>
                    <th scope="col" className="px-3 py-2.5 font-medium">Cohort &amp; cycle</th>
                    <th scope="col" className="px-3 py-2.5 text-right font-medium">MTD vs. 3M avg</th>
                    <th scope="col" className="px-3 py-2.5 text-right font-medium">90D realized</th>
                    <th scope="col" className="px-5 py-2.5 font-medium">Tier governance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {filteredPartners.map((p) => {
                    const isChecked = selectedCompareIds.includes(p.id)
                    const checkDisabled = !isChecked && selectedCompareIds.length >= 4
                    const maxBar = Math.max(1, ...p.monthlyTrajectory.map((m) => m.amount))

                    return (
                      <tr
                        key={p.id}
                        onClick={() => onSelectPartner?.(p.id)}
                        className={cn(
                          'transition-colors hover:bg-muted/50',
                          onSelectPartner && 'cursor-pointer',
                          isChecked && 'bg-primary/5',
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
                              {p.daysSinceLastOrder}d idle · {p.avgReorderCycleDays}d cycle ({p.reorderCycleRatio}×)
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
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* VIEW 3: IN-DEPTH EXECUTIVE PERFORMANCE & QUOTA MATRIX */}
      {viewMode === 'executive' && (
        <ExecutiveMatrixView
          executives={executives}
          partners={executivePartners ?? partners}
          selectedOwner={selectedOwner}
          dayOfMonth={dayOfMonth}
          onSelectOwner={(owner) => onSelectOwner?.(owner)}
          onUpdateQuota={(owner, quota) => onUpdateQuota?.(owner, quota)}
          onUpdateRole={(owner, role) => onUpdateRole?.(owner, role)}
          onSelectPartner={(partnerId) => onSelectPartner?.(partnerId)}
        />
      )}
    </Panel>
  )
}
