import type { PartnerCohort, TierDelta } from '@/lib/partnerTrajectory'

export type NavIconKey =
  | 'dashboard'
  | 'analytics'
  | 'call'
  | 'tasks'
  | 'activity'
  | 'clients'
  | 'ledger'
  | 'sync'
  | 'purchase'
  | 'products'
  | 'reports'
  | 'settings'
  | 'admin'

export interface NavItem {
  id: string
  label: string
  icon: NavIconKey
  href: string
  badge?: number
  children?: Omit<NavItem, 'icon'>[]
}

export interface NavSection {
  id: string
  label: string
  items: NavItem[]
}

export interface WorkspaceInfo {
  appName: string
  companyName: string
  isDemo: boolean
  footerLabel: string
}

export interface CurrentUser {
  id: string
  name: string
  role: string
}

export type KpiIcon = 'sales' | 'target' | 'receivables' | 'partners'
export type KpiFormat = 'inr-lakh' | 'percent' | 'fraction'

export interface KpiAgingSegment {
  label: string
  amount: number
  tone: 'current' | '31-60' | '61-90' | '90+'
}

export interface KpiPartnerDot {
  label: string
  active: boolean
}

export interface KpiMetric {
  id: 'billed-sales' | 'target-attainment' | 'total-receivables' | 'active-partners'
  label: string
  /** Raw value: rupees for inr-lakh, 0-100 for percent, numerator for fraction. */
  value: number
  /** Denominator, required when format is 'fraction'. */
  total?: number
  format: KpiFormat
  periodScope: string
  caption: string
  icon: KpiIcon
  sparkline?: { label: string; value: number }[]
  agingSegments?: KpiAgingSegment[]
  partnerDots?: KpiPartnerDot[]
}

export interface DivisionRevenueSlice {
  division: string
  amount: number
  sharePct: number
  colorKey: 'indigo' | 'teal' | 'slate' | 'violet' | 'other'
}

export interface ReceivablesAgingBucket {
  key: '0-30d' | '31-60d' | '61-90d' | '90d+'
  label: string
  sublabel: string
  amount: number
  sharePct: number
  accountCount: number
}

export interface SalesTarget {
  periodLabel: string
  cutoffLabel: string
  remainingLabel: string
  badgeLabel: string
  billed: number
  target: number
  targetToDate: number
  linearTargetToDate?: number
  seasonalSharePct?: number
  pacingModeLabel?: string
  dayOfMonth: number
  daysInMonth: number
  remainingDaysAfterToday: number
  requiredDailyRunRate: number
  source: string
  note?: string
}

export type AttentionTone = 'critical' | 'warning' | 'info'
export type AttentionActionType = 'open-overdue-invoices' | 'schedule-follow-up' | 'assign-owner'
export type AttentionFilterCategory =
  | 'credit-hold-overdue'
  | 'inactive'
  | 'dl-expiry'
  | 'unassigned'

export interface AttentionBadge {
  label: string
  tone: AttentionTone
}

export interface AttentionItem {
  id: string
  partnerId?: string
  partnerName?: string
  territory?: string
  district?: string
  filterStatus?: WorklistTab
  category: string
  title: string
  detail: string
  owner: string | null
  dueDate?: string | null
  actionType: AttentionActionType
  actionLabel: string
  tone: AttentionTone
  badgeLabel: string
  badges?: AttentionBadge[]
  filterCategories?: AttentionFilterCategory[]
  taskIds?: string[]
  overdueAmount?: number
  daysSinceLastOrder?: number | null
  priorityScore?: number
  alertSignature?: string
}

export type PartnerTier = 'Platinum' | 'Gold' | 'Silver' | 'Bronze' | 'Dead'
export type PartnerStatus = 'overdue' | 'reactivation' | 'upsell'
export type WorklistTab =
  | 'needs-action'
  | 'my-work'
  | 'unassigned'
  | 'past-due'
  | 'cooling'
  | 'zero-billed'
  | 'all'
export type PartnerActionType = 'open-overdue-invoices' | 'schedule-follow-up' | 'assign-owner'

export interface PartnerMonthlyPoint {
  label: string
  amount: number
  isPartial?: boolean
}

export interface FranchisePartner {
  id: string
  name: string
  contactName: string
  tier: PartnerTier | null
  territory: string
  district?: string
  division: string
  billedThisMonth: number
  avg6MoSales: number
  daysSinceLastOrder: number | null
  overdueAmount: number
  oldestOverdueInvoiceNo?: string
  oldestOverdueDays?: number
  outstanding: number
  status: PartnerStatus
  needsAction: boolean
  isPastDue: boolean
  isSilentChurnRisk: boolean
  momDeltaPct: number | null
  monthlyTrajectory: PartnerMonthlyPoint[]
  rolling3mAvg: number
  avgReorderCycleDays: number
  reorderCycleRatio: number
  cohort: PartnerCohort
  rolling90dRevenue: number
  recommendedTier: PartnerTier
  tierDelta: TierDelta
  owner: string | null
  nextDueDate?: string | null
  hasCreditHold?: boolean
  phone?: string
  email?: string
  nextAction: {
    type: PartnerActionType
    label: string
  }
}

export type TrendRange = '7d' | '1m' | '3m' | '6m' | '1y' | 'custom'

export interface SalesTrendPoint {
  label: string
  value: number
  collections?: number
  isPartial?: boolean
}

export interface MtdComparison {
  currentLabel: string
  currentValue: number
  previousLabel: string
  previousValue: number
  deltaAmount: number
  deltaPct: number | null
  hasPreviousLedger: boolean
}

export interface SalesTrendSeries {
  subtitle: string
  startDate: string
  endDate: string
  isMonthly?: boolean
  monthlyTarget?: number
  points: SalesTrendPoint[]
  comparisonSeries?: {
    partnerName: string
    points: SalesTrendPoint[]
  }
  mtdComparison?: MtdComparison
  footnote?: string
  partialNote?: string
}

export interface ExecutivePerformance {
  owner: string
  role: string
  isUnassigned?: boolean
  accountCount: number
  activeAccountCount: number
  dormantAccountCount: number
  billedMtd: number
  quota: number
  quotaSource: 'custom' | 'baseline-share'
  attainmentPct: number | null
  requiredDailyRunRate: number
  collectedMtd: number
  overdueReceivables: number
  collectionRatioPct: number | null
  callsLogged: number
  connectedCalls: number
  connectRatePct: number | null
  whatsappSent: number
  quotesSent: number
  emailsSent: number
  newPartnersClosed: number
  avgOrderValue: number
  quoteWinRatePct: number | null
  breachedFollowUps: number
}

export interface TerritoryPerformance {
  state: string
  rawTerritories?: string[]
  billed: number
  allocatedTarget: number | null
  targetPct: number | null
  gap: number | null
  overdueReceivables: number
  accountCount: number
}

export interface FilterOption {
  value: string
  label: string
}

export interface DashboardFilters {
  period: string
  territory: string
  division: string
  owner: string
}

export interface DashboardFilterOptions {
  periods: FilterOption[]
  territories: FilterOption[]
  divisions: FilterOption[]
  owners: FilterOption[]
}

export type DashboardSelectionType = 'executive' | 'partner' | 'territory'

export interface DashboardSelection {
  type: DashboardSelectionType
  id: string
  name: string
}

export interface NewClientInput {
  name: string
  contactName: string
  phone: string
  email: string
  territory: string
  district: string
  division: string
  tier: PartnerTier | ''
  owner: string
}
