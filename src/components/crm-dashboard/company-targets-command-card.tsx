import React, { useMemo, useState } from 'react'
import {
  AlertTriangle,
  BarChart3,
  Building2,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Eye,
  Filter,
  Pencil,
  RotateCcw,
  Target,
  TrendingDown,
  TrendingUp,
  Users,
  X,
} from 'lucide-react'
import {
  Bar,
  BarChart,
  CartesianGrid,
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
import { extractOwnerTag } from '@/lib/pacingAndRouting'
import {
  buildSalesVsCollectionsSeries,
  buildTeamTargetsComparison,
  friendlyExecName,
  getIndianFyInfo,
  getLocalIsoDate,
  type ComparisonChartMode,
  type ComparisonPeriod,
  type ExecutiveTargetInput,
  type TargetViewPeriod,
} from '@/lib/executiveDeskEngine'
import { formatINR, formatLakh } from './format'
import type { Customer, Payment, Sale } from '@/types'
import type { ExecutivePerformance } from './types'

interface CompanyTargetsCommandCardProps {
  customers: Customer[]
  sales: Sale[]
  payments: Payment[]
  executives: ExecutivePerformance[]
  companyMonthlyTarget: number
  isScopeFiltered: boolean
  scopeLabel: string
  canEditCompanyTarget: boolean
  onUpdateCompanyTarget: (monthlyTarget: number) => Promise<void> | void
  onUpdateExecutiveQuota: (owner: string, quota: number | null) => void
  onPreviewExecutive?: (owner: string) => void
  onFilterOwner?: (owner: string) => void
}

type CardViewMode = 'targets' | 'comparison'
type TeamSortKey = 'attainment' | 'achieved' | 'gap' | 'target' | 'collections'

const STATUS_META = {
  achieved: {
    label: 'Achieved',
    cls: 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300',
    bar: 'bg-emerald-600',
  },
  ahead: {
    label: 'Ahead',
    cls: 'border-teal-200 bg-teal-50 text-teal-700 dark:border-teal-800 dark:bg-teal-950/50 dark:text-teal-300',
    bar: 'bg-teal-600',
  },
  on_track: {
    label: 'On Track',
    cls: 'border-blue-200 bg-blue-50 text-[#1E3A8A] dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-300',
    bar: 'bg-[#1E3A8A] dark:bg-blue-500',
  },
  behind: {
    label: 'Behind',
    cls: 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300',
    bar: 'bg-rose-600',
  },
  upcoming: {
    label: 'Upcoming',
    cls: 'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-300',
    bar: 'bg-sky-500',
  },
  no_target: {
    label: 'No Target',
    cls: 'border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300',
    bar: 'bg-slate-400',
  },
} as const

function formatCompactInr(val: number): string {
  const n = Number(val) || 0
  if (n === 0) return '₹0'
  const abs = Math.abs(n)
  if (abs >= 10_000_000) return `₹${(n / 10_000_000).toFixed(1)}Cr`
  if (abs >= 100_000) return `₹${(n / 100_000).toFixed(1)}L`
  if (abs >= 1_000) return `₹${Math.round(n / 1_000)}K`
  return `₹${Math.round(n)}`
}

function shiftMonthKey(monthKey: string, deltaMonths: number): string {
  const [yy, mm] = monthKey.split('-').map(Number)
  const d = new Date(yy || new Date().getFullYear(), (mm || 1) - 1 + deltaMonths, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

export const CompanyTargetsCommandCard: React.FC<CompanyTargetsCommandCardProps> = ({
  customers,
  sales,
  payments,
  executives,
  companyMonthlyTarget,
  isScopeFiltered,
  scopeLabel,
  canEditCompanyTarget,
  onUpdateCompanyTarget,
  onUpdateExecutiveQuota,
  onPreviewExecutive,
  onFilterOwner,
}) => {
  const now = useMemo(() => new Date(), [])
  const currentFy = useMemo(() => getIndianFyInfo(now), [now])
  const currentMonthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`
  const defaultStart = getLocalIsoDate(new Date(now.getFullYear(), now.getMonth(), 1))
  const defaultEnd = getLocalIsoDate(now)

  const [isCollapsed, setIsCollapsed] = useState(false)
  const [viewMode, setViewMode] = useState<CardViewMode>('targets')

  // Target & Achievement period state (shared across Company + ALL Executives!)
  const [targetMode, setTargetMode] = useState<TargetViewPeriod>('monthly')
  const [selectedMonthKey, setSelectedMonthKey] = useState<string>(currentMonthKey)
  const [selectedFyStartYear, setSelectedFyStartYear] = useState<number>(currentFy.fyStartYear)
  const [selectedQuarter, setSelectedQuarter] = useState<1 | 2 | 3 | 4>(currentFy.quarter)
  const [targetCustomStart, setTargetCustomStart] = useState<string>(defaultStart)
  const [targetCustomEnd, setTargetCustomEnd] = useState<string>(defaultEnd)
  const [teamSort, setTeamSort] = useState<TeamSortKey>('attainment')

  // Sales vs. Collections comparison state
  const [compScope, setCompScope] = useState<string>('company')
  const [compPeriod, setCompPeriod] = useState<ComparisonPeriod>('6m')
  const [compChartMode, setCompChartMode] = useState<ComparisonChartMode>('combo')
  const [compCustomStart, setCompCustomStart] = useState<string>(defaultStart)
  const [compCustomEnd, setCompCustomEnd] = useState<string>(defaultEnd)

  // Inline target editors
  const [editingCompanyTarget, setEditingCompanyTarget] = useState(false)
  const [companyTargetInput, setCompanyTargetInput] = useState('')
  const [savingCompanyTarget, setSavingCompanyTarget] = useState(false)
  const [editingOwner, setEditingOwner] = useState<string | null>(null)
  const [ownerQuotaInput, setOwnerQuotaInput] = useState('')

  // Map customerIds per executive owner from Dashboard's scoped customer list
  const customerIdsByOwner = useMemo(() => {
    const map = new Map<string, string[]>()
    const unassigned: string[] = []
    for (const c of customers) {
      const ownerName = extractOwnerTag(c.tags)
      if (!ownerName) {
        unassigned.push(c.id)
      } else {
        const list = map.get(ownerName)
        if (list) list.push(c.id)
        else map.set(ownerName, [c.id])
      }
    }
    return { byOwner: map, unassigned }
  }, [customers])

  const companyCustomerIds = useMemo(() => new Set(customers.map((c) => c.id)), [customers])

  const execInputs = useMemo<ExecutiveTargetInput[]>(() => {
    return executives.map((ex) => ({
      owner: ex.owner,
      isUnassigned: Boolean(ex.isUnassigned),
      accountCount: ex.accountCount,
      monthlyQuota: ex.quota,
      quotaSource: ex.quotaSource,
      customerIds: ex.isUnassigned
        ? customerIdsByOwner.unassigned
        : customerIdsByOwner.byOwner.get(ex.owner) || [],
    }))
  }, [executives, customerIdsByOwner])

  const comparison = useMemo(
    () =>
      buildTeamTargetsComparison({
        sales,
        payments,
        companyCustomerIds,
        companyMonthlyTarget,
        executives: execInputs,
        mode: targetMode,
        selectedMonthKey,
        selectedFyStartYear,
        selectedQuarter,
        customStart: targetCustomStart,
        customEnd: targetCustomEnd,
        now,
      }),
    [
      sales,
      payments,
      companyCustomerIds,
      companyMonthlyTarget,
      execInputs,
      targetMode,
      selectedMonthKey,
      selectedFyStartYear,
      selectedQuarter,
      targetCustomStart,
      targetCustomEnd,
      now,
    ],
  )

  const sortedExecRows = useMemo(() => {
    return [...comparison.rows].sort((a, b) => {
      if (teamSort === 'achieved') return b.achieved - a.achieved
      if (teamSort === 'gap') return b.gap - a.gap
      if (teamSort === 'target') return b.target - a.target
      if (teamSort === 'collections') return b.collections - a.collections
      return b.attainmentPct - a.attainmentPct || b.achieved - a.achieved
    })
  }, [comparison.rows, teamSort])

  const execChartData = useMemo(
    () =>
      sortedExecRows.map((r) => ({
        name: friendlyExecName(r.owner).split(' ')[0] || friendlyExecName(r.owner),
        fullName: friendlyExecName(r.owner),
        target: r.target,
        achieved: r.achieved,
        collections: r.collections,
        attainmentPct: r.attainmentPct,
      })),
    [sortedExecRows],
  )

  // Sales vs. Collections series (for Overall Company OR any selected Executive!)
  const compSeries = useMemo(() => {
    let scopedSales = sales.filter((s) => companyCustomerIds.has(s.customerId))
    let scopedPayments = payments.filter((p) => companyCustomerIds.has(p.customerId))
    let monthlyQuota = companyMonthlyTarget

    if (compScope !== 'company') {
      const targetExec = execInputs.find((e) =>
        compScope === '__UNASSIGNED__' ? e.isUnassigned : !e.isUnassigned && e.owner === compScope,
      )
      const idSet = new Set(targetExec?.customerIds || [])
      scopedSales = scopedSales.filter((s) => idSet.has(s.customerId))
      scopedPayments = scopedPayments.filter((p) => idSet.has(p.customerId))
      monthlyQuota = targetExec?.isUnassigned ? 0 : targetExec?.monthlyQuota || 0
    }

    return buildSalesVsCollectionsSeries({
      sales: scopedSales,
      payments: scopedPayments,
      period: compPeriod,
      monthlyQuota,
      customStart: compCustomStart,
      customEnd: compCustomEnd,
      now,
    })
  }, [
    sales,
    payments,
    companyCustomerIds,
    companyMonthlyTarget,
    compScope,
    execInputs,
    compPeriod,
    compCustomStart,
    compCustomEnd,
    now,
  ])

  const avgTargetRef = compSeries.points.length > 0 ? compSeries.points[0].target || 0 : 0
  const fyOptions = useMemo(
    () => [currentFy.fyStartYear - 1, currentFy.fyStartYear, currentFy.fyStartYear + 1],
    [currentFy.fyStartYear],
  )
  const monthPickerLabel = useMemo(() => {
    const [yy, mm] = selectedMonthKey.split('-').map(Number)
    return new Date(yy || now.getFullYear(), (mm || 1) - 1, 1).toLocaleDateString('en-IN', {
      month: 'short',
      year: 'numeric',
    })
  }, [selectedMonthKey, now])

  const companyMeta = STATUS_META[comparison.company.status]

  const startCompanyEdit = () => {
    setCompanyTargetInput(String(Math.round(companyMonthlyTarget)))
    setEditingCompanyTarget(true)
  }

  const submitCompanyTarget = async (e: React.FormEvent) => {
    e.preventDefault()
    const num = Number(companyTargetInput)
    if (!Number.isFinite(num) || num <= 0) return
    setSavingCompanyTarget(true)
    try {
      await onUpdateCompanyTarget(Math.round(num))
      setEditingCompanyTarget(false)
    } finally {
      setSavingCompanyTarget(false)
    }
  }

  const submitOwnerQuota = (owner: string, e: React.FormEvent) => {
    e.preventDefault()
    const num = Number(ownerQuotaInput)
    onUpdateExecutiveQuota(owner, Number.isFinite(num) && num > 0 ? Math.round(num) : null)
    setEditingOwner(null)
  }

  const renderCompTooltip = ({ active, payload, label }: { active?: boolean; payload?: any[]; label?: string }) => {
    if (!active || !payload || payload.length === 0) return null
    const row = payload[0]?.payload as { sales: number; collections: number; target: number; gap: number; collectionPct: number }
    if (!row) return null
    return (
      <div className="min-w-[185px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2.5 shadow-lg text-xs tabular-nums">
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
            <span className="text-slate-500">Gap / Surplus</span>
            <span className={cn('font-bold', row.gap > 0 ? 'text-rose-600' : 'text-emerald-600')}>
              {row.gap < 0 ? `+${formatINR(Math.abs(row.gap))}` : formatINR(row.gap)}
            </span>
          </div>
          {row.target > 0 && (
            <div className="flex justify-between gap-4 border-t border-slate-100 dark:border-slate-800 pt-1">
              <span className="text-amber-600 dark:text-amber-400 font-medium">Target</span>
              <span className="font-semibold text-slate-700 dark:text-slate-300">{formatINR(row.target)}</span>
            </div>
          )}
        </div>
      </div>
    )
  }

  const quotaDiff = comparison.unallocatedVsCompany
  const showQuotaMismatch = Math.abs(quotaDiff) >= 1000 && comparison.assignedMonthlyCount > 0

  return (
    <section
      id="company-targets-command"
      className="rounded-xl border border-slate-200/90 dark:border-slate-800 bg-white dark:bg-[#0F172A] shadow-[0_1px_2px_rgba(15,23,42,0.04)] overflow-hidden"
    >
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-200 dark:border-slate-800 bg-gradient-to-r from-[#0F1E3D] via-[#162C56] to-[#1B3A6B] px-4 py-3 text-white">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-white/15 border border-white/20">
            <Target className="size-4 text-sky-200" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-bold tracking-tight">
                Company &amp; Team Targets vs. Achievement
              </h2>
              <span className="rounded-full bg-white/15 border border-white/20 px-2 py-0.5 text-[10px] font-bold text-sky-100 tabular-nums">
                {currentFy.fyLabel} · Q{currentFy.quarter}
              </span>
              <span className="rounded-full bg-black/25 px-2 py-0.5 text-[10px] font-semibold text-emerald-200 tabular-nums">
                {comparison.company.target > 0 ? `${comparison.company.attainmentPct}% achieved` : 'No target'}
              </span>
            </div>
            <p className="text-[11px] text-sky-100/80 tabular-nums truncate">
              {scopeLabel} · {viewMode === 'targets' ? comparison.company.periodLabel : compSeries.rangeLabel} ·{' '}
              {comparison.assignedMonthlyCount} executives tracked
              {comparison.customQuotaExecCount > 0 ? ` (${comparison.customQuotaExecCount} custom quotas)` : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {/* Primary View Mode Toggle */}
          <div className="inline-flex rounded-lg bg-black/25 p-0.5 text-[11px] font-semibold border border-white/15">
            <button
              type="button"
              onClick={() => {
                setViewMode('targets')
                setIsCollapsed(false)
              }}
              className={cn(
                'inline-flex items-center gap-1 rounded-md px-2.5 py-1 cursor-pointer transition-colors whitespace-nowrap',
                viewMode === 'targets' ? 'bg-white text-[#0F1E3D]' : 'text-sky-100 hover:text-white',
              )}
            >
              <Target className="size-3" /> Targets &amp; Team
            </button>
            <button
              type="button"
              onClick={() => {
                setViewMode('comparison')
                setIsCollapsed(false)
              }}
              className={cn(
                'inline-flex items-center gap-1 rounded-md px-2.5 py-1 cursor-pointer transition-colors whitespace-nowrap',
                viewMode === 'comparison' ? 'bg-white text-[#0F1E3D]' : 'text-sky-100 hover:text-white',
              )}
            >
              <BarChart3 className="size-3" /> Sales vs. Collections
            </button>
          </div>

          <button
            type="button"
            onClick={() => setIsCollapsed((v) => !v)}
            title={isCollapsed ? 'Expand Targets Command' : 'Collapse Targets Command'}
            className="inline-flex size-8 items-center justify-center rounded-lg bg-white/10 hover:bg-white/20 border border-white/15 text-white cursor-pointer"
          >
            {isCollapsed ? <ChevronDown className="size-4" /> : <ChevronUp className="size-4" />}
          </button>
        </div>
      </div>

      {!isCollapsed && (
        <div className="p-4 space-y-4">
          {viewMode === 'targets' ? (
            <>
              {/* Period Controls + Quota Reconciliation Chip */}
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-2">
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
                          <option key={y} value={y}>
                            FY {y}–{String(y + 1).slice(-2)}
                          </option>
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
                        <option key={y} value={y}>
                          FY {y}–{String(y + 1).slice(-2)} (Apr–Mar)
                        </option>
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

                {/* Quota Alignment Pill */}
                <div
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10.5px] font-semibold tabular-nums',
                    showQuotaMismatch
                      ? 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
                      : 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300',
                  )}
                >
                  {showQuotaMismatch ? <AlertTriangle className="size-3" /> : <Check className="size-3" />}
                  {showQuotaMismatch
                    ? quotaDiff > 0
                      ? `Team quotas: ${formatLakh(comparison.assignedTotalQuotaSum)}/mo · ${formatLakh(quotaDiff)} unallocated`
                      : `Team quotas exceed company by ${formatLakh(Math.abs(quotaDiff))}/mo`
                    : `Team quotas aligned: ${formatLakh(comparison.assignedTotalQuotaSum)}/mo`}
                </div>
              </div>

              {/* TOP STAGE: Company Target Card (5-col) + Company Period Breakdown Chart (7-col) */}
              <div className="grid grid-cols-1 gap-4 xl:grid-cols-12 items-stretch">
                <div className="xl:col-span-5 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-4 flex flex-col justify-between gap-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="inline-flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-[#1E3A8A] dark:text-blue-400">
                        <Building2 className="size-3.5" /> Company Target · {comparison.company.periodLabel}
                      </p>
                      <p className="text-[10.5px] text-slate-500 dark:text-slate-400 mt-0.5">
                        {targetMode === 'quarterly'
                          ? 'Derived as 3× monthly company target'
                          : targetMode === 'yearly'
                            ? 'Derived as 12× monthly company target'
                            : targetMode === 'custom'
                              ? 'Pro-rata from monthly company target'
                              : 'Direct monthly company revenue goal'}
                      </p>
                    </div>
                    <span className={cn('shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold', companyMeta.cls)}>
                      {companyMeta.label}
                    </span>
                  </div>

                  {/* Inline Monthly Company Target Edit */}
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#0F172A] px-3 py-2 text-xs tabular-nums">
                    <span className="text-slate-500 dark:text-slate-400 font-medium">Monthly Base Target:</span>
                    {editingCompanyTarget ? (
                      <form onSubmit={submitCompanyTarget} className="flex items-center gap-1.5">
                        <span className="text-slate-400">₹</span>
                        <input
                          type="number"
                          min={1000}
                          step={50000}
                          autoFocus
                          value={companyTargetInput}
                          onChange={(e) => setCompanyTargetInput(e.target.value)}
                          className="h-6 w-28 rounded border border-blue-400 bg-white dark:bg-slate-800 px-1.5 text-xs font-bold focus:outline-none tabular-nums"
                        />
                        <button
                          type="submit"
                          disabled={savingCompanyTarget}
                          title="Save company monthly target"
                          className="inline-flex size-6 items-center justify-center rounded bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer"
                        >
                          <Check className="size-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingCompanyTarget(false)}
                          className="inline-flex size-6 items-center justify-center rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 cursor-pointer"
                        >
                          <X className="size-3.5" />
                        </button>
                      </form>
                    ) : (
                      <div className="flex items-center gap-1.5">
                        <strong className="text-slate-900 dark:text-white">{formatINR(companyMonthlyTarget)}</strong>
                        {canEditCompanyTarget ? (
                          <button
                            type="button"
                            onClick={startCompanyEdit}
                            title="Edit company monthly target"
                            className="inline-flex size-6 items-center justify-center rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-[#1E3A8A] dark:text-blue-400 cursor-pointer"
                          >
                            <Pencil className="size-3" />
                          </button>
                        ) : isScopeFiltered ? (
                          <span className="text-[10px] text-slate-400">(Scoped)</span>
                        ) : null}
                      </div>
                    )}
                  </div>

                  {/* Gauge */}
                  <div className="space-y-1.5">
                    <div className="flex items-baseline justify-between gap-2 tabular-nums">
                      <div>
                        <span className="text-2xl font-bold text-slate-900 dark:text-white">
                          {formatLakh(comparison.company.achieved)}
                        </span>
                        <span className="text-xs text-slate-500 ml-1.5">
                          / {comparison.company.target > 0 ? formatLakh(comparison.company.target) : 'No target'}
                        </span>
                      </div>
                      <span className="text-lg font-bold text-[#1E3A8A] dark:text-blue-400">
                        {comparison.company.target > 0 ? `${comparison.company.attainmentPct}%` : '—'}
                      </span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200/80 dark:bg-slate-800">
                      <div
                        className={cn('h-full rounded-full transition-all duration-300', companyMeta.bar)}
                        style={{ width: `${Math.min(100, comparison.company.attainmentPct)}%` }}
                      />
                    </div>
                    <div className="flex justify-between text-[10.5px] text-slate-500 dark:text-slate-400 tabular-nums">
                      <span>
                        {comparison.company.periodState === 'past'
                          ? `Period closed (${comparison.company.totalDays}d)`
                          : comparison.company.periodState === 'future'
                            ? `Upcoming (${comparison.company.totalDays}d)`
                            : `Day ${comparison.company.elapsedDays} of ${comparison.company.totalDays} (${comparison.company.remainingDays}d left)`}
                      </span>
                      <span>Collections: {comparison.company.collectionPct}%</span>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs tabular-nums">
                    <div className="rounded-lg border border-slate-200/70 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-2">
                      <p className="text-[9.5px] font-semibold uppercase tracking-wider text-slate-500">Gap Left</p>
                      <p className={cn('font-bold mt-0.5', comparison.company.gap > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600')}>
                        {comparison.company.gap > 0 ? formatLakh(comparison.company.gap) : '₹0'}
                      </p>
                    </div>
                    <div className="rounded-lg border border-slate-200/70 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-2">
                      <p className="text-[9.5px] font-semibold uppercase tracking-wider text-slate-500">Projected</p>
                      <p className="font-bold text-slate-900 dark:text-white mt-0.5">
                        {comparison.company.periodState === 'future' ? '—' : formatLakh(comparison.company.projectedFinish)}
                      </p>
                    </div>
                    <div className="rounded-lg border border-slate-200/70 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-2">
                      <p className="text-[9.5px] font-semibold uppercase tracking-wider text-slate-500">Req./Day</p>
                      <p className="font-bold text-[#1E3A8A] dark:text-blue-400 mt-0.5">
                        {comparison.company.gap > 0 && comparison.company.remainingDays > 0
                          ? formatLakh(comparison.company.requiredPerDay)
                          : '—'}
                      </p>
                    </div>
                    <div className="rounded-lg border border-slate-200/70 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-2">
                      <p className="text-[9.5px] font-semibold uppercase tracking-wider text-slate-500">Collected</p>
                      <p className="font-bold text-teal-700 dark:text-teal-400 mt-0.5">
                        {formatLakh(comparison.company.collections)}
                      </p>
                    </div>
                  </div>
                </div>

                {/* Company Target vs. Achieved vs. Collections Period Breakdown Chart */}
                <div className="xl:col-span-7 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4 flex flex-col justify-between">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                    <div>
                      <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                        Company Target vs. Achieved Breakdown
                      </h3>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {targetMode === 'monthly'
                          ? 'Weekly pacing inside selected month'
                          : targetMode === 'quarterly'
                            ? 'Month-by-month execution inside selected quarter'
                            : targetMode === 'yearly'
                              ? 'Quarter-by-quarter execution across Financial Year'
                              : 'First half vs. second half across selected date range'}
                      </p>
                    </div>
                  </div>
                  <div className="h-[220px] w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={comparison.company.breakdown} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
                        <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} />
                        <YAxis tickFormatter={formatCompactInr} tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} width={54} />
                        <Tooltip
                          cursor={{ fill: 'rgba(30, 58, 138, 0.05)' }}
                          contentStyle={{ backgroundColor: 'var(--popover)', borderColor: 'var(--border)', borderRadius: '0.6rem', fontSize: '12px' }}
                          formatter={(val: any, name: any) => [formatINR(Number(val) || 0), name]}
                        />
                        <Legend wrapperStyle={{ fontSize: '11px' }} />
                        <Bar dataKey="target" name="Target" fill="#CBD5E1" radius={[4, 4, 0, 0]} maxBarSize={32} />
                        <Bar dataKey="achieved" name="Achieved" fill="#1E3A8A" radius={[4, 4, 0, 0]} maxBarSize={32} />
                        <Bar dataKey="collections" name="Collections" fill="#0D9488" radius={[4, 4, 0, 0]} maxBarSize={32} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>

              {/* BOTTOM STAGE: All Executives Side-by-Side Chart + Leaderboard Table */}
              <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 px-4 py-2.5">
                  <div className="flex items-center gap-2">
                    <Users className="size-4 text-[#1E3A8A] dark:text-blue-400" />
                    <div>
                      <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-100">
                        All Executives — Target vs. Achievement ({comparison.company.periodLabel})
                      </h3>
                      <p className="text-[10.5px] text-slate-500 dark:text-slate-400">
                        Click the pencil on any monthly quota to update live · preview any rep&apos;s personal desk in 1 click
                      </p>
                    </div>
                  </div>
                  <select
                    aria-label="Sort executives"
                    value={teamSort}
                    onChange={(e) => setTeamSort(e.target.value as TeamSortKey)}
                    className="h-7 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 text-[11px] font-semibold cursor-pointer"
                  >
                    <option value="attainment">Sort: Attainment %</option>
                    <option value="achieved">Sort: Achieved ₹</option>
                    <option value="gap">Sort: Largest Gap</option>
                    <option value="target">Sort: Highest Target</option>
                    <option value="collections">Sort: Collections ₹</option>
                  </select>
                </div>

                {/* Grouped Executive Comparison Chart */}
                {execChartData.length > 0 && (
                  <div className="border-b border-slate-100 dark:border-slate-800 px-4 pt-3 pb-2 bg-white dark:bg-[#0F172A]">
                    <div className="h-[190px] w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={execChartData} margin={{ top: 6, right: 12, left: 0, bottom: 0 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
                          <XAxis dataKey="name" tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} />
                          <YAxis tickFormatter={formatCompactInr} tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} width={54} />
                          <Tooltip
                            cursor={{ fill: 'rgba(30, 58, 138, 0.05)' }}
                            contentStyle={{ backgroundColor: 'var(--popover)', borderColor: 'var(--border)', borderRadius: '0.6rem', fontSize: '12px' }}
                            labelFormatter={(_label, payload) => payload?.[0]?.payload?.fullName || _label}
                            formatter={(val: any, name: any) => [formatINR(Number(val) || 0), name]}
                          />
                          <Legend wrapperStyle={{ fontSize: '11px' }} />
                          <Bar dataKey="target" name="Target" fill="#CBD5E1" radius={[4, 4, 0, 0]} maxBarSize={26} />
                          <Bar dataKey="achieved" name="Achieved" fill="#1E3A8A" radius={[4, 4, 0, 0]} maxBarSize={26} />
                          <Bar dataKey="collections" name="Collections" fill="#0D9488" radius={[4, 4, 0, 0]} maxBarSize={26} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                )}

                {/* Executive Leaderboard Table */}
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[920px] text-left text-xs">
                    <thead className="border-b border-[#C7D9F2] bg-[#EBF2FC] text-[10.5px] font-semibold uppercase tracking-wider text-[#1E3A5F] dark:border-slate-700 dark:bg-slate-800/95 dark:text-slate-200">
                      <tr>
                        <th className="px-3.5 py-2.5">Executive</th>
                        <th className="px-2.5 py-2.5 text-right">Monthly Quota</th>
                        <th className="px-2.5 py-2.5 text-right">Period Target</th>
                        <th className="px-2.5 py-2.5 text-right">Achieved</th>
                        <th className="px-2.5 py-2.5 text-right">Collections</th>
                        <th className="px-3 py-2.5 min-w-[140px]">Attainment</th>
                        <th className="px-2.5 py-2.5 text-right">Gap / Surplus</th>
                        <th className="px-2.5 py-2.5 text-right">Projected / Req.</th>
                        <th className="px-2.5 py-2.5 text-center">Status</th>
                        <th className="px-3 py-2.5 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
                      {sortedExecRows.length === 0 ? (
                        <tr>
                          <td colSpan={10} className="px-4 py-8 text-center text-slate-500">
                            No assigned executives found in the current scope.
                          </td>
                        </tr>
                      ) : (
                        sortedExecRows.map((row) => {
                          const meta = STATUS_META[row.status]
                          const isEditing = editingOwner === row.owner
                          return (
                            <tr key={row.owner} className="hover:bg-blue-50/35 dark:hover:bg-slate-800/40 transition-colors">
                              <td className="px-3.5 py-2.5">
                                <p className="font-bold text-slate-900 dark:text-white">{friendlyExecName(row.owner)}</p>
                                <p className="text-[10.5px] text-slate-500 dark:text-slate-400">
                                  {row.accountCount} parties ·{' '}
                                  <span className={row.quotaSource === 'custom' ? 'text-[#1E3A8A] dark:text-blue-400 font-semibold' : ''}>
                                    {row.quotaSource === 'custom' ? 'Custom quota' : 'Baseline share'}
                                  </span>
                                </p>
                              </td>

                              <td className="px-2.5 py-2.5 text-right">
                                {isEditing ? (
                                  <form onSubmit={(e) => submitOwnerQuota(row.owner, e)} className="inline-flex items-center gap-1 justify-end">
                                    <input
                                      type="number"
                                      min={0}
                                      step={25000}
                                      autoFocus
                                      value={ownerQuotaInput}
                                      onChange={(e) => setOwnerQuotaInput(e.target.value)}
                                      className="h-6 w-24 rounded border border-blue-400 bg-white dark:bg-slate-800 px-1.5 text-right text-[11px] font-bold focus:outline-none"
                                    />
                                    <button type="submit" title="Save quota" className="inline-flex size-5 items-center justify-center rounded bg-emerald-600 text-white cursor-pointer">
                                      <Check className="size-3" />
                                    </button>
                                    <button type="button" onClick={() => setEditingOwner(null)} className="inline-flex size-5 items-center justify-center rounded border border-slate-200 dark:border-slate-700 cursor-pointer">
                                      <X className="size-3" />
                                    </button>
                                  </form>
                                ) : (
                                  <div className="inline-flex items-center gap-1 justify-end">
                                    <span className="font-semibold text-slate-800 dark:text-slate-200">
                                      {row.monthlyQuota > 0 ? formatLakh(row.monthlyQuota) : '—'}
                                    </span>
                                    <button
                                      type="button"
                                      title={`Edit monthly quota for ${friendlyExecName(row.owner)}`}
                                      onClick={() => {
                                        setEditingOwner(row.owner)
                                        setOwnerQuotaInput(String(Math.round(row.monthlyQuota)))
                                      }}
                                      className="inline-flex size-5 items-center justify-center rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-[#1E3A8A] cursor-pointer"
                                    >
                                      <Pencil className="size-3" />
                                    </button>
                                    {row.quotaSource === 'custom' && (
                                      <button
                                        type="button"
                                        title="Reset to baseline share"
                                        onClick={() => onUpdateExecutiveQuota(row.owner, null)}
                                        className="inline-flex size-5 items-center justify-center rounded hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-amber-600 cursor-pointer"
                                      >
                                        <RotateCcw className="size-3" />
                                      </button>
                                    )}
                                  </div>
                                )}
                              </td>

                              <td className="px-2.5 py-2.5 text-right font-semibold text-slate-700 dark:text-slate-300">
                                {row.target > 0 ? formatLakh(row.target) : '—'}
                              </td>
                              <td className="px-2.5 py-2.5 text-right font-bold text-[#1E3A8A] dark:text-blue-400">
                                {formatLakh(row.achieved)}
                              </td>
                              <td className="px-2.5 py-2.5 text-right">
                                <p className="font-semibold text-teal-700 dark:text-teal-400">{formatLakh(row.collections)}</p>
                                <p className="text-[10px] text-slate-500">{row.collectionPct}% of sales</p>
                              </td>
                              <td className="px-3 py-2.5">
                                <div className="flex items-center justify-between gap-2 text-[11px] font-bold mb-1">
                                  <span>{row.target > 0 ? `${row.attainmentPct}%` : '—'}</span>
                                </div>
                                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                                  <div
                                    className={cn('h-full rounded-full', meta.bar)}
                                    style={{ width: `${Math.min(100, row.attainmentPct)}%` }}
                                  />
                                </div>
                              </td>
                              <td className="px-2.5 py-2.5 text-right font-bold">
                                {row.target <= 0 ? (
                                  <span className="text-slate-400">—</span>
                                ) : row.surplus > 0 ? (
                                  <span className="text-emerald-600 dark:text-emerald-400">+{formatLakh(row.surplus)}</span>
                                ) : (
                                  <span className="text-rose-600 dark:text-rose-400">−{formatLakh(row.gap)}</span>
                                )}
                              </td>
                              <td className="px-2.5 py-2.5 text-right">
                                <p className="font-semibold text-slate-800 dark:text-slate-200">
                                  {row.periodState === 'future' ? '—' : formatLakh(row.projectedFinish)}
                                </p>
                                <p className="text-[10px] text-slate-500">
                                  {row.gap > 0 && row.remainingDays > 0 ? `Req ${formatLakh(row.requiredPerDay)}/d` : '—'}
                                </p>
                              </td>
                              <td className="px-2.5 py-2.5 text-center">
                                <span className={cn('inline-flex rounded-full border px-2 py-0.5 text-[9.5px] font-bold whitespace-nowrap', meta.cls)}>
                                  {meta.label}
                                </span>
                              </td>
                              <td className="px-3 py-2.5 text-right">
                                <div className="inline-flex items-center gap-1 justify-end">
                                  {onPreviewExecutive && (
                                    <button
                                      type="button"
                                      title={`Preview desk as ${friendlyExecName(row.owner)}`}
                                      onClick={() => onPreviewExecutive(row.owner)}
                                      className="inline-flex size-6 items-center justify-center rounded border border-indigo-200 bg-indigo-50 text-indigo-700 hover:bg-indigo-600 hover:text-white dark:border-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-300 cursor-pointer"
                                    >
                                      <Eye className="size-3" />
                                    </button>
                                  )}
                                  {onFilterOwner && (
                                    <button
                                      type="button"
                                      title={`Filter dashboard to ${friendlyExecName(row.owner)}`}
                                      onClick={() => onFilterOwner(row.owner)}
                                      className="inline-flex size-6 items-center justify-center rounded border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 cursor-pointer"
                                    >
                                      <Filter className="size-3" />
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          )
                        })
                      )}

                      {/* Unassigned Pool Leakage Row */}
                      {comparison.unassignedRow &&
                        (comparison.unassignedRow.achieved > 0 ||
                          comparison.unassignedRow.collections > 0 ||
                          comparison.unassignedRow.accountCount > 0) && (
                          <tr className="bg-amber-50/60 dark:bg-amber-950/20">
                            <td className="px-3.5 py-2.5">
                              <p className="font-bold text-amber-900 dark:text-amber-300">Unassigned Pool</p>
                              <p className="text-[10.5px] text-amber-700 dark:text-amber-400">
                                {comparison.unassignedRow.accountCount} unowned parties
                              </p>
                            </td>
                            <td className="px-2.5 py-2.5 text-right text-slate-400">—</td>
                            <td className="px-2.5 py-2.5 text-right text-slate-400">—</td>
                            <td className="px-2.5 py-2.5 text-right font-bold text-amber-900 dark:text-amber-200">
                              {formatLakh(comparison.unassignedRow.achieved)}
                            </td>
                            <td className="px-2.5 py-2.5 text-right font-semibold text-teal-700 dark:text-teal-400">
                              {formatLakh(comparison.unassignedRow.collections)}
                            </td>
                            <td className="px-3 py-2.5 text-[10.5px] text-amber-700 dark:text-amber-400">
                              Assign owners to track quota
                            </td>
                            <td className="px-2.5 py-2.5 text-right text-slate-400">—</td>
                            <td className="px-2.5 py-2.5 text-right text-slate-400">—</td>
                            <td className="px-2.5 py-2.5 text-center">
                              <span className="inline-flex rounded-full border border-amber-300 bg-amber-100 px-2 py-0.5 text-[9.5px] font-bold text-amber-800 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                                Unowned
                              </span>
                            </td>
                            <td className="px-3 py-2.5 text-right">
                              {onFilterOwner && (
                                <button
                                  type="button"
                                  title="View unassigned accounts"
                                  onClick={() => onFilterOwner('unassigned')}
                                  className="inline-flex size-6 items-center justify-center rounded border border-amber-300 bg-white text-amber-700 hover:bg-amber-100 dark:border-amber-700 dark:bg-slate-800 cursor-pointer"
                                >
                                  <Filter className="size-3" />
                                </button>
                              )}
                            </td>
                          </tr>
                        )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          ) : (
            /* SMART SALES VS. COLLECTIONS MODE (Overall Company OR Any Executive) */
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Scope for Sales vs Collections"
                    value={compScope}
                    onChange={(e) => setCompScope(e.target.value)}
                    className="h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-xs font-bold cursor-pointer"
                  >
                    <option value="company">Overall Company ({scopeLabel})</option>
                    {comparison.rows.map((r) => (
                      <option key={r.owner} value={r.owner}>
                        Executive: {friendlyExecName(r.owner)}
                      </option>
                    ))}
                    {comparison.unassignedRow && <option value="__UNASSIGNED__">Unassigned Pool</option>}
                  </select>

                  <div className="flex flex-wrap items-center gap-1 text-[11px] font-semibold">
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
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {compPeriod === 'custom' && (
                    <div className="flex items-center gap-1.5 text-[11px]">
                      <input
                        type="date"
                        value={compCustomStart}
                        onChange={(e) => setCompCustomStart(e.target.value)}
                        className="h-7 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 tabular-nums"
                      />
                      <span className="text-slate-400">to</span>
                      <input
                        type="date"
                        value={compCustomEnd}
                        onChange={(e) => setCompCustomEnd(e.target.value)}
                        className="h-7 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 tabular-nums"
                      />
                    </div>
                  )}

                  <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 p-0.5 text-[11px] font-semibold">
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
                          'rounded-md px-2.5 py-0.5 cursor-pointer transition-colors',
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

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 rounded-lg border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 px-3.5 py-2.5 text-xs tabular-nums">
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">Billed Sales</p>
                  <p className="text-sm font-bold text-[#1E3A8A] dark:text-blue-400">{formatLakh(compSeries.totalSales)}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">Collections</p>
                  <p className="text-sm font-bold text-teal-700 dark:text-teal-400">{formatLakh(compSeries.totalCollections)}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">Collection %</p>
                  <p className={cn('text-sm font-bold', compSeries.collectionRatioPct >= 75 ? 'text-emerald-600' : 'text-amber-600')}>
                    {compSeries.collectionRatioPct}%
                  </p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">Gap / Surplus</p>
                  <p className={cn('text-sm font-bold', compSeries.netGap > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600')}>
                    {compSeries.netGap < 0 ? `Surplus ${formatLakh(Math.abs(compSeries.netGap))}` : formatLakh(compSeries.netGap)}
                  </p>
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <p className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">vs Prior</p>
                  {compSeries.priorSalesDeltaPct !== null ? (
                    <p className={cn('inline-flex items-center text-sm font-bold', compSeries.priorSalesDeltaPct >= 0 ? 'text-emerald-600' : 'text-rose-600')}>
                      {compSeries.priorSalesDeltaPct >= 0 ? <TrendingUp className="size-3.5 mr-0.5" /> : <TrendingDown className="size-3.5 mr-0.5" />}
                      {Math.abs(compSeries.priorSalesDeltaPct)}%
                    </p>
                  ) : (
                    <p className="text-sm font-semibold text-slate-400">—</p>
                  )}
                </div>
              </div>

              <div className="h-[260px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  {compChartMode === 'bar' ? (
                    <BarChart data={compSeries.points} margin={{ top: 10, right: 14, left: 0, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
                      <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} />
                      <YAxis tickFormatter={formatCompactInr} tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} width={56} />
                      <Tooltip content={renderCompTooltip} />
                      <Legend wrapperStyle={{ fontSize: '11px' }} />
                      {avgTargetRef > 0 && (
                        <ReferenceLine y={avgTargetRef} stroke="#d97706" strokeDasharray="4 4" label={{ value: 'Target', position: 'insideTopRight', fill: '#d97706', fontSize: 10 }} />
                      )}
                      <Bar dataKey="sales" name="Billed Sales" fill="#1E3A8A" radius={[4, 4, 0, 0]} maxBarSize={30} />
                      <Bar dataKey="collections" name="Collections" fill="#0D9488" radius={[4, 4, 0, 0]} maxBarSize={30} />
                    </BarChart>
                  ) : compChartMode === 'line' ? (
                    <LineChart data={compSeries.points} margin={{ top: 10, right: 14, left: 0, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
                      <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} />
                      <YAxis tickFormatter={formatCompactInr} tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} width={56} />
                      <Tooltip content={renderCompTooltip} />
                      <Legend wrapperStyle={{ fontSize: '11px' }} />
                      {avgTargetRef > 0 && (
                        <Line type="monotone" dataKey="target" name="Target" stroke="#d97706" strokeDasharray="4 4" dot={false} strokeWidth={1.75} />
                      )}
                      <Line type="monotone" dataKey="sales" name="Billed Sales" stroke="#1E3A8A" strokeWidth={2.5} dot={{ r: 3 }} activeDot={{ r: 5 }} />
                      <Line type="monotone" dataKey="collections" name="Collections" stroke="#0D9488" strokeWidth={2.5} dot={{ r: 3 }} activeDot={{ r: 5 }} />
                    </LineChart>
                  ) : (
                    <ComposedChart data={compSeries.points} margin={{ top: 10, right: 14, left: 0, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
                      <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} />
                      <YAxis tickFormatter={formatCompactInr} tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} width={56} />
                      <Tooltip content={renderCompTooltip} />
                      <Legend wrapperStyle={{ fontSize: '11px' }} />
                      <Bar dataKey="sales" name="Billed Sales" fill="#1E3A8A" fillOpacity={0.88} radius={[4, 4, 0, 0]} maxBarSize={34} />
                      <Line type="monotone" dataKey="collections" name="Collections" stroke="#0D9488" strokeWidth={2.5} dot={{ r: 3, fill: '#0D9488' }} activeDot={{ r: 5 }} />
                      {avgTargetRef > 0 && (
                        <Line type="monotone" dataKey="target" name="Target" stroke="#d97706" strokeDasharray="4 4" dot={false} strokeWidth={1.75} />
                      )}
                    </ComposedChart>
                  )}
                </ResponsiveContainer>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
