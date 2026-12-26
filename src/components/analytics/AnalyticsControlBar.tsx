import React, { useState } from 'react';
import { Calendar, Download, Search, Sparkles } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { StateFilterOption } from '../../data/indianStatesAndDistricts';

export type DatePresetKey = 'mtd' | '30d' | 'qtd' | 'fytd' | 'custom';

function toLocalIso(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function computePresetRange(preset: Exclude<DatePresetKey, 'custom'>, now: Date = new Date()): { start: string; end: string } {
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (preset === 'mtd') {
    return { start: toLocalIso(new Date(now.getFullYear(), now.getMonth(), 1)), end: toLocalIso(end) };
  }
  if (preset === '30d') {
    return { start: toLocalIso(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29)), end: toLocalIso(end) };
  }
  if (preset === 'qtd') {
    const qStartMonth = Math.floor(now.getMonth() / 3) * 3;
    return { start: toLocalIso(new Date(now.getFullYear(), qStartMonth, 1)), end: toLocalIso(end) };
  }
  // Indian Fiscal Year (April 1 start)
  const fyYear = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
  return { start: toLocalIso(new Date(fyYear, 3, 1)), end: toLocalIso(end) };
}

interface AnalyticsControlBarProps {
  dateRange: { start: string; end: string };
  setDateRange: (range: { start: string; end: string }) => void;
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
  const [activePreset, setActivePreset] = useState<DatePresetKey>('mtd');

  const handlePreset = (preset: DatePresetKey) => {
    setActivePreset(preset);
    if (preset !== 'custom') {
      setDateRange(computePresetRange(preset));
    }
  };

  return (
    <div className="w-full max-w-full min-w-0 rounded-xl border border-[#E2E8F0] dark:border-[#1E293B] bg-white dark:bg-[#0F172A] px-3 py-2 shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex flex-wrap items-center justify-between gap-2">
      {/* Left: Search + 1-Click Date Presets */}
      <div className="flex flex-wrap items-center gap-2 min-w-0">
        <div className="relative w-48 sm:w-52">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-slate-400" />
          <input
            type="text"
            aria-label="Filter analytics by client, state, or district"
            className="h-8 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800 pl-8 pr-2.5 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-[#1E3A8A] focus:outline-none"
            placeholder="Search client, state, district..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>

        <div
          role="tablist"
          aria-label="Date range presets"
          className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-0.5 text-[11px] font-semibold"
        >
          {(
            [
              { id: 'mtd' as const, label: 'MTD' },
              { id: '30d' as const, label: '30D' },
              { id: 'qtd' as const, label: 'QTD' },
              { id: 'fytd' as const, label: 'FYTD' },
              { id: 'custom' as const, label: 'Custom' },
            ]
          ).map((p) => (
            <button
              key={p.id}
              type="button"
              role="tab"
              aria-selected={activePreset === p.id}
              onClick={() => handlePreset(p.id)}
              className={cn(
                'rounded-md px-2 py-1 transition-colors cursor-pointer whitespace-nowrap',
                activePreset === p.id
                  ? 'bg-[#0F1E3D] text-white dark:bg-blue-600'
                  : 'text-slate-600 dark:text-slate-300 hover:text-foreground',
              )}
            >
              {p.label}
            </button>
          ))}
        </div>

        {activePreset === 'custom' && (
          <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 h-8 text-xs">
            <Calendar className="size-3.5 text-slate-400" />
            <input
              type="date"
              aria-label="Start date"
              value={dateRange.start}
              onChange={(e) => setDateRange({ ...dateRange, start: e.target.value })}
              className="bg-transparent text-xs focus:outline-none cursor-pointer"
            />
            <span className="text-slate-400">–</span>
            <input
              type="date"
              aria-label="End date"
              value={dateRange.end}
              onChange={(e) => setDateRange({ ...dateRange, end: e.target.value })}
              className="bg-transparent text-xs focus:outline-none cursor-pointer"
            />
          </div>
        )}
      </div>

      {/* Right: Dropdowns + Export + AI Insights */}
      <div className="flex flex-wrap items-center gap-1.5">
        <select
          aria-label="Filter by client tier"
          value={tierFilter}
          onChange={(e) => setTierFilter(e.target.value)}
          className="h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800 px-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 focus:border-[#1E3A8A] outline-none cursor-pointer"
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
          onChange={(e) => {
            setStateFilter(e.target.value);
            setDistrictFilter('all');
          }}
          className="h-8 max-w-[160px] rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800 px-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 focus:border-[#1E3A8A] outline-none cursor-pointer"
        >
          <option value="all">All States &amp; UTs (36)</option>
          {availableStates.map((state) => (
            <option key={state.value} value={state.value}>{state.label}</option>
          ))}
        </select>

        <select
          aria-label="Filter by district"
          value={districtFilter}
          onChange={(e) => setDistrictFilter(e.target.value)}
          disabled={stateFilter === 'all' || availableDistricts.length === 0}
          className="h-8 max-w-[140px] rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800 px-2.5 text-xs font-medium text-slate-700 dark:text-slate-200 focus:border-[#1E3A8A] outline-none cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <option value="all">
            {stateFilter === 'all' ? 'All Districts' : `Districts (${availableDistricts.length})`}
          </option>
          {availableDistricts.map((dist) => (
            <option key={dist} value={dist}>{dist}</option>
          ))}
        </select>

        <button
          type="button"
          onClick={onExport}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer whitespace-nowrap"
          title="Export Filtered Analytics CSV"
        >
          <Download className="size-3.5 text-slate-500 dark:text-slate-400" />
          <span>Export CSV</span>
        </button>

        {onToggleInsights && (
          <button
            type="button"
            onClick={onToggleInsights}
            className={cn(
              'inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shadow-xs',
              isInsightsOpen
                ? 'bg-indigo-600 text-white hover:bg-indigo-700'
                : 'bg-gradient-to-r from-[#0F1E3D] to-[#312E81] text-white hover:opacity-95 dark:from-blue-600 dark:to-indigo-600',
            )}
            title="Open CEO Diagnostic AI Insights"
          >
            <Sparkles className="size-3.5 text-amber-300" />
            <span>AI Insights</span>
          </button>
        )}
      </div>
    </div>
  );
};

export default AnalyticsControlBar;
