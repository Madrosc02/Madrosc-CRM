import type { PartnerCohort, TierDelta } from '@/lib/partnerTrajectory'

export type NavIconKey =
  | 'dashboard'
  | 'analytics'
  | 'call'
  | 'tasks'
  | 'activity'
  | 'clients'
  | 'ledger'
  | 'proforma'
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
export type PartnerStatus =
  | 'overdue'
  | 'reactivation'
  | 'cooling'
  | 'onboarding'
  | 'active'
  | 'upsell'
export type WorklistTab =
  | 'needs-action'
  | 'my-work'
  | 'unassigned'
  | 'overdue-ar'
  | 'past-due'
  | 'cooling'
  | 'zero-billed'
  | 'all'
export type PartnerActionType = 'open-overdue-invoices' | 'schedule-follow-up' | 'assign-owner'

export interface TierThresholds {
  platinum90d: number
  gold90d: number
  silver90d: number
}

export interface TopSkuMetric {
  brandName: string
  division: string
  revenue: number
  units: number
  partnerCount: number
  sharePct: number
  /** Strictly populated only for Super Admin when margin mode is explicitly unlocked. */
  grossMarginPct?: number | null
}

export interface DebtorSummaryRow {
  partnerId: string
  partnerName: string
  territory: string
  outstanding: number
  overdueAmount: number
  ageDays: number
  bucketKey: ReceivablesAgingBucket['key']
  shareOfTotalArPct: number
  phone?: string
  hasCreditHold?: boolean
}

export interface MargSyncRunSummary {
  syncType: 'SALE_REGISTER' | 'STOCK_AND_BATCH' | 'RECEIPT_REGISTER'
  syncDate: string
  createdAt: string
  status: string
  unmatchedRows: number
  matchedRows: number
  totalRows: number
  fileName: string
}

export interface ProformaPipelineSummary {
  totalOpen: number
  draftCount: number
  pendingApprovalCount: number
  approvedCount: number
  sharedCount: number
  openValue: number
}

export interface GrowthBridgeSummary {
  totalOpenLeads: number
  qualifiedCount: number
  monopolyReservedCount: number
  convertedMtdCount: number
  pipelineValue: number
  activeLeadDistrictKeys: string[]
  available: boolean
}

export interface ExecutiveTelemetryRollup {
  callsLogged: number
  connectedCalls: number
  whatsappSent: number
  quotesSent: number
  emailsSent: number
}

export interface DashboardOpsPulse {
  margSyncRuns: MargSyncRunSummary[]
  latestMargSyncAt: string | null
  margSyncHoursAgo: number | null
  margSyncAvailable: boolean
  proformaPipeline: ProformaPipelineSummary | null
  growthBridge: GrowthBridgeSummary
  activityTelemetryByOwner: Record<string, ExecutiveTelemetryRollup>
  telemetrySource: 'activity_events' | 'remarks_fallback'
  fetchedAt: string
}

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
  prevMonthBilled?: number
  staleCachedMtdAmount?: number
  lastOrderMonthLabel?: string | null
  avg6MoSales: number
  daysSinceLastOrder: number | null
  overdueAmount: number
  oldestOverdueInvoiceNo?: string
  oldestOverdueDays?: number
  agingBucketKey?: ReceivablesAgingBucket['key'] | null
  lastOrderDate?: string | null
  dueIn7DaysAmount?: number
  outstanding: number
  status: PartnerStatus
  needsAction: boolean
  isPastDue: boolean
  hasLateCallback?: boolean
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
  quotaSource?: 'custom' | 'baseline-share' | 'none'
  targetPct: number | null
  gap: number | null
  overdueReceivables: number
  accountCount: number
  activeAccountCount?: number
  monopolyCount?: number
  nonMonopolyCount?: number
  vacantCount?: number
  collectedMtd?: number
  collectionRatioPct?: number | null
  momDeltaPct?: number | null
}

export interface FilterOption {
  value: string
  label: string
}

export interface DashboardFilters {
  period: string
  territory: string
  district: string
  division: string
  owner: string
  tier: string
  cohort: string
  paymentHealth: string
  dlStatus: string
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
