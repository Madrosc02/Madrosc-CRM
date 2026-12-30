import React, { useMemo, useState } from 'react';
import { Customer } from '../../types';
import { useApp } from '../../contexts/AppContext';
import { computeStateDivisionMatrix } from '../../lib/analyticsHubEngine';
import { formatINR, formatLakhs } from '../../lib/currencyFormat';
import { useAnalyticsDrilldown } from './AnalyticsDrilldownContext';

interface TerritoryMatrixProps {
    customers: Customer[];
}

const TrendSparkline: React.FC<{ data: number[] }> = ({ data }) => {
    if (!data || data.length === 0 || data.every((v) => v <= 0)) {
        return <span className="text-slate-300 dark:text-slate-600">—</span>;
    }
    const max = Math.max(...data) || 1;
    const min = Math.min(...data);
    const range = max - min || 1;

    const points = data.map((val, i) => {
        const x = data.length === 1 ? 24 : (i / (data.length - 1)) * 48;
        const y = max === min ? 10 : 18 - ((val - min) / range) * 16;
        return `${x},${y}`;
    }).join(' ');

    const isPositive = data[data.length - 1] >= data[0];
    const stroke = isPositive ? '#10B981' : '#EF4444';
    const lastX = 48;
    const lastY = max === min ? 10 : 18 - ((data[data.length - 1] - min) / range) * 16;

    return (
        <span title={`6M billing trend: ${data.map((v) => formatLakhs(v)).join(' → ')}`}>
            <svg width="52" height="22" className="inline-block overflow-visible">
                <polyline
                    points={points}
                    fill="none"
                    stroke={stroke}
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                />
                <circle cx={lastX} cy={lastY} r="2.2" fill={stroke} />
            </svg>
        </span>
    );
};

const TerritoryMatrix: React.FC<TerritoryMatrixProps> = ({ customers }) => {
    const drilldown = useAnalyticsDrilldown();
    const { invoices, allPayments, products, userSettings } = useApp();
    const [showAll36, setShowAll36] = useState(false);
    const [hideInactive, setHideInactive] = useState(true);

    const stateData = useMemo(() => {
        const result = computeStateDivisionMatrix({
            customers,
            invoices,
            payments: allPayments,
            products,
            monthlyTarget: userSettings?.monthlyRevenueTarget,
            includeAllIndianStates: showAll36,
        });
        const list = result.states.map(s => ({
            ...s,
            displayState: s.state,
        }));
        if (!hideInactive) return { visible: list, hiddenCount: 0 };
        const visible = list.filter(s => s.revenue > 0 || s.customersCount > 0);
        return { visible, hiddenCount: list.length - visible.length };
    }, [customers, invoices, allPayments, products, userSettings?.monthlyRevenueTarget, showAll36, hideInactive]);

    return (
        <div className="bg-white dark:bg-[#0F172A] rounded-xl border border-[#E2E8F0] dark:border-[#1E293B] shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex flex-col max-h-[460px] overflow-hidden">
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
                        onClick={() => setHideInactive(v => !v)}
                        className={`rounded-md border px-2.5 py-1 text-[11px] font-semibold cursor-pointer whitespace-nowrap ${
                            hideInactive
                                ? 'border-emerald-600/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300'
                                : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                        }`}
                    >
                        {hideInactive ? 'Hide ₹0 / Inactive' : 'Showing all'}
                        {hideInactive && stateData.hiddenCount > 0 ? ` (+${stateData.hiddenCount})` : ''}
                    </button>
                    <button
                        type="button"
                        onClick={() => {
                            const headers = ['Territory', 'Revenue MTD', 'Target %', 'Partners', 'Avg Partner Value'];
                            const rows = stateData.visible.map(r => [
                                `"${r.displayState.replace(/"/g, '""')}"`,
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
                <table className="w-full text-[13px] tabular-nums">
                    <thead className="sticky top-0 z-10 border-b border-[#C7D9F2] bg-[#EBF2FC] text-[10.5px] font-semibold uppercase tracking-wider text-[#1E3A5F] dark:border-slate-700 dark:bg-slate-800/95 dark:text-slate-200">
                        <tr>
                            <th className="px-4 py-2.5 text-left">Territory (State)</th>
                            <th className="px-3 py-2.5 text-right">Revenue (MTD)</th>
                            <th className="px-3 py-2.5 text-right">Target %</th>
                            <th className="px-3 py-2.5 text-center">Partners</th>
                            <th className="px-3 py-2.5 text-right">Avg Value</th>
                            <th className="px-4 py-2.5 text-center">6mo Trend</th>
                        </tr>
                    </thead>
                    <tbody>
                        {stateData.visible.length > 0 ? stateData.visible.map((row) => (
                            <tr
                                key={row.state}
                                onClick={() =>
                                    drilldown?.openDrilldown({
                                        kind: 'state',
                                        stateName: row.state,
                                        customers: row.customers,
                                    })
                                }
                                className="border-b border-slate-100 dark:border-slate-800 hover:bg-blue-50/40 dark:hover:bg-[#141e33] transition-colors cursor-pointer"
                            >
                                <td className="px-4 py-2.5 font-semibold text-slate-800 dark:text-slate-200">
                                    {row.displayState}
                                </td>
                                <td className="px-3 py-2.5 text-right font-medium text-slate-700 dark:text-slate-300">
                                    {formatINR(row.revenue)}
                                </td>
                                <td className="px-3 py-2.5 text-right">
                                    <div className="flex items-center justify-end gap-2">
                                        <div className="w-16 h-1.5 bg-slate-100 dark:bg-slate-700 rounded-full overflow-hidden">
                                            <div
                                                className={`h-full rounded-full ${row.achievementPct >= 100 ? 'bg-emerald-500' : row.achievementPct >= 80 ? 'bg-amber-400' : 'bg-red-500'}`}
                                                style={{ width: `${Math.min(100, row.achievementPct)}%` }}
                                            />
                                        </div>
                                        <span className={`text-xs font-semibold ${row.achievementPct >= 100 ? 'text-emerald-600' : 'text-slate-600 dark:text-slate-400'}`}>
                                            {row.achievementPct.toFixed(0)}%
                                        </span>
                                    </div>
                                </td>
                                <td className="px-3 py-2.5 text-center text-slate-600 dark:text-slate-400 font-medium">
                                    {row.customersCount}
                                </td>
                                <td className="px-3 py-2.5 text-right text-slate-600 dark:text-slate-400">
                                    {formatINR(row.aov)}
                                </td>
                                <td className="px-4 py-2.5 text-center">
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
