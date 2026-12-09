import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Phone, BarChart3, FileSpreadsheet, FlaskConical } from 'lucide-react';
import CustomerTable from './CustomerTable';
import UpcomingTasks from './UpcomingTasks';
import KPIRow from './analytics/KPIRow';
import SalesTrendChart from './analytics/SalesTrendChart';
import RevenueGoalWidget from './analytics/RevenueGoalWidget';
import GeographicHeatmap from './analytics/GeographicHeatmap';
import ActivityFeed from './analytics/ActivityFeed';
import FadeIn from './ui/FadeIn';
import { useApp } from '../contexts/AppContext';
import { useAuth } from '../contexts/AuthContext';

const Dashboard: React.FC = () => {
    const { customers, loading, crmError, retryLoadData, isDemoMode, enterDemoMode } = useApp();
    const { userRole, authError, user, session, signOut } = useAuth();
    const navigate = useNavigate();

    const currentMonthLabel = new Date().toLocaleDateString('en-IN', {
        month: 'long',
        year: 'numeric',
    });

    return (
        <div className="space-y-6">
            {/* Executive Command Bar */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-1">
                <div>
                    <div className="flex items-center gap-2.5">
                        <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                            Executive Command Center
                        </h1>
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                            Live
                        </span>
                    </div>
                    <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                        {currentMonthLabel} • Portfolio telemetry, regional revenue distribution &amp; receivables overview
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    <button
                        onClick={() => navigate('/call-mode')}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-white dark:bg-[#0E1525] text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-800 hover:border-primary/40 hover:text-primary dark:hover:text-blue-400 shadow-2xs transition-all cursor-pointer"
                    >
                        <Phone className="w-3.5 h-3.5" />
                        Launch Call Mode
                    </button>
                    <button
                        onClick={() => navigate('/analytics')}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-white dark:bg-[#0E1525] text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-800 hover:border-primary/40 hover:text-primary dark:hover:text-blue-400 shadow-2xs transition-all cursor-pointer"
                    >
                        <BarChart3 className="w-3.5 h-3.5" />
                        Deep Analytics
                    </button>
                    <button
                        onClick={() => navigate('/reports')}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#0F4C81] hover:bg-[#0A3761] dark:bg-blue-600 dark:hover:bg-blue-700 text-white shadow-sm transition-all cursor-pointer"
                    >
                        <FileSpreadsheet className="w-3.5 h-3.5" />
                        Export Center
                    </button>
                </div>
            </div>

            {/* Auth Error Banner */}
            {authError && (
                <div className="bg-red-600/95 text-white p-4 rounded-xl shadow-md border border-red-700">
                    <h3 className="font-bold text-base mb-1">Authentication Database Error</h3>
                    <p className="text-sm opacity-90 mb-2">Please check Supabase permissions or take a screenshot for support:</p>
                    <code className="block bg-red-950/60 p-2 rounded text-xs break-all">
                        {authError}
                    </code>
                </div>
            )}

            {/* CRM Error Banner with Retry */}
            {crmError && (
                <div className="bg-amber-600/95 text-white p-4 rounded-xl shadow-md border border-amber-700">
                    <h3 className="font-bold text-base mb-1">Data Fetching Error</h3>
                    <p className="text-sm opacity-90 mb-2">We could not load your CRM data.</p>
                    <code className="block bg-amber-950/50 p-2 rounded text-xs break-all mb-3">
                        {crmError}
                    </code>
                    <div className="flex flex-wrap gap-2">
                        {retryLoadData && (
                            <button
                                onClick={retryLoadData}
                                className="bg-white text-amber-800 px-3.5 py-1.5 rounded-lg text-xs font-semibold hover:bg-amber-50 transition-colors cursor-pointer"
                            >
                                Refresh Session &amp; Retry
                            </button>
                        )}
                        <button
                            onClick={signOut}
                            className="bg-amber-950/40 text-white border border-white/30 px-3.5 py-1.5 rounded-lg text-xs font-semibold hover:bg-amber-950/60 transition-colors cursor-pointer"
                        >
                            Sign Out &amp; Re-login
                        </button>
                    </div>
                </div>
            )}

            {/* Empty data warning */}
            {!loading && !crmError && customers.length === 0 && (
                <div className="card-base p-5 border-l-4 border-l-blue-600">
                    <h3 className="font-bold text-base text-slate-900 dark:text-white mb-1">No Portfolio Accounts Returned</h3>
                    <p className="text-sm text-slate-600 dark:text-slate-300 mb-3">
                        Signed in as <strong>{user?.email}</strong> (Role: {userRole || 'loading...'}, Session: {session?.access_token ? 'Active' : 'Missing'}), but Supabase returned 0 customer rows. If you saw your clients yesterday, click <strong>Refresh Session &amp; Retry</strong> or sign out and log back in; if it persists, verify your Supabase RLS migration is applied.
                    </p>
                    <div className="flex flex-wrap gap-2">
                        {retryLoadData && (
                            <button
                                onClick={retryLoadData}
                                className="btn-primary-sm"
                            >
                                Refresh Session &amp; Retry
                            </button>
                        )}
                        {!isDemoMode && (
                            <button
                                onClick={enterDemoMode}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-amber-500/15 border border-amber-500/35 text-amber-800 dark:text-amber-300 hover:bg-amber-500/25 cursor-pointer"
                            >
                                <FlaskConical className="w-3.5 h-3.5" />
                                Load Demo Data (Test Features)
                            </button>
                        )}
                        <button
                            onClick={signOut}
                            className="inline-flex items-center px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                            Sign Out &amp; Re-login
                        </button>
                    </div>
                </div>
            )}

            <FadeIn>
                <KPIRow />
            </FadeIn>

            {/* Heatmap & Activity Feed Section */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <FadeIn className="lg:col-span-2">
                    <GeographicHeatmap />
                </FadeIn>
                <FadeIn className="lg:col-span-1">
                    <ActivityFeed />
                </FadeIn>
            </div>

            {/* Sales Chart, Revenue Goal & Tasks Section */}
            <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-4 gap-6">
                <FadeIn className="xl:col-span-2">
                    <SalesTrendChart />
                </FadeIn>
                <FadeIn className="xl:col-span-1">
                    <RevenueGoalWidget />
                </FadeIn>
                <FadeIn className="xl:col-span-1">
                    <UpcomingTasks />
                </FadeIn>
            </div>

            {/* Customer Table - Full Width */}
            <FadeIn>
                <CustomerTable />
            </FadeIn>
        </div>
    );
};

export default Dashboard;
