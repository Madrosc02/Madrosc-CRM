import React, { useMemo, useState } from 'react';
import { Customer } from '../../types';
import { useApp } from '../../contexts/AppContext';
import { computeStateDivisionMatrix } from '../../lib/analyticsHubEngine';
import { formatINR } from '../../lib/currencyFormat';
import { useAnalyticsDrilldown } from './AnalyticsDrilldownContext';

interface TerritoryMatrixProps {
    customers: Customer[];
}

const TrendSparkline: React.FC<{ data: number[] }> = ({ data }) => {
    if (!data || data.length === 0) return <span>-</span>;
    const max = Math.max(...data) || 1;
    const min = Math.min(...data);
    const range = max - min || 1;

    const points = data.map((val, i) => {
        const x = (i / (data.length - 1)) * 40;
        const y = 20 - ((val - min) / range) * 20;
        return `${x},${y}`;
    }).join(' ');

    const isPositive = data[data.length - 1] >= data[0];

    return (
        <svg width="40" height="20" className="inline-block overflow-visible">
            <polyline
                points={points}
                fill="none"
                stroke={isPositive ? '#10B981' : '#EF4444'}
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
            />
        </svg>
    );
};

const TerritoryMatrix: React.FC<TerritoryMatrixProps> = ({ customers }) => {
    const drilldown = useAnalyticsDrilldown();
    const { invoices, allPayments, products, userSettings } = useApp();
    const [showAll36, setShowAll36] = useState(false);

    const stateData = useMemo(() => {
        const result = computeStateDivisionMatrix({
            customers,
            invoices,
            payments: allPayments,
            products,
            monthlyTarget: userSettings?.monthlyRevenueTarget,
            includeAllIndianStates: showAll36,
        });
        return result.states;
    }, [customers, invoices, allPayments, products, userSettings?.monthlyRevenueTarget, showAll36]);

    return (
        <div className="bg-white dark:bg-[#0e1525] rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs flex flex-col h-[500px]">
            <div className="p-5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap justify-between items-center gap-3">
                <div>
                    <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                        Territory Performance Matrix
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                        {showAll36 ? 'All 36 Indian States & Union Territories' : 'Active billing & partner states'}
                    </p>
                </div>
                <div className="flex items-center gap-2.5">
                    <div className="flex bg-slate-100 dark:bg-[#141e33] p-1 rounded-lg border border-slate-200/70 dark:border-slate-700">
                        <button
                            type="button"
                            onClick={() => setShowAll36(false)}
                            className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-all cursor-pointer ${
                                !showAll36
                                    ? 'bg-white dark:bg-[#1b2845] text-blue-700 dark:text-blue-300 shadow-xs'
                                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                            }`}
                        >
                            Active Billing States
                        </button>
                        <button
                            type="button"
                            onClick={() => setShowAll36(true)}
                            className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-all cursor-pointer ${
                                showAll36
                                    ? 'bg-white dark:bg-[#1b2845] text-blue-700 dark:text-blue-300 shadow-xs'
                                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                            }`}
                        >
                            All 36 States &amp; UTs
                        </button>
                    </div>
                    <button
                        type="button"
                        onClick={() => {
                            const headers = ['Territory', 'Revenue MTD', 'Target %', 'Partners', 'Avg Partner Value'];
                            const rows = stateData.map(r => [
                                `"${r.state.replace(/"/g, '""')}"`,
                                Math.round(r.revenue),
                                r.achievementPct.toFixed(1),
                                r.customersCount,
                                Math.round(r.aov),
                            ].join(','));
                            const blob = new Blob([[headers.join(','), ...rows].join('\n')], { type: 'text/csv;charset=utf-8;' });
                            const link = document.createElement('a');
                            link.href = URL.createObjectURL(blob);
                            link.download = `territory_matrix_${new Date().toISOString().split('T')[0]}.csv`;
                            link.click();
                        }}
                        className="text-xs text-blue-600 dark:text-blue-400 hover:underline font-semibold cursor-pointer"
                    >
                        Export CSV <i className="fas fa-download ml-1"></i>
                    </button>
                </div>
            </div>
            <div className="overflow-y-auto flex-grow relative">
                <table className="w-full text-sm">
                    <thead className="text-xs uppercase bg-gray-50/80 dark:bg-slate-800/80 sticky top-0 backdrop-blur-sm z-10">
                        <tr>
                            <th className="p-4 text-left font-semibold text-slate-500 dark:text-slate-400">Territory (State)</th>
                            <th className="p-4 text-right font-semibold text-slate-500 dark:text-slate-400">Revenue (MTD)</th>
                            <th className="p-4 text-right font-semibold text-slate-500 dark:text-slate-400">Target %</th>
                            <th className="p-4 text-center font-semibold text-slate-500 dark:text-slate-400">Partners</th>
                            <th className="p-4 text-right font-semibold text-slate-500 dark:text-slate-400">Avg Value</th>
                            <th className="p-4 text-center font-semibold text-slate-500 dark:text-slate-400">6mo Trend</th>
                        </tr>
                    </thead>
                    <tbody>
                        {stateData.length > 0 ? stateData.map((row) => (
                            <tr
                                key={row.state}
                                onClick={() =>
                                    drilldown?.openDrilldown({
                                        kind: 'state',
                                        stateName: row.state,
                                        customers: row.customers,
                                    })
                                }
                                className="border-b border-gray-100 dark:border-gray-800 hover:bg-blue-50/40 dark:hover:bg-[#141e33] transition-colors cursor-pointer"
                            >
                                <td className="p-4 font-semibold text-slate-800 dark:text-slate-200">
                                    {row.state}
                                </td>
                                <td className="p-4 text-right font-mono font-medium text-slate-700 dark:text-slate-300">
                                    {formatINR(row.revenue)}
                                </td>
                                <td className="p-4 text-right">
                                    <div className="flex items-center justify-end gap-2">
                                        <div className="w-16 h-1.5 bg-slate-100 dark:bg-slate-700 rounded-full overflow-hidden">
                                            <div
                                                className={`h-full rounded-full ${row.achievementPct >= 100 ? 'bg-emerald-500' : row.achievementPct >= 80 ? 'bg-amber-400' : 'bg-red-500'}`}
                                                style={{ width: `${Math.min(100, row.achievementPct)}%` }}
                                            />
                                        </div>
                                        <span className={`font-mono text-xs ${row.achievementPct >= 100 ? 'text-emerald-600' : 'text-slate-600 dark:text-slate-400'}`}>
                                            {row.achievementPct.toFixed(0)}%
                                        </span>
                                    </div>
                                </td>
                                <td className="p-4 text-center text-slate-600 dark:text-slate-400 font-medium">
                                    {row.customersCount}
                                </td>
                                <td className="p-4 text-right font-mono text-slate-600 dark:text-slate-400">
                                    {formatINR(row.aov)}
                                </td>
                                <td className="p-4 text-center">
                                    <TrendSparkline data={row.history} />
                                </td>
                            </tr>
                        )) : (
                            <tr>
                                <td colSpan={6} className="text-center p-8 text-slate-500">
                                    No territory data available.
                                </td>
                            </tr>
                        )}
                    </tbody>
                </table>
            </div>
        </div>
    );
};

export default TerritoryMatrix;
