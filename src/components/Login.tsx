import React, { useState } from 'react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import { Navigate } from 'react-router-dom';
import { Building2, ShieldCheck, ArrowRight, Lock, Mail, Eye, EyeOff } from 'lucide-react';

const Login: React.FC = () => {
    const { user, workspaceAccess, activeWorkspace } = useAuth();
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [showPassword, setShowPassword] = useState(false);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [mode, setMode] = useState<'signin' | 'signup'>('signin');
    const [message, setMessage] = useState<string | null>(null);

    if (user && workspaceAccess) {
        if (workspaceAccess === 'leads_acquisition') {
            return <Navigate to="/leads/dashboard" replace />;
        }
        if (workspaceAccess === 'partner_crm') {
            return <Navigate to="/dashboard" replace />;
        }
        if (workspaceAccess === 'both') {
            if (activeWorkspace === 'leads_acquisition') {
                return <Navigate to="/leads/dashboard" replace />;
            }
            if (activeWorkspace === 'partner_crm') {
                return <Navigate to="/dashboard" replace />;
            }
            return <Navigate to="/workspace-selector" replace />;
        }
    }

    const handleAuth = async (e: React.FormEvent) => {
        e.preventDefault();
        setLoading(true);
        setError(null);
        setMessage(null);

        try {
            if (mode === 'signin') {
                const { error } = await supabase.auth.signInWithPassword({
                    email,
                    password,
                });
                if (error) throw error;
            } else {
                const { error } = await supabase.auth.signUp({
                    email,
                    password,
                });
                if (error) throw error;
                setMessage('Account created! An administrator must approve your account before you can access the workspace.');
            }
        } catch (err: any) {
            setError(err.message || 'An error occurred');
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="min-h-screen flex bg-[#060A13] text-slate-100 relative overflow-hidden">
            {/* Architectural dark grid & ambient sapphire glow */}
            <div
                className="pointer-events-none absolute inset-0"
                style={{
                    backgroundImage:
                        'radial-gradient(ellipse 65% 55% at 20% 20%, rgba(15, 76, 129, 0.28), transparent 70%), radial-gradient(ellipse 50% 45% at 85% 80%, rgba(29, 78, 216, 0.18), transparent 70%), linear-gradient(rgba(148, 163, 184, 0.04) 1px, transparent 1px), linear-gradient(90deg, rgba(148, 163, 184, 0.04) 1px, transparent 1px)',
                    backgroundSize: '100% 100%, 100% 100%, 44px 44px, 44px 44px',
                }}
            />

            {/* Left Corporate Showcase (Desktop) */}
            <div className="hidden lg:flex lg:w-1/2 relative z-10 flex-col justify-between p-12 border-r border-slate-800/70">
                <div className="flex items-center gap-3">
                    <div className="w-10 h-10 bg-gradient-to-br from-[#0F4C81] to-[#2563EB] rounded-xl flex items-center justify-center shadow-lg shadow-blue-950/60 ring-1 ring-white/15">
                        <Building2 className="w-5 h-5 text-white" />
                    </div>
                    <div>
                        <span className="font-bold text-lg tracking-tight text-white">Madrosc Enterprise</span>
                        <p className="text-xs text-slate-400">Madrosc Pharma Multi-Workspace Suite</p>
                    </div>
                </div>

                <div className="max-w-lg space-y-6">
                    <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-500/10 border border-blue-400/20 text-blue-300 text-xs font-semibold">
                        <ShieldCheck className="w-3.5 h-3.5" />
                        Unified Revenue &amp; Franchise Acquisition Platform
                    </div>
                    <h1 className="text-4xl font-bold tracking-tight text-white leading-tight">
                        Precision control over franchise acquisition, territory locks &amp; partner revenue.
                    </h1>
                    <p className="text-slate-400 text-base leading-relaxed">
                        Role-scoped access automatically routes your team into Madrosc Partner CRM or Madrosc Growth &amp; Acquisition from one corporate login.
                    </p>
                    <div className="grid grid-cols-3 gap-4 pt-4">
                        <div className="bg-slate-900/65 border border-slate-800/90 rounded-xl p-4">
                            <p className="text-xs text-slate-400 font-medium">Territories</p>
                            <p className="text-lg font-bold text-white mt-1">36 States/UTs</p>
                        </div>
                        <div className="bg-slate-900/65 border border-slate-800/90 rounded-xl p-4">
                            <p className="text-xs text-slate-400 font-medium">Workspaces</p>
                            <p className="text-lg font-bold text-white mt-1">2 Isolated</p>
                        </div>
                        <div className="bg-slate-900/65 border border-slate-800/90 rounded-xl p-4">
                            <p className="text-xs text-slate-400 font-medium">Security</p>
                            <p className="text-lg font-bold text-emerald-400 mt-1">RLS Guarded</p>
                        </div>
                    </div>
                </div>

                <p className="text-xs text-slate-500">
                    Madrosc CRM • Internal Corporate Workspace
                </p>
            </div>

            {/* Right Authentication Card */}
            <div className="flex-1 flex items-center justify-center p-6 sm:p-10 relative z-10">
                <div className="w-full max-w-md bg-[#0E1525]/95 backdrop-blur-xl rounded-2xl border border-slate-800/90 shadow-2xl p-8 space-y-6">
                    <div className="lg:hidden flex items-center gap-3 mb-2">
                        <div className="w-9 h-9 bg-gradient-to-br from-[#0F4C81] to-[#2563EB] rounded-xl flex items-center justify-center ring-1 ring-white/15">
                            <Building2 className="w-4 h-4 text-white" />
                        </div>
                        <div>
                            <p className="font-bold text-base text-white leading-none">Madrosc CRM</p>
                            <p className="text-[11px] text-slate-400 mt-0.5">Enterprise Suite</p>
                        </div>
                    </div>

                    <div>
                        <h2 className="text-2xl font-bold tracking-tight text-white">
                            {mode === 'signin' ? 'Executive Sign In' : 'Request Workspace Access'}
                        </h2>
                        <p className="mt-1.5 text-sm text-slate-400">
                            {mode === 'signin'
                                ? 'Sign in with your corporate credentials to enter your assigned workspace.'
                                : 'Register your work email. Admin approval is required before access.'}
                        </p>
                    </div>

                    <form className="space-y-4" onSubmit={handleAuth}>
                        <div>
                            <label htmlFor="email-address" className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                                Work Email
                            </label>
                            <div className="relative">
                                <Mail className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                                <input
                                    id="email-address"
                                    name="email"
                                    type="email"
                                    autoComplete="email"
                                    required
                                    className="block w-full pl-10 pr-3.5 py-2.5 bg-slate-950/70 border border-slate-700/80 rounded-xl text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500/50 focus:border-blue-500 transition-colors"
                                    placeholder="name@company.com"
                                    value={email}
                                    onChange={(e) => setEmail(e.target.value)}
                                />
                            </div>
                        </div>

                        <div>
                            <label htmlFor="password" className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                                Password
                            </label>
                            <div className="relative">
                                <Lock className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                                <input
                                    id="password"
                                    name="password"
                                    type={showPassword ? 'text' : 'password'}
                                    autoComplete="current-password"
                                    required
                                    className="block w-full pl-10 pr-10 py-2.5 bg-slate-950/70 border border-slate-700/80 rounded-xl text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500/50 focus:border-blue-500 transition-colors"
                                    placeholder="Enter your password"
                                    value={password}
                                    onChange={(e) => setPassword(e.target.value)}
                                />
                                <button
                                    type="button"
                                    onClick={() => setShowPassword((prev) => !prev)}
                                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                                    title={showPassword ? 'Hide password' : 'Show password'}
                                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white transition-colors cursor-pointer"
                                >
                                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                </button>
                            </div>
                        </div>

                        {error && (
                            <div role="alert" className="text-red-300 text-xs bg-red-950/50 border border-red-800/60 p-3 rounded-xl">
                                {error}
                            </div>
                        )}

                        {message && (
                            <div className="text-emerald-300 text-xs bg-emerald-950/50 border border-emerald-800/60 p-3 rounded-xl">
                                {message}
                            </div>
                        )}

                        <button
                            type="submit"
                            disabled={loading}
                            className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-sm font-semibold text-white bg-gradient-to-r from-[#0F4C81] to-[#1D4ED8] hover:from-[#0A3761] hover:to-[#1E40AF] shadow-lg shadow-blue-950/50 focus:outline-none focus:ring-2 focus:ring-blue-500/50 disabled:opacity-50 disabled:cursor-not-allowed transition-all cursor-pointer"
                        >
                            <span>{loading ? 'Authenticating...' : (mode === 'signin' ? 'Sign In to Workspace' : 'Submit Access Request')}</span>
                            {!loading && <ArrowRight className="w-4 h-4" />}
                        </button>
                    </form>

                    <div className="pt-2 border-t border-slate-800/80 text-center">
                        <button
                            type="button"
                            onClick={() => {
                                setMode(mode === 'signin' ? 'signup' : 'signin');
                                setError(null);
                                setMessage(null);
                            }}
                            className="text-xs font-medium text-sky-400 hover:text-sky-300 transition-colors cursor-pointer"
                        >
                            {mode === 'signin' ? "Need an account? Request access" : "Already have an account? Sign in"}
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default Login;
