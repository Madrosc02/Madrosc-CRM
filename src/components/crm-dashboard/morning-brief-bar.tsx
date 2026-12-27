import React, { useState } from 'react'
import { Check, Copy, Database, ShieldAlert, Sparkles, TrendingDown, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { formatIstTime, formatLakh } from './format'

interface MorningBriefBarProps {
  monthLabel: string
  billedMtd: number
  target: number
  mtdDeltaPct: number | null
  prevMonthLabel: string
  revenueAtRisk: number
  silentChurnCount: number
  overdueAmount: number
  dlAlertCount: number
  openProformasCount: number
  openProformasValue: number
  margSyncHoursAgo: number | null
  latestMargSyncAt: string | null
  margSyncAvailable: boolean
  onJumpChurn: () => void
  onJumpOverdue: () => void
  onJumpDl: () => void
  onJumpPipeline: () => void
  onJumpMargSync: () => void
}

export const MorningBriefBar: React.FC<MorningBriefBarProps> = ({
  monthLabel,
  billedMtd,
  target,
  mtdDeltaPct,
  prevMonthLabel,
  revenueAtRisk,
  silentChurnCount,
  overdueAmount,
  dlAlertCount,
  openProformasCount,
  openProformasValue,
  margSyncHoursAgo,
  latestMargSyncAt,
  margSyncAvailable,
  onJumpChurn,
  onJumpOverdue,
  onJumpDl,
  onJumpPipeline,
  onJumpMargSync,
}) => {
  const [dismissed, setDismissed] = useState(false)
  const [copied, setCopied] = useState(false)

  if (dismissed) return null

  const attainment = target > 0 ? Math.round((billedMtd / target) * 100) : 0
  const isMargStale = margSyncAvailable && (margSyncHoursAgo === null || margSyncHoursAgo > 24)
  const margSyncTimeLabel = latestMargSyncAt ? formatIstTime(latestMargSyncAt) : null

  const handleCopyFounderBrief = async () => {
    const lines = [
      `*Madrosc Pharma — Executive Pulse (${monthLabel})*`,
      `• Billed MTD: ${formatLakh(billedMtd)} / ${formatLakh(target)} (${attainment}%)${mtdDeltaPct !== null ? ` | ${mtdDeltaPct >= 0 ? '+' : ''}${mtdDeltaPct}% vs ${prevMonthLabel}` : ''}`,
      `• Overdue AR (31d+): ${formatLakh(overdueAmount)}`,
      `• Silent Churn Watch: ${silentChurnCount} accts (${formatLakh(revenueAtRisk)} at risk)`,
      ...(dlAlertCount > 0 ? [`• Compliance: ${dlAlertCount} DL 20B/21B alerts`] : []),
      ...(openProformasCount > 0 ? [`• Open Proformas: ${openProformasCount} (${formatLakh(openProformasValue)})`] : []),
      ...(margSyncAvailable
        ? [
            `• Marg Sync: ${
              margSyncHoursAgo !== null
                ? `${Math.round(margSyncHoursAgo)}h ago (${margSyncTimeLabel || 'IST'})`
                : 'No run recorded'
            }`,
          ]
        : []),
    ]
    try {
      await navigator.clipboard.writeText(lines.join('\n'))
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2000)
    } catch {
      // Fallback ignored cleanly
    }
  }

  return (
    <div
      role="status"
      aria-label="Morning Executive Brief"
      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-blue-200/70 dark:border-slate-800 border-l-[3px] border-l-[#1E3A8A] dark:border-l-blue-500 bg-gradient-to-r from-[#1E3A8A]/[0.05] via-white to-white dark:from-blue-500/[0.10] dark:via-[#0F172A] dark:to-[#0F172A] px-3.5 py-2 text-[11.5px] shadow-[0_1px_2px_rgba(15,23,42,0.03)]"
    >
      <div className="flex flex-wrap items-center gap-2 min-w-0">
        <span className="inline-flex items-center gap-1 rounded-md bg-[#0F1E3D] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white dark:bg-blue-600 shrink-0">
          <Sparkles className="size-3" aria-hidden="true" />
          Brief
        </span>

        <span className="text-slate-700 dark:text-slate-200 tabular-nums">
          <strong className="font-semibold text-slate-900 dark:text-white">{formatLakh(billedMtd)}</strong> MTD ({attainment}% goal
          {mtdDeltaPct !== null ? (
            <span className={cn('ml-1 font-semibold', mtdDeltaPct >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400')}>
              {mtdDeltaPct >= 0 ? `+${mtdDeltaPct}%` : `${mtdDeltaPct}%`} vs {prevMonthLabel}
            </span>
          ) : null}
          )
        </span>

        <span className="hidden sm:inline text-slate-300 dark:text-slate-700">·</span>

        {silentChurnCount > 0 && (
          <button
            type="button"
            onClick={onJumpChurn}
            className="inline-flex items-center gap-1 rounded-md bg-slate-100 hover:bg-amber-50 hover:text-amber-800 dark:bg-slate-800 dark:hover:bg-amber-950/50 dark:text-slate-200 px-2 py-0.5 text-[11px] font-medium text-slate-700 transition-colors cursor-pointer tabular-nums"
          >
            <TrendingDown className="size-3 text-amber-600 dark:text-amber-400" aria-hidden="true" />
            {silentChurnCount} silent ({formatLakh(revenueAtRisk)}/mo)
          </button>
        )}

        <button
          type="button"
          onClick={onJumpOverdue}
          className={cn(
            'inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium transition-colors cursor-pointer tabular-nums',
            overdueAmount > 0
              ? 'bg-rose-50 text-rose-700 hover:bg-rose-100 dark:bg-rose-950/50 dark:text-rose-300'
              : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300',
          )}
        >
          {overdueAmount > 0 ? `${formatLakh(overdueAmount)} overdue` : '₹0 overdue'}
        </button>

        {dlAlertCount > 0 && (
          <button
            type="button"
            onClick={onJumpDl}
            className="inline-flex items-center gap-1 rounded-md bg-amber-50 text-amber-800 hover:bg-amber-100 dark:bg-amber-950/50 dark:text-amber-300 px-2 py-0.5 text-[11px] font-medium cursor-pointer tabular-nums"
          >
            <ShieldAlert className="size-3" aria-hidden="true" />
            {dlAlertCount} DL 20B/21B
          </button>
        )}

        {openProformasCount > 0 && (
          <button
            type="button"
            onClick={onJumpPipeline}
            className="inline-flex items-center gap-1 rounded-md bg-slate-100 text-slate-700 hover:bg-blue-50 hover:text-[#1E3A8A] dark:bg-slate-800 dark:text-slate-200 px-2 py-0.5 text-[11px] font-medium cursor-pointer tabular-nums"
          >
            {openProformasCount} open PI ({formatLakh(openProformasValue)})
          </button>
        )}

        {margSyncAvailable && (
          <button
            type="button"
            onClick={onJumpMargSync}
            title={latestMargSyncAt ? `Latest Marg sync: ${margSyncTimeLabel}` : 'No Marg sync recorded yet'}
            className={cn(
              'inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium cursor-pointer tabular-nums',
              isMargStale
                ? 'bg-amber-50 text-amber-800 ring-1 ring-amber-200/80 dark:bg-amber-950/50 dark:text-amber-300 dark:ring-amber-800/50'
                : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300',
            )}
          >
            <Database className="size-3" aria-hidden="true" />
            {margSyncHoursAgo !== null
              ? margSyncHoursAgo < 1
                ? 'Marg fresh (<1h)'
                : `Marg ${Math.round(margSyncHoursAgo)}h ago`
              : 'Marg not synced'}
          </button>
        )}
      </div>

      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={() => void handleCopyFounderBrief()}
          className="inline-flex h-6 items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 text-[10.5px] font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer whitespace-nowrap"
          title="Copy executive summary formatted for WhatsApp"
        >
          {copied ? <Check className="size-3 text-emerald-600" /> : <Copy className="size-3" />}
          {copied ? 'Copied' : 'Copy WA Brief'}
        </button>
        <button
          type="button"
          onClick={() => setDismissed(true)}
          aria-label="Dismiss Morning Brief"
          className="inline-flex size-6 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 cursor-pointer"
        >
          <X className="size-3.5" />
        </button>
      </div>
    </div>
  )
}
