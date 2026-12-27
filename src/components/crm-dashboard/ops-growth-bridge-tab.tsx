import React from 'react'
import { ArrowRight, CheckCircle2, Clock, Database, FileText, TrendingUp, Users } from 'lucide-react'
import { cn } from '@/lib/utils'
import { formatIstDateTime, formatLakh } from './format'
import type { DashboardOpsPulse } from './types'

interface OpsGrowthBridgeTabProps {
  opsPulse: DashboardOpsPulse
  vacantWithActiveLeadsCount: number
  missingGstCount?: number
  dlAlertCount?: number
  monopolyExpiringCount?: number
  avgDispatchTatDays?: number | null
  dispatchedInvoiceCount?: number
  onNavigateMargSync: () => void
  onNavigateLeads: () => void
  onNavigateProformas: () => void
  onNavigateActivity: () => void
}

const SYNC_LABELS: Record<string, string> = {
  SALE_REGISTER: 'Sale Register',
  STOCK_AND_BATCH: 'Stock & Batch',
  RECEIPT_REGISTER: 'Receipt Register',
}

export const OpsGrowthBridgeTab: React.FC<OpsGrowthBridgeTabProps> = ({
  opsPulse,
  vacantWithActiveLeadsCount,
  missingGstCount = 0,
  dlAlertCount = 0,
  monopolyExpiringCount = 0,
  avgDispatchTatDays = null,
  dispatchedInvoiceCount = 0,
  onNavigateMargSync,
  onNavigateLeads,
  onNavigateProformas,
  onNavigateActivity,
}) => {
  const { margSyncRuns, margSyncHoursAgo, margSyncAvailable, proformaPipeline, growthBridge, telemetrySource } = opsPulse
  const isMargStale = margSyncAvailable && (margSyncHoursAgo === null || margSyncHoursAgo > 24)

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-5 h-full">
      {/* Left: Marg Daily Sync Health + Open Proforma Pipeline */}
      <div className="flex flex-col gap-3 min-w-0">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-[13px] font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
              <Database className="size-3.5 text-[#1E3A8A] dark:text-blue-400" />
              Marg Daily Sync Health
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Latest ERP register imports (all timestamps in IST)
            </p>
          </div>
          <button
            type="button"
            onClick={onNavigateMargSync}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1E3A8A] dark:text-blue-400 hover:underline cursor-pointer shrink-0"
          >
            Open Sync <ArrowRight className="size-3" />
          </button>
        </div>

        {!margSyncAvailable ? (
          <div className="rounded-lg border border-dashed border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/30 p-4 text-xs text-slate-500 dark:text-slate-400">
            Marg Sync status is restricted to authorized ledger uploaders or pending live sync run.
          </div>
        ) : margSyncRuns.length === 0 ? (
          <div className="rounded-lg border border-amber-200 dark:border-amber-800/60 bg-amber-50/70 dark:bg-amber-950/25 p-3.5 text-xs text-amber-800 dark:text-amber-300">
            No Marg Daily Sync imports recorded yet. Upload today&apos;s Sale/Receipt Register to keep KPIs fresh.
          </div>
        ) : (
          <div className="space-y-2">
            <div className={cn(
              'flex items-center justify-between rounded-lg border px-3 py-2 text-xs',
              isMargStale
                ? 'border-amber-200 bg-amber-50/70 text-amber-800 dark:border-amber-800/50 dark:bg-amber-950/30 dark:text-amber-300'
                : 'border-emerald-200 bg-emerald-50/70 text-emerald-800 dark:border-emerald-800/50 dark:bg-emerald-950/30 dark:text-emerald-300',
            )}>
              <span className="inline-flex items-center gap-1.5 font-semibold">
                {isMargStale ? <Clock className="size-3.5" /> : <CheckCircle2 className="size-3.5" />}
                {isMargStale
                  ? `Sync stale (${margSyncHoursAgo !== null ? `${Math.round(margSyncHoursAgo)}h ago` : 'unknown'})`
                  : 'ERP data fresh (<24h)'}
              </span>
              <span className="text-[10.5px] font-medium tabular-nums">
                Telemetry: {telemetrySource === 'activity_events' ? 'Live Ledger' : 'Remarks Fallback'}
              </span>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
              {margSyncRuns.map((run) => (
                <div key={run.syncType} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900 dark:text-white truncate">
                      {SYNC_LABELS[run.syncType] || run.syncType}
                    </p>
                    <p className="text-[10.5px] text-slate-500 dark:text-slate-400 tabular-nums truncate">
                      {formatIstDateTime(run.createdAt)} · {run.matchedRows}/{run.totalRows} matched
                    </p>
                  </div>
                  <span
                    className={cn(
                      'shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold tabular-nums',
                      run.unmatchedRows > 0
                        ? 'bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                        : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300',
                    )}
                  >
                    {run.unmatchedRows > 0 ? `${run.unmatchedRows} unmatched` : run.status}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Open Proformas Box */}
        <div className="mt-auto rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/35 p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
              <FileText className="size-3.5 text-[#1E3A8A] dark:text-blue-400" />
              Open Proforma Pipeline
            </span>
            <button
              type="button"
              onClick={onNavigateProformas}
              className="text-[11px] font-semibold text-[#1E3A8A] dark:text-blue-400 hover:underline cursor-pointer"
            >
              View →
            </button>
          </div>

          {proformaPipeline ? (
            <div className="grid grid-cols-4 gap-2 text-center tabular-nums">
              <div className="rounded bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-700 px-2 py-1.5">
                <p className="text-sm font-bold text-slate-900 dark:text-white">{proformaPipeline.draftCount}</p>
                <p className="text-[9.5px] text-slate-500">Draft</p>
              </div>
              <div className="rounded bg-white dark:bg-slate-900 border border-amber-200/70 dark:border-amber-800/50 px-2 py-1.5">
                <p className="text-sm font-bold text-amber-700 dark:text-amber-300">{proformaPipeline.pendingApprovalCount}</p>
                <p className="text-[9.5px] text-slate-500">Pending</p>
              </div>
              <div className="rounded bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-700 px-2 py-1.5">
                <p className="text-sm font-bold text-slate-900 dark:text-white">{proformaPipeline.approvedCount}</p>
                <p className="text-[9.5px] text-slate-500">Approved</p>
              </div>
              <div className="rounded bg-white dark:bg-slate-900 border border-emerald-200/70 dark:border-emerald-800/50 px-2 py-1.5">
                <p className="text-sm font-bold text-emerald-700 dark:text-emerald-300">{proformaPipeline.sharedCount}</p>
                <p className="text-[9.5px] text-slate-500">Shared</p>
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              No live proforma pipeline records available in this mode.
            </p>
          )}
          {proformaPipeline && (
            <p className="text-[11px] text-slate-600 dark:text-slate-300 tabular-nums">
              Total open value: <strong className="text-slate-900 dark:text-white">{formatLakh(proformaPipeline.openValue)}</strong> across {proformaPipeline.totalOpen} proformas
            </p>
          )}
        </div>
      </div>

      {/* Right: Founder Cross-Workspace Acquisition Bridge */}
      <div className="flex flex-col justify-between gap-3 md:border-l md:border-slate-200 dark:md:border-slate-800 md:pl-5 min-w-0">
        <div>
          <h3 className="text-[13px] font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
            <TrendingUp className="size-3.5 text-emerald-600 dark:text-emerald-400" />
            Growth &amp; Acquisition Bridge
          </h3>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            Read-only funnel view from Madrosc Growth (/leads/*)
          </p>
        </div>

        {!growthBridge.available ? (
          <div className="rounded-lg border border-dashed border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/30 p-6 text-center text-xs text-slate-500 dark:text-slate-400">
            Growth workspace summary is unavailable in this session or restricted by role.
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2.5 tabular-nums">
            <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/35 p-3">
              <p className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500">Active Leads</p>
              <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">{growthBridge.totalOpenLeads}</p>
              <p className="text-[10.5px] text-slate-500">{growthBridge.qualifiedCount} qualified / pitching</p>
            </div>

            <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/35 p-3">
              <p className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500">Pipeline Value</p>
              <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">{formatLakh(growthBridge.pipelineValue)}</p>
              <p className="text-[10.5px] text-slate-500">Expected first orders</p>
            </div>

            <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/35 p-3">
              <p className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500">Monopoly Reserved</p>
              <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">{growthBridge.monopolyReservedCount}</p>
              <p className="text-[10.5px] text-emerald-700 dark:text-emerald-400 font-medium">
                {vacantWithActiveLeadsCount} vacant dists covered
              </p>
            </div>

            <div className="rounded-lg border border-emerald-200/80 dark:border-emerald-800/50 bg-emerald-50/50 dark:bg-emerald-950/25 p-3">
              <p className="text-[10.5px] font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">Converted MTD</p>
              <p className="mt-1 text-2xl font-bold text-emerald-800 dark:text-emerald-200">{growthBridge.convertedMtdCount}</p>
              <p className="text-[10.5px] text-emerald-700/80 dark:text-emerald-400/80">New franchise partners</p>
            </div>
          </div>
        )}

        <div className="flex items-center gap-2 pt-1">
          <button
            type="button"
            onClick={onNavigateActivity}
            className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-[11px] font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
          >
            <Users className="size-3.5" />
            Activity Monitor
          </button>
          <button
            type="button"
            onClick={onNavigateLeads}
            className="inline-flex h-8 flex-1 items-center justify-center gap-1 rounded-lg bg-[#0F3A3C] hover:bg-[#134B4E] dark:bg-emerald-700 px-2.5 text-[11px] font-semibold text-white cursor-pointer whitespace-nowrap"
          >
            Open Growth CRM
            <ArrowRight className="size-3.5" />
          </button>
        </div>

        {/* Compliance & Fulfillment Hygiene Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-slate-200/80 dark:border-slate-800 tabular-nums text-[10.5px]">
          <div className="rounded-md bg-slate-50 dark:bg-slate-800/40 px-2.5 py-1.5 border border-slate-200/70 dark:border-slate-700/70">
            <span className="text-slate-500 block">Dispatch TAT</span>
            <strong className="text-slate-900 dark:text-white text-xs">
              {avgDispatchTatDays !== null ? `${avgDispatchTatDays}d (${dispatchedInvoiceCount})` : 'N/A'}
            </strong>
          </div>
          <div className="rounded-md bg-slate-50 dark:bg-slate-800/40 px-2.5 py-1.5 border border-slate-200/70 dark:border-slate-700/70">
            <span className="text-slate-500 block">Missing GST</span>
            <strong className={cn('text-xs', missingGstCount > 0 ? 'text-amber-700 dark:text-amber-300' : 'text-emerald-700 dark:text-emerald-400')}>
              {missingGstCount} accts
            </strong>
          </div>
          <div className="rounded-md bg-slate-50 dark:bg-slate-800/40 px-2.5 py-1.5 border border-slate-200/70 dark:border-slate-700/70">
            <span className="text-slate-500 block">DL 20B/21B</span>
            <strong className={cn('text-xs', dlAlertCount > 0 ? 'text-rose-700 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400')}>
              {dlAlertCount} alerts
            </strong>
          </div>
          <div className="rounded-md bg-slate-50 dark:bg-slate-800/40 px-2.5 py-1.5 border border-slate-200/70 dark:border-slate-700/70">
            <span className="text-slate-500 block">Mono Renew</span>
            <strong className={cn('text-xs', monopolyExpiringCount > 0 ? 'text-amber-700 dark:text-amber-300' : 'text-slate-900 dark:text-white')}>
              {monopolyExpiringCount} (&le;60d)
            </strong>
          </div>
        </div>
      </div>
    </div>
  )
}
