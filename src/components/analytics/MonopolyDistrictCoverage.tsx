import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, MapPin, ShieldCheck, Target } from 'lucide-react';
import {
  computeMonopolyDistrictCoverage,
  PRIORITY_TARGET_STATES,
} from '../../lib/analyticsHubEngine';
import type { Customer } from '../../types';

interface MonopolyDistrictCoverageProps {
  customers: Customer[];
}

const MonopolyDistrictCoverage: React.FC<MonopolyDistrictCoverageProps> = ({ customers }) => {
  const [expandedState, setExpandedState] = useState<string | null>('Punjab');

  const summary = useMemo(
    () =>
      computeMonopolyDistrictCoverage({
        customers,
        targetStates: PRIORITY_TARGET_STATES,
      }),
    [customers],
  );

  return (
    <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-6 shadow-xs">
      <div className="flex flex-wrap items-start justify-between gap-4 mb-5">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              Monopoly District Coverage
            </h3>
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200/80 dark:bg-amber-950/35 dark:text-amber-300">
              Meta Lead White-Space Engine
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Occupied vs. vacant addressable districts in priority target states for PCD monopoly franchise expansion
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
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

      <div className="space-y-3">
        {summary.rows.map((row) => {
          const isOpen = expandedState === row.state;
          return (
            <div
              key={row.state}
              className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-800/20 overflow-hidden"
            >
              <button
                type="button"
                onClick={() => setExpandedState(isOpen ? null : row.state)}
                className="w-full p-4 flex flex-wrap items-center justify-between gap-4 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors cursor-pointer text-left"
              >
                <div className="flex items-center gap-3 min-w-[180px]">
                  <span className="w-8 h-8 rounded-lg bg-blue-50 border border-blue-200/80 dark:bg-blue-950/40 flex items-center justify-center text-blue-600 dark:text-blue-400 shrink-0">
                    <MapPin className="w-4 h-4" />
                  </span>
                  <div>
                    <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      {row.state}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {row.monopolyPartnersCount} monopoly partner{row.monopolyPartnersCount === 1 ? '' : 's'} · {row.totalDistricts} districts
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
                <div className="px-4 pb-4 pt-2 border-t border-slate-200/70 dark:border-slate-800 bg-white dark:bg-slate-900 grid grid-cols-1 lg:grid-cols-2 gap-4">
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
                    <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto pr-1">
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
        })}
      </div>
    </div>
  );
};

export default MonopolyDistrictCoverage;
