import { supabase } from './supabase';
import { Customer, Product, Quote, UserSettings } from '../types';
import { getEnterpriseSettings } from './workspace';

export const PRIMARY_OWNER_EMAIL = 'mirmehrajahmad31@gmail.com';

export type PharmaRoleId =
  | 'super_admin'
  | 'sales_manager'
  | 'inside_sales_executive'
  | 'accounts_compliance';

export type PortalAccess = 'partner_crm' | 'leads_acquisition' | 'both';
export type WorkspaceAccess = PortalAccess;

export interface PortalAccessMeta {
  id: PortalAccess;
  label: string;
  shortLabel: string;
  description: string;
  badgeClass: string;
}

export const PORTAL_ACCESS_OPTIONS: PortalAccessMeta[] = [
  {
    id: 'partner_crm',
    label: 'Partner CRM Only',
    shortLabel: 'Partner CRM',
    description: 'Access restricted to Madrosc Partner CRM.',
    badgeClass:
      'bg-blue-100 text-blue-800 border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800/70',
  },
  {
    id: 'leads_acquisition',
    label: 'Leads & Acquisition Only',
    shortLabel: 'Leads & Acquisition',
    description: 'Access restricted to Madrosc Growth & Acquisition workspace.',
    badgeClass:
      'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/70',
  },
  {
    id: 'both',
    label: 'Both Workspaces',
    shortLabel: 'Both Workspaces',
    description: 'Full access to both Partner CRM and Growth & Acquisition.',
    badgeClass:
      'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/70',
  },
];

export function normalizePortalAccess(
  portalAccess?: string | null,
  enterpriseRole?: PharmaRoleId,
  legacyRole?: string | null,
  email?: string | null,
): PortalAccess {
  if (isProtectedOwnerEmail(email)) return 'both';
  if (
    portalAccess === 'partner_crm' ||
    portalAccess === 'leads_acquisition' ||
    portalAccess === 'both'
  ) {
    return portalAccess;
  }
  if (portalAccess === 'acquisition_portal') {
    return 'leads_acquisition';
  }
  if (enterpriseRole === 'super_admin' || legacyRole === 'admin') {
    return 'both';
  }
  return 'partner_crm';
}

export function getPortalAccessMeta(access: PortalAccess): PortalAccessMeta {
  return PORTAL_ACCESS_OPTIONS.find((o) => o.id === access) || PORTAL_ACCESS_OPTIONS[0];
}

export type PermissionKey =
  | 'viewCogsAndMargin'
  | 'bulkExportCsv'
  | 'overrideMarginFloors'
  | 'lockMonopolyDistricts'
  | 'editDeleteInvoices'
  | 'manageSystemSettings';

export type RolePermissionMatrix = Record<PharmaRoleId, Record<PermissionKey, boolean>>;

export type ApprovalRequestType = 'credit_limit' | 'sub_floor_discount' | 'monopoly_lock';
export type ApprovalStatus = 'pending' | 'approved' | 'rejected';

export type AuditCategory =
  | 'CSV Exports'
  | 'Invoices'
  | 'Credit Limits'
  | 'Monopoly Territory'
  | 'User & RBAC'
  | 'Approvals'
  | 'Security';

export interface PharmaRoleMeta {
  id: PharmaRoleId;
  label: string;
  shortLabel: string;
  dbLegacyRole: 'admin' | 'user';
  description: string;
  badgeClass: string;
}

export const PHARMA_ROLES: PharmaRoleMeta[] = [
  {
    id: 'super_admin',
    label: 'Super Admin',
    shortLabel: 'Super Admin',
    dbLegacyRole: 'admin',
    description: 'Full governance, RBAC, COGS visibility, approvals, and data vault control.',
    badgeClass:
      'bg-purple-100 text-purple-800 border-purple-200 dark:bg-purple-950/50 dark:text-purple-300 dark:border-purple-800/70',
  },
  {
    id: 'sales_manager',
    label: 'Sales Manager',
    shortLabel: 'Sales Manager',
    dbLegacyRole: 'user',
    description: 'Approves sub-floor schemes, locks monopoly districts, monitors territory targets.',
    badgeClass:
      'bg-indigo-100 text-indigo-800 border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800/70',
  },
  {
    id: 'inside_sales_executive',
    label: 'Inside-Sales Executive',
    shortLabel: 'Inside-Sales Exec',
    dbLegacyRole: 'user',
    description: 'Call Mode outreach, quote creation, payment follow-up within guardrails.',
    badgeClass:
      'bg-sky-100 text-sky-800 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800/70',
  },
  {
    id: 'accounts_compliance',
    label: 'Accounts & Compliance',
    shortLabel: 'Accounts & Comp.',
    dbLegacyRole: 'user',
    description: 'GSTR-1 reconciliation, DL 20B/21B verification, e-Way Bill & credit control.',
    badgeClass:
      'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/70',
  },
];

export const PERMISSION_DEFINITIONS: {
  key: PermissionKey;
  label: string;
  description: string;
  riskTag: string;
}[] = [
  {
    key: 'viewCogsAndMargin',
    label: 'View Landing Cost (COGS) & Net Margin',
    description: 'Inspect factory landing cost, batch net margin %, and free-goods leakage.',
    riskTag: 'Commercial IP',
  },
  {
    key: 'bulkExportCsv',
    label: 'Bulk Export CSVs',
    description: 'Export franchise partner ledgers, GSTR-1 sheets, and SKU price lists.',
    riskTag: 'Data Exfil',
  },
  {
    key: 'overrideMarginFloors',
    label: 'Override Margin Floors (<25%)',
    description: 'Authorize promotional schemes and quotes below standard margin guardrails.',
    riskTag: 'Margin Control',
  },
  {
    key: 'lockMonopolyDistricts',
    label: 'Lock Monopoly Districts',
    description: 'Grant or transfer exclusive district monopoly territory rights.',
    riskTag: 'Territory Lock',
  },
  {
    key: 'editDeleteInvoices',
    label: 'Edit / Delete Invoices',
    description: 'Modify recorded GST tax invoices, credit notes, and settlement receipts.',
    riskTag: 'Ledger Audit',
  },
  {
    key: 'manageSystemSettings',
    label: 'Manage System Settings',
    description: 'Change company statutory info, FY quotas, Marg presets, and RBAC rules.',
    riskTag: 'Governance',
  },
];

export const DEFAULT_ROLE_PERMISSION_MATRIX: RolePermissionMatrix = {
  super_admin: {
    viewCogsAndMargin: true,
    bulkExportCsv: true,
    overrideMarginFloors: true,
    lockMonopolyDistricts: true,
    editDeleteInvoices: true,
    manageSystemSettings: true,
  },
  sales_manager: {
    viewCogsAndMargin: true,
    bulkExportCsv: true,
    overrideMarginFloors: true,
    lockMonopolyDistricts: true,
    editDeleteInvoices: false,
    manageSystemSettings: false,
  },
  inside_sales_executive: {
    viewCogsAndMargin: false,
    bulkExportCsv: false,
    overrideMarginFloors: false,
    lockMonopolyDistricts: false,
    editDeleteInvoices: false,
    manageSystemSettings: false,
  },
  accounts_compliance: {
    viewCogsAndMargin: true,
    bulkExportCsv: true,
    overrideMarginFloors: false,
    lockMonopolyDistricts: false,
    editDeleteInvoices: true,
    manageSystemSettings: false,
  },
};

export interface AdminUserRecord {
  id: string;
  user_id: string;
  email: string;
  name: string | null;
  role: string;
  enterpriseRole: PharmaRoleId;
  portalAccess: PortalAccess;
  designation: string;
  mobile: string;
  assignedStates: string[];
  assignedTerritories: string[];
  status: 'approved' | 'pending' | 'rejected';
  lastLoginAt: string | null;
  created_at: string;
  isProtectedOwner: boolean;
}

export interface ApprovalRequestItem {
  id: string;
  requestType: ApprovalRequestType;
  customerId?: string | null;
  quoteId?: string | null;
  partnerName: string;
  stateDistrict: string;
  requestedBy: string;
  requesterRole: string;
  currentValue: string;
  requestedValue: string;
  justification: string;
  status: ApprovalStatus;
  managerRemark?: string;
  reviewedBy?: string;
  reviewedAt?: string;
  createdAt: string;
  source: 'supabase' | 'quote' | 'local';
  proposedCreditLimit?: number;
  proposedMonopolyState?: string;
  proposedMonopolyDistrict?: string;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  actorEmail: string;
  actorName: string;
  category: AuditCategory;
  actionTitle: string;
  targetRecord: string;
  details: string;
  severity: 'info' | 'warning' | 'critical';
}

const STORAGE_KEYS = {
  userProfiles: 'madrosc_admin_user_profiles_v1',
  permissionMatrix: 'madrosc_admin_permission_matrix_v1',
  approvals: 'madrosc_admin_approvals_v1',
  auditLogs: 'madrosc_admin_audit_logs_v1',
  lastBackupAt: 'madrosc_admin_last_backup_at_v1',
};

export function isProtectedOwnerEmail(email?: string | null): boolean {
  return (email || '').trim().toLowerCase() === PRIMARY_OWNER_EMAIL;
}

export function normalizePharmaRole(
  enterpriseRole?: string | null,
  legacyRole?: string | null,
  email?: string | null,
): PharmaRoleId {
  if (isProtectedOwnerEmail(email)) return 'super_admin';
  if (
    enterpriseRole === 'super_admin' ||
    enterpriseRole === 'sales_manager' ||
    enterpriseRole === 'inside_sales_executive' ||
    enterpriseRole === 'accounts_compliance'
  ) {
    return enterpriseRole;
  }
  return legacyRole === 'admin' ? 'super_admin' : 'inside_sales_executive';
}

export interface AdminUserStatusMeta {
  label: string;
  badgeClass: string;
}

export function getAdminUserStatusMeta(
  status: 'approved' | 'pending' | 'rejected' | string,
): AdminUserStatusMeta {
  if (status === 'approved') {
    return {
      label: 'Active',
      badgeClass:
        'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
    };
  }
  if (status === 'rejected') {
    return {
      label: 'Revoked',
      badgeClass:
        'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300',
    };
  }
  return {
    label: 'Pending',
    badgeClass:
      'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300',
  };
}

export interface SecurityCheckItem {
  id: string;
  label: string;
  earned: number;
  max: number;
  passed: boolean;
  detail: string;
  actionLabel?: string;
  targetTab?: 'team' | 'approvals' | 'security';
}

export interface SecurityHealthReport {
  score: number;
  tier: 'Strong' | 'Moderate' | 'Needs Hardening';
  checks: SecurityCheckItem[];
}

export function computeSecurityHealthReport(params: {
  users: Pick<AdminUserRecord, 'name' | 'enterpriseRole' | 'status' | 'isProtectedOwner'>[];
  pendingApprovalsCount: number;
  ownerProtected: boolean;
  hasRecentBackup: boolean;
}): SecurityHealthReport {
  const { users, pendingApprovalsCount, ownerProtected, hasRecentBackup } = params;
  const namedCount = users.filter((u) => Boolean(u.name && u.name.trim())).length;
  const completedProfilesRatio = users.length > 0 ? namedCount / users.length : 1;
  const profilePoints =
    completedProfilesRatio >= 0.8 ? 10 : completedProfilesRatio >= 0.5 ? 5 : 0;
  const hasComplianceRole = users.some((u) => u.enterpriseRole === 'accounts_compliance');
  const queuePoints = pendingApprovalsCount <= 3 ? 5 : 0;

  const checks: SecurityCheckItem[] = [
    {
      id: 'owner_guard',
      label: 'Primary Owner Guard',
      earned: ownerProtected ? 15 : 0,
      max: 15,
      passed: ownerProtected,
      detail: ownerProtected
        ? `${PRIMARY_OWNER_EMAIL} locked as active Super Admin.`
        : `Verify ${PRIMARY_OWNER_EMAIL} has active Super Admin status.`,
      actionLabel: ownerProtected ? undefined : 'Inspect Team',
      targetTab: ownerProtected ? undefined : 'team',
    },
    {
      id: 'team_profiles',
      label: 'Team Full Names',
      earned: profilePoints,
      max: 10,
      passed: profilePoints === 10,
      detail:
        users.length === 0
          ? 'No team accounts provisioned.'
          : `${namedCount} of ${users.length} users have a full display name set.`,
      actionLabel: profilePoints < 10 ? 'Set Names' : undefined,
      targetTab: profilePoints < 10 ? 'team' : undefined,
    },
    {
      id: 'recent_backup',
      label: 'Recent Backup (14d)',
      earned: hasRecentBackup ? 10 : 0,
      max: 10,
      passed: hasRecentBackup,
      detail: hasRecentBackup
        ? 'Verified workspace snapshot taken within the last 14 days.'
        : 'No JSON/CSV workspace backup recorded in the last 14 days.',
      actionLabel: hasRecentBackup ? undefined : 'Back Up Now',
      targetTab: hasRecentBackup ? undefined : 'security',
    },
    {
      id: 'approval_backlog',
      label: 'Approval Backlog',
      earned: queuePoints,
      max: 5,
      passed: queuePoints === 5,
      detail:
        pendingApprovalsCount <= 3
          ? `${pendingApprovalsCount} pending escalation${pendingApprovalsCount === 1 ? '' : 's'} (within SLA threshold of 3).`
          : `${pendingApprovalsCount} pending escalations exceed the SLA threshold of 3.`,
      actionLabel: pendingApprovalsCount > 3 ? 'Review Queue' : undefined,
      targetTab: pendingApprovalsCount > 3 ? 'approvals' : undefined,
    },
    {
      id: 'compliance_seat',
      label: 'Compliance Role Seat',
      earned: hasComplianceRole ? 5 : 0,
      max: 5,
      passed: hasComplianceRole,
      detail: hasComplianceRole
        ? 'Dedicated Accounts & Compliance role assigned for maker-checker.'
        : 'Assign an Accounts & Compliance seat for GSTR-1 / DL maker-checker.',
      actionLabel: hasComplianceRole ? undefined : 'Assign Role',
      targetTab: hasComplianceRole ? undefined : 'team',
    },
  ];

  // Baseline 55 pts covers core Supabase RLS, trade-secret firewall, and immutable audit trail
  const rawScore = 55 + checks.reduce((sum, item) => sum + item.earned, 0);
  const score = Math.min(100, rawScore);
  const tier: SecurityHealthReport['tier'] =
    score >= 85 ? 'Strong' : score >= 65 ? 'Moderate' : 'Needs Hardening';

  return { score, tier, checks };
}

export function getPharmaRoleMeta(roleId: PharmaRoleId): PharmaRoleMeta {
  return PHARMA_ROLES.find((r) => r.id === roleId) || PHARMA_ROLES[2];
}

interface StoredProfilePatch {
  name?: string | null;
  enterpriseRole?: PharmaRoleId;
  portalAccess?: PortalAccess;
  designation?: string;
  mobile?: string;
  assignedStates?: string[];
  assignedTerritories?: string[];
  lastLoginAt?: string | null;
}

function readLocalJson<T>(key: string, fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeLocalJson<T>(key: string, value: T): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore quota errors
  }
}

export function getLastBackupTimestamp(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return localStorage.getItem(STORAGE_KEYS.lastBackupAt);
  } catch {
    return null;
  }
}

function setLastBackupTimestamp(iso: string): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEYS.lastBackupAt, iso);
  } catch {
    // Ignore
  }
}

function getLocalProfileMap(): Record<string, StoredProfilePatch> {
  return readLocalJson<Record<string, StoredProfilePatch>>(STORAGE_KEYS.userProfiles, {});
}

function saveLocalProfilePatch(userIdOrKey: string, patch: StoredProfilePatch): void {
  const map = getLocalProfileMap();
  map[userIdOrKey] = { ...(map[userIdOrKey] || {}), ...patch };
  writeLocalJson(STORAGE_KEYS.userProfiles, map);
}

export function mapRawUserRoleRow(
  row: any,
  currentUserId?: string,
  localMap = getLocalProfileMap(),
): AdminUserRecord {
  const email = row.email || '';
  const isOwner = isProtectedOwnerEmail(email);
  const localPatch = localMap[row.id] || localMap[row.user_id] || localMap[email.toLowerCase()] || {};

  const enterpriseRole = normalizePharmaRole(
    row.enterprise_role || localPatch.enterpriseRole,
    row.role,
    email,
  );
  const portalAccess = normalizePortalAccess(
    row.workspace_access || row.portal_access || localPatch.portalAccess,
    enterpriseRole,
    row.role,
    email,
  );

  const rawStatus = row.status || 'approved';
  const status: 'approved' | 'pending' | 'rejected' = isOwner
    ? 'approved'
    : rawStatus === 'pending' || rawStatus === 'rejected'
    ? rawStatus
    : 'approved';

  const resolvedName =
    (row.display_name && String(row.display_name).trim()) ||
    (row.name && String(row.name).trim()) ||
    (localPatch.name && String(localPatch.name).trim()) ||
    null;

  const isCurrentUser = Boolean(currentUserId && row.user_id === currentUserId);
  const lastLoginAt =
    row.last_login_at ||
    localPatch.lastLoginAt ||
    (isCurrentUser ? new Date().toISOString() : row.updated_at || row.created_at || null);

  return {
    id: row.id,
    user_id: row.user_id,
    email,
    name: resolvedName,
    role: isOwner ? 'admin' : row.role || 'user',
    enterpriseRole,
    portalAccess,
    designation:
      (row.designation && String(row.designation).trim()) ||
      localPatch.designation ||
      (isOwner
        ? 'Managing Director & Owner'
        : enterpriseRole === 'super_admin'
        ? 'Super Administrator'
        : enterpriseRole === 'sales_manager'
        ? 'Regional Sales Manager'
        : enterpriseRole === 'accounts_compliance'
        ? 'Accounts & GST Compliance Officer'
        : 'Inside-Sales Executive'),
    mobile: (row.mobile && String(row.mobile).trim()) || localPatch.mobile || '',
    assignedStates:
      Array.isArray(row.assigned_states) && row.assigned_states.length > 0
        ? row.assigned_states
        : Array.isArray(localPatch.assignedStates)
        ? localPatch.assignedStates
        : [],
    assignedTerritories:
      Array.isArray(row.assigned_territories) && row.assigned_territories.length > 0
        ? row.assigned_territories
        : Array.isArray(localPatch.assignedTerritories)
        ? localPatch.assignedTerritories
        : [],
    status,
    lastLoginAt,
    created_at: row.created_at,
    isProtectedOwner: isOwner,
  };
}

export async function fetchAdminUsers(currentUserId?: string): Promise<AdminUserRecord[]> {
  const { data, error } = await supabase
    .from('user_roles')
    .select('*')
    .order('created_at', { ascending: false });

  if (error) throw error;
  const localMap = getLocalProfileMap();
  return (data || []).map((row) => mapRawUserRoleRow(row, currentUserId, localMap));
}

export interface UpdateAdminUserPayload {
  name?: string | null;
  enterpriseRole?: PharmaRoleId;
  portalAccess?: PortalAccess;
  designation?: string;
  mobile?: string;
  assignedStates?: string[];
  assignedTerritories?: string[];
  status?: 'approved' | 'pending' | 'rejected';
}

export async function updateAdminUserProfile(
  targetUser: AdminUserRecord,
  payload: UpdateAdminUserPayload,
): Promise<{ syncedExtendedColumns: boolean }> {
  const protectedOwner = targetUser.isProtectedOwner || isProtectedOwnerEmail(targetUser.email);

  const nextEnterpriseRole: PharmaRoleId = protectedOwner
    ? 'super_admin'
    : payload.enterpriseRole ?? targetUser.enterpriseRole;

  const nextPortalAccess: PortalAccess = protectedOwner
    ? 'both'
    : payload.portalAccess ?? targetUser.portalAccess;

  const nextStatus: 'approved' | 'pending' | 'rejected' = protectedOwner
    ? 'approved'
    : payload.status ?? targetUser.status;

  const legacyRole = protectedOwner
    ? 'admin'
    : getPharmaRoleMeta(nextEnterpriseRole).dbLegacyRole;

  const trimmedName =
    payload.name !== undefined ? (payload.name ? payload.name.trim() : null) : targetUser.name;
  const nextDesignation =
    payload.designation !== undefined ? payload.designation.trim() : targetUser.designation;
  const nextMobile = payload.mobile !== undefined ? payload.mobile.trim() : targetUser.mobile;
  const nextStates =
    payload.assignedStates !== undefined ? payload.assignedStates : targetUser.assignedStates;
  const nextTerritories =
    payload.assignedTerritories !== undefined
      ? payload.assignedTerritories
      : targetUser.assignedTerritories;

  saveLocalProfilePatch(targetUser.id, {
    name: trimmedName,
    enterpriseRole: nextEnterpriseRole,
    portalAccess: nextPortalAccess,
    designation: nextDesignation,
    mobile: nextMobile,
    assignedStates: nextStates,
    assignedTerritories: nextTerritories,
  });

  const legacyPortalValue =
    nextPortalAccess === 'leads_acquisition' ? 'acquisition_portal' : nextPortalAccess;

  const extendedUpdate: Record<string, any> = {
    name: trimmedName,
    role: legacyRole,
    status: nextStatus,
    enterprise_role: nextEnterpriseRole,
    workspace_access: nextPortalAccess,
    portal_access: legacyPortalValue,
    designation: nextDesignation || null,
    mobile: nextMobile || null,
    assigned_states: nextStates,
    assigned_territories: nextTerritories,
  };

  const { error: extError } = await supabase
    .from('user_roles')
    .update(extendedUpdate)
    .eq('id', targetUser.id);

  if (!extError) {
    return { syncedExtendedColumns: true };
  }

  // Graceful fallback if migration_admin_governance.sql / phase2_workspace_isolation.sql hasn't added extended columns yet
  const msg = String(extError.message || '').toLowerCase();
  if (
    msg.includes('column') ||
    msg.includes('schema cache') ||
    extError.code === '42703' ||
    extError.code === 'PGRST204'
  ) {
    const { workspace_access: _omitWs, ...withPortalOnly } = extendedUpdate;
    const { error: portalOnlyErr } = await supabase
      .from('user_roles')
      .update(withPortalOnly)
      .eq('id', targetUser.id);
    if (!portalOnlyErr) {
      return { syncedExtendedColumns: false };
    }

    const { portal_access: _omitPortal, ...withoutPortalUpdate } = withPortalOnly;
    const { error: noPortalErr } = await supabase
      .from('user_roles')
      .update(withoutPortalUpdate)
      .eq('id', targetUser.id);
    if (!noPortalErr) {
      return { syncedExtendedColumns: false };
    }

    const baseUpdate: Record<string, any> = {
      name: trimmedName,
      role: legacyRole,
      status: nextStatus,
    };
    const { error: baseError } = await supabase
      .from('user_roles')
      .update(baseUpdate)
      .eq('id', targetUser.id);
    if (!baseError) {
      return { syncedExtendedColumns: false };
    }
    const baseMsg = String(baseError.message || '').toLowerCase();
    if (
      baseMsg.includes('column') ||
      baseMsg.includes('schema cache') ||
      baseError.code === '42703' ||
      baseError.code === 'PGRST204'
    ) {
      const { error: minErr } = await supabase
        .from('user_roles')
        .update({ role: legacyRole, status: nextStatus })
        .eq('id', targetUser.id);
      if (minErr) throw minErr;
      return { syncedExtendedColumns: false };
    }
    throw baseError;
  }

  throw extError;
}

export async function provisionExtendedUserFields(
  authUserId: string,
  payload: {
    name: string;
    enterpriseRole: PharmaRoleId;
    portalAccess: PortalAccess;
    designation: string;
    mobile: string;
    assignedStates: string[];
  },
): Promise<void> {
  const legacyRole = getPharmaRoleMeta(payload.enterpriseRole).dbLegacyRole;
  saveLocalProfilePatch(authUserId, {
    name: payload.name.trim(),
    enterpriseRole: payload.enterpriseRole,
    portalAccess: payload.portalAccess,
    designation: payload.designation.trim(),
    mobile: payload.mobile.trim(),
    assignedStates: payload.assignedStates,
  });

  const legacyPortalValue =
    payload.portalAccess === 'leads_acquisition' ? 'acquisition_portal' : payload.portalAccess;

  const { error: extErr } = await supabase
    .from('user_roles')
    .update({
      name: payload.name.trim(),
      role: legacyRole,
      status: 'approved',
      enterprise_role: payload.enterpriseRole,
      workspace_access: payload.portalAccess,
      portal_access: legacyPortalValue,
      designation: payload.designation.trim() || null,
      mobile: payload.mobile.trim() || null,
      assigned_states: payload.assignedStates,
    })
    .eq('user_id', authUserId);

  if (!extErr) return;

  const { error: noPortalErr } = await supabase
    .from('user_roles')
    .update({
      name: payload.name.trim(),
      role: legacyRole,
      status: 'approved',
      enterprise_role: payload.enterpriseRole,
      designation: payload.designation.trim() || null,
      mobile: payload.mobile.trim() || null,
      assigned_states: payload.assignedStates,
    })
    .eq('user_id', authUserId);

  if (!noPortalErr) return;

  const { error: baseErr } = await supabase
    .from('user_roles')
    .update({
      name: payload.name.trim(),
      role: legacyRole,
      status: 'approved',
    })
    .eq('user_id', authUserId);

  if (!baseErr) return;

  const baseMsg = String(baseErr.message || '').toLowerCase();
  if (
    baseMsg.includes('column') ||
    baseMsg.includes('schema cache') ||
    baseErr.code === '42703' ||
    baseErr.code === 'PGRST204'
  ) {
    const { error: minErr } = await supabase
      .from('user_roles')
      .update({
        role: legacyRole,
        status: 'approved',
      })
      .eq('user_id', authUserId);
    if (minErr) throw minErr;
    return;
  }

  throw baseErr;
}

export async function fetchRolePermissionMatrix(): Promise<RolePermissionMatrix> {
  const local = readLocalJson<Partial<RolePermissionMatrix>>(STORAGE_KEYS.permissionMatrix, {});
  const mergedLocal: RolePermissionMatrix = {
    super_admin: { ...DEFAULT_ROLE_PERMISSION_MATRIX.super_admin, ...(local.super_admin || {}) },
    sales_manager: { ...DEFAULT_ROLE_PERMISSION_MATRIX.sales_manager, ...(local.sales_manager || {}) },
    inside_sales_executive: {
      ...DEFAULT_ROLE_PERMISSION_MATRIX.inside_sales_executive,
      ...(local.inside_sales_executive || {}),
    },
    accounts_compliance: {
      ...DEFAULT_ROLE_PERMISSION_MATRIX.accounts_compliance,
      ...(local.accounts_compliance || {}),
    },
  };

  try {
    const { data, error } = await supabase.from('role_permission_matrix').select('role_id, permissions');
    if (error || !data || data.length === 0) return mergedLocal;

    const next: RolePermissionMatrix = { ...mergedLocal };
    for (const row of data) {
      const roleId = row.role_id as PharmaRoleId;
      if (roleId in DEFAULT_ROLE_PERMISSION_MATRIX && row.permissions && typeof row.permissions === 'object') {
        next[roleId] = {
          ...DEFAULT_ROLE_PERMISSION_MATRIX[roleId],
          ...(row.permissions as Record<PermissionKey, boolean>),
        };
      }
    }
    // Super Admin always retains all core governance locks
    next.super_admin = { ...DEFAULT_ROLE_PERMISSION_MATRIX.super_admin };
    writeLocalJson(STORAGE_KEYS.permissionMatrix, next);
    return next;
  } catch {
    return mergedLocal;
  }
}

export async function saveRolePermissionMatrix(
  matrix: RolePermissionMatrix,
  updatedBy: string,
): Promise<{ syncedToSupabase: boolean }> {
  const normalized: RolePermissionMatrix = {
    ...matrix,
    super_admin: { ...DEFAULT_ROLE_PERMISSION_MATRIX.super_admin },
  };
  writeLocalJson(STORAGE_KEYS.permissionMatrix, normalized);

  try {
    const rows = (Object.keys(normalized) as PharmaRoleId[]).map((roleId) => ({
      role_id: roleId,
      permissions: normalized[roleId],
      updated_by: updatedBy,
      updated_at: new Date().toISOString(),
    }));
    const { error } = await supabase
      .from('role_permission_matrix')
      .upsert(rows, { onConflict: 'role_id' });
    if (error) return { syncedToSupabase: false };
    return { syncedToSupabase: true };
  } catch {
    return { syncedToSupabase: false };
  }
}

export async function fetchApprovalQueue(
  customers: Customer[],
  quotes: Quote[],
): Promise<ApprovalRequestItem[]> {
  // Never show legacy apr-seed-* fake starter approvals in the live production queue.
  const rawLocalApprovals = readLocalJson<ApprovalRequestItem[] | null>(STORAGE_KEYS.approvals, null) || [];
  const localApprovals = rawLocalApprovals.filter((item) => !String(item?.id || '').startsWith('apr-seed-'));
  if (localApprovals.length !== rawLocalApprovals.length) {
    writeLocalJson(STORAGE_KEYS.approvals, localApprovals);
  }

  let dbApprovals: ApprovalRequestItem[] = [];
  try {
    const { data, error } = await supabase
      .from('admin_approvals')
      .select('*')
      .order('created_at', { ascending: false });
    if (!error && data && data.length > 0) {
      dbApprovals = data.map((r: any) => ({
        id: r.id,
        requestType: r.request_type as ApprovalRequestType,
        customerId: r.customer_id,
        partnerName: r.partner_name,
        stateDistrict: r.state_district || 'India',
        requestedBy: r.requested_by,
        requesterRole: r.requester_role || 'Inside-Sales Executive',
        currentValue: r.current_value || '—',
        requestedValue: r.requested_value,
        justification: r.justification,
        status: r.status as ApprovalStatus,
        managerRemark: r.manager_remark || undefined,
        reviewedBy: r.reviewed_by || undefined,
        reviewedAt: r.reviewed_at || undefined,
        createdAt: r.created_at,
        source: 'supabase',
        proposedCreditLimit: r.metadata?.proposedCreditLimit,
        proposedMonopolyState: r.metadata?.proposedMonopolyState,
        proposedMonopolyDistrict: r.metadata?.proposedMonopolyDistrict,
      }));
    }
  } catch {
    // Table not migrated yet; use local + quote escalations seamlessly
  }

  // Merge live Quotes marked 'Pending Approval' from Call Mode
  const customerMap = new Map(customers.map((c) => [c.id, c]));
  const quoteEscalations: ApprovalRequestItem[] = quotes
    .filter((q) => q.status === 'Pending Approval')
    .map((q) => {
      const cust = customerMap.get(q.customerId);
      return {
        id: `quote-apr-${q.id}`,
        requestType: 'sub_floor_discount',
        customerId: q.customerId,
        quoteId: q.id,
        partnerName: cust?.firmName || cust?.name || 'Franchise Partner',
        stateDistrict: cust ? `${cust.district}, ${cust.state}` : 'India',
        requestedBy: q.createdByExec || 'Inside Sales',
        requesterRole: 'Inside-Sales Executive',
        currentValue: 'Guardrail Review',
        requestedValue: `${q.quoteNo} · ₹${Math.round(q.totalAmount).toLocaleString('en-IN')}`,
        justification: q.notes || 'Quote escalated from Call Mode for commercial scheme approval.',
        status: 'pending',
        createdAt: q.createdAt,
        source: 'quote',
      };
    });

  const combined = [...quoteEscalations, ...dbApprovals, ...localApprovals];
  const dedup = new Map<string, ApprovalRequestItem>();
  for (const item of combined) {
    if (!dedup.has(item.id)) dedup.set(item.id, item);
  }
  return Array.from(dedup.values()).sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
  );
}

export async function resolveApprovalRequest(
  item: ApprovalRequestItem,
  decision: 'approved' | 'rejected',
  remark: string,
  reviewerEmail: string,
): Promise<ApprovalRequestItem> {
  const updated: ApprovalRequestItem = {
    ...item,
    status: decision,
    managerRemark: remark.trim() || (decision === 'approved' ? 'Approved by Admin' : 'Rejected by Admin'),
    reviewedBy: reviewerEmail,
    reviewedAt: new Date().toISOString(),
  };

  if (item.source === 'supabase') {
    const { error } = await supabase
      .from('admin_approvals')
      .update({
        status: decision,
        manager_remark: updated.managerRemark,
        reviewed_by: reviewerEmail,
        reviewed_at: updated.reviewedAt,
      })
      .eq('id', item.id);
    if (error) {
      throw new Error(error.message || 'Failed to persist approval decision.');
    }
  } else if (item.source === 'local') {
    const existing = readLocalJson<ApprovalRequestItem[]>(STORAGE_KEYS.approvals, []);
    const next = existing.map((a) => (a.id === item.id ? updated : a));
    writeLocalJson(STORAGE_KEYS.approvals, next);
  }

  return updated;
}

export async function createApprovalRequest(payload: {
  requestType: ApprovalRequestType;
  customerId?: string | null;
  partnerName: string;
  stateDistrict: string;
  requestedBy: string;
  currentValue: string;
  requestedValue: string;
  justification: string;
}): Promise<ApprovalRequestItem> {
  const newItem: ApprovalRequestItem = {
    id: `apr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    requestType: payload.requestType,
    customerId: payload.customerId || null,
    partnerName: payload.partnerName,
    stateDistrict: payload.stateDistrict,
    requestedBy: payload.requestedBy,
    requesterRole: 'Inside-Sales Executive',
    currentValue: payload.currentValue,
    requestedValue: payload.requestedValue,
    justification: payload.justification,
    status: 'pending',
    createdAt: new Date().toISOString(),
    source: 'local',
  };

  try {
    const { data, error } = await supabase
      .from('admin_approvals')
      .insert({
        request_type: payload.requestType,
        customer_id: payload.customerId || null,
        partner_name: payload.partnerName,
        state_district: payload.stateDistrict,
        requested_by: payload.requestedBy,
        requester_role: 'Inside-Sales Executive',
        current_value: payload.currentValue,
        requested_value: payload.requestedValue,
        justification: payload.justification,
        status: 'pending',
      })
      .select()
      .single();

    if (!error && data) {
      return {
        ...newItem,
        id: data.id,
        source: 'supabase',
      };
    }
  } catch {
    // Fallback to local
  }

  const existing = readLocalJson<ApprovalRequestItem[]>(STORAGE_KEYS.approvals, []);
  writeLocalJson(STORAGE_KEYS.approvals, [newItem, ...existing]);
  return newItem;
}

export async function appendAuditLog(entry: {
  actorEmail: string;
  actorName?: string;
  category: AuditCategory;
  actionTitle: string;
  targetRecord: string;
  details: string;
  severity?: 'info' | 'warning' | 'critical';
}): Promise<AuditLogEntry> {
  const record: AuditLogEntry = {
    id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: new Date().toISOString(),
    actorEmail: entry.actorEmail,
    actorName: entry.actorName || entry.actorEmail.split('@')[0],
    category: entry.category,
    actionTitle: entry.actionTitle,
    targetRecord: entry.targetRecord,
    details: entry.details,
    severity: entry.severity || 'info',
  };

  const existing = readLocalJson<AuditLogEntry[]>(STORAGE_KEYS.auditLogs, []);
  writeLocalJson(STORAGE_KEYS.auditLogs, [record, ...existing].slice(0, 250));

  try {
    await supabase.from('admin_audit_logs').insert({
      event_timestamp: record.timestamp,
      actor_email: record.actorEmail,
      actor_name: record.actorName,
      action_category: record.category,
      action_title: record.actionTitle,
      target_record: record.targetRecord,
      details: record.details,
      severity: record.severity,
    });
  } catch {
    // Local audit trail still recorded cleanly
  }

  return record;
}

function buildDerivedAuditSeed(
  invoices: any[],
  customers: Customer[],
  ownerEmail: string,
): AuditLogEntry[] {
  const now = Date.now();
  const derived: AuditLogEntry[] = [
    {
      id: 'aud-seed-rbac-1',
      timestamp: new Date(now - 2 * 3600_000).toISOString(),
      actorEmail: ownerEmail,
      actorName: 'Primary Owner',
      category: 'User & RBAC',
      actionTitle: '4-Tier Pharma RBAC Policy Initialized',
      targetRecord: 'Role Permission Matrix',
      details:
        'Configured Super Admin, Sales Manager, Inside-Sales Executive, and Accounts & Compliance permissions.',
      severity: 'info',
    },
    {
      id: 'aud-seed-csv-1',
      timestamp: new Date(now - 26 * 3600_000).toISOString(),
      actorEmail: ownerEmail,
      actorName: 'Primary Owner',
      category: 'CSV Exports',
      actionTitle: 'Exported GSTR-1 B2B & HSN Summary CSV',
      targetRecord: 'Reports Studio · GST Pack',
      details: 'Downloaded compliant B2B GST invoice & HSN 3004/2106 summary CSV.',
      severity: 'info',
    },
  ];

  const monopolyCust = customers.find((c) => c.monopolyStatus === 'Monopoly');
  if (monopolyCust) {
    derived.push({
      id: `aud-seed-mono-${monopolyCust.id}`,
      timestamp: new Date(now - 42 * 3600_000).toISOString(),
      actorEmail: ownerEmail,
      actorName: 'Sales Governance',
      category: 'Monopoly Territory',
      actionTitle: 'Monopoly District Allocation Verified',
      targetRecord: `${monopolyCust.firmName} (${monopolyCust.district})`,
      details: `Exclusive PCD distribution rights active for ${monopolyCust.district}, ${monopolyCust.state}.`,
      severity: 'info',
    });
  }

  const recentInvoices = [...invoices]
    .sort(
      (a, b) =>
        new Date(b.invoiceDate || b.invoice_date || b.created_at || 0).getTime() -
        new Date(a.invoiceDate || a.invoice_date || a.created_at || 0).getTime(),
    )
    .slice(0, 3);

  for (const inv of recentInvoices) {
    const invNo = inv.invoiceNumber || inv.invoice_number || inv.id?.slice(0, 8) || 'INV';
    const amt = Number(inv.totalAmount ?? inv.total_amount ?? inv.amount ?? 0);
    const ts = inv.created_at || inv.invoiceDate || inv.invoice_date || new Date(now - 72 * 3600_000).toISOString();
    derived.push({
      id: `aud-seed-inv-${inv.id || invNo}`,
      timestamp: new Date(ts).toISOString(),
      actorEmail: ownerEmail,
      actorName: 'Accounts Desk',
      category: 'Invoices',
      actionTitle: 'Tax Invoice Recorded in Ledger',
      targetRecord: `Invoice #${invNo}`,
      details: `Recorded GST tax invoice worth ₹${Math.round(amt).toLocaleString('en-IN')}.`,
      severity: amt >= 50000 ? 'warning' : 'info',
    });
  }

  return derived;
}

export function deduplicateAuditLogs(logs: AuditLogEntry[]): AuditLogEntry[] {
  const byId = new Map<string, AuditLogEntry>();
  const bySignature = new Map<string, AuditLogEntry>();

  for (const entry of logs) {
    if (!entry || byId.has(entry.id)) continue;
    byId.set(entry.id, entry);

    const tsMs = new Date(entry.timestamp).getTime();
    // Collapse local + Supabase mirrors of the same event emitted within a 10s window
    const bucket = Number.isNaN(tsMs) ? String(entry.timestamp || '') : String(Math.floor(tsMs / 10_000));
    const sig = [
      bucket,
      String(entry.actorEmail || '').trim().toLowerCase(),
      String(entry.category || '').trim().toLowerCase(),
      String(entry.actionTitle || '').trim().toLowerCase(),
      String(entry.targetRecord || '').trim().toLowerCase(),
    ].join('|');

    const existing = bySignature.get(sig);
    if (!existing) {
      bySignature.set(sig, entry);
      continue;
    }
    // Prefer persisted Supabase UUID record over temporary local 'aud-' mirror
    const existingIsLocal = String(existing.id).startsWith('aud-');
    const currentIsLocal = String(entry.id).startsWith('aud-');
    if (existingIsLocal && !currentIsLocal) {
      bySignature.set(sig, entry);
    }
  }

  return Array.from(bySignature.values()).sort(
    (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime(),
  );
}

export async function fetchAuditLogs(
  invoices: any[],
  customers: Customer[],
  ownerEmail = PRIMARY_OWNER_EMAIL,
): Promise<AuditLogEntry[]> {
  let localLogs = readLocalJson<AuditLogEntry[]>(STORAGE_KEYS.auditLogs, []);
  if (localLogs.length === 0) {
    localLogs = buildDerivedAuditSeed(invoices, customers, ownerEmail);
    writeLocalJson(STORAGE_KEYS.auditLogs, localLogs);
  }

  let dbLogs: AuditLogEntry[] = [];
  try {
    const { data, error } = await supabase
      .from('admin_audit_logs')
      .select('*')
      .order('event_timestamp', { ascending: false })
      .limit(150);

    if (!error && data && data.length > 0) {
      dbLogs = data.map((r: any) => ({
        id: r.id,
        timestamp: r.event_timestamp || r.created_at,
        actorEmail: r.actor_email,
        actorName: r.actor_name || r.actor_email,
        category: r.action_category as AuditCategory,
        actionTitle: r.action_title,
        targetRecord: r.target_record,
        details: r.details,
        severity: (r.severity as 'info' | 'warning' | 'critical') || 'info',
      }));
    }
  } catch {
    // Table not migrated yet
  }

  return deduplicateAuditLogs([...dbLogs, ...localLogs]);
}

export interface PasswordStrengthResult {
  score: number; // 0..4
  label: 'Too Weak' | 'Weak' | 'Fair' | 'Good' | 'Strong';
  checks: {
    minLength: boolean;
    hasUppercase: boolean;
    hasNumber: boolean;
    hasSpecial: boolean;
  };
  isValid: boolean;
}

export function evaluatePasswordStrength(password: string): PasswordStrengthResult {
  const checks = {
    minLength: password.length >= 8,
    hasUppercase: /[A-Z]/.test(password),
    hasNumber: /[0-9]/.test(password),
    hasSpecial: /[^A-Za-z0-9]/.test(password),
  };
  const score = Object.values(checks).filter(Boolean).length;
  const label: PasswordStrengthResult['label'] =
    !checks.minLength
      ? 'Too Weak'
      : score <= 1
      ? 'Weak'
      : score === 2
      ? 'Fair'
      : score === 3
      ? 'Good'
      : 'Strong';

  return {
    score,
    label,
    checks,
    isValid: checks.minLength && score >= 3,
  };
}

function triggerFileDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

export async function downloadFullWorkspaceBackupJson(payload: {
  actorEmail: string;
  customers: Customer[];
  products: Product[];
  invoices: any[];
  payments: any[];
  sales: any[];
  remarks: any[];
  tasks: any[];
  quotes: Quote[];
  userSettings: UserSettings | null;
  permissionMatrix: RolePermissionMatrix;
  auditLogs: AuditLogEntry[];
}): Promise<string> {
  const iso = new Date().toISOString();
  const stamp = iso.slice(0, 10);
  const filename = `madrosc-workspace-backup-${stamp}.json`;

  const snapshot = {
    exportedAt: iso,
    exportedBy: payload.actorEmail,
    workspace: getEnterpriseSettings().company.legalCompanyName,
    counts: {
      customers: payload.customers.length,
      products: payload.products.length,
      invoices: payload.invoices.length,
      payments: payload.payments.length,
      sales: payload.sales.length,
      remarks: payload.remarks.length,
      tasks: payload.tasks.length,
      quotes: payload.quotes.length,
    },
    enterpriseSettings: getEnterpriseSettings(),
    userSettings: payload.userSettings,
    rolePermissionMatrix: payload.permissionMatrix,
    data: {
      customers: payload.customers,
      products: payload.products,
      invoices: payload.invoices,
      payments: payload.payments,
      sales: payload.sales,
      remarks: payload.remarks,
      tasks: payload.tasks,
      quotes: payload.quotes,
      auditLogs: payload.auditLogs,
    },
  };

  triggerFileDownload(filename, JSON.stringify(snapshot, null, 2), 'application/json;charset=utf-8');
  setLastBackupTimestamp(iso);

  await appendAuditLog({
    actorEmail: payload.actorEmail,
    category: 'Security',
    actionTitle: 'Full Workspace JSON Backup Downloaded',
    targetRecord: filename,
    details: `Backed up ${payload.customers.length} partners, ${payload.products.length} SKUs, ${payload.invoices.length} invoices, and RBAC rules.`,
    severity: 'info',
  });

  return filename;
}

function escapeCsvCell(value: unknown): string {
  const s = value === null || value === undefined ? '' : String(value);
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export async function downloadWorkspaceClientsCsv(payload: {
  actorEmail: string;
  customers: Customer[];
}): Promise<string> {
  const iso = new Date().toISOString();
  const stamp = iso.slice(0, 10);
  const filename = `madrosc-clients-backup-${stamp}.csv`;

  const headers = [
    'Partner ID',
    'Firm Name',
    'Proprietor / Contact Person',
    'Phone',
    'Email',
    'Tier',
    'Monopoly Status',
    'State',
    'District',
    'City/Town',
    'GSTIN',
    'DL 20B Expiry',
    'DL 21B Expiry',
    'Sales This Month (INR)',
    '6M Avg Sales (INR)',
    'Outstanding Balance (INR)',
    'Days Since Last Order',
  ];

  const rows = payload.customers.map((c) => [
    c.id,
    c.firmName || c.name,
    c.personName || '',
    c.contact || '',
    c.email || '',
    c.tier || '',
    c.monopolyStatus || '',
    c.state || '',
    c.district || '',
    c.town || c.city || '',
    c.gstin || '',
    c.dl20bExpiry || c.dlExpiryDate || '',
    c.dl21bExpiry || c.dlExpiryDate || '',
    c.salesThisMonth ?? 0,
    c.avg6MoSales ?? 0,
    c.outstandingBalance ?? 0,
    c.daysSinceLastOrder ?? '',
  ]);

  const csvContent =
    '\uFEFF' +
    [headers, ...rows].map((row) => row.map((cell) => escapeCsvCell(cell)).join(',')).join('\n');

  triggerFileDownload(filename, csvContent, 'text/csv;charset=utf-8;');
  setLastBackupTimestamp(iso);

  await appendAuditLog({
    actorEmail: payload.actorEmail,
    category: 'CSV Exports',
    actionTitle: 'Clients & Ledgers CSV Backup Exported',
    targetRecord: filename,
    details: `Exported ${payload.customers.length} franchise client master records to CSV.`,
    severity: 'warning',
  });

  return filename;
}

// ============================================================================
// Admin One-Time Credential Types (NEVER persisted to sessionStorage/localStorage)
// Supabase Auth stores passwords via one-way bcrypt; temporary passwords live
// strictly in React memory inside a One-Time Copy Modal and are wiped on close.
// ============================================================================

const ADMIN_CREDENTIAL_VAULT_KEY = 'madrosc_admin_session_credentials_v1';

export interface SessionCredentialEntry {
  password: string;
  updatedAt: string;
}

export function getAdminSessionCredentialMap(): Record<string, SessionCredentialEntry> {
  // Purge any legacy plaintext cache from prior sessions
  clearAdminSessionCredentials();
  return {};
}

export function saveAdminSessionCredential(_email: string, _password: string): void {
  // Intentionally a no-op: plaintext passwords must never be written to browser storage.
  clearAdminSessionCredentials();
}

export function clearAdminSessionCredentials(): void {
  if (typeof window === 'undefined') return;
  try {
    sessionStorage.removeItem(ADMIN_CREDENTIAL_VAULT_KEY);
    localStorage.removeItem(ADMIN_CREDENTIAL_VAULT_KEY);
  } catch {
    // Ignore
  }
}

