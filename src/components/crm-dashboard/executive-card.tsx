import { useNavigate } from 'react-router-dom'
import { Fragment, useState } from 'react'
import {
  Activity,
  AlertTriangle,
  Check,
  Mail,
  MessageCircle,
  Pencil,
  Phone,
  SlidersHorizontal,
  Sparkles,
  UserCheck,
  X,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { formatOrderRecency } from '@/lib/orderRecency'
import type { ExecutiveRole } from '@/lib/workspace'
import { formatINR, formatLakh } from './format'
import { InlineEntityAccordion } from './inline-entity-accordion'
import { OverlayDialog } from './overlay-dialog'
import { Panel, StatusPill } from './panel'
import type { DashboardSelection, ExecutivePerformance, FranchisePartner, SalesTrendSeries } from './types'

const ROLE_OPTIONS: ExecutiveRole[] = [
  'Senior Exec',
  'Acquisition Exec',
  'Account Manager',
  'Inside Sales Exec',
]

export interface ExecutiveMatrixProps {
  executives: ExecutivePerformance[]
  partners: FranchisePartner[]
  selectedOwner: string
  activeSelection?: DashboardSelection | null
  getEntityTrendSeries?: (selection: DashboardSelection) => SalesTrendSeries
  telemetrySource?: 'activity_events' | 'remarks_fallback'
  dayOfMonth: number
  onSelectOwner: (owner: string) => void
  onSelectEntity?: (selection: DashboardSelection | null) => void
  onViewFullRecord?: (selection: DashboardSelection) => void
  onUpdateQuota: (owner: string, quota: number | null) => void
  onUpdateRole: (owner: string, role: ExecutiveRole) => void
  onSelectPartner: (partnerId: string) => void
}

interface ExecutiveCardProps extends ExecutiveMatrixProps {
  unassignedCount: number
  unassignedOverdue: number
  isRouting?: boolean
  onAutoRouteUnassigned: () => void
}

function getCoachingDiagnosis(exec: ExecutivePerformance, dayOfMonth: number): {
  tone: 'critical' | 'warning' | 'info'
  headline: string
  detail: string
} {
  const callsPerDay = dayOfMonth > 0 ? exec.callsLogged / dayOfMonth : exec.callsLogged
  const attainment = exec.attainmentPct ?? 0

  if (exec.overdueReceivables > exec.collectedMtd && exec.overdueReceivables > 0) {
    return {
      tone: 'critical',
      headline: 'Collection & credit risk',
      detail: `Overdue exposure (${formatLakh(exec.overdueReceivables)}) exceeds MTD cash collected (${formatLakh(exec.collectedMtd)}). Pause new credit dispatches until overdue bills settle.`,
    }
  }
  if (attainment < 60 && callsPerDay < 1.5) {
    return {
      tone: 'warning',
      headline: 'Effort / cadence gap',
      detail: `At ${Math.round(attainment)}% of quota with ${exec.callsLogged} calls logged (${callsPerDay.toFixed(1)}/day). Increase daily outbound call & WhatsApp follow-up volume on dormant accounts.`,
    }
  }
  if (attainment < 60 && callsPerDay >= 1.5) {
    return {
      tone: 'warning',
      headline: 'Pitch / scheme conversion gap',
      detail: `Active outreach (${exec.callsLogged} calls, ${exec.whatsappSent} WhatsApp) hasn't converted to target (${Math.round(attainment)}%). Review rate card competitiveness, scheme slabs, or call quality.`,
    }
  }
  return {
    tone: 'info',
    headline: 'Healthy pace & commercial hygiene',
    detail: `${Math.round(attainment)}% quota attainment with ${formatLakh(exec.collectedMtd)} collected MTD and ${exec.dormantAccountCount} dormant accounts remaining to activate.`,
  }
}

export function ExecutiveMatrixView({
  executives,
  partners,
  selectedOwner,
  activeSelection = null,
  getEntityTrendSeries,
  telemetrySource = 'remarks_fallback',
  dayOfMonth,
  onSelectOwner,
  onSelectEntity,
  onViewFullRecord,
  onUpdateQuota,
  onUpdateRole,
  onSelectPartner,
}: ExecutiveMatrixProps) {
  const navigate = useNavigate()
  const [editingOwner, setEditingOwner] = useState<string | null>(null)
  const [quotaInput, setQuotaInput] = useState('')
  const [coachingOwner, setCoachingOwner] = useState<string | null>(null)

  const coachedExec = executives.find((e) => !e.isUnassigned && e.owner === coachingOwner) ?? null
  const coachedPartners = coachedExec
    ? partners
        .filter((p) => p.owner === coachedExec.owner)
        .sort((a, b) => b.overdueAmount - a.overdueAmount || a.billedThisMonth - b.billedThisMonth)
    : []

  const startEdit = (exec: ExecutivePerformance, event: React.MouseEvent) => {
    event.stopPropagation()
    setEditingOwner(exec.owner)
    setQuotaInput(String(Math.round(exec.quota)))
  }

  const saveEdit = (owner: string, event: React.FormEvent) => {
    event.preventDefault()
    event.stopPropagation()
    const num = Number(quotaInput)
    onUpdateQuota(owner, Number.isFinite(num) && num > 0 ? num : null)
    setEditingOwner(null)
  }

  // Aggregate 6M monthly sparkline & 90D realized revenue per executive from partners
  const sixMonthByExec = new Map<string, { sums: number[]; labels: string[]; realized90d: number }>()
  partners.forEach((p) => {
    const key = p.owner ?? 'Unassigned Pool'
    const existing = sixMonthByExec.get(key) || {
      sums: p.monthlyTrajectory.map(() => 0),
      labels: p.monthlyTrajectory.map((m) => m.label),
      realized90d: 0,
    }
    p.monthlyTrajectory.forEach((m, i) => {
      existing.sums[i] = (existing.sums[i] ?? 0) + m.amount
    })
    existing.realized90d += p.rolling90dRevenue
    sixMonthByExec.set(key, existing)
  })

  return (
    <>
      {executives.length === 0 ? (
        <p className="px-5 py-8 text-center text-sm text-muted-foreground">
          No executive data matches the current filters.
        </p>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-[11px] text-slate-500 dark:text-slate-400 border-b border-slate-100 dark:border-slate-800 md:px-5">
            <span className="inline-flex items-center gap-1.5">
              <Activity className="size-3.5 text-[#1E3A8A] dark:text-blue-400" />
              Telemetry source:{' '}
              <strong className="text-slate-800 dark:text-slate-200">
                {telemetrySource === 'activity_events'
                  ? 'Immutable Activity Ledger (/activity)'
                  : 'CRM Remarks Fallback'}
              </strong>
            </span>
            <button
              type="button"
              onClick={() => navigate('/activity')}
              className="font-semibold text-[#1E3A8A] dark:text-blue-400 hover:underline cursor-pointer"
            >
              Open Activity Monitor →
            </button>
          </div>
          <div className="relative overflow-x-auto">
            <table className="w-full min-w-[820px] text-left text-[13px]">
            <thead className="sticky top-0 z-10 border-y border-[#C7D9F2] bg-[#EBF2FC] text-[10.5px] font-semibold uppercase tracking-wider text-[#1E3A5F] dark:border-slate-700 dark:bg-slate-800/95 dark:text-slate-200">
              <tr>
                <th scope="col" className="px-3 py-2.5">Executive &amp; 6M trend</th>
                <th scope="col" className="px-2.5 py-2.5">Target vs. billed MTD</th>
                <th scope="col" className="px-2.5 py-2.5">Collections vs. overdue</th>
                <th scope="col" className="px-2.5 py-2.5">Activity telemetry</th>
                <th scope="col" className="px-2.5 py-2.5">Conversion &amp; AOV</th>
                <th scope="col" className="px-3 py-2.5 text-right">SLA &amp; coach</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {executives.map((exec, index) => {
                const filterKey = exec.isUnassigned ? 'unassigned' : exec.owner
                const isSelected =
                  (activeSelection?.type === 'executive' && activeSelection.id === filterKey) ||
                  (!activeSelection && selectedOwner === filterKey)
                const isExpanded = activeSelection?.type === 'executive' && activeSelection.id === filterKey
                const pct = exec.attainmentPct ?? 0
                const barWidth = Math.min(100, Math.max(0, pct))
                const isEditing = editingOwner === exec.owner && !exec.isUnassigned
                const hist = sixMonthByExec.get(exec.owner)
                const maxHist = hist ? Math.max(1, ...hist.sums) : 1
                const selectionObj: DashboardSelection = {
                  type: 'executive',
                  id: filterKey,
                  name: exec.owner,
                }
                const inlineSeries = isExpanded && getEntityTrendSeries ? getEntityTrendSeries(selectionObj) : null

                return (
                  <Fragment key={exec.owner}>
                  <tr
                    onClick={() => {
                      if (onSelectEntity) {
                        onSelectEntity(isExpanded ? null : selectionObj)
                      } else {
                        onSelectOwner(isSelected ? 'all' : filterKey)
                      }
                    }}
                    className={cn(
                      'cursor-pointer transition-colors hover:bg-muted/50',
                      exec.isUnassigned && 'bg-destructive-soft/35 hover:bg-destructive-soft/50',
                      isSelected && 'bg-primary/8 ring-1 ring-inset ring-primary/30',
                    )}
                  >
                    {/* 1. Executive, Role, Active/Dormant & 6M Sparkline */}
                    <td className="px-5 py-3">
                      <div className="flex items-start gap-2.5">
                        <span
                          className={cn(
                            'mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-bold',
                            exec.isUnassigned
                              ? 'bg-destructive/15 text-destructive'
                              : index === 0
                                ? 'bg-primary text-primary-foreground'
                                : 'bg-muted text-muted-foreground',
                          )}
                        >
                          {exec.isUnassigned ? '!' : index + 1}
                        </span>
                        <div className="flex flex-col gap-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className={cn('font-semibold', exec.isUnassigned ? 'text-destructive' : 'text-foreground')}>
                              {exec.owner}
                            </span>
                            <span className="rounded bg-muted px-1.5 py-0.2 text-[10px] font-medium text-muted-foreground">
                              {exec.role}
                            </span>
                          </div>
                          <div className="flex items-center gap-2.5">
                            <span className="text-[11px] tabular-nums text-muted-foreground">
                              <strong className="text-foreground">{exec.activeAccountCount}</strong> active ·{' '}
                              <strong className={exec.dormantAccountCount > 0 ? 'text-warning' : 'text-foreground'}>
                                {exec.dormantAccountCount}
                              </strong>{' '}
                              dormant
                            </span>
                            {hist && (
                              <div
                                className="flex h-4 items-end gap-0.5"
                                title={`6M trajectory: ${hist.sums.map((amt, i) => `${hist.labels[i]}: ${formatLakh(amt)}`).join(' · ')} (90D: ${formatLakh(hist.realized90d)})`}
                              >
                                {hist.sums.map((amt, i) => (
                                  <span
                                    key={hist.labels[i] || i}
                                    className={cn(
                                      'w-1.5 rounded-t-[1px]',
                                      amt === 0
                                        ? 'bg-muted-foreground/25'
                                        : i === hist.sums.length - 1
                                          ? 'bg-primary'
                                          : 'bg-chart-1/75',
                                    )}
                                    style={{ height: `${Math.max(amt > 0 ? 22 : 10, Math.round((amt / maxHist) * 100))}%` }}
                                  />
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    </td>

                      {/* 2. Allocated Target vs Billed MTD + Run-Rate */}
                      <td className="px-3 py-3">
                        <div className="flex flex-col gap-1">
                          <div className="flex items-center gap-2 tabular-nums">
                            <span className="font-semibold text-foreground">{formatLakh(exec.billedMtd)}</span>
                            <span className="text-xs text-muted-foreground">/</span>
                            {exec.isUnassigned ? (
                              <span className="text-xs text-muted-foreground">
                                {exec.quota > 0 ? formatLakh(exec.quota) : '—'}
                              </span>
                            ) : isEditing ? (
                              <form
                                onSubmit={(e) => saveEdit(exec.owner, e)}
                                onClick={(e) => e.stopPropagation()}
                                className="inline-flex items-center gap-1"
                              >
                                <input
                                  type="number"
                                  min={0}
                                  step={50000}
                                  autoFocus
                                  value={quotaInput}
                                  onChange={(e) => setQuotaInput(e.target.value)}
                                  aria-label={`Quota for ${exec.owner}`}
                                  className="h-6 w-20 rounded border border-primary bg-card px-1 text-right text-xs font-semibold text-foreground focus:outline-none"
                                />
                                <button type="submit" title="Save quota" className="rounded p-0.5 text-primary hover:bg-muted cursor-pointer">
                                  <Check className="size-3" />
                                </button>
                                <button
                                  type="button"
                                  title="Cancel"
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    setEditingOwner(null)
                                  }}
                                  className="rounded p-0.5 text-muted-foreground hover:bg-muted cursor-pointer"
                                >
                                  <X className="size-3" />
                                </button>
                              </form>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                                {formatLakh(exec.quota)}
                                <button
                                  type="button"
                                  title={`Edit monthly quota for ${exec.owner}`}
                                  onClick={(e) => startEdit(exec, e)}
                                  className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
                                >
                                  <Pencil className="size-2.5" aria-hidden="true" />
                                </button>
                              </span>
                            )}
                          </div>
                          {exec.attainmentPct !== null && (
                            <div className="flex items-center gap-2">
                              <div className="h-1.5 w-20 overflow-hidden rounded-full bg-muted">
                                <div
                                  className={cn(
                                    'h-full rounded-full transition-all',
                                    pct >= 100 ? 'bg-primary' : pct >= 60 ? 'bg-warning' : 'bg-destructive',
                                  )}
                                  style={{ width: `${barWidth}%` }}
                                />
                              </div>
                              <StatusPill tone={pct >= 100 ? 'info' : pct >= 60 ? 'warning' : 'critical'}>
                                {Math.round(pct)}%
                              </StatusPill>
                            </div>
                          )}
                          <span className="text-[11px] tabular-nums text-muted-foreground">
                            {exec.quota > exec.billedMtd
                              ? `Need ${formatLakh(exec.requiredDailyRunRate)}/day`
                              : exec.quota > 0
                                ? 'Quota achieved'
                                : 'No quota'}
                          </span>
                        </div>
                      </td>

                      {/* 3. Collections vs Overdue Ratio */}
                      <td className="px-3 py-3 tabular-nums">
                        <div className="flex flex-col gap-0.5">
                          <span className="text-xs font-semibold text-foreground">
                            Collected: {exec.collectedMtd > 0 ? formatLakh(exec.collectedMtd) : '₹0'}
                          </span>
                          <span
                            className={cn(
                              'text-xs font-medium',
                              exec.overdueReceivables > 0 ? 'text-destructive' : 'text-muted-foreground',
                            )}
                          >
                            Overdue: {exec.overdueReceivables > 0 ? formatINR(exec.overdueReceivables) : '—'}
                          </span>
                          <span className="text-[11px] text-muted-foreground">
                            {exec.collectionRatioPct !== null
                              ? `Collection ratio: ${exec.collectionRatioPct}%`
                              : 'No due balance'}
                          </span>
                        </div>
                      </td>

                      {/* 4. Inside-Sales Activity Telemetry */}
                      <td className="px-3 py-3 tabular-nums">
                        {exec.isUnassigned ? (
                          <span className="text-xs text-muted-foreground">Unowned outreach</span>
                        ) : (
                          <div className="flex flex-col gap-0.5 text-xs">
                            <span className="inline-flex items-center gap-1.5 text-foreground">
                              <Phone className="size-3 text-primary" aria-hidden="true" />
                              <strong>{exec.callsLogged}</strong> {exec.callsLogged === 1 ? 'call' : 'calls'}
                              {exec.connectRatePct !== null && (
                                <span className="rounded bg-muted px-1 text-[10px] font-semibold text-foreground">
                                  {exec.connectRatePct}% conn
                                </span>
                              )}
                            </span>
                            <span className="inline-flex items-center gap-2 text-[11px] text-muted-foreground">
                              <span className="inline-flex items-center gap-1">
                                <MessageCircle className="size-3 text-emerald-600" aria-hidden="true" />
                                {exec.whatsappSent} WA ({exec.quotesSent} {exec.quotesSent === 1 ? 'quote' : 'quotes'})
                              </span>
                              <span className="inline-flex items-center gap-1">
                                <Mail className="size-3" aria-hidden="true" />
                                {exec.emailsSent}
                              </span>
                            </span>
                          </div>
                        )}
                      </td>

                      {/* 5. Conversion & Reorder Velocity */}
                      <td className="px-3 py-3 tabular-nums">
                        <div className="flex flex-col gap-0.5 text-xs">
                          <span className="font-semibold text-foreground">
                            AOV: {exec.avgOrderValue > 0 ? formatLakh(exec.avgOrderValue) : '—'}
                          </span>
                          <span className="text-[11px] text-muted-foreground">
                            New closed: <strong className="text-foreground">{exec.newPartnersClosed}</strong>
                          </span>
                          <span className="text-[11px] text-muted-foreground">
                            Quote win: {exec.quoteWinRatePct !== null ? `${exec.quoteWinRatePct}%` : '—'}
                          </span>
                        </div>
                      </td>

                      {/* 6. SLA Breaches & Coaching */}
                      <td className="px-5 py-3 text-right tabular-nums">
                        <div className="flex flex-col items-end gap-1.5">
                          {exec.breachedFollowUps > 0 ? (
                            <span className="inline-flex items-center gap-1 rounded bg-destructive-soft px-2 py-0.5 text-[11px] font-semibold text-destructive">
                              <AlertTriangle className="size-3" aria-hidden="true" />
                              {exec.breachedFollowUps} breached
                            </span>
                          ) : (
                            <span className="text-[11px] text-muted-foreground">0 SLA breaches</span>
                          )}
                          {!exec.isUnassigned && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation()
                                setCoachingOwner(exec.owner)
                              }}
                              className="inline-flex items-center gap-1 rounded border border-border bg-card px-2 py-1 text-[11px] font-semibold text-primary hover:bg-muted cursor-pointer"
                            >
                              <SlidersHorizontal className="size-3" aria-hidden="true" />
                              Coach
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                    {isExpanded && inlineSeries && (
                      <tr className="bg-muted/20">
                        <td colSpan={6} className="px-4 py-3 md:px-5">
                          <InlineEntityAccordion
                            entityTitle={exec.owner}
                            entitySubtitle={`${exec.role} · ${exec.activeAccountCount}/${exec.accountCount} active · Quota ${formatLakh(exec.quota)}`}
                            series={inlineSeries}
                            actionLabel="View Full Record"
                            onViewFullRecord={onViewFullRecord ? () => onViewFullRecord(selectionObj) : undefined}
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
        </>
      )}

      {/* Executive Coaching & Effort Diagnostics Drawer */}
      <OverlayDialog
        open={coachedExec !== null}
        variant="drawer"
        title={coachedExec ? `${coachedExec.owner} · Scorecard` : 'Executive Coaching'}
        description={coachedExec ? `${coachedExec.role} · ${coachedExec.accountCount} assigned partners` : undefined}
        onClose={() => setCoachingOwner(null)}
      >
        {coachedExec && (
          <div className="flex flex-col gap-4">
            {(() => {
              const diag = getCoachingDiagnosis(coachedExec, dayOfMonth)
              return (
                <div
                  className={cn(
                    'rounded-lg border p-3.5 text-xs',
                    diag.tone === 'critical'
                      ? 'border-destructive/40 bg-destructive-soft'
                      : diag.tone === 'warning'
                        ? 'border-warning-border bg-warning-soft'
                        : 'border-border bg-info-soft/50',
                  )}
                >
                  <p className="font-bold text-foreground uppercase tracking-wide text-[11px]">{diag.headline}</p>
                  <p className="mt-1 text-foreground/90 leading-relaxed">{diag.detail}</p>
                </div>
              )
            })()}

            <div className="grid grid-cols-2 gap-3 rounded-lg border border-border p-3.5 text-xs">
              <div>
                <span className="text-muted-foreground block">Billed MTD / Quota</span>
                <span className="text-sm font-bold tabular-nums text-foreground">
                  {formatLakh(coachedExec.billedMtd)} / {formatLakh(coachedExec.quota)}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground block">Collected / Overdue</span>
                <span className="text-sm font-bold tabular-nums text-foreground">
                  {formatLakh(coachedExec.collectedMtd)} /{' '}
                  <span className={coachedExec.overdueReceivables > 0 ? 'text-destructive' : ''}>
                    {formatLakh(coachedExec.overdueReceivables)}
                  </span>
                </span>
              </div>
              <div>
                <span className="text-muted-foreground block">Calls &amp; Connect Rate</span>
                <span className="text-sm font-semibold tabular-nums text-foreground">
                  {coachedExec.callsLogged} calls ({coachedExec.connectedCalls} connected
                  {coachedExec.connectRatePct !== null ? ` · ${coachedExec.connectRatePct}%` : ''})
                </span>
              </div>
              <div>
                <span className="text-muted-foreground block">WhatsApp, Quotes &amp; Email</span>
                <span className="text-sm font-semibold tabular-nums text-foreground">
                  {coachedExec.whatsappSent} WA · {coachedExec.quotesSent} quotes · {coachedExec.emailsSent} email
                </span>
              </div>
            </div>

            <div className="flex flex-col gap-2 rounded-lg border border-border bg-muted/30 p-3.5 text-xs">
              <label htmlFor="exec-role-select" className="font-semibold text-foreground">
                Executive Role
              </label>
              <select
                id="exec-role-select"
                value={coachedExec.role}
                onChange={(e) => onUpdateRole(coachedExec.owner, e.target.value as ExecutiveRole)}
                className="h-8 rounded-md border border-input bg-card px-2.5 text-xs font-medium text-foreground"
              >
                {ROLE_OPTIONS.map((role) => (
                  <option key={role} value={role}>
                    {role}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                Assigned Portfolio ({coachedPartners.length})
              </h3>
              <div className="flex flex-col divide-y divide-border rounded-lg border border-border">
                {coachedPartners.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => {
                      setCoachingOwner(null)
                      onSelectPartner(p.id)
                    }}
                    className="flex items-center justify-between gap-2 p-3 text-left text-xs hover:bg-muted/50 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-foreground truncate">{p.name}</p>
                      <p className="text-[11px] text-muted-foreground">
                        {p.territory} · {formatOrderRecency(p.daysSinceLastOrder, 'long')}
                      </p>
                    </div>
                    <div className="text-right shrink-0 tabular-nums">
                      <p className="font-semibold text-foreground">
                        {p.billedThisMonth > 0 ? formatLakh(p.billedThisMonth) : 'Dormant'}
                      </p>
                      {p.overdueAmount > 0 && (
                        <p className="text-[11px] font-medium text-destructive">{formatLakh(p.overdueAmount)} overdue</p>
                      )}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </OverlayDialog>
    </>
  )
}

export function ExecutiveCard(props: ExecutiveCardProps) {
  const {
    unassignedCount,
    unassignedOverdue,
    isRouting = false,
    onAutoRouteUnassigned,
    ...matrixProps
  } = props

  return (
    <Panel
      id="executive-leaderboard"
      title="Sales Executive Performance & Quota Matrix"
      subtitle="Lagging outcomes (billing & cash collected) + leading effort (calls, WhatsApp, emails, connect & conversion)"
      bodyClassName="px-0 pb-0 md:px-0 md:pb-0"
      action={
        unassignedCount > 0 ? (
          <button
            type="button"
            disabled={isRouting}
            onClick={onAutoRouteUnassigned}
            className="inline-flex items-center gap-1.5 rounded-md bg-destructive px-2.5 py-1.5 text-xs font-semibold text-white shadow-xs hover:bg-destructive/90 disabled:opacity-60 cursor-pointer"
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
      }
    >
      <ExecutiveMatrixView {...matrixProps} />
    </Panel>
  )
}
