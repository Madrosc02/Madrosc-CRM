import { useCallback, useMemo } from 'react';
import { useAuth } from '../contexts/AuthContext';
import {
  type AppModuleKey,
  getDefaultUserAuthorities,
  getDefaultVisibleModules,
  type UserAuthorityKey,
} from '../lib/userPermissions';

const PROTECTED_OWNER_EMAIL = 'mirmehrajahmad31@gmail.com';

/**
 * PHASE 4B: Real-time per-user feature visibility & authority enforcement hook.
 * Super Admin / primary owner always retains full access.
 */
export function useUserPermissions() {
  const {
    user,
    userRole,
    enterpriseRole,
    workspaceAccess,
    visibleModules,
    userAuthorities,
    canAccessPurchase,
  } = useAuth();

  const isSuperAdmin = useMemo(() => {
    const email = (user?.email || '').trim().toLowerCase();
    return (
      email === PROTECTED_OWNER_EMAIL ||
      enterpriseRole === 'super_admin' ||
      userRole === 'admin'
    );
  }, [user?.email, enterpriseRole, userRole]);

  const defaultModules = useMemo(
    () => getDefaultVisibleModules(enterpriseRole, workspaceAccess),
    [enterpriseRole, workspaceAccess],
  );

  const defaultAuthorities = useMemo(
    () => getDefaultUserAuthorities(enterpriseRole),
    [enterpriseRole],
  );

  const canViewModule = useCallback(
    (moduleKey: AppModuleKey): boolean => {
      if (isSuperAdmin) return true;
      if (
        visibleModules &&
        typeof visibleModules === 'object' &&
        Object.prototype.hasOwnProperty.call(visibleModules, moduleKey)
      ) {
        return Boolean(visibleModules[moduleKey]);
      }
      return Boolean(defaultModules[moduleKey]);
    },
    [isSuperAdmin, visibleModules, defaultModules],
  );

  const hasAuthority = useCallback(
    (authorityKey: UserAuthorityKey): boolean => {
      if (isSuperAdmin) return true;
      if (
        userAuthorities &&
        typeof userAuthorities === 'object' &&
        Object.prototype.hasOwnProperty.call(userAuthorities, authorityKey)
      ) {
        return Boolean(userAuthorities[authorityKey]);
      }
      return Boolean(defaultAuthorities[authorityKey]);
    },
    [isSuperAdmin, userAuthorities, defaultAuthorities],
  );

  const hasPurchaseAccess = useMemo(() => {
    const email = (user?.email || '').trim().toLowerCase();
    if (email === PROTECTED_OWNER_EMAIL) return true;
    // Strict trade-secret firewall: Leads-only users NEVER get Purchase access
    if (workspaceAccess === 'leads_acquisition') return false;
    return Boolean(canAccessPurchase);
  }, [user?.email, workspaceAccess, canAccessPurchase]);

  return {
    isSuperAdmin,
    hasPurchaseAccess,
    canViewModule,
    hasAuthority,
    visibleModules,
    userAuthorities,
  };
}
