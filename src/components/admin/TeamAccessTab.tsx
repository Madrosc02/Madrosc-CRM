import React, { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Edit3,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Lock,
  MapPin,
  Phone,
  Search,
  Shield,
  ShieldAlert,
  Sparkles,
  UserCheck,
  UserPlus,
  UserX,
  X,
} from 'lucide-react';
import { indianStatesAndDistricts } from '../../data/indianStatesAndDistricts';
import {
  type AdminUserRecord,
  evaluatePasswordStrength,
  getPharmaRoleMeta,
  getPortalAccessMeta,
  PHARMA_ROLES,
  type PharmaRoleId,
  PORTAL_ACCESS_OPTIONS,
  type PortalAccess,
  type SessionCredentialEntry,
  type UpdateAdminUserPayload,
} from '../../lib/adminGovernance';
import Spinner from '../ui/Spinner';

interface TeamAccessTabProps {
  users: AdminUserRecord[];
  loading: boolean;
  currentUserId?: string;
  actionLoadingId: string | null;
  onUpdateUserProfile: (user: AdminUserRecord, payload: UpdateAdminUserPayload) => Promise<void>;
  onResetPassword: (user: AdminUserRecord) => Promise<void>;
  onSetUserPassword: (user: AdminUserRecord, newPassword: string) => Promise<void>;
  onCreateUser: (payload: {
    name: string;
    email: string;
    password: string;
    enterpriseRole: PharmaRoleId;
    portalAccess: PortalAccess;
    designation: string;
    mobile: string;
    assignedStates: string[];
  }) => Promise<void>;
  isAddModalOpen: boolean;
  setIsAddModalOpen: (open: boolean) => void;
  sessionCredentials?: Record<string, SessionCredentialEntry>;
  onClearSessionCredentials?: () => void;
}

const ALL_STATES = Object.keys(indianStatesAndDistricts).sort();

export const TeamAccessTab: React.FC<TeamAccessTabProps> = ({
  users,
  loading,
  currentUserId,
  actionLoadingId,
  onUpdateUserProfile,
  onResetPassword,
  onSetUserPassword,
  onCreateUser,
  isAddModalOpen,
  setIsAddModalOpen,
  sessionCredentials = {},
  onClearSessionCredentials,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | PharmaRoleId>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'approved' | 'rejected' | 'pending'>('all');
  const [showAllPasswords, setShowAllPasswords] = useState(false);
  const [revealedPasswordEmails, setRevealedPasswordEmails] = useState<Record<string, boolean>>({});
  const [copiedPwdEmail, setCopiedPwdEmail] = useState<string | null>(null);
  const [showNewUserPassword, setShowNewUserPassword] = useState(false);

  // Direct Change / Generate Password Modal State
  const [passwordTargetUser, setPasswordTargetUser] = useState<AdminUserRecord | null>(null);
  const [modalNewPassword, setModalNewPassword] = useState('');
  const [showModalPassword, setShowModalPassword] = useState(true);
  const [isUpdatingPassword, setIsUpdatingPassword] = useState(false);
  const [modalPasswordError, setModalPasswordError] = useState<string | null>(null);

  // Edit Profile Slide-Over Drawer State
  const [editingUser, setEditingUser] = useState<AdminUserRecord | null>(null);
  const [editName, setEditName] = useState('');
  const [editDesignation, setEditDesignation] = useState('');
  const [editMobile, setEditMobile] = useState('');
  const [editRole, setEditRole] = useState<PharmaRoleId>('inside_sales_executive');
  const [editPortalAccess, setEditPortalAccess] = useState<PortalAccess>('partner_crm');
  const [editStatus, setEditStatus] = useState<'approved' | 'pending' | 'rejected'>('approved');
  const [editStates, setEditStates] = useState<string[]>([]);
  const [editStateSearch, setEditStateSearch] = useState('');
  const [isSavingProfile, setIsSavingProfile] = useState(false);

  // Add User Modal State
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newDesignation, setNewDesignation] = useState('Inside-Sales Executive');
  const [newMobile, setNewMobile] = useState('');
  const [newRole, setNewRole] = useState<PharmaRoleId>('inside_sales_executive');
  const [newPortalAccess, setNewPortalAccess] = useState<PortalAccess>('partner_crm');
  const [newStates, setNewStates] = useState<string[]>([]);
  const [addStateSearch, setAddStateSearch] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);

  const newPwdStrength = useMemo(() => evaluatePasswordStrength(newPassword), [newPassword]);
  const modalPwdStrength = useMemo(
    () => evaluatePasswordStrength(modalNewPassword),
    [modalNewPassword],
  );

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter !== 'all' && u.enterpriseRole !== roleFilter) return false;
      if (statusFilter !== 'all' && u.status !== statusFilter) return false;
      if (!q) return true;
      const haystack = [
        u.name || '',
        u.email,
        u.designation,
        u.mobile,
        ...u.assignedStates,
        getPharmaRoleMeta(u.enterpriseRole).label,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [users, searchQuery, roleFilter, statusFilter]);

  const openEditDrawer = (u: AdminUserRecord) => {
    setEditingUser(u);
    setEditName(u.name || '');
    setEditDesignation(u.designation || '');
    setEditMobile(u.mobile || '');
    setEditRole(u.enterpriseRole);
    setEditPortalAccess(u.portalAccess || 'partner_crm');
    setEditStatus(u.status);
    setEditStates(u.assignedStates || []);
    setEditStateSearch('');
  };

  const toggleStateItem = (list: string[], setList: (next: string[]) => void, stateName: string) => {
    if (list.includes(stateName)) {
      setList(list.filter((s) => s !== stateName));
    } else {
      setList([...list, stateName]);
    }
  };

  const handleSaveEditProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setIsSavingProfile(true);
    try {
      await onUpdateUserProfile(editingUser, {
        name: editName.trim() || null,
        designation: editDesignation.trim(),
        mobile: editMobile.trim(),
        enterpriseRole: editingUser.isProtectedOwner ? 'super_admin' : editRole,
        portalAccess: editingUser.isProtectedOwner ? 'both' : editPortalAccess,
        status: editingUser.isProtectedOwner ? 'approved' : editStatus,
        assignedStates: editStates,
      });
      setEditingUser(null);
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handleAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddError(null);
    if (newPassword.length < 8) {
      setAddError('Password must be at least 8 characters long.');
      return;
    }
    setIsCreating(true);
    try {
      await onCreateUser({
        name: newName.trim(),
        email: newEmail.trim(),
        password: newPassword,
        enterpriseRole: newRole,
        portalAccess: newPortalAccess,
        designation: newDesignation.trim(),
        mobile: newMobile.trim(),
        assignedStates: newStates,
      });
      setNewName('');
      setNewEmail('');
      setNewPassword('');
      setNewDesignation('Inside-Sales Executive');
      setNewMobile('');
      setNewRole('inside_sales_executive');
      setNewPortalAccess('partner_crm');
      setNewStates([]);
      setIsAddModalOpen(false);
    } catch (err: any) {
      setAddError(err?.message || 'Failed to provision user account.');
    } finally {
      setIsCreating(false);
    }
  };

  const missingNamesCount = users.filter((u) => !u.name).length;
  const sessionCredentialCount = Object.keys(sessionCredentials).length;

  const buildStrongPassword = () => {
    const upper = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
    const lower = 'abcdefghijkmnopqrstuvwxyz';
    const nums = '23456789';
    const syms = '!@#$%&*';
    const all = upper + lower + nums + syms;
    const picks = [
      upper[Math.floor(Math.random() * upper.length)],
      lower[Math.floor(Math.random() * lower.length)],
      nums[Math.floor(Math.random() * nums.length)],
      syms[Math.floor(Math.random() * syms.length)],
    ];
    for (let i = 0; i < 8; i++) {
      picks.push(all[Math.floor(Math.random() * all.length)]);
    }
    return picks.sort(() => Math.random() - 0.5).join('');
  };

  const generateStrongPassword = () => {
    setNewPassword(buildStrongPassword());
    setShowNewUserPassword(true);
  };

  const openPasswordModal = (member: AdminUserRecord) => {
    setPasswordTargetUser(member);
    setModalNewPassword('');
    setShowModalPassword(true);
    setModalPasswordError(null);
  };

  const handleApplyDirectPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!passwordTargetUser) return;
    setModalPasswordError(null);
    if (modalNewPassword.length < 8) {
      setModalPasswordError('Password must be at least 8 characters long.');
      return;
    }
    setIsUpdatingPassword(true);
    try {
      await onSetUserPassword(passwordTargetUser, modalNewPassword);
      setPasswordTargetUser(null);
      setModalNewPassword('');
    } catch (err: any) {
      setModalPasswordError(err?.message || 'Unable to update password.');
    } finally {
      setIsUpdatingPassword(false);
    }
  };

  const handleCopyPassword = (email: string, pwd: string) => {
    navigator.clipboard.writeText(pwd);
    setCopiedPwdEmail(email.toLowerCase());
    setTimeout(() => setCopiedPwdEmail(null), 1800);
  };

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4 shadow-sm lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-1 flex-wrap items-center gap-2.5">
          <div className="relative min-w-[230px] flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search name, email, phone, state..."
              className="w-full rounded-lg border border-border bg-background py-2 pl-9 pr-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value as 'all' | PharmaRoleId)}
            className="rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <option value="all">All Pharma Roles</option>
            {PHARMA_ROLES.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as 'all' | 'approved' | 'rejected' | 'pending')
            }
            className="rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <option value="all">All Statuses</option>
            <option value="approved">Active</option>
            <option value="pending">Pending</option>
            <option value="rejected">Revoked</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {missingNamesCount > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-xs font-medium text-amber-700 dark:text-amber-300">
              <ShieldAlert className="h-3.5 w-3.5" />
              {missingNamesCount} incomplete profile{missingNamesCount > 1 ? 's' : ''}
            </span>
          )}
          <button
            type="button"
            onClick={() => setShowAllPasswords((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
              showAllPasswords
                ? 'border-indigo-500/40 bg-indigo-500/15 text-indigo-700 dark:text-indigo-300'
                : 'border-border bg-background text-foreground hover:bg-muted'
            }`}
          >
            {showAllPasswords ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            {showAllPasswords ? 'Hide All Passwords' : 'Show All Passwords'}
          </button>
          {sessionCredentialCount > 0 && onClearSessionCredentials && (
            <button
              type="button"
              onClick={onClearSessionCredentials}
              title="Clear session-captured credentials from browser memory"
              className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-2 text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-muted cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
              Clear ({sessionCredentialCount})
            </button>
          )}
          <button
            type="button"
            onClick={() => setIsAddModalOpen(true)}
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-3.5 py-2 text-sm font-medium text-white shadow-sm transition-colors hover:bg-indigo-700 cursor-pointer"
          >
            <UserPlus className="h-4 w-4" />
            Add User
          </button>
        </div>
      </div>

      {/* Show All Passwords Notice Banner */}
      {showAllPasswords && (
        <div className="rounded-xl border border-amber-500/35 bg-amber-50/75 dark:bg-amber-950/30 px-4 py-2.5 text-xs text-amber-900 dark:text-amber-200 flex flex-wrap items-center justify-between gap-2">
          <span>
            <strong>Credential Transparency:</strong> Supabase Auth hashes existing historical passwords irreversibly (bcrypt), so legacy passwords cannot be decrypted. Use <strong>Set Password</strong> on any team member to change or generate a fresh password and view/copy it here.
          </span>
          <button
            type="button"
            onClick={() => setShowAllPasswords(false)}
            className="font-bold underline cursor-pointer shrink-0"
          >
            Hide All
          </button>
        </div>
      )}

      {/* Team Table */}
      <div className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border bg-muted/50 text-xs uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="px-5 py-3.5 font-semibold">Team Member</th>
                <th className="px-4 py-3.5 font-semibold">Email & Contact</th>
                <th className="px-4 py-3.5 font-semibold">Pharma Role</th>
                <th className="px-4 py-3.5 font-semibold">Workspace Access</th>
                <th className="px-4 py-3.5 font-semibold">Assigned Territories</th>
                <th className="px-4 py-3.5 font-semibold">Status</th>
                <th className="px-4 py-3.5 font-semibold">Password / Access</th>
                <th className="px-4 py-3.5 font-semibold">Last Login</th>
                <th className="px-5 py-3.5 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {loading ? (
                <tr>
                  <td colSpan={9} className="px-6 py-12 text-center text-muted-foreground">
                    <Spinner className="mx-auto mb-2 h-6 w-6" />
                    Loading governance directory...
                  </td>
                </tr>
              ) : filteredUsers.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-6 py-12 text-center text-muted-foreground">
                    No team members match the current filters.
                  </td>
                </tr>
              ) : (
                filteredUsers.map((member) => {
                  const roleMeta = getPharmaRoleMeta(member.enterpriseRole);
                  const portalMeta = getPortalAccessMeta(member.portalAccess);
                  const isSelf = currentUserId === member.user_id;
                  const isOwner = member.isProtectedOwner;
                  const statusLabel =
                    member.status === 'approved'
                      ? 'Active'
                      : member.status === 'rejected'
                      ? 'Revoked'
                      : 'Pending';
                  const statusBadgeClass =
                    member.status === 'approved'
                      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                      : member.status === 'rejected'
                      ? 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                      : 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300';

                  const lastLoginDate = member.lastLoginAt ? new Date(member.lastLoginAt) : null;
                  const isBusy = actionLoadingId === member.id;

                  return (
                    <tr key={member.id} className="transition-colors hover:bg-muted/30">
                      {/* Name & Designation */}
                      <td className="px-5 py-3.5">
                        <div className="flex items-start gap-2.5">
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-indigo-500/15 text-xs font-bold text-indigo-700 dark:text-indigo-300">
                            {(member.name || member.email || 'U')
                              .split(/\s+/)
                              .map((s) => s[0])
                              .join('')
                              .slice(0, 2)
                              .toUpperCase()}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              {member.name ? (
                                <span className="font-semibold text-foreground">{member.name}</span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => openEditDrawer(member)}
                                  className="inline-flex items-center gap-1 rounded border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-xs font-medium text-amber-700 hover:bg-amber-500/20 dark:text-amber-300 cursor-pointer"
                                >
                                  <Edit3 className="h-3 w-3" />
                                  Set Full Name
                                </button>
                              )}
                              {isOwner && (
                                <span
                                  title="Primary owner account is protected against self-revocation and role demotion"
                                  className="inline-flex items-center gap-1 rounded-full border border-purple-500/30 bg-purple-500/10 px-2 py-0.5 text-[10px] font-semibold text-purple-700 dark:text-purple-300"
                                >
                                  <Lock className="h-2.5 w-2.5" />
                                  Primary Owner
                                </span>
                              )}
                              {isSelf && !isOwner && (
                                <span className="rounded-full border border-border bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                                  You
                                </span>
                              )}
                            </div>
                            <div className="mt-0.5 text-xs text-muted-foreground">
                              {member.designation || 'Team Member'}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Email & Mobile */}
                      <td className="px-4 py-3.5">
                        <div className="font-medium text-foreground">{member.email || '—'}</div>
                        <div className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
                          <Phone className="h-3 w-3" />
                          <span>{member.mobile || 'Mobile not set'}</span>
                        </div>
                      </td>

                      {/* Role Badge + Inline Role Switcher */}
                      <td className="px-4 py-3.5">
                        <div className="space-y-1.5">
                          <span
                            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${roleMeta.badgeClass}`}
                          >
                            <Shield className="h-3 w-3" />
                            {roleMeta.label}
                          </span>
                          {!isOwner && (
                            <div>
                              <select
                                aria-label={`Change role for ${member.email}`}
                                disabled={isBusy || isSelf}
                                value={member.enterpriseRole}
                                onChange={(e) =>
                                  void onUpdateUserProfile(member, {
                                    enterpriseRole: e.target.value as PharmaRoleId,
                                  })
                                }
                                className="mt-1 rounded border border-border bg-background px-2 py-1 text-[11px] font-medium text-foreground disabled:opacity-50 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                              >
                                {PHARMA_ROLES.map((r) => (
                                  <option key={r.id} value={r.id}>
                                    {r.label}
                                  </option>
                                ))}
                              </select>
                            </div>
                          )}
                        </div>
                      </td>

                      {/* Portal Access */}
                      <td className="px-4 py-3.5">
                        <div className="space-y-1.5">
                          <span
                            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold ${portalMeta.badgeClass}`}
                          >
                            <Globe className="h-3 w-3" />
                            {portalMeta.shortLabel}
                          </span>
                          {!isOwner && (
                            <div>
                              <select
                                aria-label={`Change portal access for ${member.email}`}
                                disabled={isBusy || isSelf}
                                value={member.portalAccess}
                                onChange={(e) =>
                                  void onUpdateUserProfile(member, {
                                    portalAccess: e.target.value as PortalAccess,
                                  })
                                }
                                className="mt-1 rounded border border-border bg-background px-2 py-1 text-[11px] font-medium text-foreground disabled:opacity-50 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                              >
                                {PORTAL_ACCESS_OPTIONS.map((p) => (
                                  <option key={p.id} value={p.id}>
                                    {p.label}
                                  </option>
                                ))}
                              </select>
                            </div>
                          )}
                        </div>
                      </td>

                      {/* Assigned Territories */}
                      <td className="px-4 py-3.5">
                        {member.assignedStates.length === 0 ? (
                          <span className="inline-flex items-center gap-1 rounded-md border border-border bg-muted/60 px-2 py-0.5 text-xs text-muted-foreground">
                            <MapPin className="h-3 w-3" />
                            {isOwner ? 'All India (HQ)' : 'Unassigned'}
                          </span>
                        ) : (
                          <div className="flex max-w-[200px] flex-wrap gap-1">
                            {member.assignedStates.slice(0, 2).map((st) => (
                              <span
                                key={st}
                                className="inline-flex items-center rounded-md border border-indigo-500/20 bg-indigo-500/10 px-2 py-0.5 text-[11px] font-medium text-indigo-700 dark:text-indigo-300"
                              >
                                {st}
                              </span>
                            ))}
                            {member.assignedStates.length > 2 && (
                              <span className="rounded-md border border-border bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                                +{member.assignedStates.length - 2}
                              </span>
                            )}
                          </div>
                        )}
                      </td>

                      {/* Status */}
                      <td className="px-4 py-3.5">
                        <span
                          className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${statusBadgeClass}`}
                        >
                          {statusLabel}
                        </span>
                      </td>

                      {/* Password / Access */}
                      <td className="px-4 py-3.5 text-xs">
                        {(() => {
                          const emailKey = (member.email || '').trim().toLowerCase();
                          const cred = emailKey ? sessionCredentials[emailKey] : undefined;
                          if (cred) {
                            const isVisible = showAllPasswords || Boolean(revealedPasswordEmails[emailKey]);
                            return (
                              <div className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-1">
                                <span className="font-mono text-xs font-semibold text-foreground select-all">
                                  {isVisible ? cred.password : '••••••••'}
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setRevealedPasswordEmails((prev) => ({
                                      ...prev,
                                      [emailKey]: !prev[emailKey],
                                    }))
                                  }
                                  title={isVisible ? 'Hide password' : 'Show password'}
                                  aria-label={isVisible ? 'Hide password' : 'Show password'}
                                  className="text-muted-foreground hover:text-foreground cursor-pointer"
                                >
                                  {isVisible ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleCopyPassword(member.email, cred.password)}
                                  title="Copy password"
                                  aria-label="Copy password"
                                  className="text-muted-foreground hover:text-foreground cursor-pointer"
                                >
                                  {copiedPwdEmail === emailKey ? (
                                    <Check className="h-3.5 w-3.5 text-emerald-500" />
                                  ) : (
                                    <Copy className="h-3.5 w-3.5" />
                                  )}
                                </button>
                              </div>
                            );
                          }
                          return (
                            <div className="inline-flex items-center gap-1.5">
                              <span
                                title="Supabase Auth hashes existing user passwords irreversibly (bcrypt). Click Set/Gen to assign and reveal a new password."
                                className="inline-flex items-center gap-1 rounded-md border border-border bg-muted/60 px-2 py-1 text-[11px] font-medium text-muted-foreground"
                              >
                                <Lock className="h-3 w-3 shrink-0" />
                                {showAllPasswords ? 'Bcrypt Hash' : '••••••••'}
                              </span>
                              <button
                                type="button"
                                onClick={() => openPasswordModal(member)}
                                className="rounded-md border border-indigo-500/35 bg-indigo-500/10 px-2 py-1 text-[11px] font-semibold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-500/20 cursor-pointer whitespace-nowrap"
                              >
                                Set / Gen
                              </button>
                            </div>
                          );
                        })()}
                      </td>

                      {/* Last Login */}
                      <td className="px-4 py-3.5 text-xs text-muted-foreground tabular-nums">
                        {lastLoginDate && !Number.isNaN(lastLoginDate.getTime()) ? (
                          <div>
                            <div className="font-medium text-foreground">
                              {lastLoginDate.toLocaleDateString('en-IN', {
                                day: '2-digit',
                                month: 'short',
                                year: 'numeric',
                              })}
                            </div>
                            <div>
                              {lastLoginDate.toLocaleTimeString('en-IN', {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </div>
                          </div>
                        ) : (
                          'Never'
                        )}
                      </td>

                      {/* Actions */}
                      <td className="px-5 py-3.5 text-right">
                        {isBusy ? (
                          <Spinner className="inline-block h-5 w-5" />
                        ) : (
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditDrawer(member)}
                              className="inline-flex items-center gap-1 rounded-md border border-border bg-background px-2.5 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-accent cursor-pointer"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                              Edit
                            </button>

                            {member.status === 'pending' && (
                              <button
                                type="button"
                                onClick={() =>
                                  void onUpdateUserProfile(member, { status: 'approved' })
                                }
                                className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-emerald-700 cursor-pointer"
                              >
                                <UserCheck className="h-3.5 w-3.5" />
                                Approve
                              </button>
                            )}

                            {member.status === 'rejected' && (
                              <button
                                type="button"
                                onClick={() =>
                                  void onUpdateUserProfile(member, { status: 'approved' })
                                }
                                className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-emerald-700 cursor-pointer"
                              >
                                <UserCheck className="h-3.5 w-3.5" />
                                Re-activate
                              </button>
                            )}

                            {member.status === 'approved' && !isOwner && !isSelf && (
                              <button
                                type="button"
                                onClick={() =>
                                  void onUpdateUserProfile(member, { status: 'rejected' })
                                }
                                className="inline-flex items-center gap-1 rounded-md border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-500/20 dark:text-rose-300 cursor-pointer"
                              >
                                <UserX className="h-3.5 w-3.5" />
                                Revoke
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => openPasswordModal(member)}
                              title="Change or generate password for this user"
                              className="inline-flex items-center gap-1 rounded-md border border-border bg-muted/60 px-2.5 py-1.5 text-xs font-medium text-foreground hover:bg-muted cursor-pointer"
                            >
                              <KeyRound className="h-3.5 w-3.5" />
                              Password
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Edit Profile Slide-Over Drawer */}
      {editingUser && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-xs">
          <div className="flex h-full w-full max-w-lg flex-col border-l border-border bg-card shadow-2xl">
            <div className="flex items-center justify-between border-b border-border px-6 py-4">
              <div>
                <h3 className="text-lg font-bold text-foreground">Edit Team Member Profile</h3>
                <p className="text-xs text-muted-foreground">{editingUser.email}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="rounded-lg p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSaveEditProfile} className="flex flex-1 flex-col overflow-y-auto">
              <div className="flex-1 space-y-4 p-6">
                {editingUser.isProtectedOwner && (
                  <div className="flex items-start gap-2.5 rounded-lg border border-purple-500/30 bg-purple-500/10 p-3 text-xs text-purple-800 dark:text-purple-200">
                    <Lock className="mt-0.5 h-4 w-4 shrink-0" />
                    <div>
                      <strong>Protected Owner Account:</strong> Role (Super Admin) and Status
                      (Active) are permanently locked against accidental revocation for{' '}
                      <code>{editingUser.email}</code>.
                    </div>
                  </div>
                )}

                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Full Name
                  </label>
                  <input
                    type="text"
                    required
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    placeholder="e.g., Mir Mehraj Ahmad"
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      Designation
                    </label>
                    <input
                      type="text"
                      value={editDesignation}
                      onChange={(e) => setEditDesignation(e.target.value)}
                      placeholder="e.g., Inside-Sales Lead"
                      className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      Mobile Number
                    </label>
                    <input
                      type="tel"
                      value={editMobile}
                      onChange={(e) => setEditMobile(e.target.value)}
                      placeholder="+91 98XXXXXXXX"
                      className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      Pharma RBAC Role
                    </label>
                    <select
                      disabled={editingUser.isProtectedOwner}
                      value={editRole}
                      onChange={(e) => setEditRole(e.target.value as PharmaRoleId)}
                      className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      {PHARMA_ROLES.map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      Seat Status
                    </label>
                    <select
                      disabled={editingUser.isProtectedOwner}
                      value={editStatus}
                      onChange={(e) =>
                        setEditStatus(e.target.value as 'approved' | 'pending' | 'rejected')
                      }
                      className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    >
                      <option value="approved">Active (Approved)</option>
                      <option value="pending">Pending Review</option>
                      <option value="rejected">Revoked</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Workspace Access
                  </label>
                  <select
                    disabled={editingUser.isProtectedOwner}
                    value={editPortalAccess}
                    onChange={(e) => setEditPortalAccess(e.target.value as PortalAccess)}
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    {PORTAL_ACCESS_OPTIONS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label} — {p.description}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Assigned States & UTs */}
                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      Assigned States / Territories ({editStates.length} selected)
                    </label>
                    {editStates.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setEditStates([])}
                        className="text-xs font-medium text-indigo-600 hover:underline dark:text-indigo-400 cursor-pointer"
                      >
                        Clear (All India)
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    value={editStateSearch}
                    onChange={(e) => setEditStateSearch(e.target.value)}
                    placeholder="Filter 36 States & UTs..."
                    className="mb-2 w-full rounded-lg border border-border bg-background px-3 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-indigo-500"
                  />
                  <div className="grid max-h-48 grid-cols-2 gap-1.5 overflow-y-auto rounded-lg border border-border bg-background p-2.5">
                    {ALL_STATES.filter((st) =>
                      st.toLowerCase().includes(editStateSearch.trim().toLowerCase()),
                    ).map((st) => {
                      const checked = editStates.includes(st);
                      return (
                        <button
                          key={st}
                          type="button"
                          onClick={() => toggleStateItem(editStates, setEditStates, st)}
                          className={`flex items-center justify-between rounded-md border px-2.5 py-1.5 text-left text-xs transition-colors cursor-pointer ${
                            checked
                              ? 'border-indigo-500/40 bg-indigo-500/15 font-semibold text-indigo-700 dark:text-indigo-300'
                              : 'border-transparent hover:bg-muted text-foreground'
                          }`}
                        >
                          <span className="truncate">{st}</span>
                          {checked && <Check className="h-3.5 w-3.5 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 border-t border-border bg-muted/40 px-6 py-4">
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
                  className="rounded-lg border border-border bg-background px-4 py-2 text-sm font-medium text-foreground hover:bg-accent cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingProfile}
                  className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
                >
                  {isSavingProfile ? <Spinner className="h-4 w-4" /> : null}
                  Save Profile
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Upgraded Add User Modal */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <div className="max-h-[92vh] w-full max-w-xl overflow-hidden rounded-xl border border-border bg-card shadow-2xl flex flex-col">
            <div className="flex items-center justify-between border-b border-border bg-muted/40 px-6 py-4">
              <div>
                <h3 className="text-lg font-bold text-foreground">Provision New Team Member</h3>
                <p className="text-xs text-muted-foreground">
                  Assign 4-tier Pharma RBAC role and operating state territories
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsAddModalOpen(false)}
                className="rounded-lg p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleAddSubmit} className="overflow-y-auto p-6 space-y-4">
              {addError && (
                <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-700 dark:text-rose-300">
                  {addError}
                </div>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Full Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="e.g., Sneha Mehta"
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Work Email *
                  </label>
                  <input
                    type="email"
                    required
                    value={newEmail}
                    onChange={(e) => setNewEmail(e.target.value)}
                    placeholder="sneha@madroscpharma.in"
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Designation
                  </label>
                  <input
                    type="text"
                    value={newDesignation}
                    onChange={(e) => setNewDesignation(e.target.value)}
                    placeholder="e.g., Territory Inside-Sales Exec"
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Mobile Number
                  </label>
                  <input
                    type="tel"
                    value={newMobile}
                    onChange={(e) => setNewMobile(e.target.value)}
                    placeholder="+91 98XXXXXXXX"
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Pharma RBAC Role *
                  </label>
                  <select
                    value={newRole}
                    onChange={(e) => {
                      const nextRole = e.target.value as PharmaRoleId;
                      setNewRole(nextRole);
                      if (nextRole === 'super_admin') setNewPortalAccess('both');
                    }}
                    className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    {PHARMA_ROLES.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                      Initial Password (Min 8 chars) *
                    </label>
                    <button
                      type="button"
                      onClick={generateStrongPassword}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 hover:underline dark:text-indigo-400 cursor-pointer"
                    >
                      <Sparkles className="h-3 w-3" />
                      Generate
                    </button>
                  </div>
                  <div className="relative">
                    <input
                      type={showNewUserPassword ? 'text' : 'password'}
                      required
                      minLength={8}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="Min 8 chars, upper, number, symbol"
                      className="w-full rounded-lg border border-border bg-background pl-3 pr-10 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewUserPassword((prev) => !prev)}
                      aria-label={showNewUserPassword ? 'Hide password' : 'Show password'}
                      title={showNewUserPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                    >
                      {showNewUserPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  {newPassword.length > 0 && (
                    <div className="mt-1 flex items-center justify-between text-[11px] text-muted-foreground">
                      <span>Strength: {newPwdStrength.label}</span>
                      <span>{newPwdStrength.score}/4 checks</span>
                    </div>
                  )}
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                  Workspace Access *
                </label>
                <select
                  value={newPortalAccess}
                  onChange={(e) => setNewPortalAccess(e.target.value as PortalAccess)}
                  className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  {PORTAL_ACCESS_OPTIONS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label} — {p.description}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Assigned States / Territories ({newStates.length} selected)
                  </label>
                  {newStates.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setNewStates([])}
                      className="text-xs text-indigo-600 hover:underline dark:text-indigo-400 cursor-pointer"
                    >
                      Clear
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  value={addStateSearch}
                  onChange={(e) => setAddStateSearch(e.target.value)}
                  placeholder="Search states/UTs (leave empty for All India)..."
                  className="mb-2 w-full rounded-lg border border-border bg-background px-3 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-indigo-500"
                />
                <div className="grid max-h-36 grid-cols-2 gap-1.5 overflow-y-auto rounded-lg border border-border bg-background p-2">
                  {ALL_STATES.filter((st) =>
                    st.toLowerCase().includes(addStateSearch.trim().toLowerCase()),
                  ).map((st) => {
                    const checked = newStates.includes(st);
                    return (
                      <button
                        key={st}
                        type="button"
                        onClick={() => toggleStateItem(newStates, setNewStates, st)}
                        className={`flex items-center justify-between rounded px-2 py-1 text-left text-xs transition-colors cursor-pointer ${
                          checked
                            ? 'bg-indigo-500/15 font-semibold text-indigo-700 dark:text-indigo-300'
                            : 'hover:bg-muted text-foreground'
                        }`}
                      >
                        <span className="truncate">{st}</span>
                        {checked && <Check className="h-3.5 w-3.5 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 border-t border-border pt-4">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="rounded-lg border border-border px-4 py-2 text-sm font-medium text-foreground hover:bg-muted cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isCreating}
                  className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
                >
                  {isCreating ? (
                    <>
                      <Spinner className="h-4 w-4" /> Provisioning...
                    </>
                  ) : (
                    'Create Team Member'
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Change / Generate User Password Modal */}
      {passwordTargetUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md overflow-hidden rounded-2xl border border-border bg-card shadow-2xl">
            <div className="flex items-center justify-between border-b border-border px-5 py-4">
              <div>
                <h3 className="text-base font-bold text-foreground flex items-center gap-2">
                  <KeyRound className="h-4 w-4 text-indigo-500" />
                  Change / Generate Password
                </h3>
                <p className="text-xs text-muted-foreground">
                  {passwordTargetUser.name || passwordTargetUser.email} · {passwordTargetUser.email}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPasswordTargetUser(null)}
                className="rounded-lg p-1 text-muted-foreground hover:bg-accent cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleApplyDirectPassword} className="space-y-4 p-5">
              {modalPasswordError && (
                <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-300">
                  {modalPasswordError}
                </div>
              )}

              <div>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    New Password (Min 8 chars)
                  </label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setModalNewPassword(buildStrongPassword());
                        setShowModalPassword(true);
                      }}
                      className="inline-flex items-center gap-1 rounded-md border border-indigo-500/35 bg-indigo-500/10 px-2 py-0.5 text-[11px] font-bold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-500/20 cursor-pointer"
                    >
                      <Sparkles className="h-3 w-3" />
                      Generate Strong
                    </button>
                    {modalNewPassword && (
                      <button
                        type="button"
                        onClick={() => handleCopyPassword(passwordTargetUser.email, modalNewPassword)}
                        className="inline-flex items-center gap-1 rounded-md border border-border bg-muted px-2 py-0.5 text-[11px] font-semibold text-foreground hover:bg-accent cursor-pointer"
                      >
                        <Copy className="h-3 w-3" />
                        Copy
                      </button>
                    )}
                  </div>
                </div>

                <div className="relative">
                  <input
                    type={showModalPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    value={modalNewPassword}
                    onChange={(e) => setModalNewPassword(e.target.value)}
                    placeholder="Enter or click Generate Strong..."
                    className="w-full rounded-lg border border-border bg-background pl-3 pr-10 py-2 font-mono text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowModalPassword((v) => !v)}
                    aria-label={showModalPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    {showModalPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>

                {modalNewPassword.length > 0 && (
                  <div className="mt-2 flex items-center justify-between text-[11px] text-muted-foreground">
                    <span>Strength: {modalPwdStrength.label}</span>
                    <span>{modalPwdStrength.score}/4 checks</span>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                {passwordTargetUser.email ? (
                  <button
                    type="button"
                    onClick={() => void onResetPassword(passwordTargetUser)}
                    className="text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-400 cursor-pointer"
                  >
                    Send Reset Email Instead
                  </button>
                ) : (
                  <span />
                )}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPasswordTargetUser(null)}
                    className="rounded-lg border border-border px-3.5 py-2 text-xs font-medium text-foreground hover:bg-muted cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isUpdatingPassword}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-bold text-white hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
                  >
                    {isUpdatingPassword ? <Spinner className="h-3.5 w-3.5" /> : <KeyRound className="h-3.5 w-3.5" />}
                    Apply &amp; Save Password
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
