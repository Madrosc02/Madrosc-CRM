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
  id: string
  label: string
  /** Raw value: rupees for inr-lakh, 0-100 for percent, numerator for fraction. */
  value: number
  /** Denominator, required when format is 'fraction'. */
  total?: number
  format: KpiFormat
  caption: string
  icon: KpiIcon
}

export interface SalesTarget {
  periodLabel: string
  badgeLabel: string
  billed: number
  target: number
  source: string
  note?: string
}

export type AttentionTone = 'critical' | 'warning' | 'info'

export interface AttentionItem {
  id: string
  partnerId?: string
  filterStatus?: PartnerStatus
  title: string
  detail: string
  tone: AttentionTone
  badgeLabel: string
}

export type PartnerTier = 'Platinum' | 'Gold' | 'Silver' | 'Bronze' | 'Dead'
export type PartnerStatus = 'overdue' | 'reactivation' | 'upsell'
export type PartnerActionType = 'review-collections' | 'plan-reactivation' | 'start-sales-follow-up'

export interface FranchisePartner {
  id: string
  name: string
  contactName: string
  tier: PartnerTier | null
  territory: string
  district?: string
  division: string
  daysSinceLastOrder: number
  outstanding: number
  status: PartnerStatus
  owner: string | null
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

export interface SalesTrendSeries {
  subtitle: string
  startDate: string
  endDate: string
  points: SalesTrendPoint[]
  footnote?: string
  partialNote?: string
}

export interface TerritoryPerformance {
  state: string
  amount: number | null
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
