import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeftRight,
  Check,
  ClipboardCheck,
  Copy,
  DatabaseBackup,
  Eye,
  EyeOff,
  FolderKanban,
  History,
  KeyRound,
  Lock,
  Megaphone,
  RefreshCw,
  Shield,
  ShieldCheck,
  ShieldOff,
  SlidersHorizontal,
  Swords,
  Target,
  UserPlus,
  Users,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import {
  clearAdminSessionCredentials,
  type AdminUserRecord,
  appendAuditLog,
  type ApprovalRequestItem,
  type ApprovalRequestType,
  type AuditCategory,
  type AuditLogEntry,
  createApprovalRequest,
  DEFAULT_ROLE_PERMISSION_MATRIX,
  downloadFullWorkspaceBackupJson,
  downloadWorkspaceClientsCsv,
  fetchAdminUsers,
  fetchAuditLogs,
  fetchApprovalQueue,
  fetchRolePermissionMatrix,
  getLastBackupTimestamp,
  getPharmaRoleMeta,
  getPortalAccessMeta,
  isProtectedOwnerEmail,
  type PharmaRoleId,
  type PortalAccess,
  PRIMARY_OWNER_EMAIL,
  provisionExtendedUserFields,
  resolveApprovalRequest,
  type RolePermissionMatrix,
  saveRolePermissionMatrix,
  type SessionCredentialEntry,
  type UpdateAdminUserPayload,
  updateAdminUserProfile,
} from '../../lib/adminGovernance';
import { supabase } from '../../lib/supabase';
import { supabaseSecondary } from '../../lib/supabase-secondary';
import { AdminKpiStrip } from './AdminKpiStrip';
import { ApprovalsQueueTab } from './ApprovalsQueueTab';
import { AuditLogsTab } from './AuditLogsTab';
import { DataVaultSecurityTab } from './DataVaultSecurityTab';
import { RolePermissionMatrixTab } from './RolePermissionMatrixTab';
import { TeamAccessTab } from './TeamAccessTab';
import { UserPermissionsDrawer } from './UserPermissionsDrawer';
import { OffboardUserModal } from './OffboardUserModal';
import { CompanyPitchAssetsTab } from './CompanyPitchAssetsTab';
import { BattlecardsManagerTab } from './BattlecardsManagerTab';
import { CollateralVaultManagerTab } from './CollateralVaultManagerTab';
import { AcquisitionTargetsTab } from './AcquisitionTargetsTab';
import { YearlyIncentiveSlabsSection } from './YearlyIncentiveSlabsSection';
import { RateApprovalsQueuePanel } from '../leads/RateApprovalsQueuePanel';

type AdminTabId =
  | 'team'
  | 'matrix'
  | 'approvals'
  | 'targets'
  | 'usps'
  | 'battlecards'
  | 'collaterals'
  | 'audit'
  | 'security';

const TABS: {
  id: AdminTabId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'team', label: 'Team & Access', icon: Users },
  { id: 'matrix', label: 'Role Permission Matrix', icon: SlidersHorizontal },
  { id: 'approvals', label: 'Approvals Queue', icon: ClipboardCheck },
  { id: 'targets', label: 'Acquisition Targets', icon: Target },
  { id: 'usps', label: 'Schemes, Offers & Incentives', icon: Megaphone },
  { id: 'battlecards', label: 'Objection Battlecards', icon: Swords },
  { id: 'collaterals', label: 'Collateral Vault', icon: FolderKanban },
  { id: 'audit', label: 'Audit & Security Logs', icon: History },
  { id: 'security', label: 'Data Vault & Security', icon: DatabaseBackup },
];

const AdminPanel: React.FC = () => {
  const { userRole, user: currentUser, session, selectWorkspace, workspaceAccess } = useAuth();
  const navigate = useNavigate();
  const {
    customers,
    products,
    invoices,
    allPayments,
    sales,
    remarks,
    tasks,
    quotes,
    userSettings,
    updateCustomer,
    updateQuoteStatus,
    deleteAllCustomers,
  } = useApp();
  const { addToast } = useToast();

  const [searchParams] = useSearchParams();
  const initialTab = (searchParams.get('tab') as AdminTabId) || 'team';
  const [activeTab, setActiveTab] = useState<AdminTabId>(
    TABS.some((t) => t.id === initialTab) ? initialTab : 'team',
  );

  useEffect(() => {
    const t = searchParams.get('tab') as AdminTabId | null;
    if (t && TABS.some((tab) => tab.id === t)) {
      setActiveTab(t);
    }
  }, [searchParams]);
  const [users, setUsers] = useState<AdminUserRecord[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(true);
  const [actionLoadingId, setActionLoadingId] = useState<string | null>(null);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [isAddUserOpen, setIsAddUserOpen] = useState(false);
  const [permissionsTargetUser, setPermissionsTargetUser] = useState<AdminUserRecord | null>(null);
  const [offboardTargetUser, setOffboardTargetUser] = useState<AdminUserRecord | null>(null);
  const [sessionCredentials, setSessionCredentials] = useState<
    Record<string, SessionCredentialEntry>
  >({});
  // One-time in-memory password copy modal (never written to sessionStorage/localStorage)
  const [oneTimePwdModal, setOneTimePwdModal] = useState<{
    title: string;
    email: string;
    password: string;
  } | null>(null);
  const [oneTimePwdVisible, setOneTimePwdVisible] = useState(false);
  const [oneTimePwdCopied, setOneTimePwdCopied] = useState(false);

  // Purge any legacy plaintext credentials stored by older versions
  useEffect(() => {
    clearAdminSessionCredentials();
  }, []);

  const [matrix, setMatrix] = useState<RolePermissionMatrix>(DEFAULT_ROLE_PERMISSION_MATRIX);
  const [approvals, setApprovals] = useState<ApprovalRequestItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [auditCategoryFilter, setAuditCategoryFilter] = useState<'All' | AuditCategory>('All');
  const [lastBackupAt, setLastBackupAt] = useState<string | null>(() => getLastBackupTimestamp());

  const actorEmail = currentUser?.email || PRIMARY_OWNER_EMAIL;
  const hasAdminAccess =
    userRole === 'admin' || isProtectedOwnerEmail(currentUser?.email);

  const loadGovernanceData = useCallback(async () => {
    if (!hasAdminAccess) return;
    setLoadingUsers(true);
    setFetchError(null);
    try {
      const [usersRes, matrixRes, approvalsRes, logsRes] = await Promise.all([
        fetchAdminUsers(currentUser?.id),
        fetchRolePermissionMatrix(),
        fetchApprovalQueue(customers, quotes),
        fetchAuditLogs(invoices, customers, actorEmail),
      ]);
      setUsers(usersRes);
      setMatrix(matrixRes);
      setApprovals(approvalsRes);
      setAuditLogs(logsRes);
    } catch (err: any) {
      console.error(err);
      setFetchError(err?.message || 'Failed to load admin governance workspace');
    } finally {
      setLoadingUsers(false);
    }
  }, [hasAdminAccess, currentUser?.id, customers, quotes, invoices, actorEmail]);

  useEffect(() => {
    void loadGovernanceData();
  }, [loadGovernanceData]);

  // Computed KPI Metrics
  const kpis = useMemo(() => {
    const activeSeats = users.filter((u) => u.status === 'approved').length;
    const totalSeats = users.length;
    const pendingUsers = users.filter((u) => u.status === 'pending').length;
    const pendingApprovals = approvals.filter((a) => a.status === 'pending').length;

    const sevenDaysAgo = Date.now() - 7 * 24 * 3600_000;
    const csvExports7d = auditLogs.filter((l) => {
      if (l.category !== 'CSV Exports') return false;
      const ts = new Date(l.timestamp).getTime();
      return !Number.isNaN(ts) && ts >= sevenDaysAgo;
    }).length;

    const ownerRecord = users.find((u) => u.isProtectedOwner);
    const ownerProtected = ownerRecord
      ? ownerRecord.status === 'approved' && ownerRecord.enterpriseRole === 'super_admin'
      : isProtectedOwnerEmail(currentUser?.email);

    const completedProfilesRatio =
      users.length > 0 ? users.filter((u) => Boolean(u.name)).length / users.length : 1;

    const hasRecentBackup = Boolean(
      lastBackupAt && Date.now() - new Date(lastBackupAt).getTime() <= 14 * 24 * 3600_000,
    );

    let score = 55;
    if (ownerProtected) score += 15;
    if (completedProfilesRatio >= 0.8) score += 10;
    else if (completedProfilesRatio >= 0.5) score += 5;
    if (hasRecentBackup) score += 10;
    if (pendingApprovals <= 3) score += 5;
    if (users.some((u) => u.enterpriseRole === 'accounts_compliance')) score += 5;

    return {
      activeSeats,
      totalSeats,
      pendingUsers,
      pendingApprovals,
      csvExports7d,
      securityScore: Math.min(100, score),
      ownerProtected,
      hasRecentBackup,
    };
  }, [users, approvals, auditLogs, currentUser?.email, lastBackupAt]);

  const recordAudit = useCallback(
    async (entry: {
      category: AuditCategory;
      actionTitle: string;
      targetRecord: string;
      details: string;
      severity?: 'info' | 'warning' | 'critical';
    }) => {
      const created = await appendAuditLog({
        actorEmail,
        actorName:
          users.find((u) => u.user_id === currentUser?.id)?.name || actorEmail.split('@')[0],
        ...entry,
      });
      setAuditLogs((prev) => [created, ...prev]);
    },
    [actorEmail, currentUser?.id, users],
  );

  // Tab 1 Handlers
  const handleUpdateUserProfile = async (
    target: AdminUserRecord,
    payload: UpdateAdminUserPayload,
  ) => {
    if (
      target.isProtectedOwner &&
      ((payload.status && payload.status !== 'approved') ||
        (payload.enterpriseRole && payload.enterpriseRole !== 'super_admin') ||
        (payload.portalAccess && payload.portalAccess !== 'both'))
    ) {
      addToast(
        `Protected owner account (${PRIMARY_OWNER_EMAIL}) cannot be revoked, demoted, or restricted from either workspace.`,
        'error',
      );
      return;
    }

    setActionLoadingId(target.id);
    try {
      await updateAdminUserProfile(target, payload);
      setUsers((prev) =>
        prev.map((u) => {
          if (u.id !== target.id) return u;
          const nextRole = u.isProtectedOwner
            ? 'super_admin'
            : payload.enterpriseRole ?? u.enterpriseRole;
          const nextPortal = u.isProtectedOwner
            ? 'both'
            : payload.portalAccess ?? u.portalAccess;
          return {
            ...u,
            name: payload.name !== undefined ? payload.name : u.name,
            designation: payload.designation ?? u.designation,
            mobile: payload.mobile ?? u.mobile,
            assignedStates: payload.assignedStates ?? u.assignedStates,
            assignedTerritories: payload.assignedTerritories ?? u.assignedTerritories,
            enterpriseRole: nextRole,
            portalAccess: nextPortal,
            role: getPharmaRoleMeta(nextRole).dbLegacyRole,
            status: u.isProtectedOwner ? 'approved' : payload.status ?? u.status,
          };
        }),
      );

      const changeSummary = [
        payload.name !== undefined ? `Name="${payload.name || 'Unset'}"` : null,
        payload.enterpriseRole
          ? `Role="${getPharmaRoleMeta(payload.enterpriseRole).label}"`
          : null,
        payload.portalAccess
          ? `Workspace="${getPortalAccessMeta(payload.portalAccess).label}"`
          : null,
        payload.status ? `Status="${payload.status}"` : null,
        payload.assignedStates ? `States=${payload.assignedStates.length || 'All India'}` : null,
      ]
        .filter(Boolean)
        .join(', ');

      await recordAudit({
        category: 'User & RBAC',
        actionTitle:
          payload.status === 'rejected'
            ? 'User Access Revoked'
            : payload.portalAccess && !payload.enterpriseRole
            ? 'Workspace Access Updated'
            : payload.enterpriseRole
            ? 'User Role / Profile Updated'
            : 'Team Member Profile Updated',
        targetRecord: target.email,
        details: changeSummary || 'Profile metadata updated in Admin Panel.',
        severity: payload.status === 'rejected' ? 'warning' : 'info',
      });

      addToast(`Updated profile & access for ${target.email}`, 'success');
    } catch (err: any) {
      console.error(err);
      addToast(err?.message || 'Failed to update user access', 'error');
    } finally {
      setActionLoadingId(null);
    }
  };

  const handleResetPassword = async (target: AdminUserRecord) => {
    if (!window.confirm(`Send a password reset email to ${target.email}?`)) return;
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(target.email, {
        redirectTo: `${window.location.origin}/settings`,
      });
      if (error) throw error;
      await recordAudit({
        category: 'Security',
        actionTitle: 'Password Reset Email Dispatched',
        targetRecord: target.email,
        details: 'Admin triggered self-service password recovery link.',
        severity: 'info',
      });
      addToast(`Password reset email sent to ${target.email}`, 'success');
    } catch (err: any) {
      addToast(err?.message || 'Failed to send reset email', 'error');
    }
  };

  const handleSetUserPassword = async (target: AdminUserRecord, newPassword: string) => {
    if (newPassword.length < 8) {
      throw new Error('Password must be at least 8 characters long.');
    }

    // Changing own password directly works cleanly via Supabase Auth client SDK
    if (currentUser?.id && target.user_id === currentUser.id) {
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) throw error;
    } else {
      // Changing another team member's password requires the admin-set-password Edge Function
      const { data, error } = await supabase.functions.invoke('admin-set-password', {
        body: {
          targetUserId: target.user_id,
          targetEmail: target.email,
          newPassword,
        },
      });
      if (error || data?.error) {
        const msg =
          data?.error ||
          error?.message ||
          'admin-set-password Edge Function unavailable.';
        throw new Error(
          `${msg} Deploy supabase/functions/admin-set-password to Supabase project uxstrrdgyqdrcrpqtkwq, or click "Send Reset Email" instead.`,
        );
      }
    }

    if (target.email) {
      setOneTimePwdVisible(false);
      setOneTimePwdCopied(false);
      setOneTimePwdModal({
        title: 'Temporary Password Updated',
        email: target.email,
        password: newPassword,
      });
    }

    await recordAudit({
      category: 'Security',
      actionTitle: 'Password Updated by Super Admin',
      targetRecord: target.email || target.user_id,
      details: 'Super Admin set a new password via Team & Access governance.',
      severity: 'warning',
    });
    addToast(`Password updated for ${target.name || target.email}`, 'success');
  };

  const handleCreateUser = async (payload: {
    name: string;
    email: string;
    password: string;
    enterpriseRole: PharmaRoleId;
    portalAccess: PortalAccess;
    designation: string;
    mobile: string;
    assignedStates: string[];
  }) => {
    const { data, error } = await supabaseSecondary.auth.signUp({
      email: payload.email,
      password: payload.password,
    });
    if (error) throw error;
    if (!data.user) throw new Error('Account signup succeeded without returning user metadata.');

    let provisioned = false;
    for (let i = 0; i < 10; i++) {
      const { data: roleRow, error: roleErr } = await supabase
        .from('user_roles')
        .select('id')
        .eq('user_id', data.user.id)
        .single();

      if (roleRow && !roleErr) {
        await provisionExtendedUserFields(data.user.id, payload);
        provisioned = true;
        break;
      }
      await new Promise((r) => setTimeout(r, 300));
    }

    if (!provisioned) {
      throw new Error(
        'User created, but role row provisioning timed out. Refresh Team & Access to assign role.',
      );
    }

    await recordAudit({
      category: 'User & RBAC',
      actionTitle: 'New Team Member Provisioned',
      targetRecord: payload.email,
      details: `Created ${payload.name} (${getPharmaRoleMeta(payload.enterpriseRole).label}, ${getPortalAccessMeta(payload.portalAccess).label}) with ${
        payload.assignedStates.length > 0 ? payload.assignedStates.join(', ') : 'All India'
      } access.`,
      severity: 'info',
    });

    setOneTimePwdVisible(false);
    setOneTimePwdCopied(false);
    setOneTimePwdModal({
      title: `Account Created: ${payload.name}`,
      email: payload.email,
      password: payload.password,
    });
    const refreshed = await fetchAdminUsers(currentUser?.id);
    setUsers(refreshed);
    addToast(`${payload.name} added to Madrosc CRM`, 'success');
  };

  // Tab 2 Handler
  const handleSaveMatrix = async (nextMatrix: RolePermissionMatrix) => {
    const { syncedToSupabase } = await saveRolePermissionMatrix(nextMatrix, actorEmail);
    setMatrix(nextMatrix);
    await recordAudit({
      category: 'User & RBAC',
      actionTitle: 'Role Permission Matrix Updated',
      targetRecord: '4-Tier Pharma RBAC Matrix',
      details: syncedToSupabase
        ? 'Updated per-role commercial, COGS, export, and monopoly locks in Supabase.'
        : 'Updated RBAC permission matrix locally (run migration_admin_governance.sql to persist to DB table).',
      severity: 'warning',
    });
    addToast('Role permission matrix saved', 'success');
  };

  // Tab 3 Handlers
  const handleResolveApproval = async (
    item: ApprovalRequestItem,
    decision: 'approved' | 'rejected',
    remark: string,
  ) => {
    const updated = await resolveApprovalRequest(item, decision, remark, actorEmail);
    setApprovals((prev) => prev.map((a) => (a.id === item.id ? updated : a)));

    // Execute downstream CRM side-effects when approved
    if (decision === 'approved') {
      if (item.source === 'quote' && item.quoteId) {
        await updateQuoteStatus(item.quoteId, 'Approved', actorEmail).catch(() => {});
      }
      if (item.requestType === 'monopoly_lock' && item.customerId) {
        const cust = customers.find((c) => c.id === item.customerId);
        if (cust) {
          await updateCustomer(cust.id, { monopolyStatus: 'Monopoly' }).catch((err: any) => {
            addToast(err?.message || 'Monopoly conflict detected while updating partner', 'error');
          });
        }
      }
    } else if (item.source === 'quote' && item.quoteId) {
      await updateQuoteStatus(item.quoteId, 'Cancelled', actorEmail).catch(() => {});
    }

    const auditCat: AuditCategory =
      item.requestType === 'credit_limit'
        ? 'Credit Limits'
        : item.requestType === 'monopoly_lock'
        ? 'Monopoly Territory'
        : 'Approvals';

    await recordAudit({
      category: auditCat,
      actionTitle: `Escalation ${decision === 'approved' ? 'Approved' : 'Rejected'}`,
      targetRecord: `${item.partnerName} (${item.requestedValue})`,
      details: `Decision: ${decision.toUpperCase()} by ${actorEmail}. Remark: ${
        updated.managerRemark || 'None'
      }`,
      severity: decision === 'approved' ? 'warning' : 'info',
    });

    addToast(
      `Request ${decision === 'approved' ? 'approved' : 'rejected'} for ${item.partnerName}`,
      decision === 'approved' ? 'success' : 'info',
    );
  };

  const handleCreateApproval = async (payload: {
    requestType: ApprovalRequestType;
    customerId?: string | null;
    partnerName: string;
    stateDistrict: string;
    requestedBy: string;
    currentValue: string;
    requestedValue: string;
    justification: string;
  }) => {
    const created = await createApprovalRequest(payload);
    setApprovals((prev) => [created, ...prev]);
    await recordAudit({
      category: 'Approvals',
      actionTitle: 'Escalation Request Logged',
      targetRecord: payload.partnerName,
      details: `${payload.requestType}: ${payload.requestedValue} (${payload.justification})`,
      severity: 'info',
    });
    addToast('Escalation added to Approvals Queue', 'success');
  };

  // Tab 4 Handler
  const handleExportAuditCsv = async (filteredLogs: AuditLogEntry[]) => {
    const headers = ['Timestamp', 'Actor Name', 'Actor Email', 'Category', 'Severity', 'Target', 'Action', 'Details'];
    const esc = (v: unknown) => {
      const s = v === null || v === undefined ? '' : String(v);
      return s.includes(',') || s.includes('"') || s.includes('\n')
        ? `"${s.replace(/"/g, '""')}"`
        : s;
    };
    const csv =
      '\uFEFF' +
      [
        headers,
        ...filteredLogs.map((l) => [
          l.timestamp,
          l.actorName,
          l.actorEmail,
          l.category,
          l.severity,
          l.targetRecord,
          l.actionTitle,
          l.details,
        ]),
      ]
        .map((row) => row.map(esc).join(','))
        .join('\n');

    const filename = `madrosc-audit-logs-${new Date().toISOString().slice(0, 10)}.csv`;
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    await recordAudit({
      category: 'CSV Exports',
      actionTitle: 'Audit Trail CSV Exported',
      targetRecord: filename,
      details: `Exported ${filteredLogs.length} immutable audit records.`,
      severity: 'warning',
    });
    addToast(`Exported ${filteredLogs.length} audit entries`, 'success');
  };

  // Tab 5 Handlers
  const handleChangePassword = async (newPassword: string) => {
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) throw error;
    await recordAudit({
      category: 'Security',
      actionTitle: 'Admin Password Changed',
      targetRecord: actorEmail,
      details: 'Password updated meeting 8+ character complexity policy.',
      severity: 'warning',
    });
    addToast('Password successfully updated', 'success');
  };

  const handleSignOutOtherDevices = async () => {
    const { error } = await supabase.auth.signOut({ scope: 'others' });
    if (error) {
      addToast(error.message || 'Failed to revoke other device sessions', 'error');
      return;
    }
    await recordAudit({
      category: 'Security',
      actionTitle: 'Signed Out All Other Devices',
      targetRecord: actorEmail,
      details: 'Revoked all remote refresh tokens via Supabase Auth scope=others.',
      severity: 'warning',
    });
    addToast('All other active devices have been signed out', 'success');
  };

  const handleDownloadJsonBackup = async () => {
    const filename = await downloadFullWorkspaceBackupJson({
      actorEmail,
      customers,
      products,
      invoices,
      payments: allPayments,
      sales,
      remarks,
      tasks,
      quotes,
      userSettings,
      permissionMatrix: matrix,
      auditLogs,
    });
    setLastBackupAt(getLastBackupTimestamp());
    const freshLogs = await fetchAuditLogs(invoices, customers, actorEmail);
    setAuditLogs(freshLogs);
    addToast(`Full workspace backup downloaded (${filename})`, 'success');
  };

  const handleDownloadCsvBackup = async () => {
    const filename = await downloadWorkspaceClientsCsv({
      actorEmail,
      customers,
    });
    setLastBackupAt(getLastBackupTimestamp());
    const freshLogs = await fetchAuditLogs(invoices, customers, actorEmail);
    setAuditLogs(freshLogs);
    addToast(`Clients CSV backup downloaded (${filename})`, 'success');
  };

  const handleDeleteAllClients = async () => {
    const countBefore = customers.length;
    await deleteAllCustomers();
    await recordAudit({
      category: 'Security',
      actionTitle: 'Bulk Client Data Purge Executed',
      targetRecord: `${countBefore} Client Records`,
      details: 'Permanent workspace client wipe executed via Danger Zone typed confirmation.',
      severity: 'critical',
    });
    addToast('All franchise client records deleted', 'info');
  };

  if (!hasAdminAccess) {
    return (
      <div className="rounded-xl border border-rose-500/30 bg-card p-8 text-center text-rose-600 dark:text-rose-400">
        Access Denied. You must be an administrator to access the Governance & Security Hub.
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-7xl space-y-6">
      {/* Top Governance Header */}
      <div className="flex flex-col gap-4 rounded-xl border border-border bg-card p-5 shadow-sm lg:flex-row lg:items-center lg:justify-between">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-600 text-white shadow-sm">
              <Shield className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-bold tracking-tight text-foreground sm:text-2xl">
                  Governance, Security & Access Control Center
                </h1>
                <span className="inline-flex items-center gap-1 rounded-full border border-purple-500/30 bg-purple-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-purple-700 dark:text-purple-300">
                  <Lock className="h-3 w-3" />
                  Owner Guard: {PRIMARY_OWNER_EMAIL}
                </span>
              </div>
              <p className="text-xs text-muted-foreground sm:text-sm">
                4-Tier Pharma RBAC, Maker-Checker escalations, immutable audit trail, and verified workspace backups.
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(workspaceAccess === 'both' || hasAdminAccess) && (
            <button
              type="button"
              onClick={() => {
                selectWorkspace('leads_acquisition');
                navigate('/leads/call-mode');
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-50/90 dark:bg-emerald-950/40 px-3.5 py-2 text-xs font-bold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-600 hover:text-white transition-colors cursor-pointer"
            >
              <ArrowLeftRight className="h-3.5 w-3.5" />
              Switch to Leads Call Mode &rarr;
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setActiveTab('team');
              setIsAddUserOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-indigo-700 cursor-pointer"
          >
            <UserPlus className="h-4 w-4" />
            + Add User
          </button>
          <button
            type="button"
            onClick={() => void loadGovernanceData()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-2 text-xs font-medium text-foreground hover:bg-muted cursor-pointer"
            title="Refresh governance data"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingUsers ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* 4-Card Executive Security KPI Strip */}
      <AdminKpiStrip
        activeSeats={kpis.activeSeats}
        totalSeats={kpis.totalSeats}
        pendingUsersCount={kpis.pendingUsers}
        pendingApprovalsCount={kpis.pendingApprovals}
        csvExports7d={kpis.csvExports7d}
        securityScore={kpis.securityScore}
        ownerProtected={kpis.ownerProtected}
        hasRecentBackup={kpis.hasRecentBackup}
        onJumpToApprovals={() => setActiveTab('approvals')}
        onJumpToCsvAudit={() => {
          setAuditCategoryFilter('CSV Exports');
          setActiveTab('audit');
        }}
        onJumpToSecurity={() => setActiveTab('security')}
      />

      {fetchError && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-700 dark:text-rose-300">
          {fetchError}
        </div>
      )}

      {/* 5-Tab Navigation Bar */}
      <div className="flex items-center gap-1.5 overflow-x-auto rounded-xl border border-border bg-card p-1.5 shadow-sm">
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          const badge =
            tab.id === 'approvals' && kpis.pendingApprovals > 0
              ? kpis.pendingApprovals
              : tab.id === 'team'
              ? users.length
              : null;

          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex shrink-0 items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-all cursor-pointer ${
                active
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'text-muted-foreground hover:bg-muted hover:text-foreground'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{tab.label}</span>
              {badge !== null && (
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] tabular-nums ${
                    active
                      ? 'bg-white/20 text-white'
                      : tab.id === 'approvals' && kpis.pendingApprovals > 0
                      ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300'
                      : 'bg-muted text-muted-foreground'
                  }`}
                >
                  {badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Active Tab Content */}
      {activeTab === 'team' && (
        <div className="space-y-6">
          {/* Phase 4B: Quick Per-User Feature Visibility & Authority Launcher */}
          <div className="rounded-xl border border-border bg-card overflow-hidden">
            <div className="px-4 py-3 border-b border-border flex flex-wrap items-center justify-between gap-2 bg-muted/30">
              <div>
                <h2 className="text-sm font-bold text-foreground">
                  Per-User Granular Feature Visibility &amp; Authorities
                </h2>
                <p className="text-[11px] text-muted-foreground">
                  Configure exact sidebar pages, sensitive authorities, display names &amp; workspace access per real user.
                </p>
              </div>
              <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-[10px] font-bold text-primary">
                {users.length} Real User{users.length === 1 ? '' : 's'}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-muted/40 text-muted-foreground border-b border-border">
                  <tr>
                    <th className="px-4 py-2.5 text-left font-bold">Display Name</th>
                    <th className="px-3 py-2.5 text-left font-bold">Email</th>
                    <th className="px-3 py-2.5 text-left font-bold">Role</th>
                    <th className="px-3 py-2.5 text-left font-bold">Workspace Access</th>
                    <th className="px-3 py-2.5 text-left font-bold">Status</th>
                    <th className="px-4 py-2.5 text-right font-bold">Permissions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {users.map((u) => (
                    <tr key={u.id} className="hover:bg-muted/25">
                      <td className="px-4 py-2.5 font-bold text-foreground">
                        {u.name || u.email.split('@')[0]}
                        {u.isProtectedOwner && (
                          <span className="ml-2 rounded-full border border-purple-500/35 bg-purple-500/10 px-2 py-0.5 text-[9px] font-bold text-purple-700 dark:text-purple-300">
                            Owner
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-muted-foreground">{u.email}</td>
                      <td className="px-3 py-2.5 font-semibold">
                        {getPharmaRoleMeta(u.enterpriseRole).label}
                      </td>
                      <td className="px-3 py-2.5">
                        {getPortalAccessMeta(u.portalAccess).label}
                      </td>
                      <td className="px-3 py-2.5">
                        <span
                          className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            u.status === 'approved'
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              : 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                          }`}
                        >
                          {u.status === 'approved' ? 'Active' : u.status}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap space-x-1.5">
                        <button
                          type="button"
                          onClick={() => setPermissionsTargetUser(u)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/40 bg-indigo-50/85 dark:bg-indigo-950/40 px-3 py-1.5 text-[11px] font-bold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-600 hover:text-white transition-colors cursor-pointer"
                        >
                          <SlidersHorizontal className="size-3.5" />
                          Configure Access &amp; Authorities
                        </button>
                        {!u.isProtectedOwner && u.status === 'approved' && (
                          <button
                            type="button"
                            onClick={() => setOffboardTargetUser(u)}
                            className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-50/85 dark:bg-rose-950/40 px-2.5 py-1.5 text-[11px] font-bold text-rose-700 dark:text-rose-300 hover:bg-rose-600 hover:text-white transition-colors cursor-pointer"
                          >
                            <ShieldOff className="size-3.5" />
                            Offboard / Kill Switch
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <TeamAccessTab
            users={users}
            loading={loadingUsers}
            currentUserId={currentUser?.id}
            actionLoadingId={actionLoadingId}
            onUpdateUserProfile={handleUpdateUserProfile}
            onResetPassword={handleResetPassword}
            onSetUserPassword={handleSetUserPassword}
            onCreateUser={handleCreateUser}
            isAddModalOpen={isAddUserOpen}
            setIsAddModalOpen={setIsAddUserOpen}
            sessionCredentials={sessionCredentials}
            onClearSessionCredentials={() => {
              clearAdminSessionCredentials();
              setSessionCredentials({});
              addToast('Session credential vault cleared.', 'info');
            }}
          />

          <UserPermissionsDrawer
            user={permissionsTargetUser}
            isOpen={Boolean(permissionsTargetUser)}
            onClose={() => setPermissionsTargetUser(null)}
            onSaved={() => void loadGovernanceData()}
          />
          <OffboardUserModal
            targetUser={offboardTargetUser}
            isOpen={Boolean(offboardTargetUser)}
            performedBy={actorEmail}
            onClose={() => setOffboardTargetUser(null)}
            onOffboarded={() => void loadGovernanceData()}
          />
        </div>
      )}

      {activeTab === 'matrix' && (
        <RolePermissionMatrixTab matrix={matrix} onSaveMatrix={handleSaveMatrix} />
      )}

      {activeTab === 'approvals' && (
        <div className="space-y-6">
          <ApprovalsQueueTab
            approvals={approvals}
            customers={customers}
            onResolveApproval={handleResolveApproval}
            onCreateApproval={handleCreateApproval}
          />
          <RateApprovalsQueuePanel />
        </div>
      )}

      {activeTab === 'targets' && (
        <AcquisitionTargetsTab
          onAuditLog={(entry) =>
            recordAudit({
              category: 'Approvals',
              ...entry,
            })
          }
        />
      )}

      {activeTab === 'usps' && (
        <div className="space-y-6">
          <CompanyPitchAssetsTab
            onAuditLog={(entry) =>
              recordAudit({
                category: 'Approvals',
                ...entry,
              })
            }
          />
          <YearlyIncentiveSlabsSection
            onAuditLog={(entry) =>
              recordAudit({
                category: 'Approvals',
                ...entry,
              })
            }
          />
        </div>
      )}

      {activeTab === 'battlecards' && (
        <BattlecardsManagerTab
          onAuditLog={(entry) =>
            recordAudit({
              category: 'Approvals',
              ...entry,
            })
          }
        />
      )}

      {activeTab === 'collaterals' && (
        <CollateralVaultManagerTab
          onAuditLog={(entry) =>
            recordAudit({
              category: 'Approvals',
              ...entry,
            })
          }
        />
      )}

      {activeTab === 'audit' && (
        <AuditLogsTab
          logs={auditLogs}
          categoryFilter={auditCategoryFilter}
          setCategoryFilter={setAuditCategoryFilter}
          onExportAuditCsv={handleExportAuditCsv}
        />
      )}

      {activeTab === 'security' && (
        <DataVaultSecurityTab
          currentUser={currentUser}
          session={session}
          customersCount={customers.length}
          productsCount={products.length}
          invoicesCount={invoices.length}
          lastBackupAt={lastBackupAt}
          onChangePassword={handleChangePassword}
          onSignOutOtherDevices={handleSignOutOtherDevices}
          onDownloadJsonBackup={handleDownloadJsonBackup}
          onDownloadCsvBackup={handleDownloadCsvBackup}
          onDeleteAllClients={handleDeleteAllClients}
        />
      )}

      {/* One-Time Temporary Password Modal (Strict In-Memory Only — Cleared on Close) */}
      {oneTimePwdModal && (
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="one-time-pwd-title"
        >
          <div className="w-full max-w-md rounded-2xl border border-amber-300 dark:border-amber-700/70 bg-card shadow-2xl overflow-hidden">
            <div className="flex items-center gap-2.5 border-b border-border bg-amber-50/80 dark:bg-amber-950/35 px-5 py-4">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-amber-500/20 text-amber-700 dark:text-amber-300">
                <KeyRound className="size-4" />
              </span>
              <div className="min-w-0">
                <h3 id="one-time-pwd-title" className="text-sm font-bold text-foreground truncate">
                  {oneTimePwdModal.title}
                </h3>
                <p className="text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                  Shown once only — copy now
                </p>
              </div>
            </div>

            <div className="p-5 space-y-3 text-xs">
              <p className="text-muted-foreground leading-relaxed">
                For security, Madrosc CRM never saves plaintext passwords in browser storage. Copy this
                password before closing — it will be cleared from memory immediately.
              </p>

              <div className="rounded-lg border border-border bg-muted/40 p-3 space-y-2">
                <div>
                  <span className="block text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Account Email
                  </span>
                  <span className="font-mono font-semibold text-foreground select-all">
                    {oneTimePwdModal.email}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 pt-1 border-t border-border">
                  <div className="min-w-0">
                    <span className="block text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                      Password
                    </span>
                    <span className="font-mono text-sm font-bold text-foreground select-all break-all">
                      {oneTimePwdVisible ? oneTimePwdModal.password : '••••••••••••'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setOneTimePwdVisible((v) => !v)}
                      title={oneTimePwdVisible ? 'Hide password' : 'Show password'}
                      className="rounded-md border border-border bg-background p-1.5 text-muted-foreground hover:text-foreground cursor-pointer"
                    >
                      {oneTimePwdVisible ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard
                          .writeText(oneTimePwdModal.password)
                          .then(() => {
                            setOneTimePwdCopied(true);
                            addToast('Password copied to clipboard.', 'success');
                          })
                          .catch(() => addToast('Unable to copy automatically — reveal & copy manually.', 'error'));
                      }}
                      className="inline-flex items-center gap-1 rounded-md bg-primary px-2.5 py-1.5 text-[11px] font-semibold text-primary-foreground hover:bg-primary-hover cursor-pointer"
                    >
                      {oneTimePwdCopied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                      {oneTimePwdCopied ? 'Copied' : 'Copy Password'}
                    </button>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end border-t border-border bg-muted/30 px-5 py-3">
              <button
                type="button"
                onClick={() => {
                  setOneTimePwdModal(null);
                  setOneTimePwdVisible(false);
                  setOneTimePwdCopied(false);
                }}
                className="rounded-lg bg-foreground px-4 py-2 text-xs font-semibold text-background hover:opacity-90 cursor-pointer"
              >
                I Have Copied It — Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Subtle Footer Compliance Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card/70 px-4 py-2.5 text-[11px] text-muted-foreground">
        <div className="flex items-center gap-1.5">
          <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
          <span>
            Primary Owner account ({PRIMARY_OWNER_EMAIL}) is hard-protected at UI, client state, and
            PostgreSQL trigger levels.
          </span>
        </div>
        <span>Supabase Project: uxstrrdgyqdrcrpqtkwq</span>
      </div>
    </div>
  );
};

export default AdminPanel;
