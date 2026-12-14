import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, MapPin, Search, ShieldCheck, Target } from 'lucide-react';
import { indianStates } from '../../data/indianStatesAndDistricts';
import {
  computeMonopolyDistrictCoverage,
  PRIORITY_TARGET_STATES,
} from '../../lib/analyticsHubEngine';
import type { Customer } from '../../types';

interface MonopolyDistrictCoverageProps {
  customers: Customer[];
  scopeMode?: 'priority' | 'all36';
  onScopeModeChange?: (mode: 'priority' | 'all36') => void;
}

const MonopolyDistrictCoverage: React.FC<MonopolyDistrictCoverageProps> = ({
  customers,
  scopeMode: controlledScopeMode,
  onScopeModeChange,
}) => {
  const [internalScopeMode, setInternalScopeMode] = useState<'priority' | 'all36'>('priority');
  const scopeMode = controlledScopeMode ?? internalScopeMode;
  const setScopeMode = onScopeModeChange ?? setInternalScopeMode;
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedState, setExpandedState] = useState<string | null>('Punjab');

  const summary = useMemo(
    () =>
      computeMonopolyDistrictCoverage({
        customers,
        targetStates: scopeMode === 'all36' ? indianStates : PRIORITY_TARGET_STATES,
      }),
    [customers, scopeMode],
  );

  const visibleRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return summary.rows;
    return summary.rows.filter(
      (r) =>
        r.state.toLowerCase().includes(q) ||
        r.occupiedDistricts.some((d) => d.toLowerCase().includes(q)) ||
        r.vacantDistricts.some((d) => d.toLowerCase().includes(q)),
    );
  }, [summary.rows, searchQuery]);

  return (
    <div className="bg-white dark:bg-[#0e1525] rounded-xl border border-slate-200 dark:border-slate-800 p-6 shadow-xs">
      <div className="flex flex-wrap items-start justify-between gap-4 mb-5">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              Monopoly District Coverage
            </h3>
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200/80 dark:bg-amber-950/35 dark:text-amber-300 dark:border-amber-800/50">
              Meta Lead White-Space Engine
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Occupied vs. vacant addressable districts across {scopeMode === 'all36' ? 'all 36 States & Union Territories' : 'priority North/Central target states'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex bg-slate-100 dark:bg-[#141e33] p-1 rounded-lg border border-slate-200/70 dark:border-slate-700">
            <button
              type="button"
              onClick={() => setScopeMode('priority')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-all cursor-pointer ${
                scopeMode === 'priority'
                  ? 'bg-white dark:bg-[#1b2845] text-blue-700 dark:text-blue-300 shadow-xs'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              Priority Target States ({PRIORITY_TARGET_STATES.length})
            </button>
            <button
              type="button"
              onClick={() => setScopeMode('all36')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-all cursor-pointer ${
                scopeMode === 'all36'
                  ? 'bg-white dark:bg-[#1b2845] text-blue-700 dark:text-blue-300 shadow-xs'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              All 36 States &amp; UTs
            </button>
          </div>

          <div className="px-3 py-1.5 rounded-lg bg-emerald-50/80 border border-emerald-200/80 dark:bg-emerald-950/30 dark:border-emerald-800/50 text-xs">
            <span className="text-emerald-700 dark:text-emerald-300 font-semibold tabular-nums">
              {summary.totalOccupiedDistricts} Occupied
            </span>
          </div>
          <div className="px-3 py-1.5 rounded-lg bg-amber-50/80 border border-amber-200/80 dark:bg-amber-950/30 dark:border-amber-800/50 text-xs">
            <span className="text-amber-800 dark:text-amber-300 font-semibold tabular-nums">
              {summary.totalVacantDistricts} Vacant Addressable
            </span>
          </div>
        </div>
      </div>

      {/* State / District Search Box */}
      <div className="relative mb-4 max-w-sm">
        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search any State, UT, or District (e.g. Ladakh, Malerkotla)..."
          className="w-full pl-9 pr-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#141e33] text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
        />
      </div>

      <div className="space-y-2.5 max-h-[520px] overflow-y-auto pr-1 custom-scrollbar">
        {visibleRows.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-400">
            No States/UTs or districts match &ldquo;{searchQuery}&rdquo;.
          </div>
        ) : (
          visibleRows.map((row) => {
            const isOpen = expandedState === row.state;
            return (
              <div
                key={row.state}
                className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/40 dark:bg-[#141e33]/60 overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => setExpandedState(isOpen ? null : row.state)}
                  className="w-full p-3.5 flex flex-wrap items-center justify-between gap-4 hover:bg-slate-50 dark:hover:bg-[#141e33] transition-colors cursor-pointer text-left"
                >
                  <div className="flex items-center gap-3 min-w-[200px]">
                    <span className="w-8 h-8 rounded-lg bg-blue-50 border border-blue-200/80 dark:bg-[#1b2845] dark:border-slate-700 flex items-center justify-center text-blue-600 dark:text-blue-400 shrink-0">
                      <MapPin className="w-4 h-4" />
                    </span>
                    <div>
                      <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                        {row.state}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {row.monopolyPartnersCount} monopoly partner{row.monopolyPartnersCount === 1 ? '' : 's'} · {row.totalDistricts} district{row.totalDistricts === 1 ? '' : 's'}
                      </div>
                    </div>
                  </div>

                  <div className="flex-1 min-w-[200px] max-w-md">
                    <div className="flex items-center justify-between text-[11px] font-semibold mb-1">
                      <span className="text-emerald-700 dark:text-emerald-300 tabular-nums">
                        {row.occupiedCount} Occupied
                      </span>
                      <span className="text-amber-800 dark:text-amber-300 tabular-nums">
                        {row.vacantCount} Vacant ({row.coveragePct}% covered)
                      </span>
                    </div>
                    <div className="w-full h-2 bg-amber-100/80 dark:bg-slate-700 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-emerald-500 rounded-full transition-all"
                        style={{ width: `${Math.min(100, row.coveragePct)}%` }}
                      />
                    </div>
                  </div>

                  <div className="flex items-center gap-2 text-xs font-semibold text-blue-600 dark:text-blue-400">
                    <span>{isOpen ? 'Hide Districts' : 'View White-Space'}</span>
                    {isOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                  </div>
                </button>

                {isOpen && (
                  <div className="px-4 pb-4 pt-3 border-t border-slate-200/70 dark:border-slate-800 bg-white dark:bg-[#0e1525] grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <div>
                      <div className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300 mb-2 flex items-center gap-1.5">
                        <ShieldCheck className="w-3.5 h-3.5" />
                        Occupied Monopoly Districts ({row.occupiedCount})
                      </div>
                      {row.occupiedDistricts.length === 0 ? (
                        <p className="text-xs text-slate-400 italic">
                          No monopoly districts assigned in {row.state} yet.
                        </p>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          {row.occupiedDistricts.map((d) => (
                            <span
                              key={d}
                              className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200/80 dark:bg-emerald-950/35 dark:text-emerald-300 text-[11px] font-medium"
                            >
                              {d}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    <div>
                      <div className="text-[11px] font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300 mb-2 flex items-center gap-1.5">
                        <Target className="w-3.5 h-3.5" />
                        Vacant Addressable Districts — Meta Lead Targets ({row.vacantCount})
                      </div>
                      <div className="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto pr-1">
                        {row.vacantDistricts.map((d) => (
                          <span
                            key={d}
                            className="px-2 py-0.5 rounded-md bg-amber-50 text-amber-900 border border-amber-200/80 dark:bg-amber-950/35 dark:text-amber-200 text-[11px] font-medium"
                          >
                            {d}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};

export default MonopolyDistrictCoverage;
