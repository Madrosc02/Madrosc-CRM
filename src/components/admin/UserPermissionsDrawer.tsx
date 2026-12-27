import React, { useEffect, useState } from 'react';
import { Lock, RotateCcw, Save, ShieldCheck, SlidersHorizontal, X } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import type { AdminUserRecord, PortalAccess } from '../../lib/adminGovernance';
import {
  type AppModuleKey,
  getDefaultUserAuthorities,
  getDefaultVisibleModules,
  LEADS_MODULE_DEFS,
  PARTNER_CRM_MODULE_DEFS,
  USER_AUTHORITY_DEFS,
  type UserAuthoritiesMap,
  type UserAuthorityKey,
  type VisibleModulesMap,
} from '../../lib/userPermissions';
import { useToast } from '../../contexts/ToastContext';

interface UserPermissionsDrawerProps {
  user: AdminUserRecord | null;
  isOpen: boolean;
  onClose: () => void;
  onSaved: () => void;
}

export const UserPermissionsDrawer: React.FC<UserPermissionsDrawerProps> = ({
  user,
  isOpen,
  onClose,
  onSaved,
}) => {
  const { addToast } = useToast();

  const [displayName, setDisplayName] = useState('');
  const [workspaceAccess, setWorkspaceAccess] = useState<PortalAccess>('partner_crm');
  const [isActive, setIsActive] = useState(true);
  const [visibleModules, setVisibleModules] = useState<VisibleModulesMap>({});
  const [userAuthorities, setUserAuthorities] = useState<UserAuthoritiesMap>({});
  const [canAccessPurchase, setCanAccessPurchase] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!user || !isOpen) return;
    setDisplayName(user.name || user.email.split('@')[0] || '');
    setWorkspaceAccess(user.isProtectedOwner ? 'both' : user.portalAccess || 'partner_crm');
    setIsActive(user.isProtectedOwner ? true : user.status === 'approved');

    let cancelled = false;
    setIsLoading(true);
    void (async () => {
      try {
        const authUserId = user.user_id || user.id;
        const { data, error: fetchErr } = await supabase
          .from('user_roles')
          .select('display_name, is_active, workspace_access, visible_modules, user_authorities, can_access_purchase')
          .eq('user_id', authUserId)
          .single();
        if (cancelled) return;
        const defaultMods = getDefaultVisibleModules(user.enterpriseRole, user.portalAccess);
        const defaultAuths = getDefaultUserAuthorities(user.enterpriseRole);

        let roleRow: any = data;
        if (fetchErr && /column|schema cache|42703|PGRST204/i.test(String(fetchErr.message || fetchErr.code || ''))) {
          const fallback = await supabase
            .from('user_roles')
            .select('display_name, is_active, workspace_access, visible_modules, user_authorities')
            .eq('user_id', authUserId)
            .single();
          roleRow = fallback.data;
        }
        if (cancelled) return;

        if (roleRow) {
          if (roleRow.display_name && String(roleRow.display_name).trim()) {
            setDisplayName(String(roleRow.display_name).trim());
          }
          if (typeof roleRow.is_active === 'boolean') {
            setIsActive(user.isProtectedOwner ? true : roleRow.is_active);
          }
          if (
            roleRow.workspace_access === 'partner_crm' ||
            roleRow.workspace_access === 'leads_acquisition' ||
            roleRow.workspace_access === 'both'
          ) {
            setWorkspaceAccess(
              user.isProtectedOwner ? 'both' : (roleRow.workspace_access as PortalAccess),
            );
          }
          const dbMods =
            roleRow.visible_modules && typeof roleRow.visible_modules === 'object'
              ? (roleRow.visible_modules as VisibleModulesMap)
              : {};
          const dbAuths =
            roleRow.user_authorities && typeof roleRow.user_authorities === 'object'
              ? (roleRow.user_authorities as UserAuthoritiesMap)
              : {};
          const purchaseFlag = Boolean(user.isProtectedOwner || roleRow.can_access_purchase === true);
          setCanAccessPurchase(purchaseFlag);
          setVisibleModules({ ...defaultMods, ...dbMods, purchase: purchaseFlag });
          setUserAuthorities({ ...defaultAuths, ...dbAuths, can_access_purchase: purchaseFlag });
        } else {
          setCanAccessPurchase(Boolean(user.isProtectedOwner));
          setVisibleModules(defaultMods);
          setUserAuthorities(defaultAuths);
        }
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [user, isOpen]);

  if (!isOpen || !user) return null;

  const isOwner = Boolean(user.isProtectedOwner);

  const toggleModule = (key: AppModuleKey) => {
    if (isOwner) return;
    if (key === 'purchase') {
      const next = !canAccessPurchase;
      setCanAccessPurchase(next);
      setVisibleModules((prev) => ({ ...prev, purchase: next }));
      setUserAuthorities((prev) => ({ ...prev, can_access_purchase: next }));
      return;
    }
    setVisibleModules((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const toggleAuthority = (key: UserAuthorityKey) => {
    if (isOwner) return;
    if (key === 'can_access_purchase') {
      const next = !canAccessPurchase;
      setCanAccessPurchase(next);
      setVisibleModules((prev) => ({ ...prev, purchase: next }));
      setUserAuthorities((prev) => ({ ...prev, can_access_purchase: next }));
      return;
    }
    setUserAuthorities((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handleResetToDefaults = () => {
    setCanAccessPurchase(false);
    setVisibleModules(getDefaultVisibleModules(user.enterpriseRole, workspaceAccess));
    setUserAuthorities(getDefaultUserAuthorities(user.enterpriseRole));
    addToast('Reset toggles to role defaults. Click Save Permissions to apply.', 'info');
  };

  const handleSave = async () => {
    setIsSaving(true);
    try {
      const ws = isOwner ? 'both' : workspaceAccess;
      const payload: Record<string, any> = {
        display_name: displayName.trim() || null,
        name: displayName.trim() || null,
        is_active: isOwner ? true : isActive,
        workspace_access: ws,
        portal_access: ws === 'leads_acquisition' ? 'acquisition_portal' : ws,
        can_access_purchase: isOwner ? true : canAccessPurchase,
        visible_modules: isOwner
          ? getDefaultVisibleModules('super_admin', 'both')
          : { ...visibleModules, purchase: canAccessPurchase },
        user_authorities: isOwner
          ? getDefaultUserAuthorities('super_admin')
          : { ...userAuthorities, can_access_purchase: canAccessPurchase },
      };
      const authUserId = user.user_id || user.id;
      const { error } = await supabase
        .from('user_roles')
        .update(payload)
        .eq('user_id', authUserId);
      if (error) throw error;
      addToast(`Saved permissions for ${displayName.trim() || user.email}`, 'success');
      onSaved();
      onClose();
    } catch (err) {
      addToast(
        err instanceof Error
          ? err.message
          : 'Run phase4b_user_permissions_and_real_team.sql migration in Supabase first.',
        'error',
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/55 backdrop-blur-[1px]">
      <div className="w-full max-w-2xl h-full bg-card border-l border-border shadow-2xl flex flex-col">
        {/* Header */}
        <div className="px-5 py-4 border-b border-border flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <SlidersHorizontal className="size-4 text-primary shrink-0" />
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-foreground truncate">
                Access &amp; Authority Matrix — {displayName || user.email}
              </h2>
              <p className="text-[11px] text-muted-foreground truncate">
                {user.email} · {isOwner ? 'Protected Super Admin Owner' : user.enterpriseRole}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {!isOwner && (
              <button
                type="button"
                onClick={handleResetToDefaults}
                className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1.5 text-[11px] font-semibold text-foreground hover:bg-muted cursor-pointer"
              >
                <RotateCcw className="size-3" />
                Reset to Role Defaults
              </button>
            )}
            <button
              type="button"
              onClick={handleSave}
              disabled={isSaving || isLoading}
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-primary-foreground hover:bg-primary-hover cursor-pointer disabled:opacity-50"
            >
              <Save className="size-3.5" />
              {isSaving ? 'Saving...' : 'Save Permissions'}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
            >
              <X className="size-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5 text-xs">
          {isOwner && (
            <div className="rounded-xl border border-emerald-500/40 bg-emerald-50/75 dark:bg-emerald-950/35 px-3.5 py-2.5 flex items-center gap-2 text-emerald-800 dark:text-emerald-200 font-semibold">
              <Lock className="size-4 shrink-0" />
              Primary Owner account is protected by `protect_primary_owner_role()` and retains full access across both workspaces.
            </div>
          )}

          {/* Profile & Workspace Access Row */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-xl border border-border bg-muted/25 p-3.5">
            <div>
              <label className="font-semibold text-muted-foreground">Display Name</label>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Full Name"
                className="mt-1 w-full rounded-lg border border-input bg-background px-2.5 py-1.5 text-foreground"
              />
            </div>

            <div>
              <label className="font-semibold text-muted-foreground">Workspace Access</label>
              <select
                value={workspaceAccess}
                disabled={isOwner}
                onChange={(e) => setWorkspaceAccess(e.target.value as PortalAccess)}
                className="mt-1 w-full rounded-lg border border-input bg-background px-2.5 py-1.5 text-foreground disabled:opacity-60"
              >
                <option value="partner_crm">Partner CRM Only</option>
                <option value="leads_acquisition">Leads &amp; Acquisition Only</option>
                <option value="both">Both Workspaces</option>
              </select>
            </div>

            <div className="flex flex-col justify-between">
              <label className="font-semibold text-muted-foreground">Account Status</label>
              <button
                type="button"
                disabled={isOwner}
                onClick={() => setIsActive((v) => !v)}
                className={`mt-1 inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 font-bold cursor-pointer disabled:opacity-60 ${
                  isActive
                    ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : 'border-rose-500/40 bg-rose-500/15 text-rose-700 dark:text-rose-300'
                }`}
              >
                <ShieldCheck className="size-3.5" />
                {isActive ? 'Active User' : 'Disabled'}
              </button>
            </div>
          </div>

          {/* Section A: Visible Pages & Modules */}
          <div className="space-y-3">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-foreground">
              Section A — Visible Pages &amp; Modules
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Partner CRM Modules */}
              <div className="rounded-xl border border-border p-3.5 space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-primary">
                  Partner CRM Modules
                </p>
                {PARTNER_CRM_MODULE_DEFS.map((m) => {
                  const checked = isOwner ? true : m.key === 'purchase' ? canAccessPurchase : Boolean(visibleModules[m.key]);
                  const isTradeSecret = m.key === 'purchase';
                  return (
                    <label
                      key={m.key}
                      className={`flex items-start gap-2.5 rounded-lg px-2 py-1.5 hover:bg-muted/40 cursor-pointer ${
                        isTradeSecret ? 'border border-amber-500/40 bg-amber-50/50 dark:bg-amber-950/20' : ''
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={isOwner}
                        onChange={() => toggleModule(m.key)}
                        className="mt-0.5 rounded border-input text-primary"
                      />
                      <span className="min-w-0">
                        <span className="flex flex-wrap items-center gap-1.5 font-semibold text-foreground leading-tight">
                          <span>{m.label}</span>
                          {isTradeSecret && (
                            <span className="inline-flex items-center rounded-full border border-amber-500/40 bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                              Trade-Secret Restricted
                            </span>
                          )}
                        </span>
                        {m.description && (
                          <span className="block text-[10px] text-muted-foreground">
                            {m.description}
                          </span>
                        )}
                      </span>
                    </label>
                  );
                })}
              </div>

              {/* Leads & Acquisition Modules */}
              <div className="rounded-xl border border-border p-3.5 space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                  Leads &amp; Acquisition Modules
                </p>
                {LEADS_MODULE_DEFS.map((m) => {
                  const checked = isOwner ? true : Boolean(visibleModules[m.key]);
                  return (
                    <label
                      key={m.key}
                      className="flex items-start gap-2.5 rounded-lg px-2 py-1.5 hover:bg-muted/40 cursor-pointer"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={isOwner}
                        onChange={() => toggleModule(m.key)}
                        className="mt-0.5 rounded border-input text-emerald-600"
                      />
                      <span className="min-w-0">
                        <span className="block font-semibold text-foreground leading-tight">
                          {m.label}
                        </span>
                        {m.description && (
                          <span className="block text-[10px] text-muted-foreground">
                            {m.description}
                          </span>
                        )}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Section B: Functional Authorities & Sensitive Actions */}
          <div className="space-y-3">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-foreground">
              Section B — Functional Authorities &amp; Sensitive Actions
            </h3>
            <div className="rounded-lg border border-amber-500/40 bg-amber-50/75 dark:bg-amber-950/35 px-3 py-2 text-[11px] font-semibold text-amber-800 dark:text-amber-200">
              Leads data downloads are strictly locked to Super Admin only; executives may only download Proforma PDFs.
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 rounded-xl border border-border p-3.5">
              {USER_AUTHORITY_DEFS.map((a) => {
                const checked = isOwner ? true : Boolean(userAuthorities[a.key]);
                return (
                  <label
                    key={a.key}
                    className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 hover:bg-muted/40 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      disabled={isOwner}
                      onChange={() => toggleAuthority(a.key)}
                      className="rounded border-input text-primary"
                    />
                    <span className="font-semibold text-foreground">{a.label}</span>
                  </label>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
