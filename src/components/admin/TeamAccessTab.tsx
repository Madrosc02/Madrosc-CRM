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
  ShieldAlert,
  ShieldOff,
  SlidersHorizontal,
  Sparkles,
  UserCheck,
  X,
} from 'lucide-react';
import { indianStatesAndDistricts } from '../../data/indianStatesAndDistricts';
import {
  type AdminUserRecord,
  evaluatePasswordStrength,
  getAdminUserStatusMeta,
  getPharmaRoleMeta,
  PHARMA_ROLES,
  type PharmaRoleId,
  PORTAL_ACCESS_OPTIONS,
  type PortalAccess,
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
  onConfigurePermissions: (user: AdminUserRecord) => void;
  onOffboardUser: (user: AdminUserRecord) => void;
  isAddModalOpen: boolean;
  setIsAddModalOpen: (open: boolean) => void;
}

const ALL_STATES = Object.keys(indianStatesAndDistricts).sort();

function getInitials(name: string | null, email: string): string {
  const source = (name || email.split('@')[0] || 'U').trim();
  return source
    .split(/[\s._-]+/)
    .filter(Boolean)
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
}

function getRoleSelectTint(role: PharmaRoleId): string {
  switch (role) {
    case 'super_admin':
      return 'border-purple-300 bg-purple-50/70 text-purple-800 dark:border-purple-800 dark:bg-purple-950/40 dark:text-purple-200';
    case 'sales_manager':
      return 'border-indigo-300 bg-indigo-50/70 text-indigo-800 dark:border-indigo-800 dark:bg-indigo-950/40 dark:text-indigo-200';
    case 'accounts_compliance':
      return 'border-amber-300 bg-amber-50/70 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200';
    default:
      return 'border-sky-300 bg-sky-50/70 text-sky-800 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-200';
  }
}

function getWorkspaceSelectTint(access: PortalAccess): string {
  switch (access) {
    case 'both':
      return 'border-emerald-300 bg-emerald-50/70 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200';
    case 'leads_acquisition':
      return 'border-amber-300 bg-amber-50/70 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200';
    default:
      return 'border-blue-300 bg-blue-50/70 text-blue-800 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-200';
  }
}

export const TeamAccessTab: React.FC<TeamAccessTabProps> = ({
  users,
  loading,
  currentUserId,
  actionLoadingId,
  onUpdateUserProfile,
  onResetPassword,
  onSetUserPassword,
  onCreateUser,
  onConfigurePermissions,
  onOffboardUser,
  isAddModalOpen,
  setIsAddModalOpen,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | PharmaRoleId>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'approved' | 'rejected' | 'pending'>('all');
  const [showNewUserPassword, setShowNewUserPassword] = useState(false);

  // Direct Change / Generate Password Modal State
  const [passwordTargetUser, setPasswordTargetUser] = useState<AdminUserRecord | null>(null);
  const [modalNewPassword, setModalNewPassword] = useState('');
  const [showModalPassword, setShowModalPassword] = useState(true);
  const [isUpdatingPassword, setIsUpdatingPassword] = useState(false);
  const [modalPasswordError, setModalPasswordError] = useState<string | null>(null);
  const [confirmResetEmail, setConfirmResetEmail] = useState(false);
  const [isSendingResetEmail, setIsSendingResetEmail] = useState(false);
  const [copiedModalPwd, setCopiedModalPwd] = useState(false);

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

  const statusCounts = useMemo(() => {
    const approved = users.filter((u) => u.status === 'approved').length;
    const rejected = users.filter((u) => u.status === 'rejected').length;
    const pending = users.filter((u) => u.status === 'pending').length;
    return { all: users.length, approved, rejected, pending };
  }, [users]);

  const missingNamesUsers = useMemo(() => users.filter((u) => !u.name || !u.name.trim()), [users]);

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return users
      .filter((u) => {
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
          getAdminUserStatusMeta(u.status).label,
        ]
          .join(' ')
          .toLowerCase();
        return haystack.includes(q);
      })
      .sort((a, b) => {
        // Primary Owner first, then Active users, then Pending, then Revoked
        if (a.isProtectedOwner !== b.isProtectedOwner) return a.isProtectedOwner ? -1 : 1;
        const rank = (s: AdminUserRecord['status']) =>
          s === 'approved' ? 0 : s === 'pending' ? 1 : 2;
        return rank(a.status) - rank(b.status);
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
    setConfirmResetEmail(false);
    setCopiedModalPwd(false);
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

  const handleConfirmResetEmail = async () => {
    if (!passwordTargetUser) return;
    setIsSendingResetEmail(true);
    try {
      await onResetPassword(passwordTargetUser);
      setConfirmResetEmail(false);
    } finally {
      setIsSendingResetEmail(false);
    }
  };

  const handleCopyModalPassword = (pwd: string) => {
    void navigator.clipboard.writeText(pwd).then(() => {
      setCopiedModalPwd(true);
      setTimeout(() => setCopiedModalPwd(false), 1800);
    });
  };

  const statusPills: {
    id: 'all' | 'approved' | 'rejected' | 'pending';
    label: string;
    count: number;
  }[] = [
    { id: 'all', label: 'All', count: statusCounts.all },
    { id: 'approved', label: 'Active', count: statusCounts.approved },
    { id: 'rejected', label: 'Revoked', count: statusCounts.rejected },
    { id: 'pending', label: 'Pending', count: statusCounts.pending },
  ];

  return (
    <div className="space-y-3">
      {/* Unified Directory Toolbar */}
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-card px-4 py-3 shadow-xs lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          {/* Status Triage Pills */}
          <div className="inline-flex items-center gap-1 rounded-lg border border-border bg-muted/40 p-1">
            {statusPills.map((pill) => {
              const active = statusFilter === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setStatusFilter(pill.id)}
                  className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-[#0F1E3D] text-white shadow-xs dark:bg-indigo-600'
                      : 'text-muted-foreground hover:bg-background hover:text-foreground'
                  }`}
                >
                  <span>{pill.label}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] leading-none tabular-nums ${
                      active ? 'bg-white/20 text-white' : 'bg-muted text-muted-foreground'
                    }`}
                  >
                    {pill.count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="relative min-w-[210px] flex-1 sm:max-w-[250px]">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search name, email, phone..."
              className="h-8 w-full rounded-lg border border-border bg-background pl-8 pr-3 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value as 'all' | PharmaRoleId)}
            className="h-8 rounded-lg border border-border bg-background px-2.5 text-xs font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <option value="all">All Roles</option>
            {PHARMA_ROLES.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {missingNamesUsers.length > 0 && (
            <button
              type="button"
              onClick={() => openEditDrawer(missingNamesUsers[0])}
              title="Click to complete missing full names and boost your Security Health Score"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-amber-500/35 bg-amber-50/80 px-2.5 text-[11px] font-semibold text-amber-800 hover:bg-amber-100 dark:bg-amber-950/35 dark:text-amber-300 cursor-pointer whitespace-nowrap"
            >
              <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
              {missingNamesUsers.length} missing name{missingNamesUsers.length === 1 ? '' : 's'} · Complete
            </button>
          )}
          <span
            title="Supabase Auth hashes passwords with one-way bcrypt. Use Set / Gen to issue a new one-time password."
            className="inline-flex h-8 items-center gap-1 rounded-lg border border-border bg-muted/40 px-2.5 text-[11px] font-medium text-muted-foreground whitespace-nowrap"
          >
            <Lock className="h-3 w-3 shrink-0" />
            Bcrypt Encrypted
          </span>
        </div>
      </div>

      {/* Unified Single-Source-of-Truth Team & Access Table (Zero horizontal scroll at 1280px) */}
      <div className="overflow-hidden rounded-xl border border-border bg-card shadow-xs">
        <div className="max-h-[600px] overflow-auto">
          <table className="w-full table-fixed text-left text-xs">
            <thead className="sticky top-0 z-10 border-b border-[#C7D9F2] bg-[#EBF2FC] text-[10.5px] font-bold uppercase tracking-wider text-[#1E3A5F] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
              <tr>
                <th className="w-[245px] px-4 py-2.5">Team Member</th>
                <th className="w-[148px] px-2.5 py-2.5">Pharma Role</th>
                <th className="w-[148px] px-2.5 py-2.5">Workspace</th>
                <th className="w-[106px] px-2.5 py-2.5">Territory</th>
                <th className="w-[108px] px-2.5 py-2.5">Status &amp; Seen</th>
                <th className="w-[92px] px-2.5 py-2.5">Password</th>
                <th className="w-[158px] px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-6 py-12 text-center text-muted-foreground">
                    <Spinner className="mx-auto mb-2 h-6 w-6" />
                    Loading team directory...
                  </td>
                </tr>
              ) : filteredUsers.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-6 py-12 text-center text-muted-foreground">
                    No team members match the current filters.
                  </td>
                </tr>
              ) : (
                filteredUsers.map((member) => {
                  const statusMeta = getAdminUserStatusMeta(member.status);
                  const isSelf = currentUserId === member.user_id;
                  const isOwner = member.isProtectedOwner;
                  const isBusy = actionLoadingId === member.id;
                  const isRevoked = member.status === 'rejected';
                  const lastLoginDate = member.lastLoginAt ? new Date(member.lastLoginAt) : null;
                  const avatarTone = isOwner
                    ? 'bg-[#0F1E3D] text-white dark:bg-indigo-600'
                    : isRevoked
                    ? 'bg-slate-200 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                    : 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-200';

                  return (
                    <tr
                      key={member.id}
                      className={`transition-colors hover:bg-muted/35 ${
                        isRevoked ? 'bg-slate-50/50 dark:bg-slate-900/25' : ''
                      }`}
                    >
                      {/* 1. Team Member (Avatar + Name/Set Name + Owner + Designation + Email) */}
                      <td className="px-4 py-3 align-middle">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <div
                            className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${avatarTone}`}
                          >
                            {getInitials(member.name, member.email)}
                          </div>
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex items-center gap-1.5 flex-nowrap">
                              {member.name ? (
                                <span
                                  className="truncate font-semibold text-foreground"
                                  title={member.name}
                                >
                                  {member.name}
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => openEditDrawer(member)}
                                  className="inline-flex shrink-0 items-center gap-1 rounded border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[10.5px] font-semibold text-amber-700 hover:bg-amber-500/20 dark:text-amber-300 cursor-pointer whitespace-nowrap"
                                >
                                  <Edit3 className="h-2.5 w-2.5" />
                                  Set Name
                                </button>
                              )}
                              {isOwner && (
                                <span
                                  title="Primary owner account is permanently protected against demotion, restriction, or revocation."
                                  className="inline-flex shrink-0 items-center gap-0.5 rounded-full border border-purple-500/30 bg-purple-500/10 px-1.5 py-0.5 text-[9.5px] font-bold text-purple-700 dark:text-purple-300 whitespace-nowrap"
                                >
                                  <Lock className="h-2.5 w-2.5" />
                                  Owner
                                </span>
                              )}
                              {isSelf && !isOwner && (
                                <span className="shrink-0 rounded-full border border-border bg-muted px-1.5 py-0.5 text-[9.5px] font-semibold text-muted-foreground whitespace-nowrap">
                                  You
                                </span>
                              )}
                            </div>

                            <div
                              className="truncate text-[11px] font-medium text-muted-foreground"
                              title={member.designation}
                            >
                              {member.designation}
                            </div>

                            <div
                              className="flex items-center gap-1.5 truncate font-mono text-[10.5px] text-muted-foreground"
                              title={`${member.email}${member.mobile ? ` · ${member.mobile}` : ' · Mobile not set'}`}
                            >
                              <span className="truncate">{member.email || '—'}</span>
                              {member.mobile ? (
                                <span className="hidden xl:inline-flex shrink-0 items-center gap-0.5 font-sans text-[10px] text-slate-500">
                                  <Phone className="h-2.5 w-2.5" />
                                  {member.mobile}
                                </span>
                              ) : null}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* 2. Pharma Role (Single Control — No Duplicate Badge+Select) */}
                      <td className="px-2.5 py-3 align-middle">
                        {isOwner ? (
                          <span className="inline-flex w-full items-center justify-center gap-1 rounded-lg border border-purple-300 bg-purple-50 px-2 py-1.5 text-[11px] font-semibold text-purple-800 dark:border-purple-800 dark:bg-purple-950/40 dark:text-purple-200 whitespace-nowrap">
                            <Lock className="h-3 w-3 shrink-0" />
                            Super Admin
                          </span>
                        ) : (
                          <select
                            aria-label={`Change role for ${member.email}`}
                            disabled={isBusy || isSelf}
                            value={member.enterpriseRole}
                            onChange={(e) =>
                              void onUpdateUserProfile(member, {
                                enterpriseRole: e.target.value as PharmaRoleId,
                              })
                            }
                            className={`w-full rounded-lg border px-2 py-1.5 text-[11px] font-semibold transition-colors disabled:opacity-55 focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer ${getRoleSelectTint(
                              member.enterpriseRole,
                            )}`}
                          >
                            {PHARMA_ROLES.map((r) => (
                              <option key={r.id} value={r.id} className="bg-card text-foreground">
                                {r.label}
                              </option>
                            ))}
                          </select>
                        )}
                      </td>

                      {/* 3. Workspace Access (Single Control — No Duplicate Badge+Select) */}
                      <td className="px-2.5 py-3 align-middle">
                        {isOwner ? (
                          <span className="inline-flex w-full items-center justify-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2 py-1.5 text-[11px] font-semibold text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200 whitespace-nowrap">
                            <Globe className="h-3 w-3 shrink-0" />
                            Both Workspaces
                          </span>
                        ) : (
                          <select
                            aria-label={`Change portal access for ${member.email}`}
                            disabled={isBusy || isSelf}
                            value={member.portalAccess}
                            onChange={(e) =>
                              void onUpdateUserProfile(member, {
                                portalAccess: e.target.value as PortalAccess,
                              })
                            }
                            className={`w-full rounded-lg border px-2 py-1.5 text-[11px] font-semibold transition-colors disabled:opacity-55 focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer ${getWorkspaceSelectTint(
                              member.portalAccess,
                            )}`}
                          >
                            {PORTAL_ACCESS_OPTIONS.map((p) => (
                              <option key={p.id} value={p.id} className="bg-card text-foreground">
                                {p.shortLabel}
                              </option>
                            ))}
                          </select>
                        )}
                      </td>

                      {/* 4. Assigned Territories */}
                      <td className="px-2.5 py-3 align-middle">
                        {member.assignedStates.length === 0 ? (
                          isOwner ? (
                            <span className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-100 px-2 py-1 text-[10.5px] font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 whitespace-nowrap">
                              <MapPin className="h-3 w-3 shrink-0" />
                              All India
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => openEditDrawer(member)}
                              title="Assign states or leave empty for All India"
                              className="inline-flex items-center gap-1 rounded-md border border-dashed border-slate-300 bg-background px-2 py-1 text-[10.5px] font-medium text-muted-foreground hover:border-indigo-400 hover:text-indigo-600 dark:border-slate-700 cursor-pointer whitespace-nowrap"
                            >
                              <MapPin className="h-3 w-3 shrink-0" />
                              Unassigned
                            </button>
                          )
                        ) : (
                          <button
                            type="button"
                            onClick={() => openEditDrawer(member)}
                            title={member.assignedStates.join(', ')}
                            className="flex flex-wrap gap-1 text-left cursor-pointer"
                          >
                            <span className="inline-flex max-w-[82px] items-center truncate rounded-md border border-indigo-500/20 bg-indigo-500/10 px-1.5 py-0.5 text-[10.5px] font-medium text-indigo-700 dark:text-indigo-300">
                              {member.assignedStates[0]}
                            </span>
                            {member.assignedStates.length > 1 && (
                              <span className="rounded-md border border-border bg-muted px-1 py-0.5 text-[10px] font-semibold text-muted-foreground tabular-nums">
                                +{member.assignedStates.length - 1}
                              </span>
                            )}
                          </button>
                        )}
                      </td>

                      {/* 5. Unified Status & Last Seen */}
                      <td className="px-2.5 py-3 align-middle">
                        <div className="space-y-1">
                          <span
                            className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10.5px] font-semibold whitespace-nowrap ${statusMeta.badgeClass}`}
                          >
                            {statusMeta.label}
                          </span>
                          <div className="truncate text-[10px] text-muted-foreground tabular-nums">
                            {lastLoginDate && !Number.isNaN(lastLoginDate.getTime())
                              ? lastLoginDate.toLocaleDateString('en-IN', {
                                  day: '2-digit',
                                  month: 'short',
                                }) +
                                ', ' +
                                lastLoginDate.toLocaleTimeString('en-IN', {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })
                              : 'Never'}
                          </div>
                        </div>
                      </td>

                      {/* 6. Credentials */}
                      <td className="px-2.5 py-3 align-middle">
                        {isRevoked ? (
                          <span
                            title="Re-activate this seat before issuing a new password"
                            className="inline-flex items-center gap-1 rounded-md border border-border bg-muted/50 px-2 py-1 text-[10.5px] font-medium text-muted-foreground whitespace-nowrap"
                          >
                            <Lock className="h-3 w-3 shrink-0" />
                            Disabled
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => openPasswordModal(member)}
                            title="Set or generate a one-time password"
                            className="inline-flex items-center gap-1 rounded-md border border-indigo-500/35 bg-indigo-50/75 px-2 py-1 text-[10.5px] font-semibold text-indigo-700 hover:bg-indigo-600 hover:text-white dark:bg-indigo-950/40 dark:text-indigo-300 transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <KeyRound className="h-3 w-3 shrink-0" />
                            Set / Gen
                          </button>
                        )}
                      </td>

                      {/* 7. Actions (Granular Access Drawer + Edit + Contextual Approve/Reactivate/Offboard) */}
                      <td className="px-4 py-3 text-right align-middle whitespace-nowrap">
                        {isBusy ? (
                          <Spinner className="inline-block h-4 w-4" />
                        ) : (
                          <div className="inline-flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => onConfigurePermissions(member)}
                              title="Configure sidebar modules & granular authorities"
                              className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-300 bg-background px-2 text-[10.5px] font-semibold text-foreground hover:bg-muted dark:border-slate-700 cursor-pointer"
                            >
                              <SlidersHorizontal className="h-3 w-3 text-[#0F1E3D] dark:text-indigo-300" />
                              Access
                            </button>

                            <button
                              type="button"
                              onClick={() => openEditDrawer(member)}
                              title="Edit name, designation, phone & territories"
                              className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
                            >
                              <Edit3 className="h-3.5 w-3.5" />
                            </button>

                            {member.status === 'pending' && (
                              <button
                                type="button"
                                onClick={() =>
                                  void onUpdateUserProfile(member, { status: 'approved' })
                                }
                                title="Approve user seat"
                                className="inline-flex h-7 items-center gap-1 rounded-md bg-emerald-600 px-2 text-[10.5px] font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                              >
                                <UserCheck className="h-3 w-3" />
                                Approve
                              </button>
                            )}

                            {isRevoked && (
                              <button
                                type="button"
                                onClick={() =>
                                  void onUpdateUserProfile(member, { status: 'approved' })
                                }
                                title="Re-activate revoked account"
                                className="inline-flex h-7 items-center gap-1 rounded-md bg-emerald-600 px-2 text-[10.5px] font-semibold text-white hover:bg-emerald-700 cursor-pointer"
                              >
                                <UserCheck className="h-3 w-3" />
                                Activate
                              </button>
                            )}

                            {member.status === 'approved' && !isOwner && !isSelf && (
                              <button
                                type="button"
                                onClick={() => onOffboardUser(member)}
                                title="Offboard & atomically reassign open leads/tasks"
                                className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-rose-500/30 bg-rose-500/10 text-rose-700 hover:bg-rose-600 hover:text-white dark:text-rose-300 transition-colors cursor-pointer"
                              >
                                <ShieldOff className="h-3.5 w-3.5" />
                              </button>
                            )}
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
                <h3 className="text-base font-bold text-foreground">Edit Team Member Profile</h3>
                <p className="text-xs text-muted-foreground font-mono">{editingUser.email}</p>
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
                      <strong>Protected Owner Account:</strong> Role (Super Admin), Workspace
                      (Both), and Status (Active) are permanently locked for{' '}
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

              <div className="flex items-center justify-between gap-2.5 border-t border-border bg-muted/40 px-6 py-4">
                {editingUser.status !== 'rejected' ? (
                  <button
                    type="button"
                    onClick={() => {
                      const target = editingUser;
                      setEditingUser(null);
                      openPasswordModal(target);
                    }}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-400 cursor-pointer"
                  >
                    <KeyRound className="h-3.5 w-3.5" />
                    Reset Password
                  </button>
                ) : (
                  <span />
                )}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingUser(null)}
                    className="rounded-lg border border-border bg-background px-4 py-2 text-xs font-medium text-foreground hover:bg-accent cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={isSavingProfile}
                    className="inline-flex items-center gap-2 rounded-lg bg-[#0F1E3D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#162C56] dark:bg-indigo-600 dark:hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
                  >
                    {isSavingProfile ? <Spinner className="h-3.5 w-3.5" /> : null}
                    Save Profile
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Provision New Team Member Modal */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <div className="flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-xl border border-border bg-card shadow-2xl">
            <div className="flex items-center justify-between border-b border-border bg-muted/40 px-6 py-4">
              <div>
                <h3 className="text-base font-bold text-foreground">Provision New Team Member</h3>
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

            <form onSubmit={handleAddSubmit} className="space-y-4 overflow-y-auto p-6">
              {addError && (
                <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-300">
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
                    placeholder="e.g., Full Name"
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
                    placeholder="name@madroscpharma.in"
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
                      Initial Password *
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
                      className="w-full rounded-lg border border-border bg-background py-2 pl-3 pr-10 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                    <button
                      type="button"
                      onClick={() => setShowNewUserPassword((prev) => !prev)}
                      aria-label={showNewUserPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer"
                    >
                      {showNewUserPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  {newPassword.length > 0 && (
                    <div className="mt-1 flex items-center justify-between text-[11px] text-muted-foreground">
                      <span>Strength: {newPwdStrength.label}</span>
                      <span className="tabular-nums">{newPwdStrength.score}/4 checks</span>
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

              <div className="flex items-center justify-end gap-2.5 border-t border-border pt-4">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="rounded-lg border border-border px-4 py-2 text-xs font-medium text-foreground hover:bg-muted cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isCreating}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#0F1E3D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#162C56] dark:bg-indigo-600 dark:hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
                >
                  {isCreating ? (
                    <>
                      <Spinner className="h-3.5 w-3.5" /> Provisioning...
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

      {/* Change / Generate User Password Modal (Inline 2-Click Reset Email Confirm — Zero window.confirm) */}
      {passwordTargetUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md overflow-hidden rounded-2xl border border-border bg-card shadow-2xl">
            <div className="flex items-center justify-between border-b border-border px-5 py-4">
              <div className="min-w-0">
                <h3 className="flex items-center gap-2 text-sm font-bold text-foreground">
                  <KeyRound className="h-4 w-4 text-[#0F1E3D] dark:text-indigo-400" />
                  Set or Generate Password
                </h3>
                <p className="truncate text-xs text-muted-foreground font-mono">
                  {passwordTargetUser.email}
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
              <p className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-[11px] text-muted-foreground">
                Existing passwords are irreversibly hashed (bcrypt). Assigning a new password opens a one-time copy modal and never saves plaintext to browser storage.
              </p>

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
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setModalNewPassword(buildStrongPassword());
                        setShowModalPassword(true);
                      }}
                      className="inline-flex items-center gap-1 rounded-md border border-indigo-500/35 bg-indigo-500/10 px-2 py-0.5 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-500/20 dark:text-indigo-300 cursor-pointer"
                    >
                      <Sparkles className="h-3 w-3" />
                      Generate
                    </button>
                    {modalNewPassword && (
                      <button
                        type="button"
                        onClick={() => handleCopyModalPassword(modalNewPassword)}
                        className="inline-flex items-center gap-1 rounded-md border border-border bg-muted px-2 py-0.5 text-[11px] font-semibold text-foreground hover:bg-accent cursor-pointer"
                      >
                        {copiedModalPwd ? (
                          <Check className="h-3 w-3 text-emerald-500" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                        {copiedModalPwd ? 'Copied' : 'Copy'}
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
                    placeholder="Enter or click Generate..."
                    className="w-full rounded-lg border border-border bg-background py-2 pl-3 pr-10 font-mono text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-indigo-500"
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
                  <div className="mt-1.5 flex items-center justify-between text-[11px] text-muted-foreground">
                    <span>Strength: {modalPwdStrength.label}</span>
                    <span className="tabular-nums">{modalPwdStrength.score}/4 checks</span>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
                {passwordTargetUser.email ? (
                  confirmResetEmail ? (
                    <div className="inline-flex items-center gap-1.5 text-[11px]">
                      <span className="font-semibold text-amber-700 dark:text-amber-300">
                        Send link?
                      </span>
                      <button
                        type="button"
                        disabled={isSendingResetEmail}
                        onClick={() => void handleConfirmResetEmail()}
                        className="rounded bg-amber-600 px-2 py-0.5 font-semibold text-white hover:bg-amber-700 cursor-pointer disabled:opacity-50"
                      >
                        {isSendingResetEmail ? 'Sending...' : 'Yes'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmResetEmail(false)}
                        className="rounded border border-border px-2 py-0.5 font-medium text-muted-foreground hover:bg-muted cursor-pointer"
                      >
                        No
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmResetEmail(true)}
                      className="text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-400 cursor-pointer"
                    >
                      Send Reset Email
                    </button>
                  )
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
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F1E3D] px-4 py-2 text-xs font-semibold text-white hover:bg-[#162C56] dark:bg-indigo-600 dark:hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
                  >
                    {isUpdatingPassword ? (
                      <Spinner className="h-3.5 w-3.5" />
                    ) : (
                      <KeyRound className="h-3.5 w-3.5" />
                    )}
                    Save Password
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
