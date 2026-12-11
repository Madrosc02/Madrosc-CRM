export type NavIconKey =
  | 'dashboard'
  | 'analytics'
  | 'call'
  | 'clients'
  | 'products'
  | 'reports'
  | 'settings'
  | 'admin'

export interface NavItem {
  id: string
  label: string
  icon: NavIconKey
  href: string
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
}

export interface SalesTarget {
  periodLabel: string
  badgeLabel: string
  billed: number
  target: number
  targetToDate: number
  dayOfMonth: number
  daysInMonth: number
  requiredDailyRunRate: number
  source: string
  note?: string
}

export type AttentionTone = 'critical' | 'warning' | 'info'
export type AttentionActionType = 'open-overdue-invoices' | 'schedule-follow-up' | 'assign-owner'

export interface AttentionItem {
  id: string
  partnerId?: string
  filterStatus?: PartnerStatus
  category: string
  title: string
  detail: string
  owner: string | null
  dueDate?: string | null
  actionType: AttentionActionType
  actionLabel: string
  tone: AttentionTone
  badgeLabel: string
}

export type PartnerTier = 'Platinum' | 'Gold' | 'Silver' | 'Bronze' | 'Dead'
export type PartnerStatus = 'overdue' | 'reactivation' | 'upsell'
export type PartnerActionType = 'open-overdue-invoices' | 'schedule-follow-up' | 'assign-owner'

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
  daysSinceLastOrder: number
  overdueAmount: number
  oldestOverdueInvoiceNo?: string
  oldestOverdueDays?: number
  outstanding: number
  status: PartnerStatus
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
  points: SalesTrendPoint[]
  mtdComparison?: MtdComparison
  footnote?: string
  partialNote?: string
}

export interface TerritoryPerformance {
  state: string
  billed: number
  target: number
  targetPct: number | null
  gap: number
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
}

export interface DashboardFilterOptions {
  periods: FilterOption[]
  territories: FilterOption[]
  divisions: FilterOption[]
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
}

export interface DashboardData {
  dataSourceNote: string
  filters: DashboardFilters
  filterOptions: DashboardFilterOptions
  kpis: KpiMetric[]
  salesTarget: SalesTarget
  attentionItems: AttentionItem[]
  attentionFootnote?: string
  partners: FranchisePartner[]
  partnersFootnote?: string
  trendDefaultRange: TrendRange
  trendSeries: Record<TrendRange, SalesTrendSeries>
  territories: TerritoryPerformance[]
}
