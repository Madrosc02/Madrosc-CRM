import React, { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, CheckCircle2, ChevronRight, PhoneCall } from 'lucide-react'
import { cn } from '@/lib/utils'
import { supabase } from '@/lib/supabase'
import { getOverdueFollowUpDays } from '@/lib/workspace'
import { formatDisplayDate, formatLakh } from './format'
import type { AttentionBadge, AttentionItem, AttentionTone, FranchisePartner } from './types'

interface ChurnAlertRow {
  customer_id: string
  firm_name: string
  assigned_executive: string
  alert_type: 'Broken Reorder Rhythm' | 'Wallet-Share Drop'
  days_since_last_order: number
  avg_6m_monthly_sale: number
  drop_pct: number
}

type RadarTab = 'priority' | 'churn' | 'past-due' | 'unassigned'

const DOT_CLASSES: Record<AttentionTone, string> = {
  critical: 'bg-rose-600',
  warning: 'bg-amber-500',
  info: 'bg-blue-600',
}

const BADGE_CLASSES: Record<AttentionTone, string> = {
  critical: 'bg-rose-50 text-rose-700 ring-1 ring-rose-200/70 dark:bg-rose-950/50 dark:text-rose-300 dark:ring-rose-800/50',
  warning: 'bg-amber-50 text-amber-800 ring-1 ring-amber-200/70 dark:bg-amber-950/50 dark:text-amber-300 dark:ring-amber-800/50',
  info: 'bg-blue-50 text-blue-700 ring-1 ring-blue-200/70 dark:bg-blue-950/50 dark:text-blue-300 dark:ring-blue-800/50',
}

interface PriorityActionRadarProps {
  items: AttentionItem[]
  partners: FranchisePartner[]
  assignableOwners: string[]
  onViewAll: () => void
  onSelectPartner: (partnerId: string) => void
  onItemAction: (item: AttentionItem) => void
  onAssignOwner: (partnerId: string, ownerName: string) => void | Promise<void>
  onLaunchCallMode: (partnerId: string) => void
}

export const PriorityActionRadar: React.FC<PriorityActionRadarProps> = ({
  items,
  partners,
  assignableOwners,
  onViewAll,
  onSelectPartner,
  onItemAction,
  onAssignOwner,
  onLaunchCallMode,
}) => {
  const [tab, setTab] = useState<RadarTab>('priority')
  const [assigningId, setAssigningId] = useState<string | null>(null)
  const [rpcChurnRows, setRpcChurnRows] = useState<ChurnAlertRow[]>([])

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const { data, error } = await supabase.rpc('fetch_silent_partner_churn_alerts')
        if (!cancelled && !error && Array.isArray(data)) {
          setRpcChurnRows(data as ChurnAlertRow[])
        }
      } catch {
        // Gracefully rely on local trajectory churn detection
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  const churnEntries = useMemo(() => {
    if (rpcChurnRows.length > 0) {
      const partnerById = new Map(partners.map((p) => [p.id, p]))
      return rpcChurnRows.map((row) => {
        const p = partnerById.get(row.customer_id)
        return {
          id: `churn-${row.customer_id}`,
          partnerId: row.customer_id,
          name: row.firm_name,
          owner: p?.owner ?? (row.assigned_executive || null),
          badgeLabel: row.alert_type === 'Broken Reorder Rhythm' ? `${row.days_since_last_order}d silent` : 'Churn Risk',
          tone: 'critical' as AttentionTone,
          meta:
            row.alert_type === 'Broken Reorder Rhythm'
              ? `Broken rhythm · 6M avg ${formatLakh(Number(row.avg_6m_monthly_sale) || 0)}`
              : `-${Math.round(row.drop_pct)}% drop · 6M avg ${formatLakh(Number(row.avg_6m_monthly_sale) || 0)}`,
        }
      })
    }

    return partners
      .filter((p) => p.isSilentChurnRisk)
      .map((p) => ({
        id: `churn-local-${p.id}`,
        partnerId: p.id,
        name: p.name,
        owner: p.owner,
        badgeLabel: p.cohort === 'At-Risk' ? 'At-Risk' : 'Slipping',
        tone: (p.cohort === 'At-Risk' ? 'critical' : 'warning') as AttentionTone,
        meta: `${p.momDeltaPct !== null ? `${p.momDeltaPct}% MoM · ` : ''}3M avg ${formatLakh(p.rolling3mAvg)}`,
      }))
  }, [rpcChurnRows, partners])

  const pastDueItems = useMemo(
    () =>
      items.filter(
        (i) => (i.overdueAmount ?? 0) > 0 || getOverdueFollowUpDays(i.dueDate) > 0,
      ),
    [items],
  )

  const unassignedItems = useMemo(
    () => items.filter((i) => !i.owner),
    [items],
  )

  const activeAttentionList =
    tab === 'past-due'
      ? pastDueItems
      : tab === 'unassigned'
        ? unassignedItems
        : items

  const handleAssign = async (partnerId: string, nextOwner: string) => {
    setAssigningId(partnerId)
    try {
      await onAssignOwner(partnerId, nextOwner)
    } finally {
      setAssigningId((cur) => (cur === partnerId ? null : cur))
    }
  }

  return (
    <div className="flex h-full min-h-[340px] flex-col rounded-xl border border-[#E2E8F0] dark:border-[#1E293B] bg-white dark:bg-[#0F172A] shadow-[0_1px_2px_rgba(15,23,42,0.04)] overflow-hidden">
      {/* Sticky Header */}
      <div className="shrink-0 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 px-3.5 py-2.5 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-[14px] font-semibold text-slate-900 dark:text-white tracking-tight">
            Priority Action Radar
          </h2>
          <button
            type="button"
            onClick={onViewAll}
            className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[#1E3A8A] dark:text-blue-400 hover:underline cursor-pointer shrink-0 tabular-nums"
          >
            View all ({items.length})
            <ChevronRight className="size-3.5" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1" role="tablist" aria-label="Priority Radar filter">
          {(
            [
              { id: 'priority' as const, label: 'Priority' },
              { id: 'churn' as const, label: `Silent Churn (${churnEntries.length})` },
              { id: 'past-due' as const, label: `Past Due (${pastDueItems.length})` },
              { id: 'unassigned' as const, label: `Unassigned (${unassignedItems.length})` },
            ]
          ).map((pill) => (
            <button
              key={pill.id}
              type="button"
              role="tab"
              aria-selected={tab === pill.id}
              onClick={() => setTab(pill.id)}
              className={cn(
                'rounded-md px-2 py-0.5 text-[10.5px] font-semibold transition-colors cursor-pointer tabular-nums whitespace-nowrap',
                tab === pill.id
                  ? 'bg-[#0F1E3D] text-white dark:bg-blue-600'
                  : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-100',
              )}
            >
              {pill.label}
            </button>
          ))}
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80 px-1">
        {tab === 'churn' ? (
          churnEntries.length === 0 ? (
            <div className="flex h-full min-h-[200px] flex-col items-center justify-center gap-2 px-6 text-center">
              <span className="inline-flex size-10 items-center justify-center rounded-full bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="size-5" />
              </span>
              <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                All active partners are ordering smoothly on rhythm
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Silent reorder drops (&ge;35% vs 6M avg) will surface here automatically.
              </p>
            </div>
          ) : (
            churnEntries.map((entry) => {
              const ownerOpts =
                entry.owner && !assignableOwners.includes(entry.owner)
                  ? [entry.owner, ...assignableOwners]
                  : assignableOwners
              return (
                <div key={entry.id} className="px-2.5 py-2.5 hover:bg-slate-50/70 dark:hover:bg-slate-800/35 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onSelectPartner(entry.partnerId)}
                      title={entry.name}
                      className="flex min-w-0 flex-1 items-center gap-1.5 text-left cursor-pointer group"
                    >
                      <span className="size-1.5 shrink-0 rounded-full bg-rose-600" />
                      <span className="truncate text-[13px] font-semibold text-slate-900 dark:text-white group-hover:text-[#1E3A8A] dark:group-hover:text-blue-400">
                        {entry.name}
                      </span>
                    </button>
                    <div className="flex shrink-0 items-center gap-1">
                      <select
                        aria-label={`Assign executive for ${entry.name}`}
                        value={entry.owner ?? ''}
                        disabled={assigningId === entry.partnerId}
                        onChange={(e) => void handleAssign(entry.partnerId, e.target.value)}
                        className={cn(
                          'h-6 max-w-[92px] rounded border px-1 text-[10.5px] font-medium cursor-pointer',
                          entry.owner
                            ? 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200'
                            : 'border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300',
                        )}
                      >
                        <option value="">Assign</option>
                        {ownerOpts.map((exec) => (
                          <option key={exec} value={exec}>{exec}</option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => onLaunchCallMode(entry.partnerId)}
                        className="inline-flex h-6 items-center gap-1 rounded border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/50 px-1.5 text-[10.5px] font-semibold text-[#1E3A8A] dark:text-blue-300 hover:bg-[#1E3A8A] hover:text-white cursor-pointer"
                      >
                        <PhoneCall className="size-3" />
                        Call
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 pl-3 text-[11px]">
                    <span className={cn('inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold leading-none whitespace-nowrap', BADGE_CLASSES[entry.tone])}>
                      <AlertTriangle className="size-2.5" />
                      {entry.badgeLabel}
                    </span>
                    <span className="truncate text-slate-500 dark:text-slate-400 tabular-nums">
                      {entry.meta}
                    </span>
                  </div>
                </div>
              )
            })
          )
        ) : activeAttentionList.length === 0 ? (
          <div className="flex h-full min-h-[200px] flex-col items-center justify-center gap-2 px-6 text-center">
            <span className="inline-flex size-10 items-center justify-center rounded-full bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="size-5" />
            </span>
            <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
              All clear in this queue
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              No commercial blockers match this filter right now.
            </p>
          </div>
        ) : (
          activeAttentionList.map((item) => {
            const overdueDays = getOverdueFollowUpDays(item.dueDate)
            const badges: AttentionBadge[] =
              item.badges && item.badges.length > 0
                ? item.badges
                : [{ label: item.badgeLabel, tone: item.tone }]
            // Strict badge hygiene: MAX 2 visible badges per row (+N overflow tooltip)
            const visibleBadges = badges.slice(0, 2)
            const overflowBadges = badges.slice(2)
            const isAssigning = Boolean(item.partnerId && assigningId === item.partnerId)
            const ownerOptions =
              item.owner && !assignableOwners.includes(item.owner)
                ? [item.owner, ...assignableOwners]
                : assignableOwners

            return (
              <div
                key={item.id}
                className="px-2.5 py-2.5 hover:bg-slate-50/70 dark:hover:bg-slate-800/35 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => (item.partnerId ? onSelectPartner(item.partnerId) : onItemAction(item))}
                    title={item.partnerName || item.title}
                    className="flex min-w-0 flex-1 items-center gap-1.5 text-left cursor-pointer group"
                  >
                    <span className={cn('size-1.5 shrink-0 rounded-full', DOT_CLASSES[item.tone])} />
                    <span className="truncate text-[13px] font-semibold text-slate-900 dark:text-white group-hover:text-[#1E3A8A] dark:group-hover:text-blue-400">
                      {item.partnerName || item.title}
                    </span>
                  </button>

                  {item.partnerId && (
                    <div className="flex shrink-0 items-center gap-1">
                      <select
                        aria-label={`Assign executive for ${item.partnerName || item.title}`}
                        value={item.owner ?? ''}
                        disabled={isAssigning}
                        onChange={(e) => void handleAssign(item.partnerId!, e.target.value)}
                        className={cn(
                          'h-6 max-w-[92px] rounded border px-1 text-[10.5px] font-medium cursor-pointer disabled:opacity-60',
                          item.owner
                            ? 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200'
                            : 'border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 font-semibold',
                        )}
                      >
                        <option value="">Assign</option>
                        {ownerOptions.map((exec) => (
                          <option key={exec} value={exec}>{exec}</option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => onLaunchCallMode(item.partnerId!)}
                        title="Launch Call Mode"
                        className="inline-flex h-6 items-center gap-1 rounded border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/50 px-1.5 text-[10.5px] font-semibold text-[#1E3A8A] dark:text-blue-300 hover:bg-[#1E3A8A] hover:text-white cursor-pointer"
                      >
                        <PhoneCall className="size-3" />
                        Call
                      </button>
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 pl-3">
                  <div className="flex items-center gap-1 min-w-0 flex-wrap">
                    {visibleBadges.map((b, idx) => (
                      <span
                        key={`${item.id}-b-${idx}`}
                        className={cn('inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-semibold leading-none whitespace-nowrap', BADGE_CLASSES[b.tone])}
                      >
                        {b.label}
                      </span>
                    ))}
                    {overflowBadges.length > 0 && (
                      <span
                        title={overflowBadges.map((b) => b.label).join(', ')}
                        className="inline-flex items-center rounded bg-slate-100 dark:bg-slate-800 px-1 py-0.5 text-[10px] font-semibold leading-none text-slate-600 dark:text-slate-300 cursor-help"
                      >
                        +{overflowBadges.length}
                      </span>
                    )}
                    {overdueDays > 0 && visibleBadges.length < 2 && (
                      <span className="inline-flex items-center rounded bg-rose-100 dark:bg-rose-950/60 px-1.5 py-0.5 text-[10px] font-bold leading-none text-rose-700 dark:text-rose-300 whitespace-nowrap tabular-nums">
                        {overdueDays}d overdue
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => onItemAction(item)}
                    className="shrink-0 text-[10.5px] font-semibold text-[#1E3A8A] dark:text-blue-400 hover:underline cursor-pointer whitespace-nowrap"
                  >
                    {item.actionLabel === 'Open overdue invoices' ? 'Invoices' : item.actionLabel === 'Assign owner' ? 'Assign' : 'Log call'}
                  </button>
                </div>

                <p className="truncate pl-3 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums" title={item.detail}>
                  {item.detail}
                  {item.dueDate ? ` · Due ${formatDisplayDate(item.dueDate.slice(0, 10))}` : ''}
                </p>
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}
