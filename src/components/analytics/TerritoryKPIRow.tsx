import React, { useMemo } from 'react';
import { Customer } from '../../types';
import { useApp } from '../../contexts/AppContext';
import {
    computeMonopolyDistrictCoverage,
    computeStateDivisionMatrix,
    PRIORITY_TARGET_STATES,
} from '../../lib/analyticsHubEngine';
import { formatLakhs } from '../../lib/currencyFormat';

interface TerritoryKPIRowProps {
    customers: Customer[];
    targetStates?: readonly string[];
    scopeMode?: 'priority' | 'all36';
}

const TerritoryKPIRow: React.FC<TerritoryKPIRowProps> = ({
    customers,
    targetStates = PRIORITY_TARGET_STATES,
    scopeMode = 'priority',
}) => {
    const { invoices, allPayments, products, userSettings } = useApp();

    const kpis = useMemo(() => {
        const result = computeStateDivisionMatrix({
            customers,
            invoices,
            payments: allPayments,
            products,
            monthlyTarget: userSettings?.monthlyRevenueTarget,
        });

        let topRevenue = { state: '-', value: 0 };
        let topGrowth = { state: '-', value: -Infinity };

        result.states.forEach((row) => {
            if (row.revenue > topRevenue.value) {
                topRevenue = { state: row.state, value: row.revenue };
            }
            if (row.growthPct > topGrowth.value) {
                topGrowth = { state: row.state, value: row.growthPct };
            }
        });

        if (topGrowth.value === -Infinity) {
            topGrowth = { state: '-', value: 0 };
        }

        const coverage = computeMonopolyDistrictCoverage({ customers, targetStates });
        const totalOccupiedDistricts = coverage.rows.reduce((sum, row) => sum + row.occupiedCount, 0);
        const totalAddressableDistricts = coverage.rows.reduce((sum, row) => sum + row.totalDistricts, 0);
        const totalVacantDistricts = Math.max(0, totalAddressableDistricts - totalOccupiedDistricts);
        const overallCoveragePct =
            totalAddressableDistricts > 0
                ? Math.round((totalOccupiedDistricts / totalAddressableDistricts) * 1000) / 10
                : 0;

        return {
            topRevenue,
            topGrowth,
            coverage: {
                totalOccupiedDistricts,
                totalAddressableDistricts,
                totalVacantDistricts,
                overallCoveragePct,
            },
        };
    }, [customers, invoices, allPayments, products, userSettings?.monthlyRevenueTarget, targetStates]);

    return (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 shadow-xs relative overflow-hidden">
                <div className="flex items-start justify-between">
                    <div>
                        <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-1.5">
                            Top Revenue Region
                        </p>
                        <h3 className="text-xl font-bold text-slate-900 dark:text-slate-100 mb-1">
                            {kpis.topRevenue.state}
                        </h3>
                        <div className="text-2xl font-mono font-bold text-blue-700 dark:text-blue-400 tabular-nums">
                            {formatLakhs(kpis.topRevenue.value)}
                        </div>
                    </div>
                    <span className="w-9 h-9 rounded-lg bg-blue-50 border border-blue-200/80 dark:bg-blue-950/40 flex items-center justify-center text-blue-600 dark:text-blue-400">
                        <i className="fas fa-crown text-sm"></i>
                    </span>
                </div>
            </div>

            <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 shadow-xs relative overflow-hidden">
                <div className="flex items-start justify-between">
                    <div>
                        <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-1.5">
                            Fastest Growing
                        </p>
                        <h3 className="text-xl font-bold text-slate-900 dark:text-slate-100 mb-1">
                            {kpis.topGrowth.state}
                        </h3>
                        <div className={`text-2xl font-mono font-bold tabular-nums ${kpis.topGrowth.value >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                            {kpis.topGrowth.value >= 0 ? '+' : ''}{kpis.topGrowth.value.toFixed(1)}%
                        </div>
                    </div>
                    <span className="w-9 h-9 rounded-lg bg-emerald-50 border border-emerald-200/80 dark:bg-emerald-950/40 flex items-center justify-center text-emerald-600 dark:text-emerald-400">
                        <i className="fas fa-chart-line text-sm"></i>
                    </span>
                </div>
            </div>

            <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 shadow-xs relative overflow-hidden">
                <div className="flex items-start justify-between">
                    <div>
                        <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider mb-1.5">
                            Monopoly District Coverage
                        </p>
                        <h3 className="text-xl font-bold text-slate-900 dark:text-slate-100 mb-1 tabular-nums">
                            {kpis.coverage.totalOccupiedDistricts} / {kpis.coverage.totalAddressableDistricts} Occupied
                        </h3>
                        <div className="text-xs font-semibold text-amber-800 dark:text-amber-300 bg-amber-50 border border-amber-200/80 dark:bg-amber-950/35 px-2 py-0.5 rounded-full inline-block tabular-nums">
                            {kpis.coverage.totalVacantDistricts} Vacant {scopeMode === 'all36' ? 'Addressable' : 'Priority'} Districts ({kpis.coverage.overallCoveragePct}%)
                        </div>
                    </div>
                    <span className="w-9 h-9 rounded-lg bg-amber-50 border border-amber-200/80 dark:bg-amber-950/40 flex items-center justify-center text-amber-600 dark:text-amber-400">
                        <i className="fas fa-map-marked-alt text-sm"></i>
                    </span>
                </div>
            </div>
        </div>
    );
};

export default TerritoryKPIRow;
