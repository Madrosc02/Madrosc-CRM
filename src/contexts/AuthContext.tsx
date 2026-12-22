import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { User, Session } from '@supabase/supabase-js';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import type { UserAuthoritiesMap, VisibleModulesMap } from '../lib/userPermissions';

export type WorkspaceAccess = 'partner_crm' | 'leads_acquisition' | 'both';
export type ActiveWorkspace = 'partner_crm' | 'leads_acquisition';

const ACTIVE_WORKSPACE_KEY = 'madrosc_active_workspace';
const PROTECTED_OWNER_EMAIL = 'mirmehrajahmad31@gmail.com';

export function resolveWorkspaceAccess(
    row: {
        workspace_access?: string | null;
        portal_access?: string | null;
        enterprise_role?: string | null;
        role?: string | null;
        email?: string | null;
    } | null | undefined,
    fallbackEmail?: string | null,
): WorkspaceAccess {
    const email = (row?.email || fallbackEmail || '').trim().toLowerCase();
    if (email === PROTECTED_OWNER_EMAIL) return 'both';

    if (
        row?.workspace_access === 'partner_crm' ||
        row?.workspace_access === 'leads_acquisition' ||
        row?.workspace_access === 'both'
    ) {
        return row.workspace_access;
    }
    if (row?.portal_access === 'acquisition_portal') return 'leads_acquisition';
    if (row?.portal_access === 'both') return 'both';
    if (row?.portal_access === 'partner_crm') return 'partner_crm';
    if (row?.enterprise_role === 'super_admin' || row?.role === 'admin') return 'both';
    return 'partner_crm';
}

function readStoredWorkspace(): ActiveWorkspace | null {
    try {
        const raw = sessionStorage.getItem(ACTIVE_WORKSPACE_KEY);
        if (raw === 'partner_crm' || raw === 'leads_acquisition') return raw;
    } catch {
        // Ignore storage errors
    }
    return null;
}

function writeStoredWorkspace(ws: ActiveWorkspace | null) {
    try {
        if (ws) sessionStorage.setItem(ACTIVE_WORKSPACE_KEY, ws);
        else sessionStorage.removeItem(ACTIVE_WORKSPACE_KEY);
    } catch {
        // Ignore storage errors
    }
}

interface AuthContextType {
    user: User | null;
    session: Session | null;
    loading: boolean;
    userRole: string | null;
    enterpriseRole: string | null;
    userDisplayName: string | null;
    userStatus: string | null;
    workspaceAccess: WorkspaceAccess | null;
    activeWorkspace: ActiveWorkspace | null;
    visibleModules: VisibleModulesMap | null;
    userAuthorities: UserAuthoritiesMap | null;
    canAccessPurchase: boolean | null;
    authError: string | null;
    selectWorkspace: (ws: ActiveWorkspace | null) => void;
    refreshAuthSession: () => Promise<Session | null>;
    signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [user, setUser] = useState<User | null>(null);
    const [session, setSession] = useState<Session | null>(null);
    const [loading, setLoading] = useState(true);
    const [userRole, setUserRole] = useState<string | null>(null);
    const [enterpriseRole, setEnterpriseRole] = useState<string | null>(null);
    const [userDisplayName, setUserDisplayName] = useState<string | null>(null);
    const [userStatus, setUserStatus] = useState<string | null>(null);
    const [workspaceAccess, setWorkspaceAccess] = useState<WorkspaceAccess | null>(null);
    const [activeWorkspace, setActiveWorkspace] = useState<ActiveWorkspace | null>(() => readStoredWorkspace());
    const [visibleModules, setVisibleModules] = useState<VisibleModulesMap | null>(null);
    const [userAuthorities, setUserAuthorities] = useState<UserAuthoritiesMap | null>(null);
    const [canAccessPurchase, setCanAccessPurchase] = useState<boolean | null>(null);
    const [authError, setAuthError] = useState<string | null>(null);
    const activeUserIdRef = useRef<string | null>(null);
    const isMountedRef = useRef(true);

    const selectWorkspace = useCallback((ws: ActiveWorkspace | null) => {
        setActiveWorkspace(ws);
        writeStoredWorkspace(ws);
    }, []);

    const fetchUserRole = useCallback(async (userId: string, userEmail?: string | null, retries = 3) => {
        if (!isMountedRef.current || activeUserIdRef.current !== userId) return;
        try {
            let data: any = null;
            let error: any = null;

            const extRes = await supabase
                .from('user_roles')
                .select('*')
                .eq('user_id', userId)
                .single();

            data = extRes.data;
            error = extRes.error;

            if (error && /column|schema cache|42703|PGRST204/i.test(String(error.message || error.code || ''))) {
                const midRes = await supabase
                    .from('user_roles')
                    .select('role, status, email')
                    .eq('user_id', userId)
                    .single();
                data = midRes.data;
                error = midRes.error;

                if (error && /column|schema cache|42703|PGRST204/i.test(String(error.message || error.code || ''))) {
                    const baseRes = await supabase
                        .from('user_roles')
                        .select('role, status')
                        .eq('user_id', userId)
                        .single();
                    data = baseRes.data;
                    error = baseRes.error;
                }
            }

            if (!isMountedRef.current || activeUserIdRef.current !== userId) return;

            if (error) {
                if (error.code === 'PGRST116') {
                    const isOwner = (userEmail || '').trim().toLowerCase() === PROTECTED_OWNER_EMAIL;
                    const fallbackAccess: WorkspaceAccess = isOwner ? 'both' : 'partner_crm';
                    setUserRole(isOwner ? 'admin' : 'user');
                    setEnterpriseRole(isOwner ? 'super_admin' : 'inside_sales_executive');
                    setUserDisplayName(userEmail?.split('@')[0] || 'Executive');
                    setUserStatus('approved');
                    setWorkspaceAccess(fallbackAccess);
                    setCanAccessPurchase(isOwner);
                    if (fallbackAccess !== 'both') {
                        selectWorkspace('partner_crm');
                    }
                    setAuthError(null);
                    return;
                }
                throw error;
            }

            if (data) {
                const resolvedAccess = resolveWorkspaceAccess(data, userEmail);
                const resolvedRole = data.role || 'user';
                const resolvedEnterprise =
                    data.enterprise_role ||
                    (resolvedRole === 'admin' ? 'super_admin' : 'inside_sales_executive');
                const resolvedName =
                    (data.display_name && String(data.display_name).trim()) ||
                    (data.name && String(data.name).trim()) ||
                    (data.email || userEmail || '').split('@')[0] ||
                    'Executive';

                const isOwnerEmail =
                    (data.email || userEmail || '').trim().toLowerCase() === PROTECTED_OWNER_EMAIL;
                const isDeactivated = !isOwnerEmail && data.is_active === false;

                if (isDeactivated) {
                    setUserRole('user');
                    setEnterpriseRole(resolvedEnterprise);
                    setUserDisplayName(resolvedName);
                    setUserStatus('rejected');
                    setWorkspaceAccess(resolvedAccess);
                    setAuthError('Account Access Revoked — Contact Management');
                    void supabase.auth.signOut();
                    return;
                }

                setUserRole(resolvedRole);
                setEnterpriseRole(resolvedEnterprise);
                setUserDisplayName(resolvedName);
                setUserStatus(data.status || 'approved');
                setWorkspaceAccess(resolvedAccess);
                setVisibleModules(
                    data.visible_modules && typeof data.visible_modules === 'object'
                        ? data.visible_modules
                        : null,
                );
                setUserAuthorities(
                    data.user_authorities && typeof data.user_authorities === 'object'
                        ? data.user_authorities
                        : null,
                );
                setCanAccessPurchase(
                    isOwnerEmail || data.can_access_purchase === true,
                );

                if (resolvedAccess === 'partner_crm') {
                    selectWorkspace('partner_crm');
                } else if (resolvedAccess === 'leads_acquisition') {
                    selectWorkspace('leads_acquisition');
                } else {
                    const stored = readStoredWorkspace();
                    setActiveWorkspace(stored);
                }
                setAuthError(null);
            }
        } catch (e: any) {
            if (!isMountedRef.current || activeUserIdRef.current !== userId) return;
            console.error(`Error fetching user role (${retries} retries left):`, e);
            if (retries > 0) {
                await new Promise((resolve) => setTimeout(resolve, 500));
                if (!isMountedRef.current || activeUserIdRef.current !== userId) return;
                await fetchUserRole(userId, userEmail, retries - 1);
            } else {
                const isOwner = (userEmail || '').trim().toLowerCase() === PROTECTED_OWNER_EMAIL;
                setUserRole((prev) => prev ?? (isOwner ? 'admin' : 'user'));
                setEnterpriseRole((prev) => prev ?? (isOwner ? 'super_admin' : 'inside_sales_executive'));
                setUserStatus((prev) => prev ?? (isOwner ? 'approved' : 'pending'));
                setWorkspaceAccess((prev) => prev ?? (isOwner ? 'both' : 'partner_crm'));
                setAuthError(e.message || JSON.stringify(e));
            }
        }
    }, [selectWorkspace]);

    useEffect(() => {
        isMountedRef.current = true;
        let resolved = false;

        if (!isSupabaseConfigured) {
            setAuthError('Supabase configuration is missing.');
            setLoading(false);
            return () => {
                isMountedRef.current = false;
            };
        }

        const applySession = (nextSession: Session | null) => {
            if (!isMountedRef.current) return;
            const nextUserId = nextSession?.user?.id ?? null;
            activeUserIdRef.current = nextUserId;
            setSession(nextSession);
            setUser(nextSession?.user ?? null);

            if (!nextUserId) {
                setUserRole(null);
                setEnterpriseRole(null);
                setUserDisplayName(null);
                setUserStatus(null);
                setWorkspaceAccess(null);
                setVisibleModules(null);
                setUserAuthorities(null);
                setCanAccessPurchase(null);
                setAuthError(null);
            }
        };

        const timer = setTimeout(() => {
            if (isMountedRef.current && !resolved) {
                setLoading(false);
            }
        }, 10000);

        const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => {
            if (!isMountedRef.current) return;
            applySession(nextSession);
            resolved = true;
            clearTimeout(timer);
            setLoading(false);
        });

        supabase.auth.getSession()
            .then(async ({ data: { session: initialSession } }) => {
                if (!isMountedRef.current) return;
                let activeSession = initialSession;
                if (activeSession?.expires_at && activeSession.expires_at * 1000 <= Date.now() + 30_000) {
                    const { data: refreshed, error: refreshErr } = await supabase.auth.refreshSession();
                    if (!isMountedRef.current) return;
                    activeSession = refreshErr ? null : refreshed.session;
                }
                applySession(activeSession);
                resolved = true;
                clearTimeout(timer);
                setLoading(false);
            })
            .catch(() => {
                resolved = true;
                clearTimeout(timer);
                if (isMountedRef.current) setLoading(false);
            });

        return () => {
            isMountedRef.current = false;
            clearTimeout(timer);
            subscription.unsubscribe();
        };
    }, []);

    const userId = user?.id ?? null;
    const userEmail = user?.email ?? null;
    const accessToken = session?.access_token ?? null;
    useEffect(() => {
        if (!userId || !accessToken) return;
        fetchUserRole(userId, userEmail);
    }, [userId, userEmail, accessToken, fetchUserRole]);

    const refreshAuthSession = useCallback(async (): Promise<Session | null> => {
        const { data, error } = await supabase.auth.refreshSession();
        if (error) {
            const { data: fallback } = await supabase.auth.getSession();
            if (!fallback.session?.access_token && isMountedRef.current) {
                activeUserIdRef.current = null;
                setSession(null);
                setUser(null);
                setUserRole(null);
                setEnterpriseRole(null);
                setUserStatus(null);
                setWorkspaceAccess(null);
            }
            return fallback.session ?? null;
        }
        if (isMountedRef.current) {
            const nextSession = data.session ?? null;
            activeUserIdRef.current = nextSession?.user?.id ?? null;
            setSession(nextSession);
            setUser(nextSession?.user ?? null);
        }
        return data.session ?? null;
    }, []);

    const signOut = async () => {
        try {
            await supabase.auth.signOut();
        } catch (error) {
            console.error('Error signing out:', error);
        } finally {
            activeUserIdRef.current = null;
            setUser(null);
            setSession(null);
            setUserRole(null);
            setEnterpriseRole(null);
            setUserDisplayName(null);
            setUserStatus(null);
            setWorkspaceAccess(null);
            setCanAccessPurchase(null);
            selectWorkspace(null);

            const keysToRemove: string[] = [];
            for (let i = 0; i < localStorage.length; i++) {
                const key = localStorage.key(i);
                if (key && (key.startsWith('sb-') || key.startsWith('supabase'))) {
                    keysToRemove.push(key);
                }
            }
            keysToRemove.forEach((key) => localStorage.removeItem(key));
            sessionStorage.clear();
            window.location.href = '/login';
        }
    };

    const value: AuthContextType = {
        user,
        session,
        loading,
        userRole,
        enterpriseRole,
        userDisplayName,
        userStatus,
        workspaceAccess,
        activeWorkspace,
        visibleModules,
        userAuthorities,
        canAccessPurchase,
        authError,
        selectWorkspace,
        refreshAuthSession,
        signOut,
    };

    return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = () => {
    const context = useContext(AuthContext);
    if (context === undefined) {
        throw new Error('useAuth must be used within an AuthProvider');
    }
    return context;
};
