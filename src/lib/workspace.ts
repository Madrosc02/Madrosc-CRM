export interface WorkspaceBranding {
  appName: string
  companyName: string
  editionLabel: string
}

const WORKSPACE_STORAGE_KEY = 'madrosc_workspace_branding'
const EXEC_QUOTA_STORAGE_KEY = 'madrosc_exec_quotas'
const EXEC_ROLE_STORAGE_KEY = 'madrosc_exec_roles'
export const WORKSPACE_UPDATED_EVENT = 'madrosc:workspace-updated'

export type ExecutiveRole = 'Senior Exec' | 'Acquisition Exec' | 'Account Manager' | 'Inside Sales Exec'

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
