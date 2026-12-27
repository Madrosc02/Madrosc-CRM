import React, { useState } from 'react'
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Check,
  PackageX,
  PieChart,
  ShieldCheck,
  UserPlus,
  X,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { formatIstDateTime, formatLakh } from './format'
import { OverlayDialog } from './overlay-dialog'
import type { FounderControlSnapshot } from '@/services/founderControlApi'

interface FounderControlStripProps {
  snapshot: FounderControlSnapshot
  isSuperAdmin: boolean
  top5RevenueSharePct: number
  top5ArSharePct: number
  unassignedCount: number
  unassignedExposure: number
  onApproveRate: (id: string) => Promise<void>
  onRejectRate: (id: string) => Promise<void>
  onApproveProforma: (id: string) => Promise<void>
  onRejectProforma: (id: string) => Promise<void>
  onNavigateActivity: () => void
  onNavigateAdminUsers: () => void
  onNavigatePurchase: () => void
  onJumpUnassigned: () => void
}

export const FounderControlStrip: React.FC<FounderControlStripProps> = ({
  snapshot,
  isSuperAdmin,
  top5RevenueSharePct,
  top5ArSharePct,
  unassignedCount,
  unassignedExposure,
  onApproveRate,
  onRejectRate,
  onApproveProforma,
  onRejectProforma,
  onNavigateActivity,
  onNavigateAdminUsers,
  onNavigatePurchase,
  onJumpUnassigned,
}) => {
  const [approvalsOpen, setApprovalsOpen] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)

  const totalPendingApprovals =
    snapshot.rateApprovals.length +
    snapshot.proformaApprovals.length +
    (isSuperAdmin ? snapshot.pendingSignupsCount : 0)

  const handleAction = async (key: string, fn: () => Promise<void>) => {
    setBusyId(key)
    try {
      await fn()
    } finally {
      setBusyId((cur) => (cur === key ? null : cur))
    }
  }

  return (
    <>
      <section
        aria-label="Founder Control Tower Signals"
        className="grid min-w-0 grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-4"
      >
        {/* 1. Pending Approvals */}
        <button
          type="button"
          onClick={() => setApprovalsOpen(true)}
          className={cn(
            'flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-left transition-all cursor-pointer hover:shadow-sm',
            totalPendingApprovals > 0
              ? 'border-amber-300/90 bg-gradient-to-r from-amber-50 to-white dark:border-amber-800/60 dark:from-amber-950/35 dark:to-[#0F172A]'
              : 'border-slate-200/80 bg-white dark:border-slate-800 dark:bg-[#0F172A]',
          )}
        >
          <div className="min-w-0">
            <p className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300">
              <ShieldCheck className="size-3.5" />
              Approvals Queue
            </p>
            <p className="mt-0.5 text-sm font-bold text-slate-900 dark:text-white tabular-nums">
              {totalPendingApprovals} Pending
            </p>
            <p className="truncate text-[10.5px] text-slate-500 dark:text-slate-400 tabular-nums">
              {snapshot.rateApprovals.length} rates · {snapshot.proformaApprovals.length} PI
              {isSuperAdmin && snapshot.pendingSignupsCount > 0 ? ` · ${snapshot.pendingSignupsCount} users` : ''}
            </p>
          </div>
          <ArrowRight className="size-4 shrink-0 text-amber-700 dark:text-amber-400" />
        </button>

        {/* 2. Concentration & Dependency Risk */}
        <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-gradient-to-r from-indigo-50/70 to-white px-3.5 py-2.5 dark:border-slate-800 dark:from-indigo-950/25 dark:to-[#0F172A]">
          <div className="min-w-0">
            <p className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-indigo-800 dark:text-indigo-300">
              <PieChart className="size-3.5" />
              Concentration Risk
            </p>
            <p className="mt-0.5 text-sm font-bold text-slate-900 dark:text-white tabular-nums">
              Top 5 = {top5RevenueSharePct}% Rev
            </p>
            <p className="truncate text-[10.5px] text-slate-500 dark:text-slate-400 tabular-nums">
              Top 5 Debtors hold {top5ArSharePct}% of AR
              {top5RevenueSharePct >= 65 ? ' · High dep.' : ''}
            </p>
          </div>
          {top5RevenueSharePct >= 65 && (
            <AlertTriangle className="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
          )}
        </div>

        {/* 3. Live Team Pulse Today (/activity) */}
        <button
          type="button"
          onClick={unassignedCount > 0 ? onJumpUnassigned : onNavigateActivity}
          className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-gradient-to-r from-blue-50/70 to-white px-3.5 py-2.5 text-left transition-all hover:shadow-sm cursor-pointer dark:border-slate-800 dark:from-blue-950/25 dark:to-[#0F172A]"
        >
          <div className="min-w-0">
            <p className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-[#1E3A8A] dark:text-blue-300">
              <Activity className="size-3.5" />
              Team Pulse Today (IST)
            </p>
            <p className="mt-0.5 text-sm font-bold text-slate-900 dark:text-white tabular-nums">
              {snapshot.teamPulseToday.available
                ? `${snapshot.teamPulseToday.totalDials} Dials · ${snapshot.teamPulseToday.activeRepsCount} Reps`
                : 'Open Activity Monitor'}
            </p>
            <p className="truncate text-[10.5px] text-slate-500 dark:text-slate-400 tabular-nums">
              {snapshot.teamPulseToday.connectRatePct !== null
                ? `${snapshot.teamPulseToday.connectRatePct}% conn · ${snapshot.teamPulseToday.whatsappSent} WA`
                : unassignedCount > 0
                  ? `${unassignedCount} unowned (${formatLakh(unassignedExposure)})`
                  : '0 unowned accounts'}
            </p>
          </div>
          <ArrowRight className="size-4 shrink-0 text-[#1E3A8A] dark:text-blue-400" />
        </button>

        {/* 4. Super Admin Stockout / Near-Expiry Risk (strictly hidden from non-Super-Admin!) */}
        {isSuperAdmin ? (
          <button
            type="button"
            onClick={onNavigatePurchase}
            className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-gradient-to-r from-rose-50/60 to-white px-3.5 py-2.5 text-left transition-all hover:shadow-sm cursor-pointer dark:border-slate-800 dark:from-rose-950/25 dark:to-[#0F172A]"
          >
            <div className="min-w-0">
              <p className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-rose-800 dark:text-rose-300">
                <PackageX className="size-3.5" />
                Stock &amp; Expiry Vault
              </p>
              <p className="mt-0.5 text-sm font-bold text-slate-900 dark:text-white tabular-nums">
                {snapshot.inventoryRisk.available
                  ? `${snapshot.inventoryRisk.nearExpiryCount} Exp · ${snapshot.inventoryRisk.zeroStockCount} OOS`
                  : 'Purchase Tower'}
              </p>
              <p className="truncate text-[10.5px] text-slate-500 dark:text-slate-400 tabular-nums">
                {snapshot.inventoryRisk.available
                  ? `Batches ≤90d (${snapshot.inventoryRisk.totalAtRiskQty} qty)`
                  : 'Super Admin restricted'}
              </p>
            </div>
            <ArrowRight className="size-4 shrink-0 text-rose-700 dark:text-rose-400" />
          </button>
        ) : (
          <button
            type="button"
            onClick={onJumpUnassigned}
            className="flex items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-gradient-to-r from-emerald-50/60 to-white px-3.5 py-2.5 text-left transition-all hover:shadow-sm cursor-pointer dark:border-slate-800 dark:from-emerald-950/25 dark:to-[#0F172A]"
          >
            <div className="min-w-0">
              <p className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
                <UserPlus className="size-3.5" />
                Unassigned Pool
              </p>
              <p className="mt-0.5 text-sm font-bold text-slate-900 dark:text-white tabular-nums">
                {unassignedCount} Accounts
              </p>
              <p className="truncate text-[10.5px] text-slate-500 dark:text-slate-400 tabular-nums">
                {unassignedExposure > 0 ? `${formatLakh(unassignedExposure)} exposure` : '100% allocated'}
              </p>
            </div>
            <ArrowRight className="size-4 shrink-0 text-emerald-700 dark:text-emerald-400" />
          </button>
        )}
      </section>

      {/* 1-Click Founder Approvals Drawer */}
      <OverlayDialog
        open={approvalsOpen}
        variant="drawer"
        size="wide"
        title={`Founder Approvals Queue (${totalPendingApprovals})`}
        description="1-click approve or reject pending Special Rate requests, Proforma Invoices & new team signups"
        onClose={() => setApprovalsOpen(false)}
      >
        <div className="space-y-5 text-xs">
          {isSuperAdmin && snapshot.pendingSignupsCount > 0 && (
            <div className="flex items-center justify-between rounded-lg border border-blue-200 bg-blue-50/70 p-3 dark:border-blue-800 dark:bg-blue-950/35">
              <div>
                <p className="font-bold text-slate-900 dark:text-white">
                  {snapshot.pendingSignupsCount} Pending Team Signup{snapshot.pendingSignupsCount === 1 ? '' : 's'}
                </p>
                <p className="text-[11px] text-slate-600 dark:text-slate-300">
                  Review &amp; assign role/workspace in Admin Governance Panel.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setApprovalsOpen(false)
                  onNavigateAdminUsers()
                }}
                className="rounded-md bg-[#0F1E3D] px-3 py-1.5 font-semibold text-white hover:bg-[#1E3A8A] cursor-pointer"
              >
                Open Admin
              </button>
            </div>
          )}

          {/* Special Rate Requests */}
          <div className="space-y-2">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Special Rate &amp; Scheme Requests ({snapshot.rateApprovals.length})
            </h3>
            {snapshot.rateApprovals.length === 0 ? (
              <p className="rounded-lg border border-dashed border-border p-4 text-center text-muted-foreground">
                No pending rate exceptions right now.
              </p>
            ) : (
              <div className="space-y-2">
                {snapshot.rateApprovals.map((req) => (
                  <div
                    key={req.id}
                    className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-bold text-slate-900 dark:text-white">
                          {req.requestType} · {req.requestCode}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          Requested by <strong>{req.requestedBy}</strong> · {formatIstDateTime(req.createdAt)} · Est. {formatLakh(req.expectedOrderValue)}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={busyId === `rate-${req.id}`}
                          onClick={() => void handleAction(`rate-${req.id}`, () => onApproveRate(req.id))}
                          className="inline-flex h-7 items-center gap-1 rounded-md bg-emerald-600 px-2.5 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                        >
                          <Check className="size-3" /> Approve
                        </button>
                        <button
                          type="button"
                          disabled={busyId === `rate-${req.id}`}
                          onClick={() => void handleAction(`rate-${req.id}`, () => onRejectRate(req.id))}
                          className="inline-flex h-7 items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2.5 font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50 cursor-pointer"
                        >
                          <X className="size-3" /> Reject
                        </button>
                      </div>
                    </div>
                    <p className="text-[11px] text-slate-700 dark:text-slate-300">
                      {req.productSummary || 'Offer request'} · Std: <span className="text-slate-500">{req.standardOffer || '—'}</span> → Req: <strong>{req.requestedOffer || '—'}</strong>
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Pending Proforma Approvals */}
          <div className="space-y-2">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Proforma Invoices Awaiting Approval ({snapshot.proformaApprovals.length})
            </h3>
            {snapshot.proformaApprovals.length === 0 ? (
              <p className="rounded-lg border border-dashed border-border p-4 text-center text-muted-foreground">
                No proformas waiting for approval.
              </p>
            ) : (
              <div className="space-y-2">
                {snapshot.proformaApprovals.map((pi) => (
                  <div
                    key={pi.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-slate-900 dark:text-white">
                        {pi.proformaNumber} · {pi.billToFirm}
                      </p>
                      <p className="text-[11px] text-slate-500 tabular-nums">
                        {pi.billToState} · By <strong>{pi.createdBy}</strong> · <strong className="text-slate-900 dark:text-white">{formatLakh(pi.grandTotal)}</strong>
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={busyId === `pi-${pi.id}`}
                        onClick={() => void handleAction(`pi-${pi.id}`, () => onApproveProforma(pi.id))}
                        className="inline-flex h-7 items-center gap-1 rounded-md bg-emerald-600 px-2.5 font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                      >
                        <Check className="size-3" /> Approve
                      </button>
                      <button
                        type="button"
                        disabled={busyId === `pi-${pi.id}`}
                        onClick={() => void handleAction(`pi-${pi.id}`, () => onRejectProforma(pi.id))}
                        className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 cursor-pointer"
                      >
                        Return Draft
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </OverlayDialog>
    </>
  )
}
