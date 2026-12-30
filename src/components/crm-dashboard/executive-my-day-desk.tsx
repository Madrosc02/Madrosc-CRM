import React, { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  AlertTriangle,
  Award,
  Banknote,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  Clock,
  FilePlus2,
  Flame,
  IndianRupee,
  ListPlus,
  MessageCircle,
  PhoneCall,
  Play,
  Receipt,
  RotateCcw,
  Search,
  ShieldAlert,
  Sparkles,
  Target,
  TrendingDown,
  TrendingUp,
  Users,
  Wallet,
  X,
} from 'lucide-react'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { cn } from '@/lib/utils'
import { buildWhatsAppUrl } from '../../utils'
import { getOverdueFollowUpDays } from '@/lib/workspace'
import { formatOrderRecency } from '@/lib/orderRecency'
import {
  formatPartnerDisplayName,
  getMonogramClasses,
  getPartnerMonogram,
} from '@/lib/partnerDisplay'
import { useAuth } from '@/contexts/AuthContext'
import { useToast } from '@/contexts/ToastContext'
import { useNotifications } from '@/components/notifications/GlobalNotificationCenter'
import { completeSmartTask } from '@/services/smartTasksApi'
import {
  emitScheduleUpdated,
  formatCallbackIst,
} from '@/components/common/FollowUpDateTimePicker'
import { isStrictlyAssignedToMe } from '@/lib/smartTaskUtils'
import { formatDisplayDate, formatINR, formatIstTime, formatLakh } from './format'
import type { Invoice, Payment, Sale } from '@/types'
import type { FranchisePartner } from './types'
import type { AllocatedLeadSummary, IncentiveSlabRow, PendingRateApproval } from '@/services/founderControlApi'

interface ExecutiveMyDayDeskProps {
  execDisplayName: string
  isPreviewMode: boolean
  previewExitButton?: React.ReactNode
  partners: FranchisePartner[]
  execSales: Sale[]
  execPayments: Payment[]
  execInvoices: Invoice[]
  allocatedLeads: AllocatedLeadSummary[]
  showLeadsSection?: boolean
  incentiveSlabs: IncentiveSlabRow[]
  myRateDecisions: PendingRateApproval[]
  personalQuota: number
  collectedMtd: number
  callsToday: number
  connectedToday: number
  whatsappToday?: number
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

type WorklistFilter = 'all' | 'callback' | 'payment' | 'silent' | 'hold' | 'active'
type WorklistSort = 'priority' | 'overdue' | 'silent' | 'sales'

function cleanTerritory(raw: string | null | undefined): string {
  const cleaned = String(raw || '')
    .replace(/\.+$/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (!cleaned) return 'India'
  return cleaned
    .split(/([\s/-]+)/)
    .map((part) =>
      /^[\s/-]+$/.test(part)
        ? part
        : part.length <= 2 && /^[a-z]+$/i.test(part)
          ? part.toUpperCase()
          : part.charAt(0).toUpperCase() + part.slice(1).toLowerCase(),
    )
    .join('')
}

function getGreetingIst(): string {
  try {
    const hr = Number(
      new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Kolkata',
        hour: '2-digit',
        hour12: false,
      }).format(new Date()),
    )
    if (hr < 12) return 'Good morning'
    if (hr < 17) return 'Good afternoon'
    return 'Good evening'
  } catch {
    return 'Welcome back'
  }
}

function formatCompactInr(val: number): string {
  const n = Number(val) || 0
  if (n === 0) return '₹0'
  const abs = Math.abs(n)
  if (abs >= 10_000_000) return `₹${(n / 10_000_000).toFixed(1)}Cr`
  if (abs >= 100_000) return `₹${(n / 100_000).toFixed(1)}L`
  if (abs >= 1_000) return `₹${Math.round(n / 1_000)}K`
  return `₹${Math.round(n)}`
}

function getCallReason(p: FranchisePartner): {
  label: string
  tone: 'rose' | 'amber' | 'sky' | 'emerald' | 'slate'
  rank: number
} {
  const lateDays = getOverdueFollowUpDays(p.nextDueDate)
  const orderedToday = p.daysSinceLastOrder !== null && p.daysSinceLastOrder <= 1
  if (p.hasCreditHold && p.overdueAmount > 0) return { label: 'Credit Hold', tone: 'rose', rank: 1 }
  if (p.overdueAmount > 0 && lateDays > 0) return { label: 'Payment & Callback', tone: 'rose', rank: 2 }
  if (p.overdueAmount > 0) return { label: 'Payment Recovery', tone: 'rose', rank: 3 }
  if (lateDays > 0 && !orderedToday) return { label: `Callback ${lateDays}d Late`, tone: 'amber', rank: 4 }
  if (p.isSilentChurnRisk || (p.daysSinceLastOrder !== null && p.daysSinceLastOrder >= 30)) {
    return { label: 'Silent / Reactivate', tone: 'amber', rank: 5 }
  }
  if (p.dueIn7DaysAmount && p.dueIn7DaysAmount > 0) return { label: 'Due Soon (7d)', tone: 'sky', rank: 6 }
  if (p.daysSinceLastOrder === null) return { label: 'First Order Pitch', tone: 'sky', rank: 7 }
  if (orderedToday) return { label: 'Ordered Today', tone: 'emerald', rank: 9 }
  return { label: 'Reorder Check-in', tone: 'slate', rank: 8 }
}

const REASON_CLS = {
  rose: 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800/70 dark:bg-rose-950/50 dark:text-rose-300',
  amber: 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/70 dark:bg-amber-950/50 dark:text-amber-300',
  sky: 'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-800/70 dark:bg-sky-950/50 dark:text-sky-300',
  emerald: 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/70 dark:bg-emerald-950/50 dark:text-emerald-300',
  slate: 'border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300',
} as const

export const ExecutiveMyDayDesk: React.FC<ExecutiveMyDayDeskProps> = ({
  execDisplayName,
  isPreviewMode,
  previewExitButton,
  partners,
  execSales,
  execPayments,
  execInvoices,
  allocatedLeads,
  showLeadsSection = false,
  incentiveSlabs,
  myRateDecisions,
  personalQuota,
  collectedMtd,
  callsToday,
  connectedToday,
  whatsappToday = 0,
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
  const navigate = useNavigate()
  const { user, userDisplayName } = useAuth()
  const { addToast } = useToast()
  const {
    smartTasks,
    refreshSmartTasks,
    openSmartTaskModal,
    openQuickCallbackForTask,
  } = useNotifications()

  const [listFilter, setListFilter] = useState<WorklistFilter>('all')
  const [listSort, setListSort] = useState<WorklistSort>('priority')
  const [listSearch, setListSearch] = useState('')
  const [showAllRows, setShowAllRows] = useState(false)
  const [showSlabRef, setShowSlabRef] = useState(false)
  const [completingId, setCompletingId] = useState<string | null>(null)

  const currentUserId = user?.id || null
  const currentUserName = userDisplayName || execDisplayName

  const partnerNameById = useMemo(() => {
    const map = new Map<string, string>()
    for (const p of partners) map.set(p.id, formatPartnerDisplayName(p.name))
    return map
  }, [partners])

  // --- Core Financial & Pacing Metrics (Strictly THIS Executive's Territory) ---
  const myBilledMtd = useMemo(() => partners.reduce((s, p) => s + p.billedThisMonth, 0), [partners])
  const myTotalOutstanding = useMemo(() => partners.reduce((s, p) => s + p.outstanding, 0), [partners])
  const myOverdueTotal = useMemo(() => partners.reduce((s, p) => s + p.overdueAmount, 0), [partners])
  const myDue7dTotal = useMemo(() => partners.reduce((s, p) => s + (p.dueIn7DaysAmount || 0), 0), [partners])
  const collectionRatio = myBilledMtd > 0 ? Math.min(200, Math.round((collectedMtd / myBilledMtd) * 100)) : 0
  const attainmentPct = personalQuota > 0 ? Math.round((myBilledMtd / personalQuota) * 100) : 0

  const monthPace = useMemo(() => {
    const now = new Date()
    const day = now.getDate()
    const totalDays = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate()
    const remainingDays = Math.max(0, totalDays - day)
    const projectedMtd = day > 0 ? Math.round((myBilledMtd / day) * totalDays) : myBilledMtd
    const gap = Math.max(0, personalQuota - myBilledMtd)
    const requiredPerDay = remainingDays > 0 ? Math.round(gap / remainingDays) : gap
    return { day, totalDays, remainingDays, projectedMtd, gap, requiredPerDay }
  }, [myBilledMtd, personalQuota])

  const callPct = Math.min(100, Math.round((callsToday / Math.max(1, dailyCallTarget)) * 100))
  const connectPct = callsToday > 0 ? Math.round((connectedToday / callsToday) * 100) : null

  // --- My Strict Assigned Tasks (NEVER leaks NULL-owner team clutter!) ---
  const myOpenTasks = useMemo(() => {
    return smartTasks
      .filter((t) => !t.completed && isStrictlyAssignedToMe(t, currentUserId, currentUserName))
      .sort((a, b) => new Date(a.dueDate).getTime() - new Date(b.dueDate).getTime())
  }, [smartTasks, currentUserId, currentUserName])

  const myOverdueTasksCount = useMemo(
    () => myOpenTasks.filter((t) => new Date(t.dueDate).getTime() < Date.now()).length,
    [myOpenTasks],
  )
  const myTodayTasksCount = useMemo(() => {
    const todayKey = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
    return myOpenTasks.filter((t) => {
      const dt = new Date(t.dueDate)
      return !Number.isNaN(dt.getTime()) && dt.getTime() >= Date.now() && dt.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }) === todayKey
    }).length
  }, [myOpenTasks])

  // --- 6-Month Personal Sales vs Collections Trend ---
  const trend6m = useMemo(() => {
    const now = new Date()
    const buckets: { key: string; label: string; sales: number; collections: number }[] = []
    const byKey = new Map<string, { sales: number; collections: number }>()
    for (let i = 5; i >= 0; i -= 1) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1)
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
      const label = d.toLocaleDateString('en-IN', { month: 'short' })
      byKey.set(key, { sales: 0, collections: 0 })
      buckets.push({ key, label, sales: 0, collections: 0 })
    }
    for (const s of execSales) {
      if (s.isSuperseded) continue
      const key = (s.date || '').slice(0, 7)
      const b = byKey.get(key)
      if (b) b.sales += Number(s.amount) || 0
    }
    for (const pay of execPayments) {
      if (pay.isSuperseded) continue
      const key = (pay.date || '').slice(0, 7)
      const b = byKey.get(key)
      if (b) b.collections += Number(pay.amount) || 0
    }
    return buckets.map((b) => ({
      ...b,
      sales: Math.round(byKey.get(b.key)?.sales || 0),
      collections: Math.round(byKey.get(b.key)?.collections || 0),
    }))
  }, [execSales, execPayments])

  // --- Receivables Aging Breakdown (MY Parties Only) ---
  const agingBuckets = useMemo(() => {
    const map = { '0-30d': 0, '31-60d': 0, '61-90d': 0, '90d+': 0 }
    let holdCount = 0
    for (const p of partners) {
      if (p.hasCreditHold) holdCount += 1
      if (p.outstanding <= 0) continue
      const key = p.agingBucketKey || (p.overdueAmount > 0 ? '31-60d' : '0-30d')
      if (key in map) map[key as keyof typeof map] += p.outstanding
      else map['0-30d'] += p.outstanding
    }
    return {
      holdCount,
      bars: [
        { label: '0–30d', amount: Math.round(map['0-30d']), color: '#059669' },
        { label: '31–60d', amount: Math.round(map['31-60d']), color: '#f59e0b' },
        { label: '61–90d', amount: Math.round(map['61-90d']), color: '#f97316' },
        { label: '90d+', amount: Math.round(map['90d+']), color: '#e11d48' },
      ],
    }
  }, [partners])

  // --- Filter Counts & Smart Sorted Priority Call List ---
  const worklistCounts = useMemo(() => {
    let callback = 0
    let payment = 0
    let silent = 0
    let hold = 0
    let active = 0
    for (const p of partners) {
      const late = getOverdueFollowUpDays(p.nextDueDate) > 0
      const orderedToday = p.daysSinceLastOrder !== null && p.daysSinceLastOrder <= 1
      if (late && !orderedToday) callback += 1
      if (p.overdueAmount > 0) payment += 1
      if (p.isSilentChurnRisk || (p.daysSinceLastOrder !== null && p.daysSinceLastOrder >= 30)) silent += 1
      if (p.hasCreditHold) hold += 1
      if (p.billedThisMonth > 0 || orderedToday) active += 1
    }
    return { all: partners.length, callback, payment, silent, hold, active }
  }, [partners])

  const filteredWorklist = useMemo(() => {
    const q = listSearch.trim().toLowerCase()
    const base = partners.filter((p) => {
      const late = getOverdueFollowUpDays(p.nextDueDate) > 0
      const orderedToday = p.daysSinceLastOrder !== null && p.daysSinceLastOrder <= 1
      if (listFilter === 'callback' && !(late && !orderedToday)) return false
      if (listFilter === 'payment' && !(p.overdueAmount > 0)) return false
      if (listFilter === 'silent' && !(p.isSilentChurnRisk || (p.daysSinceLastOrder !== null && p.daysSinceLastOrder >= 30))) return false
      if (listFilter === 'hold' && !p.hasCreditHold) return false
      if (listFilter === 'active' && !(p.billedThisMonth > 0 || orderedToday)) return false
      if (q) {
        const hay = `${p.name} ${p.territory} ${p.district || ''} ${p.phone || ''} ${p.oldestOverdueInvoiceNo || ''}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })

    return [...base].sort((a, b) => {
      if (listSort === 'overdue') return b.overdueAmount - a.overdueAmount || b.outstanding - a.outstanding
      if (listSort === 'silent') return (b.daysSinceLastOrder ?? 999) - (a.daysSinceLastOrder ?? 999)
      if (listSort === 'sales') return b.billedThisMonth - a.billedThisMonth || b.avg6MoSales - a.avg6MoSales
      const ra = getCallReason(a).rank
      const rb = getCallReason(b).rank
      if (ra !== rb) return ra - rb
      if (a.overdueAmount !== b.overdueAmount) return b.overdueAmount - a.overdueAmount
      return getOverdueFollowUpDays(b.nextDueDate) - getOverdueFollowUpDays(a.nextDueDate)
    })
  }, [partners, listFilter, listSort, listSearch])

  const visibleWorklist = showAllRows ? filteredWorklist : filteredWorklist.slice(0, 12)

  // --- Recent Payments & Invoices Across My Parties ---
  const recentActivity = useMemo(() => {
    const items: { id: string; type: 'payment' | 'invoice'; party: string; customerId: string; amount: number; date: string; meta: string }[] = []
    for (const pay of execPayments) {
      if (pay.isSuperseded) continue
      items.push({
        id: `pay-${pay.id}`,
        type: 'payment',
        party: partnerNameById.get(pay.customerId) || 'Partner',
        customerId: pay.customerId,
        amount: Number(pay.amount) || 0,
        date: pay.date,
        meta: `${pay.paymentMode || 'Payment'}${pay.utrReference || pay.referenceNo ? ` · ${pay.utrReference || pay.referenceNo}` : ''}`,
      })
    }
    for (const inv of execInvoices) {
      if (inv.isSuperseded) continue
      items.push({
        id: `inv-${inv.id}`,
        type: 'invoice',
        party: partnerNameById.get(inv.customerId) || 'Partner',
        customerId: inv.customerId,
        amount: Number(inv.totalAmount) || 0,
        date: inv.date,
        meta: inv.invoiceNo || 'Invoice',
      })
    }
    return items
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
      .slice(0, 6)
  }, [execPayments, execInvoices, partnerNameById])

  // --- Top Billing Parties (MTD) ---
  const topPartiesMtd = useMemo(() => {
    return [...partners]
      .filter((p) => p.billedThisMonth > 0)
      .sort((a, b) => b.billedThisMonth - a.billedThisMonth)
      .slice(0, 4)
  }, [partners])

  const handleQuickCompleteTask = async (t: typeof smartTasks[number]) => {
    setCompletingId(t.id)
    try {
      await completeSmartTask({
        task: t,
        completedByUserId: currentUserId,
        completedByName: currentUserName,
        completionNote: 'Completed from Executive Desk',
      })
      emitScheduleUpdated()
      await refreshSmartTasks()
      addToast('Task completed!', 'success')
    } catch {
      addToast('Could not complete task.', 'error')
    } finally {
      setCompletingId(null)
    }
  }

  const cardBase =
    'relative flex min-w-0 flex-col justify-between overflow-hidden rounded-xl border border-slate-200/80 dark:border-slate-800 border-t-[3px] px-3.5 py-3 shadow-xs min-h-[120px]'

  const dateStrIst = new Date().toLocaleDateString('en-IN', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  })

  return (
    <div className="flex min-w-0 max-w-full flex-col gap-3.5 pb-20">
      {isPreviewMode && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-300 bg-indigo-50 px-3.5 py-2 text-xs text-indigo-900 dark:border-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-200">
          <span>
            <strong>Preview Mode:</strong> Viewing the Sales Executive Desk as <strong>{execDisplayName}</strong>. Only this rep&apos;s allocated parties &amp; tasks are shown.
          </span>
          {previewExitButton}
        </div>
      )}

      {/* 1. DEEP MIDNIGHT SAPPHIRE EXECUTIVE HERO HEADER */}
      <header className="rounded-2xl border border-[#264785] bg-gradient-to-r from-[#0F1E3D] via-[#162C56] to-[#1B3A6B] px-4 py-4 sm:px-5 text-white shadow-md">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-white/15 border border-white/20 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-sky-100">
                Sales Executive Desk
              </span>
              <span className="text-[11px] text-sky-200/85 tabular-nums">
                {dateStrIst}{lastRefreshedAt ? ` · Updated ${formatIstTime(lastRefreshedAt)}` : ''}
              </span>
            </div>
            <h1 className="mt-1.5 text-xl sm:text-2xl font-bold tracking-tight truncate">
              {getGreetingIst()}, {execDisplayName}
            </h1>
            <p className="text-xs text-sky-100/80 mt-0.5 tabular-nums">
              {partners.length} allocated parties · {worklistCounts.payment} overdue recovery · {worklistCounts.silent} silent 30d+
              {showLeadsSection || allocatedLeads.length > 0 ? ` · ${allocatedLeads.length} active leads` : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="inline-flex h-9 items-center rounded-xl bg-emerald-500 text-slate-950 shadow-sm overflow-hidden max-w-[260px]">
              <button
                type="button"
                onClick={onResumeCallMode}
                className="inline-flex h-full min-w-0 items-center gap-1.5 pl-3.5 pr-2.5 text-xs font-bold hover:bg-emerald-400 cursor-pointer whitespace-nowrap"
              >
                <Play className="size-3.5 fill-current shrink-0" />
                <span className="truncate">
                  {resumeSessionName ? `Resume: ${formatPartnerDisplayName(resumeSessionName)}` : 'Start Call Mode'}
                </span>
              </button>
              <button
                type="button"
                onClick={onRestartCallMode}
                title="Restart Call Mode from #1"
                className="inline-flex h-full shrink-0 items-center justify-center border-l border-slate-950/15 px-2.5 hover:bg-emerald-400 cursor-pointer"
              >
                <RotateCcw className="size-3.5" />
              </button>
            </div>
          </div>
        </div>

        {/* 1-Click Quick Actions Strip */}
        <div className="mt-3.5 pt-3 border-t border-white/15 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => openSmartTaskModal({ workspace: 'partner_crm' })}
              className="inline-flex h-7 items-center gap-1.5 rounded-lg bg-white/15 hover:bg-white/25 border border-white/15 px-2.5 text-[11px] font-semibold text-white cursor-pointer"
            >
              <ListPlus className="size-3.5" /> New Task
            </button>
            <button
              type="button"
              onClick={() => navigate('/proforma')}
              className="inline-flex h-7 items-center gap-1.5 rounded-lg bg-white/15 hover:bg-white/25 border border-white/15 px-2.5 text-[11px] font-semibold text-white cursor-pointer"
            >
              <FilePlus2 className="size-3.5" /> Create Proforma
            </button>
            <button
              type="button"
              onClick={() => navigate('/clients')}
              className="inline-flex h-7 items-center gap-1.5 rounded-lg bg-white/15 hover:bg-white/25 border border-white/15 px-2.5 text-[11px] font-semibold text-white cursor-pointer"
            >
              <Users className="size-3.5" /> My Clients
            </button>
            <button
              type="button"
              onClick={() => navigate('/ledger')}
              className="inline-flex h-7 items-center gap-1.5 rounded-lg bg-white/15 hover:bg-white/25 border border-white/15 px-2.5 text-[11px] font-semibold text-white cursor-pointer"
            >
              <Wallet className="size-3.5" /> Party Ledger
            </button>
            <button
              type="button"
              onClick={() => navigate('/tasks')}
              className="inline-flex h-7 items-center gap-1.5 rounded-lg bg-white/15 hover:bg-white/25 border border-white/15 px-2.5 text-[11px] font-semibold text-white cursor-pointer"
            >
              <CalendarClock className="size-3.5" /> My Tasks ({myOpenTasks.length})
            </button>
          </div>

          <span className="inline-flex items-center gap-1.5 rounded-full bg-black/25 px-2.5 py-1 text-[10.5px] font-bold text-emerald-200 tabular-nums">
            <PhoneCall className="size-3" />
            {callsToday}/{dailyCallTarget} calls · {whatsappToday} WA today
          </span>
        </div>
      </header>

      {/* 2. 5 EXECUTIVE PERSONAL KPI CARDS */}
      <section className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        <div className={cn(cardBase, 'border-t-[#1E3A8A] bg-white dark:bg-[#0F172A]')}>
          <p className="inline-flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-[#1E3A8A] dark:text-blue-300">
            <TrendingUp className="size-3.5" /> My Sales (MTD)
          </p>
          <p className="text-[24px] font-bold text-slate-900 dark:text-white tabular-nums leading-tight">
            {formatLakh(myBilledMtd)}
          </p>
          <div className="space-y-1">
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-blue-100 dark:bg-slate-800">
              <div className="h-full rounded-full bg-[#1E3A8A] dark:bg-blue-500" style={{ width: `${Math.min(100, attainmentPct)}%` }} />
            </div>
            <p className="text-[10.5px] text-slate-500 dark:text-slate-400 tabular-nums">
              {personalQuota > 0
                ? `${attainmentPct}% of ${formatLakh(personalQuota)} · Proj. ${formatLakh(monthPace.projectedMtd)}`
                : `Projected month-end: ${formatLakh(monthPace.projectedMtd)}`}
            </p>
          </div>
        </div>

        <div className={cn(cardBase, 'border-t-[#0D9488] bg-white dark:bg-[#0F172A]')}>
          <p className="inline-flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-teal-800 dark:text-teal-300">
            <Banknote className="size-3.5" /> My Collections
          </p>
          <p className="text-[24px] font-bold text-slate-900 dark:text-white tabular-nums leading-tight">
            {formatLakh(collectedMtd)}
          </p>
          <p className="text-[10.5px] text-slate-500 dark:text-slate-400 tabular-nums">
            <strong className={collectionRatio >= 70 ? 'text-emerald-600' : 'text-amber-600'}>{collectionRatio}%</strong> of MTD billed ·{' '}
            <span className="font-semibold text-rose-600 dark:text-rose-400">{formatLakh(myOverdueTotal)} OD</span>
          </p>
        </div>

        <div className={cn(cardBase, 'border-t-[#D97706] bg-white dark:bg-[#0F172A]')}>
          <p className="inline-flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300">
            <IndianRupee className="size-3.5" /> My Receivables
          </p>
          <p className="text-[24px] font-bold text-slate-900 dark:text-white tabular-nums leading-tight">
            {formatLakh(myTotalOutstanding)}
          </p>
          <div className="space-y-1">
            <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
              {agingBuckets.bars.map((b) =>
                b.amount > 0 && myTotalOutstanding > 0 ? (
                  <div
                    key={b.label}
                    title={`${b.label}: ${formatINR(b.amount)}`}
                    style={{ width: `${(b.amount / myTotalOutstanding) * 100}%`, backgroundColor: b.color }}
                  />
                ) : null,
              )}
            </div>
            <p className="text-[10.5px] text-slate-500 dark:text-slate-400 tabular-nums">
              {myDue7dTotal > 0 ? `${formatLakh(myDue7dTotal)} due in 7d` : 'Clean 7d horizon'} · {agingBuckets.holdCount} on hold
            </p>
          </div>
        </div>

        <div className={cn(cardBase, 'border-t-[#059669] bg-white dark:bg-[#0F172A]')}>
          <p className="inline-flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
            <Target className="size-3.5" /> Daily Pace &amp; Calls
          </p>
          <p className="text-[24px] font-bold text-slate-900 dark:text-white tabular-nums leading-tight">
            {callsToday} <span className="text-sm font-medium text-slate-400">/ {dailyCallTarget}</span>
          </p>
          <div className="space-y-1">
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-emerald-100 dark:bg-slate-800">
              <div className="h-full rounded-full bg-emerald-600" style={{ width: `${callPct}%` }} />
            </div>
            <p className="text-[10.5px] text-slate-500 dark:text-slate-400 tabular-nums">
              {connectPct !== null ? `${connectedToday} connected (${connectPct}%)` : 'Start dialing'} ·{' '}
              {personalQuota > 0 && monthPace.gap > 0 ? `Need ${formatLakh(monthPace.requiredPerDay)}/day` : 'Target on track'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => navigate('/tasks')}
          className={cn(cardBase, 'text-left border-t-[#4F46E5] bg-white dark:bg-[#0F172A] hover:border-indigo-400 transition-colors cursor-pointer')}
        >
          <p className="inline-flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-indigo-800 dark:text-indigo-300">
            <CalendarClock className="size-3.5" /> My Tasks &amp; Alarms
          </p>
          <p className="text-[24px] font-bold text-slate-900 dark:text-white tabular-nums leading-tight">
            {myOpenTasks.length}
          </p>
          <p className={cn('text-[10.5px] font-semibold tabular-nums', myOverdueTasksCount > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-slate-500 dark:text-slate-400')}>
            {myOverdueTasksCount} overdue · {myTodayTasksCount} due today →
          </p>
        </button>
      </section>

      {/* 3. VISUAL ANALYTICS ROW (Personal 6-Month Trend + Receivables Aging) */}
      <section className="grid grid-cols-1 gap-3.5 xl:grid-cols-12">
        <div className="xl:col-span-7 rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4 shadow-xs">
          <div className="flex items-center justify-between gap-2 mb-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">My 6-Month Sales vs. Collections</h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Personal territory billing &amp; payment recovery momentum</p>
            </div>
            {personalQuota > 0 && monthPace.remainingDays > 0 && (
              <span className="rounded-full bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 px-2.5 py-0.5 text-[10.5px] font-bold text-[#1E3A8A] dark:text-blue-300 tabular-nums">
                {monthPace.remainingDays}d left · Gap {formatLakh(monthPace.gap)}
              </span>
            )}
          </div>
          <div className="h-[195px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={trend6m} margin={{ top: 6, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} />
                <YAxis tickFormatter={formatCompactInr} tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} width={52} />
                <Tooltip
                  contentStyle={{ backgroundColor: 'var(--popover)', borderColor: 'var(--border)', borderRadius: '0.6rem', fontSize: '12px' }}
                  formatter={(val: any) => formatINR(Number(val) || 0)}
                />
                <Legend wrapperStyle={{ fontSize: '11px' }} />
                <Area type="monotone" dataKey="sales" name="Billed Sales" stroke="#1E3A8A" fill="#1E3A8A" fillOpacity={0.14} strokeWidth={2} />
                <Area type="monotone" dataKey="collections" name="Collections" stroke="#0D9488" fill="#0D9488" fillOpacity={0.14} strokeWidth={2} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="xl:col-span-5 rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4 shadow-xs">
          <div className="flex items-center justify-between gap-2 mb-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">My Receivables Aging</h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Outstanding split across your parties</p>
            </div>
            <button
              type="button"
              onClick={() => setListFilter('payment')}
              className="text-[11px] font-bold text-[#1E3A8A] dark:text-blue-400 hover:underline cursor-pointer"
            >
              Recover →
            </button>
          </div>
          <div className="h-[195px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={agingBuckets.bars} margin={{ top: 6, right: 10, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} />
                <YAxis tickFormatter={formatCompactInr} tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} width={52} />
                <Tooltip
                  cursor={{ fill: 'rgba(30, 58, 138, 0.06)' }}
                  contentStyle={{ backgroundColor: 'var(--popover)', borderColor: 'var(--border)', borderRadius: '0.6rem', fontSize: '12px' }}
                  formatter={(val: any) => [formatINR(Number(val) || 0), 'Outstanding']}
                />
                <Bar dataKey="amount" radius={[6, 6, 0, 0]} maxBarSize={48}>
                  {agingBuckets.bars.map((b) => (
                    <Cell key={b.label} fill={b.color} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </section>

      {/* 4. MAIN ONE-STOP SPLIT: Priority Call Desk (8-col) | Actionable Right Rail (4-col) */}
      <div className="grid grid-cols-1 gap-3.5 xl:grid-cols-12 items-start">
        {/* LEFT: Interactive Priority Call List */}
        <section className="xl:col-span-8 rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#0F172A] shadow-xs overflow-hidden">
          <div className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">My Priority Call List</h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Smart-ranked by Credit Hold → Overdue Payment → Late Callback → Silent Churn Risk
                </p>
              </div>
              <div className="flex items-center gap-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-slate-400" />
                  <input
                    type="text"
                    value={listSearch}
                    onChange={(e) => setListSearch(e.target.value)}
                    placeholder="Search firm, city..."
                    className="h-7 w-40 sm:w-48 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 pl-8 pr-6 text-[11px] focus:border-blue-500 focus:outline-none"
                  />
                  {listSearch && (
                    <button type="button" onClick={() => setListSearch('')} className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 cursor-pointer">
                      <X className="size-3" />
                    </button>
                  )}
                </div>
                <select
                  aria-label="Sort priority list"
                  value={listSort}
                  onChange={(e) => setListSort(e.target.value as WorklistSort)}
                  className="h-7 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 text-[11px] font-semibold cursor-pointer"
                >
                  <option value="priority">Sort: Priority</option>
                  <option value="overdue">Sort: Overdue ₹</option>
                  <option value="silent">Sort: Silent Days</option>
                  <option value="sales">Sort: MTD Sales</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              {(
                [
                  { id: 'all', label: `All (${worklistCounts.all})` },
                  { id: 'payment', label: `Payment (${worklistCounts.payment})` },
                  { id: 'callback', label: `Callbacks (${worklistCounts.callback})` },
                  { id: 'silent', label: `Silent 30d+ (${worklistCounts.silent})` },
                  { id: 'hold', label: `Hold (${worklistCounts.hold})` },
                  { id: 'active', label: `Active MTD (${worklistCounts.active})` },
                ] as { id: WorklistFilter; label: string }[]
              ).map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setListFilter(chip.id)}
                  className={cn(
                    'rounded-full border px-2.5 py-0.5 font-semibold cursor-pointer transition-colors tabular-nums',
                    listFilter === chip.id
                      ? 'border-[#0F1E3D] bg-[#0F1E3D] text-white dark:border-blue-600 dark:bg-blue-600'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100',
                  )}
                >
                  {chip.label}
                </button>
              ))}
            </div>
          </div>

          {filteredWorklist.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 py-12 text-center text-xs text-slate-500">
              <CheckCircle2 className="size-8 text-emerald-500" />
              <p className="font-semibold text-slate-800 dark:text-slate-200">No parties match this filter</p>
              {listFilter !== 'all' && (
                <button type="button" onClick={() => { setListFilter('all'); setListSearch('') }} className="text-blue-600 font-semibold hover:underline cursor-pointer">
                  Reset filter
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {visibleWorklist.map((p) => {
                  const displayName = formatPartnerDisplayName(p.name)
                  const territory = cleanTerritory(p.territory)
                  const reason = getCallReason(p)
                  const lateDays = getOverdueFollowUpDays(p.nextDueDate)
                  const waUrl = p.phone
                    ? buildWhatsAppUrl(
                        p.phone,
                        p.overdueAmount > 0
                          ? `Namaste ${displayName}, gentle reminder from Madrosc Pharma regarding overdue balance ${formatINR(p.overdueAmount)}. Please share NEFT/UPI UTR details.`
                          : `Namaste ${displayName}, checking in from Madrosc Pharma regarding your replenishment order.`,
                      )
                    : null
                  return (
                    <div
                      key={p.id}
                      className={cn(
                        'flex flex-wrap items-center justify-between gap-2.5 px-4 py-2.5 text-xs hover:bg-blue-50/35 dark:hover:bg-slate-800/35 transition-colors',
                        reason.tone === 'rose'
                          ? 'border-l-[3px] border-l-rose-500'
                          : reason.tone === 'amber'
                            ? 'border-l-[3px] border-l-amber-400'
                            : reason.tone === 'sky'
                              ? 'border-l-[3px] border-l-sky-500'
                              : 'border-l-[3px] border-l-emerald-500',
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => onOpenPartnerDrawer(p.id)}
                        className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
                      >
                        <span
                          className={cn(
                            'flex size-8 shrink-0 items-center justify-center rounded-lg border text-[10.5px] font-bold',
                            getMonogramClasses(p.tier),
                          )}
                        >
                          {getPartnerMonogram(displayName)}
                        </span>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="truncate font-bold text-slate-900 dark:text-white">{displayName}</p>
                            {p.tier && (
                              <span className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0 text-[9.5px] font-semibold text-slate-500 dark:text-slate-400">
                                {p.tier}
                              </span>
                            )}
                          </div>
                          <p className="text-[10.5px] text-slate-500 dark:text-slate-400 tabular-nums truncate">
                            {territory} · {formatOrderRecency(p.daysSinceLastOrder)}
                            {p.billedThisMonth > 0 ? ` · MTD ${formatLakh(p.billedThisMonth)}` : ''}
                            {p.nextDueDate ? ` · Due ${formatDisplayDate(p.nextDueDate.slice(0, 10))}` : ''}
                          </p>
                        </div>
                      </button>

                      <div className="flex flex-wrap items-center gap-1.5 shrink-0 tabular-nums">
                        <span className={cn('rounded-full border px-2 py-0.5 text-[9.5px] font-bold whitespace-nowrap', REASON_CLS[reason.tone])}>
                          {reason.label}
                        </span>
                        {p.overdueAmount > 0 && (
                          <span className="rounded bg-rose-50 px-1.5 py-0.5 text-[10.5px] font-bold text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
                            OD {formatINR(p.overdueAmount)}
                          </span>
                        )}
                        {lateDays > 0 && p.overdueAmount <= 0 && reason.tone === 'emerald' && (
                          <span className="text-[10px] font-semibold text-amber-600">{lateDays}d task</span>
                        )}
                        {waUrl && (
                          <a
                            href={waUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex size-7 items-center justify-center rounded-md border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-600 hover:text-white dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300 transition-colors"
                            title="Send WhatsApp"
                          >
                            <MessageCircle className="size-3.5" />
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => onLaunchPartnerCall(p.id)}
                          className="inline-flex h-7 items-center gap-1 rounded-md bg-[#0F1E3D] px-2.5 text-[11px] font-semibold text-white hover:bg-[#1E3A8A] cursor-pointer"
                        >
                          <PhoneCall className="size-3" /> Call
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>

              {filteredWorklist.length > 12 && (
                <div className="border-t border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/40 px-4 py-2 text-center">
                  <button
                    type="button"
                    onClick={() => setShowAllRows((v) => !v)}
                    className="text-xs font-bold text-[#1E3A8A] dark:text-blue-400 hover:underline cursor-pointer"
                  >
                    {showAllRows ? 'Show Top 12' : `Show all ${filteredWorklist.length} allocated parties →`}
                  </button>
                </div>
              )}
            </>
          )}
        </section>

        {/* RIGHT RAIL: Tasks, Incoming Activity, Top Parties, Compliance & Optional Leads */}
        <div className="xl:col-span-4 space-y-3.5">
          {/* Card 1: My Assigned Tasks & Inline Complete */}
          <section className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#0F172A] shadow-xs overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-4 py-2.5">
              <div className="flex items-center gap-1.5">
                <Clock className="size-3.5 text-indigo-600" />
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                  My Tasks ({myOpenTasks.length})
                </h3>
              </div>
              <button
                type="button"
                onClick={() => openSmartTaskModal({ workspace: 'partner_crm' })}
                className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
              >
                + Add
              </button>
            </div>
            {myOpenTasks.length === 0 ? (
              <p className="p-4 text-center text-xs text-slate-500">All clear — no open tasks tagged to you!</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {myOpenTasks.slice(0, 5).map((t) => {
                  const isLate = new Date(t.dueDate).getTime() < Date.now()
                  return (
                    <div key={t.id} className="px-4 py-2.5 flex items-start justify-between gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => openQuickCallbackForTask(t)}
                        className="min-w-0 flex-1 text-left cursor-pointer group"
                      >
                        <p className="font-semibold text-slate-900 dark:text-white truncate group-hover:text-blue-600">
                          {t.title || t.task}
                        </p>
                        <p className={cn('text-[10.5px] tabular-nums', isLate ? 'font-bold text-rose-600' : 'text-slate-400')}>
                          {formatCallbackIst(t.dueDate)}{t.entityName ? ` · ${formatPartnerDisplayName(t.entityName)}` : ''}
                        </p>
                      </button>
                      <button
                        type="button"
                        disabled={completingId === t.id}
                        onClick={() => void handleQuickCompleteTask(t)}
                        title="Mark Done"
                        className="shrink-0 inline-flex size-6 items-center justify-center rounded-md border border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-600 hover:text-white dark:border-emerald-800 dark:bg-emerald-950/40 cursor-pointer"
                      >
                        <CheckCircle2 className="size-3.5" />
                      </button>
                    </div>
                  )
                })}
                {myOpenTasks.length > 5 && (
                  <button
                    type="button"
                    onClick={() => navigate('/tasks')}
                    className="w-full py-2 text-[11px] font-bold text-[#1E3A8A] dark:text-blue-400 hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer"
                  >
                    View all {myOpenTasks.length} tasks →
                  </button>
                )}
              </div>
            )}
          </section>

          {/* Card 2: Recent Payments & Invoices (My Parties) */}
          <section className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#0F172A] shadow-xs overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-4 py-2.5">
              <div className="flex items-center gap-1.5">
                <Receipt className="size-3.5 text-teal-600" />
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                  Recent Invoices &amp; Payments
                </h3>
              </div>
            </div>
            {recentActivity.length === 0 ? (
              <p className="p-4 text-center text-xs text-slate-500">No recent bills or payments logged yet.</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {recentActivity.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onOpenPartnerDrawer(item.customerId)}
                    className="w-full text-left px-4 py-2 flex items-center justify-between gap-2 text-xs hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900 dark:text-white truncate">{item.party}</p>
                      <p className="text-[10.5px] text-slate-400 truncate tabular-nums">
                        {formatDisplayDate(item.date.slice(0, 10))} · {item.meta}
                      </p>
                    </div>
                    <span
                      className={cn(
                        'shrink-0 font-mono text-[11px] font-bold tabular-nums',
                        item.type === 'payment' ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-700 dark:text-slate-200',
                      )}
                    >
                      {item.type === 'payment' ? '+' : ''}{formatINR(item.amount)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* Card 3: Top Billing Parties (MTD) */}
          {topPartiesMtd.length > 0 && (
            <section className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#0F172A] shadow-xs overflow-hidden">
              <div className="flex items-center gap-1.5 border-b border-slate-200 dark:border-slate-800 px-4 py-2.5">
                <Sparkles className="size-3.5 text-amber-500" />
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                  Top Parties This Month
                </h3>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {topPartiesMtd.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => onOpenPartnerDrawer(p.id)}
                    className="w-full text-left px-4 py-2 flex items-center justify-between gap-2 text-xs hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer"
                  >
                    <span className="font-semibold text-slate-900 dark:text-white truncate">
                      {formatPartnerDisplayName(p.name)}
                    </span>
                    <div className="shrink-0 text-right tabular-nums">
                      <span className="font-mono font-bold text-slate-900 dark:text-white">{formatLakh(p.billedThisMonth)}</span>
                      {p.momDeltaPct !== null && (
                        <span className={cn('ml-1.5 inline-flex items-center text-[10px] font-bold', p.momDeltaPct >= 0 ? 'text-emerald-600' : 'text-rose-600')}>
                          {p.momDeltaPct >= 0 ? <TrendingUp className="size-2.5 mr-0.5" /> : <TrendingDown className="size-2.5 mr-0.5" />}
                          {Math.abs(p.momDeltaPct)}%
                        </span>
                      )}
                    </div>
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Card 4: Compliance & Rate Decisions (+ Collapsible Partner Rebate Reference!) */}
          <section className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-3.5 shadow-xs space-y-2.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Compliance &amp; Approvals
            </h3>
            <div className="flex items-center justify-between rounded-lg bg-slate-50 dark:bg-slate-800/50 px-3 py-2 text-xs">
              <span className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-200">
                <ShieldAlert className={cn('size-3.5', dlAlertCount > 0 ? 'text-rose-600' : 'text-emerald-600')} />
                DL 20B/21B Expiring (My Parties)
              </span>
              <strong className={cn('tabular-nums', dlAlertCount > 0 ? 'text-rose-600' : 'text-emerald-600')}>
                {dlAlertCount}
              </strong>
            </div>

            {myRateDecisions.slice(0, 3).map((req) => (
              <div key={req.id} className="flex items-center justify-between gap-2 rounded-lg border border-slate-100 dark:border-slate-800 px-3 py-2 text-[11px]">
                <div className="min-w-0">
                  <p className="truncate font-semibold text-slate-800 dark:text-slate-200">{req.requestType}</p>
                  <p className="truncate text-slate-500">{req.requestedOffer || req.productSummary}</p>
                </div>
                <span className={cn('shrink-0 rounded px-1.5 py-0.5 text-[9.5px] font-bold', req.status === 'Approved' ? 'bg-emerald-50 text-emerald-700' : req.status === 'Rejected' ? 'bg-rose-50 text-rose-700' : 'bg-amber-50 text-amber-800')}>
                  {req.status}
                </span>
              </div>
            ))}

            {/* Partner Scheme Slab Reference (CORRECTLY labeled — NOT rep personal bonus!) */}
            {incentiveSlabs.length > 0 && (
              <div className="border-t border-slate-100 dark:border-slate-800 pt-2">
                <button
                  type="button"
                  onClick={() => setShowSlabRef((v) => !v)}
                  className="w-full flex items-center justify-between text-[11px] font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <Award className="size-3.5 text-emerald-600" />
                    Partner Turnover Rebate Reference
                  </span>
                  <ChevronDown className={cn('size-3.5 transition-transform', showSlabRef && 'rotate-180')} />
                </button>
                {showSlabRef && (
                  <div className="mt-2 space-y-1 text-[10.5px]">
                    {[...incentiveSlabs]
                      .sort((a, b) => a.minAnnualTurnover - b.minAnnualTurnover)
                      .map((s) => (
                        <div key={s.id} className="flex items-center justify-between rounded bg-slate-50 dark:bg-slate-800/50 px-2.5 py-1 tabular-nums">
                          <span className="font-semibold text-foreground">{s.slabName}</span>
                          <span className="text-emerald-700 dark:text-emerald-400 font-bold">
                            {formatLakh(s.minAnnualTurnover)} · {s.incentivePercent}%
                          </span>
                        </div>
                      ))}
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Optional Leads Card — ONLY shown if rep actually has Leads access or allocated leads! */}
          {(showLeadsSection || allocatedLeads.length > 0) && (
            <section className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#0F172A] shadow-xs overflow-hidden">
              <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-4 py-2.5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 inline-flex items-center gap-1.5">
                  <Flame className="size-3.5 text-indigo-600" />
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
                  {allocatedLeads.slice(0, 5).map((lead) => (
                    <div key={lead.id} className="flex items-center justify-between gap-2 px-4 py-2 text-xs">
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-slate-900 dark:text-white">{formatPartnerDisplayName(lead.firmName)}</p>
                        <p className="truncate text-[10.5px] text-slate-500">
                          {cleanTerritory(lead.district)}, {cleanTerritory(lead.state)} · {lead.stage}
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
            </section>
          )}
        </div>
      </div>
    </div>
  )
}
