export interface WorkspaceBranding {
  appName: string
  companyName: string
  editionLabel: string
}

export type ExecutiveRole = 'Senior Exec' | 'Acquisition Exec' | 'Account Manager' | 'Inside Sales Exec'

export type FyMonthKey =
  | 'apr'
  | 'may'
  | 'jun'
  | 'jul'
  | 'aug'
  | 'sep'
  | 'oct'
  | 'nov'
  | 'dec'
  | 'jan'
  | 'feb'
  | 'mar'

export const FY_MONTH_META: { key: FyMonthKey; label: string; shortLabel: string }[] = [
  { key: 'apr', label: 'April', shortLabel: 'Apr' },
  { key: 'may', label: 'May', shortLabel: 'May' },
  { key: 'jun', label: 'June', shortLabel: 'Jun' },
  { key: 'jul', label: 'July', shortLabel: 'Jul' },
  { key: 'aug', label: 'August', shortLabel: 'Aug' },
  { key: 'sep', label: 'September', shortLabel: 'Sep' },
  { key: 'oct', label: 'October', shortLabel: 'Oct' },
  { key: 'nov', label: 'November', shortLabel: 'Nov' },
  { key: 'dec', label: 'December', shortLabel: 'Dec' },
  { key: 'jan', label: 'January', shortLabel: 'Jan' },
  { key: 'feb', label: 'February', shortLabel: 'Feb' },
  { key: 'mar', label: 'March', shortLabel: 'Mar' },
]

export interface ExecutiveGoalSetting {
  owner: string
  role: ExecutiveRole
  monthlyTarget: number
  dailyCallGoal: number
  dailyQuoteGoal: number
}

export interface MargSalesRegisterPreset {
  invoiceCol: string
  dateCol: string
  partyCol: string
  gstinCol: string
  taxableCol: string
  gstCol: string
  netAmountCol: string
  lrCol: string
}

export interface MargPartyLedgerPreset {
  partyCol: string
  gstinCol: string
  dl20bCol: string
  dl21bCol: string
  mobileCol: string
  stateCol: string
  openingBalCol: string
  closingBalCol: string
}

export interface MargStockBatchPreset {
  brandCol: string
  batchCol: string
  expiryCol: string
  mrpCol: string
  ptrCol: string
  stockBoxesCol: string
  hsnCol: string
}

export interface EnterpriseSettings {
  company: {
    legalCompanyName: string
    editionLabel: string
    officeAddress: string
    officialPhone: string
    officialEmail: string
    gstin: string
    dl20bNumber: string
    dl20bExpiry: string
    dl21bNumber: string
    dl21bExpiry: string
    fssaiNumber: string
    bankName: string
    bankAccountNumber: string
    bankIfsc: string
    upiId: string
    logoDataUrl: string
  }
  targets: {
    monthlyRevenueTarget: number
    fyQuotas: Record<FyMonthKey, number>
    seasonalWeights: {
      days1to10Pct: number
      days11to20Pct: number
      days21toEndPct: number
    }
    executiveMatrix: ExecutiveGoalSetting[]
  }
  guardrails: {
    repAutoApprovedMarginPct: number
    managerApprovalMinMarginPct: number
    hardMarginFloorPct: number
    slowMovingDaysThreshold: number
    defaultCreditDays: number
    defaultCreditLimit: number
    autoCreditHoldOverdueDays: number
    blockDispatchOnExpiredDl: boolean
    silentAttritionDriftDays: number
    highChurnInactiveDays: number
    tierCutoffs: {
      platinum: number
      gold: number
      silver: number
      bronze: number
    }
  }
  margSync: {
    salesRegisterPreset: MargSalesRegisterPreset
    partyLedgerPreset: MargPartyLedgerPreset
    stockBatchPreset: MargStockBatchPreset
    matchByInvoiceAndFy: boolean
    matchPartnersByGstinOrMobile: boolean
  }
}

const WORKSPACE_STORAGE_KEY = 'madrosc_workspace_branding'
const EXEC_QUOTA_STORAGE_KEY = 'madrosc_exec_quotas'
const EXEC_ROLE_STORAGE_KEY = 'madrosc_exec_roles'
const ENTERPRISE_SETTINGS_STORAGE_KEY = 'madrosc_enterprise_settings_v1'
export const WORKSPACE_UPDATED_EVENT = 'madrosc:workspace-updated'

const DEFAULT_EXEC_ROLES: Record<string, ExecutiveRole> = {
  'Rajesh K.': 'Senior Exec',
  'Sneha M.': 'Senior Exec',
  'Arjun V.': 'Acquisition Exec',
}

export const DEFAULT_WORKSPACE_BRANDING: WorkspaceBranding = {
  appName: 'Madrosc CRM',
  companyName: 'Madrosc Pharma',
  editionLabel: 'Enterprise',
}

export function buildDefaultFyQuotas(monthlyTarget = 4000000): Record<FyMonthKey, number> {
  return {
    apr: monthlyTarget,
    may: monthlyTarget,
    jun: monthlyTarget,
    jul: monthlyTarget,
    aug: monthlyTarget,
    sep: monthlyTarget,
    oct: monthlyTarget,
    nov: monthlyTarget,
    dec: monthlyTarget,
    jan: monthlyTarget,
    feb: monthlyTarget,
    mar: monthlyTarget,
  }
}

export const DEFAULT_ENTERPRISE_SETTINGS: EnterpriseSettings = {
  company: {
    legalCompanyName: 'Madrosc Pharma',
    editionLabel: 'Enterprise',
    officeAddress: 'Plot 142, Industrial Area Phase II, Chandigarh - 160002',
    officialPhone: '+91 172 400 8899',
    officialEmail: 'care@madroscpharma.in',
    gstin: '04AABCM1234K1Z5',
    dl20bNumber: 'CHD-20B-2024-1182',
    dl20bExpiry: '2028-03-31',
    dl21bNumber: 'CHD-21B-2024-1183',
    dl21bExpiry: '2028-03-31',
    fssaiNumber: '10824005000319',
    bankName: 'HDFC Bank Ltd.',
    bankAccountNumber: '50200048192011',
    bankIfsc: 'HDFC0000104',
    upiId: 'madroscpharma@hdfcbank',
    logoDataUrl: '',
  },
  targets: {
    monthlyRevenueTarget: 4000000,
    fyQuotas: buildDefaultFyQuotas(4000000),
    seasonalWeights: {
      days1to10Pct: 40,
      days11to20Pct: 22,
      days21toEndPct: 38,
    },
    executiveMatrix: [
      { owner: 'Sneha M.', role: 'Senior Exec', monthlyTarget: 1500000, dailyCallGoal: 28, dailyQuoteGoal: 7 },
      { owner: 'Arjun V.', role: 'Acquisition Exec', monthlyTarget: 1100000, dailyCallGoal: 32, dailyQuoteGoal: 8 },
      { owner: 'Rajesh K.', role: 'Senior Exec', monthlyTarget: 1400000, dailyCallGoal: 25, dailyQuoteGoal: 6 },
    ],
  },
  guardrails: {
    repAutoApprovedMarginPct: 30,
    managerApprovalMinMarginPct: 20,
    hardMarginFloorPct: 18,
    slowMovingDaysThreshold: 90,
    defaultCreditDays: 30,
    defaultCreditLimit: 150000,
    autoCreditHoldOverdueDays: 45,
    blockDispatchOnExpiredDl: true,
    silentAttritionDriftDays: 5,
    highChurnInactiveDays: 60,
    tierCutoffs: {
      platinum: 500000,
      gold: 250000,
      silver: 100000,
      bronze: 25000,
    },
  },
  margSync: {
    salesRegisterPreset: {
      invoiceCol: 'Voucher No / Bill No',
      dateCol: 'Voucher Date',
      partyCol: 'Party Name',
      gstinCol: 'Party GSTIN',
      taxableCol: 'Taxable Value',
      gstCol: 'GST Amount',
      netAmountCol: 'Bill Amount',
      lrCol: 'GR / LR No',
    },
    partyLedgerPreset: {
      partyCol: 'Account Name',
      gstinCol: 'GST No',
      dl20bCol: 'DL No 1 (20B)',
      dl21bCol: 'DL No 2 (21B)',
      mobileCol: 'Mobile / Phone',
      stateCol: 'State Name',
      openingBalCol: 'Opening Balance',
      closingBalCol: 'Closing Balance',
    },
    stockBatchPreset: {
      brandCol: 'Item Name',
      batchCol: 'Batch No',
      expiryCol: 'Exp Date',
      mrpCol: 'MRP',
      ptrCol: 'Rate / PTR',
      stockBoxesCol: 'Closing Stock',
      hsnCol: 'HSN Code',
    },
    matchByInvoiceAndFy: true,
    matchPartnersByGstinOrMobile: true,
  },
}

export function getWorkspaceBranding(): WorkspaceBranding {
  if (typeof window === 'undefined') return DEFAULT_WORKSPACE_BRANDING
  try {
    const raw = localStorage.getItem(WORKSPACE_STORAGE_KEY)
    if (!raw) return DEFAULT_WORKSPACE_BRANDING
    const parsed = JSON.parse(raw) as Partial<WorkspaceBranding>
    return {
      appName: parsed.appName?.trim() || DEFAULT_WORKSPACE_BRANDING.appName,
      companyName: parsed.companyName?.trim() || DEFAULT_WORKSPACE_BRANDING.companyName,
      editionLabel: parsed.editionLabel?.trim() || DEFAULT_WORKSPACE_BRANDING.editionLabel,
    }
  } catch {
    return DEFAULT_WORKSPACE_BRANDING
  }
}

export function setWorkspaceBranding(next: Partial<WorkspaceBranding>): WorkspaceBranding {
  const current = getWorkspaceBranding()
  const updated: WorkspaceBranding = {
    appName: next.appName?.trim() || current.appName,
    companyName: next.companyName?.trim() || current.companyName,
    editionLabel: next.editionLabel?.trim() || current.editionLabel,
  }
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(updated))
      window.dispatchEvent(new CustomEvent(WORKSPACE_UPDATED_EVENT, { detail: updated }))
    } catch {
      // Ignore storage quota errors in restricted browsers
    }
  }
  return updated
}

export function formatWorkspaceSubtitle(branding: WorkspaceBranding): string {
  return `${branding.companyName} · ${branding.editionLabel}`
}

export function getExecutiveQuotas(): Record<string, number> {
  if (typeof window === 'undefined') return {}
  try {
    const raw = localStorage.getItem(EXEC_QUOTA_STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as Record<string, unknown>
    const clean: Record<string, number> = {}
    for (const [key, val] of Object.entries(parsed)) {
      const num = Number(val)
      if (Number.isFinite(num) && num > 0) clean[key] = num
    }
    return clean
  } catch {
    return {}
  }
}

export function setExecutiveQuota(ownerName: string, quota: number | null): Record<string, number> {
  const current = getExecutiveQuotas()
  if (quota === null || !Number.isFinite(quota) || quota <= 0) {
    delete current[ownerName]
  } else {
    current[ownerName] = Math.round(quota)
  }
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(EXEC_QUOTA_STORAGE_KEY, JSON.stringify(current))
    } catch {
      // Ignore storage errors
    }
  }
  return current
}

export function getExecutiveRoles(): Record<string, ExecutiveRole> {
  if (typeof window === 'undefined') return { ...DEFAULT_EXEC_ROLES }
  try {
    const raw = localStorage.getItem(EXEC_ROLE_STORAGE_KEY)
    if (!raw) return { ...DEFAULT_EXEC_ROLES }
    const parsed = JSON.parse(raw) as Record<string, ExecutiveRole>
    return { ...DEFAULT_EXEC_ROLES, ...parsed }
  } catch {
    return { ...DEFAULT_EXEC_ROLES }
  }
}

export function setExecutiveRole(ownerName: string, role: ExecutiveRole): Record<string, ExecutiveRole> {
  const current = getExecutiveRoles()
  current[ownerName] = role
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(EXEC_ROLE_STORAGE_KEY, JSON.stringify(current))
    } catch {
      // Ignore storage errors
    }
  }
  return current
}

export function mergeEnterpriseSettings(
  partial?: Partial<EnterpriseSettings> | null,
): EnterpriseSettings {
  const branding = getWorkspaceBranding()
  const baseTarget = partial?.targets?.monthlyRevenueTarget ?? DEFAULT_ENTERPRISE_SETTINGS.targets.monthlyRevenueTarget
  const defaultMatrix = DEFAULT_ENTERPRISE_SETTINGS.targets.executiveMatrix

  const savedMatrix = Array.isArray(partial?.targets?.executiveMatrix)
    ? partial!.targets!.executiveMatrix
    : defaultMatrix

  return {
    company: {
      ...DEFAULT_ENTERPRISE_SETTINGS.company,
      legalCompanyName: branding.companyName || DEFAULT_ENTERPRISE_SETTINGS.company.legalCompanyName,
      editionLabel: branding.editionLabel || DEFAULT_ENTERPRISE_SETTINGS.company.editionLabel,
      ...(partial?.company || {}),
    },
    targets: {
      monthlyRevenueTarget: baseTarget,
      fyQuotas: {
        ...buildDefaultFyQuotas(baseTarget),
        ...(partial?.targets?.fyQuotas || {}),
      },
      seasonalWeights: {
        ...DEFAULT_ENTERPRISE_SETTINGS.targets.seasonalWeights,
        ...(partial?.targets?.seasonalWeights || {}),
      },
      executiveMatrix: savedMatrix.length > 0 ? savedMatrix : defaultMatrix,
    },
    guardrails: {
      ...DEFAULT_ENTERPRISE_SETTINGS.guardrails,
      ...(partial?.guardrails || {}),
      tierCutoffs: {
        ...DEFAULT_ENTERPRISE_SETTINGS.guardrails.tierCutoffs,
        ...(partial?.guardrails?.tierCutoffs || {}),
      },
    },
    margSync: {
      ...DEFAULT_ENTERPRISE_SETTINGS.margSync,
      ...(partial?.margSync || {}),
      salesRegisterPreset: {
        ...DEFAULT_ENTERPRISE_SETTINGS.margSync.salesRegisterPreset,
        ...(partial?.margSync?.salesRegisterPreset || {}),
      },
      partyLedgerPreset: {
        ...DEFAULT_ENTERPRISE_SETTINGS.margSync.partyLedgerPreset,
        ...(partial?.margSync?.partyLedgerPreset || {}),
      },
      stockBatchPreset: {
        ...DEFAULT_ENTERPRISE_SETTINGS.margSync.stockBatchPreset,
        ...(partial?.margSync?.stockBatchPreset || {}),
      },
    },
  }
}

export function getEnterpriseSettings(): EnterpriseSettings {
  if (typeof window === 'undefined') return mergeEnterpriseSettings()
  try {
    const raw = localStorage.getItem(ENTERPRISE_SETTINGS_STORAGE_KEY)
    if (!raw) return mergeEnterpriseSettings()
    const parsed = JSON.parse(raw) as Partial<EnterpriseSettings>
    return mergeEnterpriseSettings(parsed)
  } catch {
    return mergeEnterpriseSettings()
  }
}

export function saveEnterpriseSettingsLocal(next: EnterpriseSettings): EnterpriseSettings {
  const normalized = mergeEnterpriseSettings(next)
  if (typeof window !== 'undefined') {
    try {
      localStorage.setItem(ENTERPRISE_SETTINGS_STORAGE_KEY, JSON.stringify(normalized))
    } catch {
      // Ignore storage quota errors
    }
  }
  setWorkspaceBranding({
    companyName: normalized.company.legalCompanyName,
    editionLabel: normalized.company.editionLabel,
  })
  for (const exec of normalized.targets.executiveMatrix) {
    if (exec.owner) {
      setExecutiveQuota(exec.owner, exec.monthlyTarget > 0 ? exec.monthlyTarget : null)
      setExecutiveRole(exec.owner, exec.role)
    }
  }
  return normalized
}

export function formatIndianNumber(val: number): string {
  const safe = Number.isFinite(val) ? Math.round(val) : 0
  return safe.toLocaleString('en-IN')
}

export function parseIndianNumber(raw: string): number {
  const digits = raw.replace(/[^0-9]/g, '')
  if (!digits) return 0
  return Number(digits)
}

/**
 * Returns local calendar start of today (00:00:00.000) for consistent SLA breach checks.
 */
export function getLocalTodayStart(now: Date = new Date()): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0)
}

/**
 * Returns whole calendar days past due if dueDateIso is strictly before today's local start, else 0.
 */
export function getOverdueFollowUpDays(dueDateIso?: string | null, now: Date = new Date()): number {
  if (!dueDateIso) return 0
  const datePart = /^(\d{4})-(\d{2})-(\d{2})/.exec(dueDateIso)
  const dueLocalStart = datePart
    ? new Date(Number(datePart[1]), Number(datePart[2]) - 1, Number(datePart[3]), 0, 0, 0, 0)
    : (() => {
        const d = new Date(dueDateIso)
        return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0)
      })()

  if (Number.isNaN(dueLocalStart.getTime())) return 0
  const todayStart = getLocalTodayStart(now)
  if (dueLocalStart >= todayStart) return 0
  return Math.max(1, Math.round((todayStart.getTime() - dueLocalStart.getTime()) / (1000 * 60 * 60 * 24)))
}
