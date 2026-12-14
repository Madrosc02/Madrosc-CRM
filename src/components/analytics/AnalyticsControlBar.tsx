import React from 'react';
import { Sparkles } from 'lucide-react';
import type { StateFilterOption } from '../../data/indianStatesAndDistricts';

interface AnalyticsControlBarProps {
    dateRange: { start: string, end: string };
    setDateRange: (range: { start: string, end: string }) => void;
    tierFilter: string;
    setTierFilter: (tier: string) => void;
    stateFilter: string;
    setStateFilter: (state: string) => void;
    districtFilter: string;
    setDistrictFilter: (district: string) => void;
    availableStates: StateFilterOption[];
    availableDistricts: string[];
    searchQuery: string;
    setSearchQuery: (q: string) => void;
    onExport: () => void;
    isInsightsOpen?: boolean;
    onToggleInsights?: () => void;
}

const AnalyticsControlBar: React.FC<AnalyticsControlBarProps> = ({
    dateRange,
    setDateRange,
    tierFilter,
    setTierFilter,
    stateFilter,
    setStateFilter,
    districtFilter,
    setDistrictFilter,
    availableStates,
    availableDistricts,
    searchQuery,
    setSearchQuery,
    onExport,
    isInsightsOpen,
    onToggleInsights,
}) => {
    return (
        <div className="sticky top-14 z-40 w-full max-w-full min-w-0 overflow-x-hidden bg-white dark:bg-[#0e1525] border border-slate-200 dark:border-slate-800 py-3 px-4 rounded-xl mb-5 shadow-sm flex flex-col xl:flex-row xl:flex-wrap gap-3 items-stretch xl:items-center justify-between">
            {/* Filter Search */}
            <div className="relative w-full min-w-0 xl:w-60 xl:shrink-0">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                    <i className="fas fa-search text-slate-400 text-xs"></i>
                </div>
                <input
                    type="text"
                    aria-label="Filter analytics by client, state, or district"
                    className="block w-full pl-9 pr-3 py-2 border border-slate-200 dark:border-slate-700/80 rounded-lg leading-5 bg-slate-50 dark:bg-[#141e33] text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500 text-xs font-medium transition-all"
                    placeholder="Search client, state, or district..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                />
            </div>

            {/* Unified Global Filters */}
            <div className="flex flex-wrap items-center gap-2 w-full min-w-0 xl:w-auto xl:flex-1 xl:justify-end">
                <div className="flex flex-wrap sm:flex-nowrap items-center gap-1.5 max-w-full bg-slate-50 dark:bg-[#141e33] border border-slate-200 dark:border-slate-700/80 rounded-lg px-2.5 py-1.5">
                    <i className="far fa-calendar text-slate-400 text-xs"></i>
                    <input
                        type="date"
                        aria-label="Start date"
                        value={dateRange.start}
                        onChange={e => setDateRange({ ...dateRange, start: e.target.value })}
                        className="bg-transparent text-xs font-medium border-none focus:outline-none text-slate-700 dark:text-slate-200 py-0.5 cursor-pointer"
                    />
                    <span className="text-slate-400 text-xs">–</span>
                    <input
                        type="date"
                        aria-label="End date"
                        value={dateRange.end}
                        onChange={e => setDateRange({ ...dateRange, end: e.target.value })}
                        className="bg-transparent text-xs font-medium border-none focus:outline-none text-slate-700 dark:text-slate-200 py-0.5 cursor-pointer"
                    />
                </div>

                <select
                    aria-label="Filter by client tier"
                    value={tierFilter}
                    onChange={e => setTierFilter(e.target.value)}
                    className="bg-slate-50 dark:bg-[#141e33] border border-slate-200 dark:border-slate-700/80 text-slate-700 dark:text-slate-200 rounded-lg text-xs font-medium px-3 py-2 focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500 outline-none cursor-pointer"
                >
                    <option value="all">All Tiers</option>
                    <option value="Platinum">Platinum</option>
                    <option value="Gold">Gold</option>
                    <option value="Silver">Silver</option>
                    <option value="Bronze">Bronze</option>
                    <option value="Dead">Dead</option>
                </select>

                <select
                    aria-label="Filter by region or state"
                    value={stateFilter}
                    onChange={e => {
                        setStateFilter(e.target.value);
                        setDistrictFilter('all');
                    }}
                    className="bg-slate-50 dark:bg-[#141e33] border border-slate-200 dark:border-slate-700/80 text-slate-700 dark:text-slate-200 rounded-lg text-xs font-medium px-3 py-2 focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500 outline-none max-w-[185px] cursor-pointer"
                >
                    <option value="all">All States &amp; UTs (36)</option>
                    {availableStates.map(state => (
                        <option key={state.value} value={state.value}>{state.label}</option>
                    ))}
                </select>

                <select
                    aria-label="Filter by district"
                    value={districtFilter}
                    onChange={e => setDistrictFilter(e.target.value)}
                    disabled={stateFilter === 'all' || availableDistricts.length === 0}
                    className="bg-slate-50 dark:bg-[#141e33] border border-slate-200 dark:border-slate-700/80 text-slate-700 dark:text-slate-200 rounded-lg text-xs font-medium px-3 py-2 focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500 outline-none max-w-[165px] cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                    <option value="all">
                        {stateFilter === 'all' ? 'All Districts' : `All Districts (${availableDistricts.length})`}
                    </option>
                    {availableDistricts.map(dist => (
                        <option key={dist} value={dist}>{dist}</option>
                    ))}
                </select>

                <button
                    type="button"
                    onClick={onExport}
                    className="inline-flex items-center gap-1.5 bg-white dark:bg-[#141e33] border border-slate-200 dark:border-slate-700/80 text-slate-700 dark:text-slate-200 rounded-lg px-3 py-2 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-[#1b2845] transition-colors cursor-pointer"
                    title="Export Filtered Analytics CSV"
                >
                    <i className="fas fa-download text-[11px] text-slate-500 dark:text-slate-400"></i>
                    <span>Export CSV</span>
                </button>

                {onToggleInsights && (
                    <button
                        type="button"
                        onClick={onToggleInsights}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold border transition-colors cursor-pointer ${
                            isInsightsOpen
                                ? 'bg-blue-600 text-white border-blue-600 hover:bg-blue-700'
                                : 'bg-blue-50 text-blue-700 border-blue-200/80 hover:bg-blue-100 dark:bg-[#1b2845] dark:text-blue-300 dark:border-blue-500/30 dark:hover:bg-[#223254]'
                        }`}
                        title={isInsightsOpen ? 'Hide AI Insights Panel' : 'Open AI Insights Panel'}
                    >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>AI Insights</span>
                    </button>
                )}
            </div>
        </div>
    );
};

export default AnalyticsControlBar;
