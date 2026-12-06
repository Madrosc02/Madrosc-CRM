import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { User, Session } from '@supabase/supabase-js';
import { supabase, isSupabaseConfigured } from '../lib/supabase';

interface AuthContextType {
    user: User | null;
    session: Session | null;
    loading: boolean;
    userRole: string | null;
    userStatus: string | null;
    authError: string | null;
    signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
    const [user, setUser] = useState<User | null>(null);
    const [session, setSession] = useState<Session | null>(null);
    const [loading, setLoading] = useState(true);
    const [userRole, setUserRole] = useState<string | null>(null);
    const [userStatus, setUserStatus] = useState<string | null>(null);
    const [authError, setAuthError] = useState<string | null>(null);
    const activeUserIdRef = useRef<string | null>(null);
    const isMountedRef = useRef(true);

    const fetchUserRole = async (userId: string, retries = 3) => {
        if (!isMountedRef.current || activeUserIdRef.current !== userId) return;
        try {
            const { data, error } = await supabase
                .from('user_roles')
                .select('role, status')
                .eq('user_id', userId)
                .single();

            if (!isMountedRef.current || activeUserIdRef.current !== userId) return;

            if (error) {
                // PGRST116 = no rows found. Legacy users without a role row are treated as approved regular users.
                if (error.code === 'PGRST116') {
                    setUserRole('user');
                    setUserStatus('approved');
                    setAuthError(null);
                    return;
                }
                throw error;
            }

            if (data) {
                setUserRole(data.role || 'user');
                setUserStatus(data.status || 'approved');
                setAuthError(null);
            }
        } catch (e: any) {
            if (!isMountedRef.current || activeUserIdRef.current !== userId) return;
            console.error(`Error fetching user role (${retries} retries left):`, e);
            if (retries > 0) {
                await new Promise(resolve => setTimeout(resolve, 500));
                if (!isMountedRef.current || activeUserIdRef.current !== userId) return;
                await fetchUserRole(userId, retries - 1);
            } else {
                console.warn('Failed to fetch user role after all retries.');
                setUserRole(prev => prev ?? 'user');
                // Do not elevate failed lookups to 'approved'; keep existing status or block as 'pending'
                setUserStatus(prev => prev ?? 'pending');
                setAuthError(e.message || JSON.stringify(e));
            }
        }
    };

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

        // Safety fallback: give slow connections 10s before unlocking UI
        const timer = setTimeout(() => {
            if (isMountedRef.current && !resolved) {
                console.warn("⚠️ Supabase auth check timed out after 10s. Forcing load to finish.");
                setLoading(false);
            }
        }, 10000);

        // Check active sessions and sets the user
        supabase.auth.getSession()
            .then(async ({ data: { session } }) => {
                if (!isMountedRef.current) return;

                console.log('🔐 getSession result:', session ? `✅ ${session.user.email}` : '❌ no session');

                activeUserIdRef.current = session?.user?.id ?? null;
                setSession(session);
                setUser(session?.user ?? null);
                if (session?.user) {
                    await fetchUserRole(session.user.id);
                }
                resolved = true;
                clearTimeout(timer);
                if (isMountedRef.current) setLoading(false);
            })
            .catch((err) => {
                console.error("❌ Failed to get session:", err);
                resolved = true;
                clearTimeout(timer);
                if (isMountedRef.current) setLoading(false);
            });

        // Listen for changes on auth state (sign in, sign out, etc.)
        const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event, session) => {
            console.log('🔐 Auth state change:', event, session?.user?.email || 'no user');

            if (event === 'INITIAL_SESSION') return; // Handled by getSession

            if (!isMountedRef.current) return;

            const nextUserId = session?.user?.id ?? null;
            activeUserIdRef.current = nextUserId;
            setSession(session);
            setUser(session?.user ?? null);

            if (nextUserId) {
                await fetchUserRole(nextUserId);
            } else {
                setUserRole(null);
                setUserStatus(null);
                setAuthError(null);
            }
            resolved = true;
            clearTimeout(timer);
            if (isMountedRef.current) setLoading(false);

            if (event === 'TOKEN_REFRESHED') {
                console.log('🔄 Token refreshed successfully');
            }
            if (event === 'SIGNED_OUT') {
                console.warn('⚠️ User signed out (event received)');
            }
        });

        return () => {
            isMountedRef.current = false;
            clearTimeout(timer);
            subscription.unsubscribe();
        };
    }, []);

    const signOut = async () => {
        try {
            await supabase.auth.signOut();
        } catch (error) {
            console.error("Error signing out:", error);
        } finally {
            // Force state reset locally to avoid cached data issues
            setUser(null);
            setSession(null);
            setUserRole(null);
            setUserStatus(null);
            
            // Only clear the Supabase auth key, NOT all of localStorage
            // localStorage.clear() was too aggressive and could cause issues
            const keysToRemove: string[] = [];
            for (let i = 0; i < localStorage.length; i++) {
                const key = localStorage.key(i);
                if (key && (key.startsWith('sb-') || key.startsWith('supabase'))) {
                    keysToRemove.push(key);
                }
            }
            keysToRemove.forEach(key => localStorage.removeItem(key));
            sessionStorage.clear();
            
            // Hard redirect to login to completely reset the React app state
            window.location.href = '/login';
        }
    };

    const value = {
        user,
        session,
        loading,
        userRole,
        userStatus,
        authError,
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
