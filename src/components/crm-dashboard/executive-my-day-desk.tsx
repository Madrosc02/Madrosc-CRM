import React, { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  AlertTriangle,
  Award,
  Banknote,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  FilePlus2,
  Flame,
  IndianRupee,
  ListPlus,
  MessageCircle,
  Package,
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
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { cn } from '@/lib/utils'
import { buildWhatsAppUrl } from '../../utils'
import { getOverdueFollowUpDays } from '@/lib/workspace'
import { formatOrderRecency } from '@/lib/orderRecency'
import { getMonogramClasses, getPartnerMonogram } from '@/lib/partnerDisplay'
import { useAuth } from '@/contexts/AuthContext'
import { useToast } from '@/contexts/ToastContext'
import { useNotifications } from '@/components/notifications/GlobalNotificationCenter'
import { completeSmartTask } from '@/services/smartTasksApi'
import {
  emitScheduleUpdated,
  formatCallbackIst,
} from '@/components/common/FollowUpDateTimePicker'
import { isStrictlyAssignedToMe } from '@/lib/smartTaskUtils'
import {
  buildSalesVsCollectionsSeries,
  computeReconciledReceivables,
  computeTargetAchievement,
  computeTopBrandsFromInvoices,
  friendlyExecName,
  getIndianFyInfo,
  getLocalIsoDate,
  parseDateSafe,
  smartCleanFirmName,
  type ComparisonChartMode,
  type ComparisonPeriod,
  type TargetViewPeriod,
} from '@/lib/executiveDeskEngine'
import { formatDisplayDate, formatINR, formatIstTime, formatLakh } from './format'
import type { Invoice, Payment, PaymentCommitment, Sale } from '@/types'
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
  execCommitments?: PaymentCommitment[]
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

const TARGET_STATUS_META = {
  achieved: {
    label: 'Target Achieved',
    cls: 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300',
    bar: 'bg-emerald-600',
  },
  ahead: {
    label: 'Ahead of Pace',
    cls: 'border-teal-200 bg-teal-50 text-teal-700 dark:border-teal-800 dark:bg-teal-950/50 dark:text-teal-300',
    bar: 'bg-teal-600',
  },
  on_track: {
    label: 'On Track',
    cls: 'border-blue-200 bg-blue-50 text-[#1E3A8A] dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-300',
    bar: 'bg-[#1E3A8A] dark:bg-blue-500',
  },
  behind: {
    label: 'Behind Pace',
    cls: 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300',
    bar: 'bg-rose-600',
  },
  upcoming: {
    label: 'Upcoming Period',
    cls: 'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-300',
    bar: 'bg-sky-500',
  },
  no_target: {
    label: 'No Target Set',
    cls: 'border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300',
    bar: 'bg-slate-400',
  },
} as const

function shiftMonthKey(monthKey: string, deltaMonths: number): string {
  const [yy, mm] = monthKey.split('-').map(Number)
  const d = new Date(yy || new Date().getFullYear(), (mm || 1) - 1 + deltaMonths, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

export const ExecutiveMyDayDesk: React.FC<ExecutiveMyDayDeskProps> = ({
  execDisplayName,
  isPreviewMode,
  previewExitButton,
  partners,
  execSales,
  execPayments,
  execInvoices,
  execCommitments = [],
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

  const now = useMemo(() => new Date(), [])
  const currentFy = useMemo(() => getIndianFyInfo(now), [now])
  const currentMonthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
  const defaultCustomStart = getLocalIsoDate(new Date(now.getFullYear(), now.getMonth(), 1))
  const defaultCustomEnd = getLocalIsoDate(now)

  // Sales vs. Collections interactive state
  const [compPeriod, setCompPeriod] = useState<ComparisonPeriod>('6m')
  const [compChartMode, setCompChartMode] = useState<ComparisonChartMode>('combo')
  const [compCustomStart, setCompCustomStart] = useState<string>(defaultCustomStart)
  const [compCustomEnd, setCompCustomEnd] = useState<string>(defaultCustomEnd)

  // Target & Achievement interactive state (Monthly / Quarterly / Yearly FY / Custom)
  const [targetMode, setTargetMode] = useState<TargetViewPeriod>('monthly')
  const [selectedMonthKey, setSelectedMonthKey] = useState<string>(currentMonthKey)
  const [selectedFyStartYear, setSelectedFyStartYear] = useState<number>(currentFy.fyStartYear)
  const [selectedQuarter, setSelectedQuarter] = useState<1 | 2 | 3 | 4>(currentFy.quarter)
  const [targetCustomStart, setTargetCustomStart] = useState<string>(defaultCustomStart)
  const [targetCustomEnd, setTargetCustomEnd] = useState<string>(defaultCustomEnd)

  // Priority worklist state
  const [listFilter, setListFilter] = useState<WorklistFilter>('all')
  const [listSort, setListSort] = useState<WorklistSort>('priority')
  const [listSearch, setListSearch] = useState('')
  const [showAllRows, setShowAllRows] = useState(false)
  const [showSlabRef, setShowSlabRef] = useState(false)
  const [completingId, setCompletingId] = useState<string | null>(null)

  const currentUserId = user?.id || null
  const currentUserName = userDisplayName || execDisplayName
  const greetingName = useMemo(() => friendlyExecName(execDisplayName), [execDisplayName])

  const partnerNameById = useMemo(() => {
    const map = new Map<string, string>()
    for (const p of partners) map.set(p.id, smartCleanFirmName(p.name))
    return map
  }, [partners])

  // --- Core Financial & Pacing Metrics (Strictly THIS Executive's Territory) ---
  const myBilledMtd = useMemo(() => partners.reduce((s, p) => s + p.billedThisMonth, 0), [partners])
  const myOverdueTotal = useMemo(() => partners.reduce((s, p) => s + p.overdueAmount, 0), [partners])
  const myDue7dTotal = useMemo(() => partners.reduce((s, p) => s + (p.dueIn7DaysAmount || 0), 0), [partners])
  const collectionRatio = myBilledMtd > 0 ? Math.min(200, Math.round((collectedMtd / myBilledMtd) * 100)) : 0
  const attainmentPct = personalQuota > 0 ? Math.round((myBilledMtd / personalQuota) * 100) : 0

  // Reconciled Receivables (KPI card matches Aging chart sum EXACTLY!)
  const receivables = useMemo(() => computeReconciledReceivables(partners), [partners])

  const monthPace = useMemo(() => {
    const day = now.getDate()
    const totalDays = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate()
    const remainingDays = Math.max(0, totalDays - day)
    const projectedMtd = day > 0 ? Math.round((myBilledMtd / day) * totalDays) : myBilledMtd
    const gap = Math.max(0, personalQuota - myBilledMtd)
    const requiredPerDay = remainingDays > 0 ? Math.round(gap / remainingDays) : gap
    return { day, totalDays, remainingDays, projectedMtd, gap, requiredPerDay }
  }, [myBilledMtd, personalQuota, now])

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

  // --- Smart Sales vs. Collections Series ---
  const compSeries = useMemo(
    () =>
      buildSalesVsCollectionsSeries({
        sales: execSales,
        payments: execPayments,
        period: compPeriod,
        monthlyQuota: personalQuota,
        customStart: compCustomStart,
        customEnd: compCustomEnd,
        now,
      }),
    [execSales, execPayments, compPeriod, personalQuota, compCustomStart, compCustomEnd, now],
  )

  // --- Monthly / Quarterly / Yearly (FY) / Custom Target & Achievement ---
  const targetStats = useMemo(
    () =>
      computeTargetAchievement({
        sales: execSales,
        payments: execPayments,
        monthlyQuota: personalQuota,
        mode: targetMode,
        selectedMonthKey,
        selectedFyStartYear,
        selectedQuarter,
        customStart: targetCustomStart,
        customEnd: targetCustomEnd,
        now,
      }),
    [execSales, execPayments, personalQuota, targetMode, selectedMonthKey, selectedFyStartYear, selectedQuarter, targetCustomStart, targetCustomEnd, now],
  )
  const targetMeta = TARGET_STATUS_META[targetStats.status]

  // --- Promised UTRs / Pending Payment Commitments ---
  const pendingCommitments = useMemo(() => {
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
    return execCommitments
      .filter((c) => c.status === 'Promised')
      .map((c) => {
        const dt = parseDateSafe(c.promisedDate)
        const isOverdue = dt ? dt.getTime() < todayStart : false
        return { ...c, isOverdue, party: partnerNameById.get(c.customerId) || 'Partner' }
      })
      .sort((a, b) => (parseDateSafe(a.promisedDate)?.getTime() || 0) - (parseDateSafe(b.promisedDate)?.getTime() || 0))
  }, [execCommitments, partnerNameById, now])

  const overdueCommitmentsCount = useMemo(
    () => pendingCommitments.filter((c) => c.isOverdue).length,
    [pendingCommitments],
  )

  // --- My Top Selling Brands (Revenue & Qty only — zero Cost/Margin/PTS/PTR!) ---
  const topBrands = useMemo(() => computeTopBrandsFromInvoices(execInvoices, 5), [execInvoices])
  const maxBrandRev = useMemo(() => Math.max(1, ...topBrands.map((b) => b.revenue)), [topBrands])

  // --- Top Billing Parties (MTD) ---
  const topPartiesMtd = useMemo(() => {
    return [...partners]
      .filter((p) => p.billedThisMonth > 0)
      .sort((a, b) => b.billedThisMonth - a.billedThisMonth)
      .slice(0, 5)
  }, [partners])

  // --- Smart Executive Brief (up to 3 live, high-signal takeaways) ---
  const execBrief = useMemo(() => {
    const items: {
      id: string
      tone: 'amber' | 'rose' | 'blue' | 'emerald'
      title: string
      detail: string
      action?: () => void
      actionLabel?: string
    }[] = []

    const topParty = topPartiesMtd[0]
    if (topParty && myBilledMtd > 0) {
      const sharePct = Math.round((topParty.billedThisMonth / myBilledMtd) * 100)
      if (sharePct >= 40) {
        items.push({
          id: 'concentration',
          tone: 'amber',
          title: `High concentration: ${sharePct}% from 1 party`,
          detail: `${smartCleanFirmName(topParty.name)} accounts for ${formatLakh(topParty.billedThisMonth)} of ${formatLakh(myBilledMtd)} MTD — diversify orders from silent accounts.`,
          action: () => setListFilter('silent'),
          actionLabel: 'View silent',
        })
      }
    }

    const topOverdue = [...partners].filter((p) => p.overdueAmount > 0).sort((a, b) => b.overdueAmount - a.overdueAmount)[0]
    if (topOverdue) {
      items.push({
        id: 'overdue',
        tone: 'rose',
        title: `Top recovery: ${formatINR(topOverdue.overdueAmount)}`,
        detail: `${smartCleanFirmName(topOverdue.name)}${topOverdue.oldestOverdueInvoiceNo ? ` (Inv ${topOverdue.oldestOverdueInvoiceNo})` : ''} leads your overdue queue.`,
        action: () => onOpenPartnerDrawer(topOverdue.id),
        actionLabel: 'Open party',
      })
    }

    if (overdueCommitmentsCount > 0) {
      items.push({
        id: 'utr',
        tone: 'rose',
        title: `${overdueCommitmentsCount} promised UTR${overdueCommitmentsCount > 1 ? 's' : ''} overdue`,
        detail: `Follow up today to confirm NEFT/UPI credit on pending payment commitments.`,
      })
    } else if (personalQuota > 0 && monthPace.gap > 0) {
      items.push({
        id: 'pace',
        tone: monthPace.remainingDays <= 3 ? 'amber' : 'blue',
        title: `${formatLakh(monthPace.gap)} to monthly quota`,
        detail:
          monthPace.remainingDays > 0
            ? `${monthPace.remainingDays} day${monthPace.remainingDays > 1 ? 's' : ''} left in month · need ${formatLakh(monthPace.requiredPerDay)}/day run-rate.`
            : `Month closing today · push ready reorders & pending proformas.`,
        action: () => setListFilter('active'),
        actionLabel: 'Active MTD',
      })
    } else if (personalQuota > 0 && myBilledMtd >= personalQuota) {
      items.push({
        id: 'achieved',
        tone: 'emerald',
        title: `Monthly target achieved (${attainmentPct}%)`,
        detail: `Protect collections & lock early next-month orders from your top partners.`,
      })
    }

    return items.slice(0, 3)
  }, [topPartiesMtd, myBilledMtd, partners, overdueCommitmentsCount, personalQuota, monthPace, attainmentPct, onOpenPartnerDrawer])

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
    'relative flex min-w-0 flex-col justify-between overflow-hidden rounded-xl border border-slate-200/80 dark:border-slate-800 border-t-[3px] px-3.5 py-3 shadow-xs min-h-[122px]'

  const dateStrIst = now.toLocaleDateString('en-IN', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  })

  const fyOptions = useMemo(() => [currentFy.fyStartYear - 1, currentFy.fyStartYear, currentFy.fyStartYear + 1], [currentFy.fyStartYear])

  const monthPickerLabel = useMemo(() => {
    const [yy, mm] = selectedMonthKey.split('-').map(Number)
    return new Date(yy || now.getFullYear(), (mm || 1) - 1, 1).toLocaleDateString('en-IN', {
      month: 'short',
      year: 'numeric',
    })
  }, [selectedMonthKey, now])

  const avgTargetRef = useMemo(() => {
    if (personalQuota <= 0 || compSeries.points.length === 0) return 0
    return compSeries.points[0].target || 0
  }, [personalQuota, compSeries.points])

  const renderCompTooltip = ({ active, payload, label }: { active?: boolean; payload?: any[]; label?: string }) => {
    if (!active || !payload || payload.length === 0) return null
    const row = payload[0]?.payload as { sales: number; collections: number; target: number; gap: number; collectionPct: number }
    if (!row) return null
    return (
      <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2.5 shadow-lg text-xs tabular-nums min-w-[180px]">
        <p className="font-bold text-slate-900 dark:text-white border-b border-slate-100 dark:border-slate-800 pb-1 mb-1.5">{label}</p>
        <div className="space-y-1">
          <div className="flex justify-between gap-4">
            <span className="text-[#1E3A8A] dark:text-blue-400 font-medium">Billed Sales</span>
            <span className="font-bold text-slate-900 dark:text-white">{formatINR(row.sales)}</span>
          </div>
          <div className="flex justify-between gap-4">
            <span className="text-teal-700 dark:text-teal-400 font-medium">Collections</span>
            <span className="font-bold text-slate-900 dark:text-white">{formatINR(row.collections)}</span>
          </div>
          <div className="flex justify-between gap-4">
            <span className="text-slate-500">Collection %</span>
            <span className={cn('font-bold', row.collectionPct >= 75 ? 'text-emerald-600' : 'text-amber-600')}>{row.collectionPct}%</span>
          </div>
          <div className="flex justify-between gap-4">
            <span className="text-slate-500">Gap (S − C)</span>
            <span className={cn('font-bold', row.gap > 0 ? 'text-rose-600' : 'text-emerald-600')}>{formatINR(row.gap)}</span>
          </div>
          {row.target > 0 && (
            <div className="flex justify-between gap-4 border-t border-slate-100 dark:border-slate-800 pt-1">
              <span className="text-amber-600 dark:text-amber-400 font-medium">Period Target</span>
              <span className="font-semibold text-slate-700 dark:text-slate-300">{formatINR(row.target)}</span>
            </div>
          )}
        </div>
      </div>
    )
  }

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
              <span className="rounded-full bg-blue-400/20 border border-blue-300/30 px-2 py-0.5 text-[10px] font-semibold text-sky-100 tabular-nums">
                {currentFy.fyLabel} · Q{currentFy.quarter}
              </span>
              <span className="text-[11px] text-sky-200/85 tabular-nums">
                {dateStrIst}{lastRefreshedAt ? ` · Updated ${formatIstTime(lastRefreshedAt)}` : ''}
              </span>
            </div>
            <h1 className="mt-1.5 text-xl sm:text-2xl font-bold tracking-tight truncate">
              {getGreetingIst()}, {greetingName}
            </h1>
            <p className="text-xs text-sky-100/80 mt-0.5 tabular-nums">
              {partners.length} allocated parties · {worklistCounts.payment} overdue recovery · {worklistCounts.silent} silent 30d+
              {pendingCommitments.length > 0 ? ` · ${pendingCommitments.length} promised UTR${pendingCommitments.length > 1 ? 's' : ''}` : ''}
              {showLeadsSection || allocatedLeads.length > 0 ? ` · ${allocatedLeads.length} active leads` : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="inline-flex h-9 items-center rounded-xl bg-emerald-500 text-slate-950 shadow-sm overflow-hidden max-w-[270px]">
              <button
                type="button"
                onClick={onResumeCallMode}
                className="inline-flex h-full min-w-0 items-center gap-1.5 pl-3.5 pr-2.5 text-xs font-bold hover:bg-emerald-400 cursor-pointer whitespace-nowrap"
              >
                <Play className="size-3.5 fill-current shrink-0" />
                <span className="truncate">
                  {resumeSessionName ? `Resume: ${smartCleanFirmName(resumeSessionName)}` : 'Start Call Mode'}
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

      {/* 2. SMART EXECUTIVE BRIEF STRIP */}
      {execBrief.length > 0 && (
        <section className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
          {execBrief.map((b) => {
            const cls =
              b.tone === 'rose'
                ? 'border-rose-200 bg-rose-50/75 text-rose-950 dark:border-rose-900/70 dark:bg-rose-950/35 dark:text-rose-100'
                : b.tone === 'amber'
                  ? 'border-amber-200 bg-amber-50/75 text-amber-950 dark:border-amber-900/70 dark:bg-amber-950/35 dark:text-amber-100'
                  : b.tone === 'emerald'
                    ? 'border-emerald-200 bg-emerald-50/75 text-emerald-950 dark:border-emerald-900/70 dark:bg-emerald-950/35 dark:text-emerald-100'
                    : 'border-blue-200 bg-blue-50/75 text-slate-900 dark:border-blue-900/70 dark:bg-blue-950/35 dark:text-blue-100'
            const iconCls =
              b.tone === 'rose'
                ? 'text-rose-600 dark:text-rose-400'
                : b.tone === 'amber'
                  ? 'text-amber-600 dark:text-amber-400'
                  : b.tone === 'emerald'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-[#1E3A8A] dark:text-blue-400'
            return (
              <div key={b.id} className={cn('flex items-start justify-between gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs', cls)}>
                <div className="flex items-start gap-2 min-w-0">
                  <AlertTriangle className={cn('size-4 shrink-0 mt-0.5', iconCls)} />
                  <div className="min-w-0">
                    <p className="font-bold leading-snug">{b.title}</p>
                    <p className="text-[11px] opacity-85 leading-snug mt-0.5">{b.detail}</p>
                  </div>
                </div>
                {b.action && b.actionLabel && (
                  <button
                    type="button"
                    onClick={b.action}
                    className="shrink-0 self-center rounded-lg border border-current/20 bg-white/70 dark:bg-slate-900/60 px-2 py-1 text-[10.5px] font-bold hover:bg-white cursor-pointer whitespace-nowrap"
                  >
                    {b.actionLabel}
                  </button>
                )}
              </div>
            )
          })}
        </section>
      )}

      {/* 3. 5 EXECUTIVE PERSONAL KPI CARDS (Gross Receivables RECONCILED with Aging Chart!) */}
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
            <IndianRupee className="size-3.5" /> Gross Receivables
          </p>
          <p className="text-[24px] font-bold text-slate-900 dark:text-white tabular-nums leading-tight">
            {formatLakh(receivables.grossReceivable)}
          </p>
          <div className="space-y-1">
            <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
              {receivables.bars.map((b) =>
                b.amount > 0 && receivables.grossReceivable > 0 ? (
                  <div
                    key={b.label}
                    title={`${b.label}: ${formatINR(b.amount)}`}
                    style={{ width: `${(b.amount / receivables.grossReceivable) * 100}%`, backgroundColor: b.color }}
                  />
                ) : null,
              )}
            </div>
            <p className="text-[10.5px] text-slate-500 dark:text-slate-400 tabular-nums">
              {receivables.advanceCredits > 0
                ? `Net ${formatLakh(receivables.netReceivable)} (−${formatLakh(receivables.advanceCredits)} adv.)`
                : myDue7dTotal > 0
                  ? `${formatLakh(myDue7dTotal)} due in 7d · ${receivables.holdCount} hold`
                  : `Clean 7d horizon · ${receivables.holdCount} on hold`}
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

      {/* 4. SMART SALES VS. COLLECTIONS COMPARISON (Time Period + Combo/Bar/Line) + RECEIVABLES AGING */}
      <section className="grid grid-cols-1 gap-3.5 xl:grid-cols-12">
        <div className="xl:col-span-8 rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4 shadow-xs space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-2.5">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Sales vs. Collections Comparison
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                {compSeries.rangeLabel} · Territory billing vs. recovery momentum
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {/* Chart Mode Switcher */}
              <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 p-0.5 text-[10.5px] font-semibold">
                {(
                  [
                    { id: 'combo', label: 'Combo' },
                    { id: 'bar', label: 'Bar' },
                    { id: 'line', label: 'Line' },
                  ] as { id: ComparisonChartMode; label: string }[]
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setCompChartMode(m.id)}
                    className={cn(
                      'rounded-md px-2 py-0.5 cursor-pointer transition-colors',
                      compChartMode === m.id
                        ? 'bg-[#0F1E3D] text-white dark:bg-blue-600'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900',
                    )}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Period Selector Pills + Custom Range Picker */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1 text-[10.5px] font-semibold">
              {(
                [
                  { id: '7d', label: '7D' },
                  { id: '30d', label: '30D' },
                  { id: '3m', label: '3M' },
                  { id: '6m', label: '6M' },
                  { id: 'fy', label: 'FY' },
                  { id: '12m', label: '12M' },
                  { id: 'custom', label: 'Custom' },
                ] as { id: ComparisonPeriod; label: string }[]
              ).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setCompPeriod(p.id)}
                  className={cn(
                    'rounded-full border px-2.5 py-0.5 cursor-pointer transition-colors',
                    compPeriod === p.id
                      ? 'border-[#1E3A8A] bg-[#1E3A8A] text-white dark:border-blue-500 dark:bg-blue-600'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50',
                  )}
                >
                  {p.label}
                </button>
              ))}
            </div>

            {compPeriod === 'custom' && (
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <input
                  type="date"
                  aria-label="Comparison start date"
                  value={compCustomStart}
                  onChange={(e) => setCompCustomStart(e.target.value)}
                  className="h-7 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 text-[11px] tabular-nums"
                />
                <span className="text-slate-400">to</span>
                <input
                  type="date"
                  aria-label="Comparison end date"
                  value={compCustomEnd}
                  onChange={(e) => setCompCustomEnd(e.target.value)}
                  className="h-7 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 text-[11px] tabular-nums"
                />
              </div>
            )}
          </div>

          {/* Inline Period Summary Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 px-3 py-2 text-[11px] tabular-nums">
            <div>
              <p className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">Sales</p>
              <p className="font-bold text-[#1E3A8A] dark:text-blue-400">{formatLakh(compSeries.totalSales)}</p>
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">Collections</p>
              <p className="font-bold text-teal-700 dark:text-teal-400">{formatLakh(compSeries.totalCollections)}</p>
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">Collection %</p>
              <p className={cn('font-bold', compSeries.collectionRatioPct >= 75 ? 'text-emerald-600' : 'text-amber-600')}>
                {compSeries.collectionRatioPct}%
              </p>
            </div>
            <div>
              <p className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">Net Gap</p>
              <p className={cn('font-bold', compSeries.netGap > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600')}>
                {compSeries.netGap < 0 ? `Surplus ${formatLakh(Math.abs(compSeries.netGap))}` : formatLakh(compSeries.netGap)}
              </p>
            </div>
            <div className="col-span-2 sm:col-span-1">
              <p className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">vs Prior</p>
              {compSeries.priorSalesDeltaPct !== null ? (
                <p className={cn('inline-flex items-center font-bold', compSeries.priorSalesDeltaPct >= 0 ? 'text-emerald-600' : 'text-rose-600')}>
                  {compSeries.priorSalesDeltaPct >= 0 ? <TrendingUp className="size-3 mr-0.5" /> : <TrendingDown className="size-3 mr-0.5" />}
                  {Math.abs(compSeries.priorSalesDeltaPct)}%
                </p>
              ) : (
                <p className="font-semibold text-slate-400">—</p>
              )}
            </div>
          </div>

          <div className="h-[220px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              {compChartMode === 'bar' ? (
                <BarChart data={compSeries.points} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} />
                  <YAxis tickFormatter={formatCompactInr} tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} width={54} />
                  <Tooltip content={renderCompTooltip} />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  {avgTargetRef > 0 && (
                    <ReferenceLine y={avgTargetRef} stroke="#d97706" strokeDasharray="4 4" label={{ value: 'Target', position: 'insideTopRight', fill: '#d97706', fontSize: 10 }} />
                  )}
                  <Bar dataKey="sales" name="Billed Sales" fill="#1E3A8A" radius={[4, 4, 0, 0]} maxBarSize={28} />
                  <Bar dataKey="collections" name="Collections" fill="#0D9488" radius={[4, 4, 0, 0]} maxBarSize={28} />
                </BarChart>
              ) : compChartMode === 'line' ? (
                <LineChart data={compSeries.points} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} />
                  <YAxis tickFormatter={formatCompactInr} tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} width={54} />
                  <Tooltip content={renderCompTooltip} />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  {avgTargetRef > 0 && (
                    <Line type="monotone" dataKey="target" name="Target" stroke="#d97706" strokeDasharray="4 4" dot={false} strokeWidth={1.75} />
                  )}
                  <Line type="monotone" dataKey="sales" name="Billed Sales" stroke="#1E3A8A" strokeWidth={2.5} dot={{ r: 3 }} activeDot={{ r: 5 }} />
                  <Line type="monotone" dataKey="collections" name="Collections" stroke="#0D9488" strokeWidth={2.5} dot={{ r: 3 }} activeDot={{ r: 5 }} />
                </LineChart>
              ) : (
                <ComposedChart data={compSeries.points} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} />
                  <YAxis tickFormatter={formatCompactInr} tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} width={54} />
                  <Tooltip content={renderCompTooltip} />
                  <Legend wrapperStyle={{ fontSize: '11px' }} />
                  <Bar dataKey="sales" name="Billed Sales" fill="#1E3A8A" fillOpacity={0.88} radius={[4, 4, 0, 0]} maxBarSize={32} />
                  <Line type="monotone" dataKey="collections" name="Collections" stroke="#0D9488" strokeWidth={2.5} dot={{ r: 3, fill: '#0D9488' }} activeDot={{ r: 5 }} />
                  {avgTargetRef > 0 && (
                    <Line type="monotone" dataKey="target" name="Target" stroke="#d97706" strokeDasharray="4 4" dot={false} strokeWidth={1.75} />
                  )}
                </ComposedChart>
              )}
            </ResponsiveContainer>
          </div>
        </div>

        {/* RECONCILED RECEIVABLES AGING CARD */}
        <div className="xl:col-span-4 rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4 shadow-xs flex flex-col justify-between gap-2">
          <div>
            <div className="flex items-start justify-between gap-2 mb-1">
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">My Receivables Aging</h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                  Gross {formatINR(receivables.grossReceivable)}
                  {receivables.advanceCredits > 0 ? ` · −${formatLakh(receivables.advanceCredits)} adv.` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setListFilter('payment')}
                className="text-[11px] font-bold text-[#1E3A8A] dark:text-blue-400 hover:underline cursor-pointer shrink-0"
              >
                Recover →
              </button>
            </div>

            <div className="h-[190px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={receivables.bars} margin={{ top: 10, right: 8, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} />
                  <YAxis tickFormatter={formatCompactInr} tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} width={50} />
                  <Tooltip
                    cursor={{ fill: 'rgba(30, 58, 138, 0.06)' }}
                    contentStyle={{ backgroundColor: 'var(--popover)', borderColor: 'var(--border)', borderRadius: '0.6rem', fontSize: '12px' }}
                    formatter={(val: any) => [formatINR(Number(val) || 0), 'Gross Due']}
                  />
                  <Bar dataKey="amount" radius={[6, 6, 0, 0]} maxBarSize={44}>
                    {receivables.bars.map((b) => (
                      <Cell key={b.label} fill={b.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1.5 border-t border-slate-100 dark:border-slate-800 pt-2.5 text-[10.5px] tabular-nums">
            {receivables.bars.map((b) => (
              <div key={b.label} className="flex items-center justify-between rounded-md bg-slate-50 dark:bg-slate-800/50 px-2 py-1">
                <span className="inline-flex items-center gap-1.5 font-semibold text-slate-600 dark:text-slate-300">
                  <span className="size-2 rounded-full" style={{ backgroundColor: b.color }} />
                  {b.label}
                </span>
                <span className="font-bold text-slate-900 dark:text-white">{formatLakh(b.amount)}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 5. TARGET & ACHIEVEMENT COMMAND CARD (Monthly / Quarterly / Yearly FY / Custom) */}
      <section className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4 shadow-xs space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-100 dark:border-slate-800 pb-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Target &amp; Achievement Command
              </h2>
              <span className={cn('rounded-full border px-2 py-0.5 text-[10px] font-bold', targetMeta.cls)}>
                {targetMeta.label}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
              {targetStats.periodLabel} · Indian FY Apr–Mar
              {targetMode === 'quarterly' ? ' (target = 3× monthly quota)' : targetMode === 'yearly' ? ' (target = 12× monthly quota)' : targetMode === 'custom' ? ' (pro-rata monthly quota)' : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Mode Switcher */}
            <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 p-0.5 text-[11px] font-semibold">
              {(
                [
                  { id: 'monthly', label: 'Monthly' },
                  { id: 'quarterly', label: 'Quarterly' },
                  { id: 'yearly', label: 'Yearly (FY)' },
                  { id: 'custom', label: 'Custom' },
                ] as { id: TargetViewPeriod; label: string }[]
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setTargetMode(m.id)}
                  className={cn(
                    'rounded-md px-2.5 py-1 cursor-pointer transition-colors whitespace-nowrap',
                    targetMode === m.id
                      ? 'bg-[#0F1E3D] text-white dark:bg-blue-600'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900',
                  )}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {/* Period Specific Picker */}
            {targetMode === 'monthly' && (
              <div className="inline-flex h-8 items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-[11px] font-semibold tabular-nums">
                <button
                  type="button"
                  aria-label="Previous month"
                  onClick={() => setSelectedMonthKey((k) => shiftMonthKey(k, -1))}
                  className="px-2 h-full hover:bg-slate-100 dark:hover:bg-slate-700 rounded-l-lg cursor-pointer"
                >
                  <ChevronLeft className="size-3.5" />
                </button>
                <span className="px-2 min-w-[78px] text-center">{monthPickerLabel}</span>
                <button
                  type="button"
                  aria-label="Next month"
                  onClick={() => setSelectedMonthKey((k) => shiftMonthKey(k, 1))}
                  className="px-2 h-full hover:bg-slate-100 dark:hover:bg-slate-700 rounded-r-lg cursor-pointer"
                >
                  <ChevronRight className="size-3.5" />
                </button>
              </div>
            )}

            {targetMode === 'quarterly' && (
              <div className="flex items-center gap-1.5 text-[11px]">
                <select
                  aria-label="Select Financial Year"
                  value={selectedFyStartYear}
                  onChange={(e) => setSelectedFyStartYear(Number(e.target.value))}
                  className="h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 font-semibold cursor-pointer tabular-nums"
                >
                  {fyOptions.map((y) => (
                    <option key={y} value={y}>FY {y}–{String(y + 1).slice(-2)}</option>
                  ))}
                </select>
                <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden">
                  {([1, 2, 3, 4] as const).map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => setSelectedQuarter(q)}
                      className={cn(
                        'h-8 px-2.5 text-[11px] font-bold cursor-pointer',
                        selectedQuarter === q
                          ? 'bg-[#1E3A8A] text-white dark:bg-blue-600'
                          : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50',
                      )}
                    >
                      Q{q}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {targetMode === 'yearly' && (
              <select
                aria-label="Select Financial Year"
                value={selectedFyStartYear}
                onChange={(e) => setSelectedFyStartYear(Number(e.target.value))}
                className="h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-[11px] font-semibold cursor-pointer tabular-nums"
              >
                {fyOptions.map((y) => (
                  <option key={y} value={y}>FY {y}–{String(y + 1).slice(-2)} (Apr–Mar)</option>
                ))}
              </select>
            )}

            {targetMode === 'custom' && (
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <input
                  type="date"
                  aria-label="Target start date"
                  value={targetCustomStart}
                  onChange={(e) => setTargetCustomStart(e.target.value)}
                  className="h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 tabular-nums"
                />
                <span className="text-slate-400">to</span>
                <input
                  type="date"
                  aria-label="Target end date"
                  value={targetCustomEnd}
                  onChange={(e) => setTargetCustomEnd(e.target.value)}
                  className="h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 tabular-nums"
                />
              </div>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 xl:grid-cols-12 items-center">
          {/* Left: Attainment Gauge + KPI Breakdown */}
          <div className="xl:col-span-5 space-y-3">
            <div className="space-y-1.5">
              <div className="flex items-baseline justify-between gap-2 tabular-nums">
                <div>
                  <span className="text-2xl font-bold text-slate-900 dark:text-white">{formatLakh(targetStats.achieved)}</span>
                  <span className="text-xs text-slate-500 ml-1.5">
                    / {targetStats.target > 0 ? formatLakh(targetStats.target) : 'No quota'}
                  </span>
                </div>
                <span className="text-lg font-bold text-[#1E3A8A] dark:text-blue-400">
                  {targetStats.target > 0 ? `${targetStats.attainmentPct}%` : '—'}
                </span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                <div
                  className={cn('h-full rounded-full transition-all duration-300', targetMeta.bar)}
                  style={{ width: `${Math.min(100, targetStats.attainmentPct)}%` }}
                />
              </div>
              <div className="flex justify-between text-[10.5px] text-slate-500 dark:text-slate-400 tabular-nums">
                <span>
                  {targetStats.periodState === 'past'
                    ? `Period closed (${targetStats.totalDays}d)`
                    : targetStats.periodState === 'future'
                      ? `Starts soon (${targetStats.totalDays}d)`
                      : `Day ${targetStats.elapsedDays} of ${targetStats.totalDays} (${targetStats.remainingDays}d left)`}
                </span>
                <span>Collections: {targetStats.collectionPct}% of sales</span>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs tabular-nums">
              <div className="rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-2.5">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Gap Left</p>
                <p className={cn('font-bold mt-0.5', targetStats.gap > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600')}>
                  {targetStats.target > 0 ? formatLakh(targetStats.gap) : '—'}
                </p>
              </div>
              <div className="rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-2.5">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Projected</p>
                <p className="font-bold text-slate-900 dark:text-white mt-0.5">
                  {targetStats.periodState === 'future' ? '—' : formatLakh(targetStats.projectedFinish)}
                </p>
              </div>
              <div className="rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-2.5 col-span-2 sm:col-span-1">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">Req. / Day</p>
                <p className="font-bold text-[#1E3A8A] dark:text-blue-400 mt-0.5">
                  {targetStats.target > 0 && targetStats.gap > 0 && targetStats.remainingDays > 0
                    ? formatLakh(targetStats.requiredPerDay)
                    : '—'}
                </p>
              </div>
            </div>
          </div>

          {/* Right: Target vs. Achievement Breakdown Bar Chart */}
          <div className="xl:col-span-7 h-[200px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={targetStats.breakdown} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} />
                <YAxis tickFormatter={formatCompactInr} tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} width={54} />
                <Tooltip
                  cursor={{ fill: 'rgba(30, 58, 138, 0.05)' }}
                  contentStyle={{ backgroundColor: 'var(--popover)', borderColor: 'var(--border)', borderRadius: '0.6rem', fontSize: '12px' }}
                  formatter={(val: any, name: any) => [formatINR(Number(val) || 0), name]}
                />
                <Legend wrapperStyle={{ fontSize: '11px' }} />
                <Bar dataKey="target" name="Target" fill="#CBD5E1" radius={[4, 4, 0, 0]} maxBarSize={30} />
                <Bar dataKey="achieved" name="Achieved" fill="#1E3A8A" radius={[4, 4, 0, 0]} maxBarSize={30} />
                <Bar dataKey="collections" name="Collections" fill="#0D9488" radius={[4, 4, 0, 0]} maxBarSize={30} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </section>

      {/* 6. MAIN ONE-STOP SPLIT: Priority Call Desk (8-col) | Actionable Right Rail (4-col) */}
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
                  const displayName = smartCleanFirmName(p.name)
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

        {/* RIGHT RAIL: Tasks, Promised UTRs, Top Brands, Recent Activity, Top Parties, Compliance & Optional Leads */}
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
                          {formatCallbackIst(t.dueDate)}{t.entityName ? ` · ${smartCleanFirmName(t.entityName)}` : ''}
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

          {/* Card 2: Promised UTRs / Pending Payment Commitments */}
          <section className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#0F172A] shadow-xs overflow-hidden">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-4 py-2.5">
              <div className="flex items-center gap-1.5">
                <Banknote className="size-3.5 text-emerald-600" />
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                  Promised UTRs ({pendingCommitments.length})
                </h3>
              </div>
              {overdueCommitmentsCount > 0 && (
                <span className="rounded-full bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 px-2 py-0.5 text-[9.5px] font-bold text-rose-700 dark:text-rose-300 tabular-nums">
                  {overdueCommitmentsCount} late
                </span>
              )}
            </div>
            {pendingCommitments.length === 0 ? (
              <p className="p-4 text-center text-xs text-slate-500">No pending payment promises logged.</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {pendingCommitments.slice(0, 5).map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => onOpenPartnerDrawer(c.customerId)}
                    className="w-full text-left px-4 py-2.5 flex items-center justify-between gap-2 text-xs hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900 dark:text-white truncate">{c.party}</p>
                      <p className={cn('text-[10.5px] tabular-nums', c.isOverdue ? 'font-bold text-rose-600 dark:text-rose-400' : 'text-slate-400')}>
                        {c.isOverdue ? 'Overdue · ' : 'Due '}{formatDisplayDate(c.promisedDate.slice(0, 10))}
                        {c.paymentMode ? ` · ${c.paymentMode}` : ''}
                      </p>
                    </div>
                    <span className="shrink-0 font-mono text-[11px] font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                      {c.promisedAmount ? formatINR(c.promisedAmount) : 'Pending'}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* Card 3: My Top Selling Brands (Revenue & Qty ONLY — no Cost/Margin/PTS/PTR!) */}
          {topBrands.length > 0 && (
            <section className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#0F172A] shadow-xs overflow-hidden">
              <div className="flex items-center gap-1.5 border-b border-slate-200 dark:border-slate-800 px-4 py-2.5">
                <Package className="size-3.5 text-[#1E3A8A] dark:text-blue-400" />
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                  My Top Selling Brands
                </h3>
              </div>
              <div className="p-3.5 space-y-2.5">
                {topBrands.map((b, idx) => (
                  <div key={b.brand} className="space-y-1 text-xs">
                    <div className="flex items-center justify-between gap-2 tabular-nums">
                      <span className="font-semibold text-slate-900 dark:text-white truncate">
                        {idx + 1}. {b.brand}
                      </span>
                      <span className="shrink-0 font-mono text-[11px] font-bold text-slate-800 dark:text-slate-200">
                        {formatLakh(b.revenue)}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                        <div
                          className="h-full rounded-full bg-[#1E3A8A] dark:bg-blue-500"
                          style={{ width: `${Math.max(6, Math.round((b.revenue / maxBrandRev) * 100))}%` }}
                        />
                      </div>
                      <span className="text-[10px] text-slate-500 tabular-nums shrink-0">{b.qty.toLocaleString('en-IN')} qty</span>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Card 4: Recent Payments & Invoices (My Parties) */}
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

          {/* Card 5: Top Billing Parties (MTD) */}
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
                      {smartCleanFirmName(p.name)}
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

          {/* Card 6: Compliance & Rate Decisions (+ Collapsible Partner Rebate Reference!) */}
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
                        <p className="truncate font-semibold text-slate-900 dark:text-white">{smartCleanFirmName(lead.firmName)}</p>
                        <p className="truncate text-[10.5px] text-slate-500">
                          {cleanTerritory(lead.district)}, {cleanTerritory(lead.state)} · {lead.stage}
                        </p>
                      </div>
                      {lead.phone && (
                        <a
                          href={buildWhatsAppUrl(lead.phone, `Namaste ${lead.contactPerson || smartCleanFirmName(lead.firmName)}, Madrosc Pharma following up on your franchise inquiry.`)}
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
