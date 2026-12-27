import React, { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, Check, CheckCircle2, ChevronRight, MessageCircle, PhoneCall, ShieldAlert } from 'lucide-react'
import { cn } from '@/lib/utils'
import { supabase } from '@/lib/supabase'
import { getOverdueFollowUpDays } from '@/lib/workspace'
import { buildWhatsAppUrl } from '../../utils'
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

type RadarTab = 'priority' | 'late-calls' | 'overdue-ar' | 'churn' | 'dl-expiry' | 'unassigned'

const DOT_CLASSES: Record<AttentionTone, string> = {
  critical: 'bg-rose-600',
  warning: 'bg-amber-500',
  info: 'bg-blue-600',
}

const BADGE_CLASSES: Record<AttentionTone, string> = {
  critical: 'bg-rose-50 text-rose-700 ring-1 ring-rose-200/70 dark:bg-rose-950/50 dark:text-rose-300 dark:ring-rose-800/50',
  warning: 'bg-amber-50 text-amber-800 ring-1 ring-amber-200/70 dark:bg-amber-950/50 dark:text-amber-300 dark:ring-amber-800/50',
  info: 'bg-slate-100 text-slate-700 ring-1 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700',
}

interface PriorityActionRadarProps {
  items: AttentionItem[]
  partners: FranchisePartner[]
  assignableOwners: string[]
  externalTab?: RadarTab | null
  onExternalTabHandled?: () => void
  onViewAll: () => void
  onSelectPartner: (partnerId: string) => void
  onItemAction: (item: AttentionItem) => void
  onAssignOwner: (partnerId: string, ownerName: string) => void | Promise<void>
  onMarkResolved?: (item: AttentionItem) => void | Promise<void>
  onLaunchCallMode: (partnerId: string) => void
}

export const PriorityActionRadar: React.FC<PriorityActionRadarProps> = ({
  items,
  partners,
  assignableOwners,
  externalTab = null,
  onExternalTabHandled,
  onViewAll,
  onSelectPartner,
  onItemAction,
  onAssignOwner,
  onMarkResolved,
  onLaunchCallMode,
}) => {
  const [tab, setTab] = useState<RadarTab>('priority')
  const [assigningId, setAssigningId] = useState<string | null>(null)
  const [resolvingId, setResolvingId] = useState<string | null>(null)
  const [rpcChurnRows, setRpcChurnRows] = useState<ChurnAlertRow[]>([])

  useEffect(() => {
    if (externalTab) {
      setTab(externalTab)
      onExternalTabHandled?.()
    }
  }, [externalTab, onExternalTabHandled])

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

  const partnerById = useMemo(() => new Map(partners.map((p) => [p.id, p])), [partners])

  // P1 FIX: Scope RPC Silent Churn alerts strictly to active Dashboard Territory/Division/Owner filters!
  const churnEntries = useMemo(() => {
    if (rpcChurnRows.length > 0) {
      const scopedRows = rpcChurnRows.filter((row) => partnerById.has(row.customer_id))
      if (scopedRows.length > 0 || partners.length === 0) {
        return scopedRows.map((row) => {
          const p = partnerById.get(row.customer_id)
          return {
            id: `churn-${row.customer_id}`,
            partnerId: row.customer_id,
            name: row.firm_name,
            owner: p?.owner ?? (row.assigned_executive || null),
            phone: p?.phone,
            atRiskValue: Number(row.avg_6m_monthly_sale) || 0,
            badgeLabel: row.alert_type === 'Broken Reorder Rhythm' ? `${row.days_since_last_order}d silent` : 'Churn Risk',
            tone: 'critical' as AttentionTone,
            meta:
              row.alert_type === 'Broken Reorder Rhythm'
                ? `Broken rhythm · 6M avg ${formatLakh(Number(row.avg_6m_monthly_sale) || 0)}`
                : `-${Math.round(row.drop_pct)}% drop · 6M avg ${formatLakh(Number(row.avg_6m_monthly_sale) || 0)}`,
          }
        })
      }
    }

    return partners
      .filter((p) => p.isSilentChurnRisk)
      .map((p) => ({
        id: `churn-local-${p.id}`,
        partnerId: p.id,
        name: p.name,
        owner: p.owner,
        phone: p.phone,
        atRiskValue: p.rolling3mAvg > 0 ? p.rolling3mAvg : p.avg6MoSales,
        badgeLabel: p.cohort === 'At-Risk' ? 'At-Risk' : 'Slipping',
        tone: (p.cohort === 'At-Risk' ? 'critical' : 'warning') as AttentionTone,
        meta: `${p.momDeltaPct !== null ? `${p.momDeltaPct}% MoM · ` : ''}3M avg ${formatLakh(p.rolling3mAvg)}`,
      }))
  }, [rpcChurnRows, partners, partnerById])

  const lateCallItems = useMemo(
    () => items.filter((i) => getOverdueFollowUpDays(i.dueDate) > 0),
    [items],
  )

  const overdueArItems = useMemo(
    () => items.filter((i) => (i.overdueAmount ?? 0) > 0),
    [items],
  )

  const dlItems = useMemo(
    () => items.filter((i) => i.filterCategories?.includes('dl-expiry')),
    [items],
  )

  const unassignedItems = useMemo(
    () => items.filter((i) => !i.owner),
    [items],
  )

  const revenueAtRisk = useMemo(() => {
    const overdueSum = partners.reduce((s, p) => s + p.overdueAmount, 0)
    const churnSum = churnEntries.reduce((s, e) => s + e.atRiskValue, 0)
    return Math.round(overdueSum + churnSum)
  }, [partners, churnEntries])

  const showInlineOwnerSelect = assignableOwners.length > 1

  const activeAttentionList =
    tab === 'late-calls'
      ? lateCallItems
      : tab === 'overdue-ar'
        ? overdueArItems
        : tab === 'dl-expiry'
          ? dlItems
          : tab === 'unassigned'
            ? unassignedItems
            : items

  // Keep Urgent Today focused on top 10 escalations instead of duplicating the entire bottom table!
  const RADAR_CAP = 10
  const displayedAttentionList = activeAttentionList.slice(0, RADAR_CAP)
  const hiddenMoreCount = Math.max(0, activeAttentionList.length - displayedAttentionList.length)

  const handleAssign = async (partnerId: string, nextOwner: string) => {
    setAssigningId(partnerId)
    try {
      await onAssignOwner(partnerId, nextOwner)
    } finally {
      setAssigningId((cur) => (cur === partnerId ? null : cur))
    }
  }

  const handleResolve = async (item: AttentionItem) => {
    if (!onMarkResolved) return
    setResolvingId(item.id)
    try {
      await onMarkResolved(item)
    } finally {
      setResolvingId((cur) => (cur === item.id ? null : cur))
    }
  }

  return (
    <div className="flex h-full min-h-[360px] flex-col rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#0F172A] shadow-[0_1px_2px_rgba(15,23,42,0.03)] overflow-hidden">
      {/* Sticky Header with ₹ Revenue at Risk */}
      <div className="shrink-0 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 px-3.5 py-2.5 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-[13.5px] font-semibold text-slate-900 dark:text-white tracking-tight truncate">
              Urgent Today
            </h2>
            <p className="text-[10.5px] text-slate-500 dark:text-slate-400 tabular-nums">
              Top {Math.min(RADAR_CAP, activeAttentionList.length)} of {activeAttentionList.length} · {revenueAtRisk > 0 ? `${formatLakh(revenueAtRisk)} at risk` : 'No AR risk'}
            </p>
          </div>
          <button
            type="button"
            onClick={onViewAll}
            className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[#1E3A8A] dark:text-blue-400 hover:underline cursor-pointer shrink-0 tabular-nums"
          >
            View all
            <ChevronRight className="size-3.5" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1" role="tablist" aria-label="Urgent Today filter">
          {(
            [
              { id: 'priority' as const, label: 'Top 10' },
              { id: 'late-calls' as const, label: `Late Calls (${lateCallItems.length})` },
              { id: 'overdue-ar' as const, label: `Overdue ₹ (${overdueArItems.length})` },
              { id: 'churn' as const, label: `Churn (${churnEntries.length})` },
              { id: 'dl-expiry' as const, label: `DL (${dlItems.length})` },
              { id: 'unassigned' as const, label: `Unowned (${unassignedItems.length})` },
            ]
          ).map((pill) => (
            <button
              key={pill.id}
              type="button"
              role="tab"
              aria-selected={tab === pill.id}
              onClick={() => setTab(pill.id)}
              className={cn(
                'rounded-md px-1.5 py-0.5 text-[10px] font-semibold transition-colors cursor-pointer tabular-nums whitespace-nowrap',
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
                All partners in this scope are on rhythm
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Silent reorder drops (&ge;35% vs 6M avg) surface here automatically.
              </p>
            </div>
          ) : (
            churnEntries.map((entry) => {
              const waUrl = entry.phone
                ? buildWhatsAppUrl(
                    entry.phone,
                    `Namaste ${entry.name}, checking in from Madrosc Pharma — we haven't received your replenishment order recently. Let me know if you need the latest Rate List or scheme update!`,
                  )
                : null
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
                      <span className="truncate text-[12.5px] font-semibold text-slate-900 dark:text-white group-hover:text-[#1E3A8A] dark:group-hover:text-blue-400">
                        {entry.name}
                      </span>
                    </button>
                    <div className="flex shrink-0 items-center gap-1">
                      {(showInlineOwnerSelect || !entry.owner) && (
                        <select
                          aria-label={`Assign executive for ${entry.name}`}
                          value={entry.owner ?? ''}
                          disabled={assigningId === entry.partnerId}
                          onChange={(e) => void handleAssign(entry.partnerId, e.target.value)}
                          className="h-6 max-w-[82px] rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-1 text-[10px] font-medium cursor-pointer"
                        >
                          <option value="">Assign</option>
                          {ownerOpts.map((exec) => (
                            <option key={exec} value={exec}>{exec}</option>
                          ))}
                        </select>
                      )}
                      {waUrl && (
                        <a
                          href={waUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          title="Send WhatsApp check-in"
                          className="inline-flex size-6 items-center justify-center rounded border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-600 hover:text-white"
                        >
                          <MessageCircle className="size-3" />
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => onLaunchCallMode(entry.partnerId)}
                        className="inline-flex h-6 items-center gap-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-1.5 text-[10px] font-semibold text-[#1E3A8A] dark:text-blue-300 hover:bg-[#0F1E3D] hover:text-white cursor-pointer"
                      >
                        <PhoneCall className="size-3" />
                        Call
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 pl-3 text-[10.5px]">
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
              {tab === 'dl-expiry' ? <ShieldAlert className="size-5" /> : <CheckCircle2 className="size-5" />}
            </span>
            <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
              All clear in this queue
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              No commercial blockers match this filter right now.
            </p>
          </div>
        ) : (
          <>
          {displayedAttentionList.map((item) => {
            const overdueDays = getOverdueFollowUpDays(item.dueDate)
            const badges: AttentionBadge[] =
              item.badges && item.badges.length > 0
                ? item.badges
                : [{ label: item.badgeLabel, tone: item.tone }]
            const visibleBadges = badges.slice(0, 2)
            const overflowBadges = badges.slice(2)
            const isAssigning = Boolean(item.partnerId && assigningId === item.partnerId)
            const isResolving = resolvingId === item.id
            const ownerOptions =
              item.owner && !assignableOwners.includes(item.owner)
                ? [item.owner, ...assignableOwners]
                : assignableOwners
            const pObj = item.partnerId ? partnerById.get(item.partnerId) : undefined
            const waUrl = pObj?.phone
              ? buildWhatsAppUrl(
                  pObj.phone,
                  `Namaste ${pObj.name}, follow-up from Madrosc Pharma regarding ${item.category}. Please let us know a convenient time to connect.`,
                )
              : null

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
                    <span className="truncate text-[12.5px] font-semibold text-slate-900 dark:text-white group-hover:text-[#1E3A8A] dark:group-hover:text-blue-400">
                      {item.partnerName || item.title}
                    </span>
                  </button>

                  {item.partnerId && (
                    <div className="flex shrink-0 items-center gap-1">
                      {(showInlineOwnerSelect || !item.owner) && (
                        <select
                          aria-label={`Assign executive for ${item.partnerName || item.title}`}
                          value={item.owner ?? ''}
                          disabled={isAssigning}
                          onChange={(e) => void handleAssign(item.partnerId!, e.target.value)}
                          className={cn(
                            'h-6 max-w-[82px] rounded border px-1 text-[10px] font-medium cursor-pointer disabled:opacity-60',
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
                      )}
                      {waUrl && (
                        <a
                          href={waUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          title="Send WhatsApp message"
                          className="inline-flex size-6 items-center justify-center rounded border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-600 hover:text-white"
                        >
                          <MessageCircle className="size-3" />
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => onLaunchCallMode(item.partnerId!)}
                        title="Launch Call Mode"
                        className="inline-flex h-6 items-center gap-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-1.5 text-[10px] font-semibold text-[#1E3A8A] dark:text-blue-300 hover:bg-[#0F1E3D] hover:text-white cursor-pointer"
                      >
                        <PhoneCall className="size-3" />
                        Call
                      </button>
                      {onMarkResolved && (
                        <button
                          type="button"
                          disabled={isResolving}
                          onClick={() => void handleResolve(item)}
                          title="Mark resolved"
                          aria-label={`Mark ${item.partnerName || item.title} resolved`}
                          className="inline-flex size-6 items-center justify-center rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-400 hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-700 disabled:opacity-50 cursor-pointer"
                        >
                          <Check className="size-3" />
                        </button>
                      )}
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
                      <span className="inline-flex items-center rounded bg-rose-50 dark:bg-rose-950/60 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-rose-700 dark:text-rose-300 whitespace-nowrap tabular-nums">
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

                <div className="flex items-center justify-between gap-2 pl-3 text-[10.5px] text-slate-500 dark:text-slate-400 tabular-nums">
                  <span className="truncate" title={item.detail}>{item.detail}</span>
                  {item.dueDate && (
                    <span className="shrink-0 text-[10px] text-slate-400 dark:text-slate-500">
                      {formatDisplayDate(item.dueDate.slice(0, 10))}
                    </span>
                  )}
                </div>
              </div>
            )
          })}
          {hiddenMoreCount > 0 && (
            <button
              type="button"
              onClick={onViewAll}
              className="w-full py-2.5 text-center text-[11px] font-semibold text-[#1E3A8A] dark:text-blue-400 hover:bg-blue-50/40 dark:hover:bg-slate-800/40 cursor-pointer"
            >
              View all {activeAttentionList.length} alerts (+{hiddenMoreCount} more) →
            </button>
          )}
          </>
        )}
      </div>
    </div>
  )
}
