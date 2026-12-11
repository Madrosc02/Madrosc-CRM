import { useState } from 'react'
import { AlertTriangle, Check, Pencil, Sparkles, UserCheck, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { formatINR, formatLakh } from './format'
import { Panel, StatusPill } from './panel'
import type { ExecutivePerformance } from './types'

interface ExecutiveCardProps {
  executives: ExecutivePerformance[]
  selectedOwner: string
  unassignedCount: number
  unassignedOverdue: number
  isRouting?: boolean
  onSelectOwner: (owner: string) => void
  onAutoRouteUnassigned: () => void
  onUpdateQuota: (owner: string, quota: number | null) => void
}

export function ExecutiveCard({
  executives,
  selectedOwner,
  unassignedCount,
  unassignedOverdue,
  isRouting = false,
  onSelectOwner,
  onAutoRouteUnassigned,
  onUpdateQuota,
}: ExecutiveCardProps) {
  const [editingOwner, setEditingOwner] = useState<string | null>(null)
  const [quotaInput, setQuotaInput] = useState('')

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

  return (
    <Panel
      id="executive-leaderboard"
      title="Inside-sales executive performance"
      subtitle="Quota attainment, portfolio coverage, overdue exposure & SLA breaches by executive"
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
      {executives.length === 0 ? (
        <p className="px-5 py-8 text-center text-sm text-muted-foreground">
          No executive data matches the current filters.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="border-y border-border bg-muted/60 text-xs font-medium text-muted-foreground">
              <tr>
                <th scope="col" className="px-5 py-2.5 font-medium">Executive</th>
                <th scope="col" className="px-3 py-2.5 text-right font-medium">Accounts (Active)</th>
                <th scope="col" className="px-3 py-2.5 text-right font-medium">Billed MTD</th>
                <th scope="col" className="px-3 py-2.5 text-right font-medium">Monthly quota</th>
                <th scope="col" className="px-3 py-2.5 font-medium">Attainment</th>
                <th scope="col" className="px-3 py-2.5 text-right font-medium">Overdue receivables</th>
                <th scope="col" className="px-5 py-2.5 text-right font-medium">SLA breaches</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {executives.map((exec, index) => {
                const filterKey = exec.isUnassigned ? 'unassigned' : exec.owner
                const isSelected = selectedOwner === filterKey
                const pct = exec.attainmentPct ?? 0
                const barWidth = Math.min(100, Math.max(0, pct))
                const isEditing = editingOwner === exec.owner && !exec.isUnassigned

                return (
                  <tr
                    key={exec.owner}
                    onClick={() => onSelectOwner(isSelected ? 'all' : filterKey)}
                    className={cn(
                      'cursor-pointer transition-colors hover:bg-muted/50',
                      exec.isUnassigned && 'bg-destructive-soft/35 hover:bg-destructive-soft/50',
                      isSelected && 'bg-primary/8 ring-1 ring-inset ring-primary/30',
                    )}
                  >
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-2.5">
                        <span
                          className={cn(
                            'flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-bold',
                            exec.isUnassigned
                              ? 'bg-destructive/15 text-destructive'
                              : index === 0
                                ? 'bg-primary text-primary-foreground'
                                : 'bg-muted text-muted-foreground',
                          )}
                        >
                          {exec.isUnassigned ? '!' : index + 1}
                        </span>
                        <div className="flex flex-col">
                          <span
                            className={cn(
                              'font-semibold',
                              exec.isUnassigned ? 'text-destructive' : 'text-foreground',
                            )}
                          >
                            {exec.owner}
                          </span>
                          <span className="text-[11px] text-muted-foreground">
                            {exec.isUnassigned
                              ? 'Revenue leakage pool — click to inspect'
                              : isSelected
                                ? 'Active dashboard filter (click to clear)'
                                : 'Click to slice dashboard'}
                          </span>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums text-foreground">
                      <span className="font-semibold">{exec.accountCount}</span>{' '}
                      <span className="text-xs text-muted-foreground">({exec.activeAccountCount} active)</span>
                    </td>
                    <td className="px-3 py-3 text-right font-semibold tabular-nums text-foreground">
                      {formatLakh(exec.billedMtd)}
                    </td>
                    <td className="px-3 py-3 text-right tabular-nums text-muted-foreground">
                      {exec.isUnassigned ? (
                        <span>{exec.quota > 0 ? formatLakh(exec.quota) : '—'}</span>
                      ) : isEditing ? (
                        <form
                          onSubmit={(e) => saveEdit(exec.owner, e)}
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex items-center justify-end gap-1"
                        >
                          <input
                            type="number"
                            min={0}
                            step={50000}
                            autoFocus
                            value={quotaInput}
                            onChange={(e) => setQuotaInput(e.target.value)}
                            aria-label={`Quota for ${exec.owner}`}
                            className="h-7 w-24 rounded border border-primary bg-card px-1.5 text-right text-xs font-semibold text-foreground focus:outline-none"
                          />
                          <button
                            type="submit"
                            title="Save quota"
                            className="rounded p-1 text-primary hover:bg-muted cursor-pointer"
                          >
                            <Check className="size-3.5" />
                          </button>
                          <button
                            type="button"
                            title="Cancel"
                            onClick={(e) => {
                              e.stopPropagation()
                              setEditingOwner(null)
                            }}
                            className="rounded p-1 text-muted-foreground hover:bg-muted cursor-pointer"
                          >
                            <X className="size-3.5" />
                          </button>
                        </form>
                      ) : (
                        <span className="inline-flex items-center gap-1.5">
                          <span className="font-medium text-foreground">{formatLakh(exec.quota)}</span>
                          <button
                            type="button"
                            title={`Set custom monthly quota for ${exec.owner} (${exec.quotaSource === 'custom' ? 'Custom' : 'Baseline share'})`}
                            onClick={(e) => startEdit(exec, e)}
                            className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
                          >
                            <Pencil className="size-3" aria-hidden="true" />
                          </button>
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      {exec.attainmentPct !== null ? (
                        <div className="flex items-center gap-2">
                          <div className="h-2 w-20 overflow-hidden rounded-full bg-muted">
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
                      ) : (
                        <span className="text-xs text-muted-foreground">—</span>
                      )}
                    </td>
                    <td
                      className={cn(
                        'px-3 py-3 text-right font-semibold tabular-nums',
                        exec.overdueReceivables > 0 ? 'text-destructive' : 'text-muted-foreground',
                      )}
                    >
                      {exec.overdueReceivables > 0 ? formatINR(exec.overdueReceivables) : '—'}
                    </td>
                    <td className="px-5 py-3 text-right tabular-nums">
                      {exec.breachedFollowUps > 0 ? (
                        <span className="inline-flex items-center gap-1 rounded bg-destructive-soft px-2 py-0.5 text-xs font-semibold text-destructive">
                          <AlertTriangle className="size-3" aria-hidden="true" />
                          {exec.breachedFollowUps} breached
                        </span>
                      ) : (
                        <span className="text-xs text-muted-foreground">0</span>
                      )}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  )
}
