import React, { useMemo } from 'react'
import {
  AlertTriangle,
  Award,
  Banknote,
  CalendarClock,
  CheckCircle2,
  Flame,
  MessageCircle,
  PhoneCall,
  Play,
  RotateCcw,
  ShieldAlert,
  Target,
  TrendingUp,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { buildWhatsAppUrl } from '../../utils'
import { getOverdueFollowUpDays } from '@/lib/workspace'
import { formatOrderRecency } from '@/lib/orderRecency'
import { formatDisplayDate, formatINR, formatIstTime, formatLakh } from './format'
import type { FranchisePartner } from './types'
import type { AllocatedLeadSummary, IncentiveSlabRow, PendingRateApproval } from '@/services/founderControlApi'

interface ExecutiveMyDayDeskProps {
  execDisplayName: string
  isPreviewMode: boolean
  previewExitButton?: React.ReactNode
  partners: FranchisePartner[]
  allocatedLeads: AllocatedLeadSummary[]
  incentiveSlabs: IncentiveSlabRow[]
  myRateDecisions: PendingRateApproval[]
  personalQuota: number
  collectedMtd: number
  callsToday: number
  connectedToday: number
  dailyCallTarget?: number
  dlAlertCount: number
  resumeSessionName: string | null
  lastRefreshedAt?: string
  onResumeCallMode: () => void
  onRestartCallMode: () => void
  onLaunchPartnerCall: (partnerId: string) => void
  onOpenPartnerDrawer: (partnerId: string) => void
  onOpenLeadsCallMode: () => void
}

export const ExecutiveMyDayDesk: React.FC<ExecutiveMyDayDeskProps> = ({
  execDisplayName,
  isPreviewMode,
  previewExitButton,
  partners,
  allocatedLeads,
  incentiveSlabs,
  myRateDecisions,
  personalQuota,
  collectedMtd,
  callsToday,
  connectedToday,
  dailyCallTarget = 40,
  dlAlertCount,
  resumeSessionName,
  lastRefreshedAt,
  onResumeCallMode,
  onRestartCallMode,
  onLaunchPartnerCall,
  onOpenPartnerDrawer,
  onOpenLeadsCallMode,
}) => {
  const myBilledMtd = useMemo(
    () => partners.reduce((s, p) => s + p.billedThisMonth, 0),
    [partners],
  )
  const myOverdueTotal = useMemo(
    () => partners.reduce((s, p) => s + p.overdueAmount, 0),
    [partners],
  )
  const myAnnualRunRate = Math.round(myBilledMtd * 12)
  const attainmentPct = personalQuota > 0 ? Math.round((myBilledMtd / personalQuota) * 100) : 0
  const callPct = Math.min(100, Math.round((callsToday / Math.max(1, dailyCallTarget)) * 100))
  const connectPct = callsToday > 0 ? Math.round((connectedToday / callsToday) * 100) : null

  const overdueFollowUps = useMemo(
    () => partners.filter((p) => getOverdueFollowUpDays(p.nextDueDate) > 0),
    [partners],
  )
  const todayIso = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
  const dueTodayPartners = useMemo(
    () => partners.filter((p) => p.nextDueDate && p.nextDueDate.slice(0, 10) === todayIso),
    [partners, todayIso],
  )

  // Priority ordered call desk strictly for THIS executive's allocated parties
  const priorityWorklist = useMemo(() => {
    return [...partners]
      .sort((a, b) => {
        const aLate = getOverdueFollowUpDays(a.nextDueDate)
        const bLate = getOverdueFollowUpDays(b.nextDueDate)
        if (aLate !== bLate) return bLate - aLate
        if (a.overdueAmount !== b.overdueAmount) return b.overdueAmount - a.overdueAmount
        if (a.isSilentChurnRisk !== b.isSilentChurnRisk) return a.isSilentChurnRisk ? -1 : 1
        return b.outstanding - a.outstanding
      })
      .slice(0, 25)
  }, [partners])

  // Incentive slab calculation
  const slabProgress = useMemo(() => {
    const sorted = [...incentiveSlabs].sort((a, b) => a.minAnnualTurnover - b.minAnnualTurnover)
    if (sorted.length === 0) return null
    const nextSlab = sorted.find((s) => s.minAnnualTurnover > myAnnualRunRate) || sorted[sorted.length - 1]
    const currentSlab = [...sorted].reverse().find((s) => s.minAnnualTurnover <= myAnnualRunRate) || null
    const gap = Math.max(0, nextSlab.minAnnualTurnover - myAnnualRunRate)
    const pct = nextSlab.minAnnualTurnover > 0 ? Math.min(100, Math.round((myAnnualRunRate / nextSlab.minAnnualTurnover) * 100)) : 100
    return { currentSlab, nextSlab, gap, pct }
  }, [incentiveSlabs, myAnnualRunRate])

  const cardBase =
    'flex min-w-0 flex-col justify-between overflow-hidden rounded-xl border border-slate-200/80 dark:border-slate-800 border-t-[3px] px-3.5 py-3 shadow-xs min-h-[124px]'

  return (
    <div className="flex min-w-0 max-w-full flex-col gap-3 rounded-2xl bg-[#F1F5F9] dark:bg-[#070D19] p-1 md:p-2 pb-24 -mx-1 md:-mx-2">
      {isPreviewMode && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-300 bg-indigo-50 px-3.5 py-2 text-xs text-indigo-900 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-200">
          <span>
            <strong>Preview Mode:</strong> Viewing the Sales Executive Desk as <strong>{execDisplayName}</strong>. Only this rep&apos;s allocated parties &amp; leads are shown.
          </span>
          {previewExitButton}
        </div>
      )}

      {/* Personal Call Desk Header (Resume Call Mode belongs HERE!) */}
      <header className="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white/95 dark:bg-[#0F172A]/95 px-4 py-2.5 shadow-xs backdrop-blur-md">
        <div className="min-w-0">
          <h1 className="text-[17px] font-bold tracking-tight text-slate-900 dark:text-white leading-tight truncate">
            My Territory &amp; My Day
          </h1>
          <p className="text-[10.5px] font-medium text-slate-500 dark:text-slate-400 tabular-nums">
            {execDisplayName} · {partners.length} allocated parties · {allocatedLeads.length} active leads
            {lastRefreshedAt ? ` · ${formatIstTime(lastRefreshedAt)}` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <span className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-2.5 text-xs font-bold text-[#1E3A8A] tabular-nums dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-300">
            <PhoneCall className="size-3.5" />
            {callsToday} / {dailyCallTarget} calls today
          </span>

          <div className="inline-flex h-8 items-center rounded-full bg-emerald-600 text-white shadow-xs overflow-hidden max-w-[260px]">
            <button
              type="button"
              onClick={onResumeCallMode}
              className="inline-flex h-full min-w-0 items-center gap-1.5 pl-3 pr-2 text-xs font-bold hover:bg-emerald-700 cursor-pointer whitespace-nowrap"
            >
              <Play className="size-3 fill-current shrink-0" />
              <span className="truncate">
                {resumeSessionName ? `Resume: ${resumeSessionName}` : 'Start Call Mode'}
              </span>
            </button>
            <button
              type="button"
              onClick={onRestartCallMode}
              title="Start from #1"
              className="inline-flex h-full shrink-0 items-center justify-center border-l border-white/25 px-2 hover:bg-emerald-700 cursor-pointer"
            >
              <RotateCcw className="size-3" />
            </button>
          </div>
        </div>
      </header>

      {/* 5 Personal Jewel-Toned KPI Cards (Zero company totals!) */}
      <section className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        <div className={cn(cardBase, 'border-t-[#1E3A8A] bg-gradient-to-b from-[#1E3A8A]/[0.07] via-white to-white dark:from-blue-500/[0.14] dark:via-[#0F172A] dark:to-[#0F172A]')}>
          <p className="inline-flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-[#1E3A8A] dark:text-blue-300">
            <TrendingUp className="size-3.5" /> My Sales (MTD)
          </p>
          <p className="text-[23px] font-bold text-slate-900 dark:text-white tabular-nums">
            {formatLakh(myBilledMtd)}
          </p>
          <div className="space-y-1">
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-blue-100 dark:bg-slate-800">
              <div className="h-full rounded-full bg-[#1E3A8A]" style={{ width: `${Math.min(100, attainmentPct)}%` }} />
            </div>
            <p className="text-[10.5px] text-slate-600 dark:text-slate-400 tabular-nums">
              {personalQuota > 0 ? `${attainmentPct}% of ${formatLakh(personalQuota)} target` : 'No personal quota set'}
            </p>
          </div>
        </div>

        <div className={cn(cardBase, 'border-t-[#0D9488] bg-gradient-to-b from-teal-500/[0.08] via-white to-white dark:from-teal-500/[0.14] dark:via-[#0F172A] dark:to-[#0F172A]')}>
          <p className="inline-flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-teal-800 dark:text-teal-300">
            <Banknote className="size-3.5" /> My Collections
          </p>
          <p className="text-[23px] font-bold text-slate-900 dark:text-white tabular-nums">
            {formatLakh(collectedMtd)}
          </p>
          <p className={cn('text-[10.5px] font-semibold tabular-nums', myOverdueTotal > 0 ? 'text-rose-700 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400')}>
            {myOverdueTotal > 0 ? `${formatLakh(myOverdueTotal)} overdue in my parties` : '₹0 overdue in my parties'}
          </p>
        </div>

        <div className={cn(cardBase, 'border-t-[#059669] bg-gradient-to-b from-emerald-500/[0.08] via-white to-white dark:from-emerald-500/[0.14] dark:via-[#0F172A] dark:to-[#0F172A]')}>
          <p className="inline-flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
            <Target className="size-3.5" /> Call Discipline
          </p>
          <p className="text-[23px] font-bold text-slate-900 dark:text-white tabular-nums">
            {callsToday} <span className="text-sm font-medium text-slate-400">/ {dailyCallTarget}</span>
          </p>
          <div className="space-y-1">
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-emerald-100 dark:bg-slate-800">
              <div className="h-full rounded-full bg-emerald-600" style={{ width: `${callPct}%` }} />
            </div>
            <p className="text-[10.5px] text-slate-600 dark:text-slate-400 tabular-nums">
              {connectPct !== null ? `${connectedToday} connected (${connectPct}%)` : 'Start dialing to track'}
            </p>
          </div>
        </div>

        <div className={cn(cardBase, 'border-t-[#D97706] bg-gradient-to-b from-amber-500/[0.09] via-white to-white dark:from-amber-500/[0.14] dark:via-[#0F172A] dark:to-[#0F172A]')}>
          <p className="inline-flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300">
            <CalendarClock className="size-3.5" /> Callbacks Due
          </p>
          <p className="text-[23px] font-bold text-slate-900 dark:text-white tabular-nums">
            {dueTodayPartners.length + overdueFollowUps.length}
          </p>
          <p className={cn('text-[10.5px] font-semibold tabular-nums', overdueFollowUps.length > 0 ? 'text-rose-700 dark:text-rose-400' : 'text-slate-600 dark:text-slate-400')}>
            {overdueFollowUps.length} overdue · {dueTodayPartners.length} due today
          </p>
        </div>

        <div className={cn(cardBase, 'border-t-[#4F46E5] bg-gradient-to-b from-indigo-500/[0.08] via-white to-white dark:from-indigo-500/[0.14] dark:via-[#0F172A] dark:to-[#0F172A]')}>
          <p className="inline-flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-indigo-800 dark:text-indigo-300">
            <Flame className="size-3.5" /> My Hot Leads
          </p>
          <p className="text-[23px] font-bold text-slate-900 dark:text-white tabular-nums">
            {allocatedLeads.length}
          </p>
          <button
            type="button"
            onClick={onOpenLeadsCallMode}
            className="text-left text-[10.5px] font-bold text-indigo-700 dark:text-indigo-400 hover:underline cursor-pointer"
          >
            Open Leads Dialer →
          </button>
        </div>
      </section>

      {/* Main Split: Left = My Priority Worklist | Right = Incentive & Leads/Alerts */}
      <div className="grid grid-cols-1 gap-3.5 xl:grid-cols-12 items-start">
        {/* Left: My Allocated Parties Call Queue */}
        <section className="xl:col-span-8 rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#0F172A] shadow-xs overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 px-4 py-2.5">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">My Priority Call List</h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Sorted: Overdue callbacks → Overdue payments → Silent partners → Active balances
              </p>
            </div>
            <span className="rounded bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[10.5px] font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
              {priorityWorklist.length} of {partners.length}
            </span>
          </div>

          {priorityWorklist.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 py-12 text-center text-xs text-slate-500">
              <CheckCircle2 className="size-8 text-emerald-500" />
              <p className="font-semibold text-slate-800 dark:text-slate-200">No parties allocated to {execDisplayName} yet</p>
              <p>Ask your manager to assign your territory accounts.</p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {priorityWorklist.map((p) => {
                const lateDays = getOverdueFollowUpDays(p.nextDueDate)
                const waUrl = p.phone
                  ? buildWhatsAppUrl(p.phone, `Namaste ${p.name}, checking in from Madrosc Pharma regarding your replenishment order.`)
                  : null
                return (
                  <div
                    key={p.id}
                    className={cn(
                      'flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs hover:bg-blue-50/35 dark:hover:bg-slate-800/35',
                      lateDays > 0 || p.overdueAmount > 0
                        ? 'border-l-[3px] border-l-rose-500'
                        : p.isSilentChurnRisk
                          ? 'border-l-[3px] border-l-amber-400'
                          : 'border-l-[3px] border-l-emerald-500',
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => onOpenPartnerDrawer(p.id)}
                      className="min-w-0 flex-1 text-left cursor-pointer"
                    >
                      <p className="truncate font-semibold text-slate-900 dark:text-white">{p.name}</p>
                      <p className="text-[10.5px] text-slate-500 dark:text-slate-400 tabular-nums">
                        {p.territory} · {formatOrderRecency(p.daysSinceLastOrder)}
                        {p.nextDueDate ? ` · Due ${formatDisplayDate(p.nextDueDate.slice(0, 10))}` : ''}
                      </p>
                    </button>

                    <div className="flex items-center gap-2 shrink-0 tabular-nums">
                      {lateDays > 0 && (
                        <span className="inline-flex items-center gap-1 rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-bold text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
                          <AlertTriangle className="size-2.5" /> {lateDays}d overdue
                        </span>
                      )}
                      {p.overdueAmount > 0 && (
                        <span className="rounded bg-rose-50 px-1.5 py-0.5 text-[10.5px] font-bold text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
                          OD {formatINR(p.overdueAmount)}
                        </span>
                      )}
                      {waUrl && (
                        <a
                          href={waUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex size-7 items-center justify-center rounded border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-600 hover:text-white dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
                          title="Send WhatsApp"
                        >
                          <MessageCircle className="size-3.5" />
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => onLaunchPartnerCall(p.id)}
                        className="inline-flex h-7 items-center gap-1 rounded bg-[#0F1E3D] px-2.5 text-[11px] font-semibold text-white hover:bg-[#1E3A8A] cursor-pointer"
                      >
                        <PhoneCall className="size-3" /> Call
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </section>

        {/* Right Rail: Incentive Slab + My Leads + Compliance / Decisions */}
        <div className="xl:col-span-4 space-y-3.5">
          {/* Incentive Slab Card */}
          <div className="rounded-xl border border-emerald-200/80 bg-gradient-to-br from-emerald-50/80 via-white to-white p-4 shadow-xs dark:border-emerald-800/50 dark:from-emerald-950/30 dark:to-[#0F172A]">
            <div className="flex items-center gap-2 text-emerald-800 dark:text-emerald-300">
              <Award className="size-4" />
              <h3 className="text-xs font-bold uppercase tracking-wider">My Incentive Progress</h3>
            </div>
            {slabProgress ? (
              <div className="mt-2.5 space-y-2 tabular-nums">
                <p className="text-sm font-bold text-slate-900 dark:text-white">
                  {slabProgress.currentSlab
                    ? `Current: ${slabProgress.currentSlab.slabName} (${slabProgress.currentSlab.incentivePercent}%)`
                    : `Next Slab: ${slabProgress.nextSlab.slabName} (${slabProgress.nextSlab.incentivePercent}%)`}
                </p>
                <div className="h-2 w-full overflow-hidden rounded-full bg-emerald-100 dark:bg-slate-800">
                  <div className="h-full rounded-full bg-emerald-600" style={{ width: `${slabProgress.pct}%` }} />
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-300">
                  {slabProgress.gap > 0
                    ? `${formatLakh(slabProgress.gap)} annualized run-rate left to unlock ${slabProgress.nextSlab.slabName}${slabProgress.nextSlab.bonusReward ? ` (${slabProgress.nextSlab.bonusReward})` : ''}.`
                    : `Top slab unlocked! Keep pushing ${slabProgress.nextSlab.bonusReward || ''}.`}
                </p>
              </div>
            ) : (
              <p className="mt-2 text-xs text-slate-500">
                Active FY incentive slabs will appear here once configured by Management.
              </p>
            )}
          </div>

          {/* My Alerts & Rate Decisions */}
          <div className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4 shadow-xs space-y-2.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              My Compliance &amp; Requests
            </h3>
            <div className="flex items-center justify-between rounded-lg bg-slate-50 dark:bg-slate-800/40 px-3 py-2 text-xs">
              <span className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-200">
                <ShieldAlert className="size-3.5 text-amber-600" />
                DL 20B/21B Expiring (My Parties)
              </span>
              <strong className="tabular-nums text-slate-900 dark:text-white">{dlAlertCount}</strong>
            </div>

            {myRateDecisions.slice(0, 4).map((req) => (
              <div key={req.id} className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 dark:border-slate-800 px-3 py-2 text-[11px]">
                <div className="min-w-0">
                  <p className="truncate font-semibold text-slate-800 dark:text-slate-200">{req.requestType}</p>
                  <p className="truncate text-slate-500">{req.requestedOffer || req.productSummary}</p>
                </div>
                <span
                  className={cn(
                    'shrink-0 rounded px-1.5 py-0.5 text-[9.5px] font-bold',
                    req.status === 'Approved'
                      ? 'bg-emerald-50 text-emerald-700'
                      : req.status === 'Rejected'
                        ? 'bg-rose-50 text-rose-700'
                        : 'bg-amber-50 text-amber-800',
                  )}
                >
                  {req.status}
                </span>
              </div>
            ))}
          </div>

          {/* My Hot Growth Leads */}
          <div className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#0F172A] shadow-xs overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-4 py-2.5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                My Allocated Leads ({allocatedLeads.length})
              </h3>
              <button
                type="button"
                onClick={onOpenLeadsCallMode}
                className="text-[11px] font-semibold text-[#1E3A8A] dark:text-blue-400 hover:underline cursor-pointer"
              >
                Dial →
              </button>
            </div>
            {allocatedLeads.length === 0 ? (
              <p className="p-4 text-center text-xs text-slate-500">No open leads allocated right now.</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {allocatedLeads.slice(0, 6).map((lead) => (
                  <div key={lead.id} className="flex items-center justify-between gap-2 px-4 py-2 text-xs">
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-slate-900 dark:text-white">{lead.firmName}</p>
                      <p className="truncate text-[10.5px] text-slate-500">
                        {lead.district}, {lead.state} · {lead.stage}
                      </p>
                    </div>
                    {lead.phone && (
                      <a
                        href={buildWhatsAppUrl(lead.phone, `Namaste ${lead.contactPerson || lead.firmName}, Madrosc Pharma following up on your franchise inquiry.`)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex size-6 shrink-0 items-center justify-center rounded border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-600 hover:text-white"
                      >
                        <MessageCircle className="size-3" />
                      </a>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
