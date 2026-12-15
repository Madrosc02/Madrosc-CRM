import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { User, Session } from '@supabase/supabase-js';
import { supabase, isSupabaseConfigured } from '../lib/supabase';

export type PortalAccess = 'partner_crm' | 'acquisition_portal' | 'both';

export const PORTAL_ACCESS_DENIED_MESSAGE =
    'Your account is assigned to the Madrosc Growth & Acquisition Portal. Please log in at leads.madrosc-crm.pages.dev.';

const PORTAL_ERROR_STORAGE_KEY = 'madrosc_portal_access_error';
const PROTECTED_OWNER_EMAIL = 'mirmehrajahmad31@gmail.com';

export function resolvePortalAccess(
    row: { portal_access?: string | null; enterprise_role?: string | null; role?: string | null; email?: string | null } | null | undefined,
    fallbackEmail?: string | null,
): PortalAccess {
    const email = (row?.email || fallbackEmail || '').trim().toLowerCase();
    if (email === PROTECTED_OWNER_EMAIL) return 'both';
    if (
        row?.portal_access === 'partner_crm' ||
        row?.portal_access === 'acquisition_portal' ||
        row?.portal_access === 'both'
    ) {
        return row.portal_access;
    }
    if (row?.enterprise_role === 'super_admin' || row?.role === 'admin') {
        return 'both';
    }
    return 'partner_crm';
}

interface AuthContextType {
    user: User | null;
    session: Session | null;
    loading: boolean;
    userRole: string | null;
    userStatus: string | null;
    portalAccess: PortalAccess | null;
    portalAccessDeniedMessage: string | null;
    authError: string | null;
    clearPortalAccessError: () => void;
    refreshAuthSession: () => Promise<Session | null>;
    signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [user, setUser] = useState<User | null>(null);
    const [session, setSession] = useState<Session | null>(null);
    const [loading, setLoading] = useState(true);
    const [userRole, setUserRole] = useState<string | null>(null);
    const [userStatus, setUserStatus] = useState<string | null>(null);
    const [portalAccess, setPortalAccess] = useState<PortalAccess | null>(null);
    const [portalAccessDeniedMessage, setPortalAccessDeniedMessage] = useState<string | null>(() => {
        try {
            return sessionStorage.getItem(PORTAL_ERROR_STORAGE_KEY);
        } catch {
            return null;
        }
    });
    const [authError, setAuthError] = useState<string | null>(null);
    const activeUserIdRef = useRef<string | null>(null);
    const isMountedRef = useRef(true);

    const clearPortalAccessError = useCallback(() => {
        setPortalAccessDeniedMessage(null);
        try {
            sessionStorage.removeItem(PORTAL_ERROR_STORAGE_KEY);
        } catch {
            // Ignore storage errors
        }
    }, []);

    const purgeSupabaseTokens = useCallback(() => {
        const keysToRemove: string[] = [];
        for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (key && (key.startsWith('sb-') || key.startsWith('supabase'))) {
                keysToRemove.push(key);
            }
        }
        keysToRemove.forEach((key) => localStorage.removeItem(key));
    }, []);

    const enforceAcquisitionPortalSignOut = useCallback(async () => {
        try {
            sessionStorage.setItem(PORTAL_ERROR_STORAGE_KEY, PORTAL_ACCESS_DENIED_MESSAGE);
        } catch {
            // Ignore storage errors
        }
        activeUserIdRef.current = null;
        if (isMountedRef.current) {
            setUser(null);
            setSession(null);
            setUserRole(null);
            setUserStatus(null);
            setPortalAccess(null);
            setPortalAccessDeniedMessage(PORTAL_ACCESS_DENIED_MESSAGE);
            setAuthError(null);
        }
        try {
            await supabase.auth.signOut();
        } catch (err) {
            console.error('Error signing out acquisition-only user:', err);
        }
        purgeSupabaseTokens();
    }, [purgeSupabaseTokens]);

    const fetchUserRole = useCallback(async (userId: string, userEmail?: string | null, retries = 3) => {
        if (!isMountedRef.current || activeUserIdRef.current !== userId) return;
        try {
            let data: any = null;
            let error: any = null;

            const extRes = await supabase
                .from('user_roles')
                .select('role, status, portal_access, enterprise_role, email')
                .eq('user_id', userId)
                .single();

            data = extRes.data;
            error = extRes.error;

            if (error && /column|schema cache|42703|PGRST204/i.test(String(error.message || error.code || ''))) {
                const baseRes = await supabase
                    .from('user_roles')
                    .select('role, status, email')
                    .eq('user_id', userId)
                    .single();
                data = baseRes.data;
                error = baseRes.error;
            }

            if (!isMountedRef.current || activeUserIdRef.current !== userId) return;

            if (error) {
                // PGRST116 = no rows found. Legacy users without a role row are treated as approved regular users.
                if (error.code === 'PGRST116') {
                    setUserRole('user');
                    setUserStatus('approved');
                    setPortalAccess('partner_crm');
                    setAuthError(null);
                    return;
                }
                throw error;
            }

            if (data) {
                const resolvedPortal = resolvePortalAccess(data, userEmail);
                if (resolvedPortal === 'acquisition_portal') {
                    await enforceAcquisitionPortalSignOut();
                    return;
                }
                clearPortalAccessError();
                setUserRole(data.role || 'user');
                setUserStatus(data.status || 'approved');
                setPortalAccess(resolvedPortal);
                setAuthError(null);
            }
        } catch (e: any) {
            if (!isMountedRef.current || activeUserIdRef.current !== userId) return;
            console.error(`Error fetching user role (${retries} retries left):`, e);
            if (retries > 0) {
                await new Promise(resolve => setTimeout(resolve, 500));
                if (!isMountedRef.current || activeUserIdRef.current !== userId) return;
                await fetchUserRole(userId, userEmail, retries - 1);
            } else {
                console.warn('Failed to fetch user role after all retries.');
                setUserRole(prev => prev ?? 'user');
                setUserStatus(prev => prev ?? 'pending');
                setPortalAccess(prev => prev ?? 'partner_crm');
                setAuthError(e.message || JSON.stringify(e));
            }
        }
    }, [clearPortalAccessError, enforceAcquisitionPortalSignOut]);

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
                setUserStatus(null);
                setPortalAccess(null);
                setAuthError(null);
            }
        };

        // Safety fallback: give slow connections 10s before unlocking UI
        const timer = setTimeout(() => {
            if (isMountedRef.current && !resolved) {
                console.warn('⚠️ Supabase auth check timed out after 10s. Forcing load to finish.');
                setLoading(false);
            }
        }, 10000);

        // Keep onAuthStateChange synchronous — never await supabase.from() inside this callback
        // because GoTrueClient holds navigator.locks while notifying listeners, which deadlocks DB calls.
        const { data: { subscription } } = supabase.auth.onAuthStateChange((event, nextSession) => {
            if (!isMountedRef.current) return;
            console.log('🔐 Auth state change:', event, nextSession?.user?.email || 'no user');

            applySession(nextSession);
            resolved = true;
            clearTimeout(timer);
            setLoading(false);

            if (event === 'TOKEN_REFRESHED') {
                console.log('🔄 Token refreshed successfully');
            }
            if (event === 'SIGNED_OUT') {
                console.warn('⚠️ User signed out (event received)');
            }
        });

        // Initial session bootstrap (also handles expired-token refresh cleanly)
        supabase.auth.getSession()
            .then(async ({ data: { session: initialSession }, error }) => {
                if (!isMountedRef.current) return;

                if (error) {
                    console.error('❌ Initial getSession error:', error.message);
                }

                // If cached access token is already expired or within 30s of expiry, force a refresh now
                let activeSession = initialSession;
                if (activeSession?.expires_at && activeSession.expires_at * 1000 <= Date.now() + 30_000) {
                    console.log('🔄 Initial access token expired or expiring soon — refreshing session...');
                    const { data: refreshed, error: refreshErr } = await supabase.auth.refreshSession();
                    if (!isMountedRef.current) return;
                    if (refreshErr) {
                        console.error('❌ Session refresh failed:', refreshErr.message);
                        activeSession = null;
                    } else {
                        activeSession = refreshed.session;
                    }
                }

                console.log('🔐 Initial session:', activeSession ? `✅ ${activeSession.user.email}` : '❌ no active session');
                applySession(activeSession);
                resolved = true;
                clearTimeout(timer);
                setLoading(false);
            })
            .catch((err) => {
                console.error('❌ Failed to get session:', err);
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

    // Fetch role safely outside the auth lock whenever user/token changes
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
            console.error('❌ Manual session refresh failed:', error.message);
            const { data: fallback } = await supabase.auth.getSession();
            if (!fallback.session?.access_token && isMountedRef.current) {
                activeUserIdRef.current = null;
                setSession(null);
                setUser(null);
                setUserRole(null);
                setUserStatus(null);
                setPortalAccess(null);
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
            setUserStatus(null);
            setPortalAccess(null);
            clearPortalAccessError();

            purgeSupabaseTokens();
            sessionStorage.clear();

            window.location.href = '/login';
        }
    };

    const value = {
        user,
        session,
        loading,
        userRole,
        userStatus,
        portalAccess,
        portalAccessDeniedMessage,
        authError,
        clearPortalAccessError,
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
