import React from 'react';

interface AnalyticsControlBarProps {
    dateRange: { start: string, end: string };
    setDateRange: (range: { start: string, end: string }) => void;
    tierFilter: string;
    setTierFilter: (tier: string) => void;
    stateFilter: string;
    setStateFilter: (state: string) => void;
    availableStates: string[];
    searchQuery: string;
    setSearchQuery: (q: string) => void;
    onExport: () => void;
}

const AnalyticsControlBar: React.FC<AnalyticsControlBarProps> = ({
    dateRange,
    setDateRange,
    tierFilter,
    setTierFilter,
    stateFilter,
    setStateFilter,
    availableStates,
    searchQuery,
    setSearchQuery,
    onExport
}) => {
    return (
        <div className="sticky top-0 z-40 bg-white dark:bg-slate-900 border-y border-slate-200 dark:border-slate-800 py-3.5 px-4 sm:px-5 rounded-xl mb-6 shadow-sm flex flex-col xl:flex-row gap-3 items-stretch xl:items-center justify-between">
            {/* Filter Search */}
            <div className="relative w-full xl:max-w-sm">
                <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
                    <i className="fas fa-search text-slate-400 text-xs"></i>
                </div>
                <input
                    type="text"
                    aria-label="Filter analytics by client, state, or district"
                    className="block w-full pl-9 pr-3 py-2 border border-slate-200 dark:border-slate-700 rounded-lg leading-5 bg-slate-50/70 dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500 text-xs font-medium transition-all"
                    placeholder="Search client, state, or district..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                />
            </div>

            {/* Unified Global Filters */}
            <div className="flex flex-wrap items-center gap-2.5 w-full xl:w-auto xl:justify-end">
                <div className="flex items-center gap-1.5 bg-slate-50/70 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5">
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
                    className="bg-slate-50/70 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-lg text-xs font-medium px-3 py-2 focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500 outline-none cursor-pointer"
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
                    onChange={e => setStateFilter(e.target.value)}
                    className="bg-slate-50/70 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-lg text-xs font-medium px-3 py-2 focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500 outline-none max-w-[160px] cursor-pointer"
                >
                    <option value="all">All States</option>
                    {availableStates.map(state => (
                        <option key={state} value={state}>{state}</option>
                    ))}
                </select>

                <button
                    type="button"
                    onClick={onExport}
                    className="inline-flex items-center gap-1.5 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-lg px-3 py-2 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                    title="Export Filtered Analytics CSV"
                >
                    <i className="fas fa-download text-[11px] text-slate-500"></i>
                    <span>Export CSV</span>
                </button>
            </div>
        </div>
    );
};

export default AnalyticsControlBar;
