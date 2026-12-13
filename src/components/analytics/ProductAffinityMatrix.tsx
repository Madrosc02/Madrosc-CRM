import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { scaleLinear } from 'd3-scale';
import { Customer } from '../../types';
import {
    computePartnerDivisionCrossSell,
    computeStateDivisionMatrix,
} from '../../lib/analyticsHubEngine';
import { formatINR } from '../../lib/currencyFormat';

interface ProductAffinityMatrixProps {
    filteredCustomers?: Customer[];
}

const ProductAffinityMatrix: React.FC<ProductAffinityMatrixProps> = ({ filteredCustomers }) => {
    const navigate = useNavigate();
    const { customers, invoices, allPayments, products, userSettings } = useApp();
    const activeCustomers = filteredCustomers ?? customers;
    const [viewMode, setViewMode] = useState<'state' | 'partner'>('state');

    const { matrixRows, divisions, maxVal } = useMemo(() => {
        if (!activeCustomers || activeCustomers.length === 0) {
            return { matrixRows: [], divisions: [], maxVal: 0 };
        }

        const result = computeStateDivisionMatrix({
            customers: activeCustomers,
            invoices,
            payments: allPayments,
            products,
            monthlyTarget: userSettings?.monthlyRevenueTarget,
        });

        let maximum = 0;
        result.states.forEach((row) => {
            result.divisions.forEach((div) => {
                const v = row.divisions[div] || 0;
                if (v > maximum) maximum = v;
            });
        });

        return {
            matrixRows: result.states,
            divisions: result.divisions,
            maxVal: maximum,
        };
    }, [activeCustomers, invoices, allPayments, products, userSettings?.monthlyRevenueTarget]);

    const partnerCrossSell = useMemo(
        () =>
            computePartnerDivisionCrossSell({
                customers: activeCustomers,
                invoices,
                products,
            }),
        [activeCustomers, invoices, products],
    );

    const colorScale = scaleLinear<string>().domain([0, Math.max(maxVal, 1)]).range(['#EFF6FF', '#1E3A8A']);

    const partnerMaxVal = useMemo(() => {
        let max = 1;
        for (const r of partnerCrossSell.rows) {
            for (const div of partnerCrossSell.divisions) {
                if (r.divisions[div] > max) max = r.divisions[div];
            }
        }
        return max;
    }, [partnerCrossSell]);

    const partnerColorScale = scaleLinear<string>().domain([0, partnerMaxVal]).range(['#EFF6FF', '#1D4ED8']);

    if (activeCustomers.length === 0) {
        return (
            <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-6 text-center text-sm text-slate-400">
                No regional or partner therapeutic division data available for current filters.
            </div>
        );
    }

    return (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-6 shadow-xs">
            <div className="flex flex-wrap justify-between items-start gap-4 mb-6">
                <div>
                    <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                            {viewMode === 'state'
                                ? 'Regional Product Affinity'
                                : 'Partner-Level Therapeutic Cross-Sell Matrix'}
                        </h3>
                        {viewMode === 'state' ? (
                            <span className="bg-blue-50 text-blue-700 border border-blue-200/80 dark:bg-blue-950/40 dark:text-blue-300 text-[10px] px-2 py-0.5 rounded-full uppercase font-bold tracking-wider">
                                Reconciled
                            </span>
                        ) : (
                            <span className="bg-amber-50 text-amber-800 border border-amber-200/80 dark:bg-amber-950/40 dark:text-amber-300 text-[10px] px-2 py-0.5 rounded-full uppercase font-bold tracking-wider">
                                {partnerCrossSell.totalAmberOpportunities} Cross-Sell Gaps (&gt;₹1.5L Billing)
                            </span>
                        )}
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                        {viewMode === 'state'
                            ? 'Therapeutic division sales across states (row sums reconcile identically with Top Performing States & Territory Matrix).'
                            : 'Soft amber alert badges highlight ₹0 division gaps on active partners billing >₹1.5L/mo — click any partner to launch Call Mode.'}
                    </p>
                </div>

                <div className="flex items-center gap-2">
                    <div className="flex bg-slate-100 dark:bg-slate-800 p-1 rounded-lg border border-slate-200/70 dark:border-slate-700">
                        <button
                            type="button"
                            onClick={() => setViewMode('state')}
                            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-all cursor-pointer ${
                                viewMode === 'state'
                                    ? 'bg-white dark:bg-slate-700 text-blue-700 dark:text-blue-300 shadow-xs'
                                    : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                            }`}
                        >
                            By State
                        </button>
                        <button
                            type="button"
                            onClick={() => setViewMode('partner')}
                            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-all cursor-pointer ${
                                viewMode === 'partner'
                                    ? 'bg-white dark:bg-slate-700 text-blue-700 dark:text-blue-300 shadow-xs'
                                    : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                            }`}
                        >
                            By Franchise Partner
                        </button>
                    </div>
                </div>
            </div>

            {viewMode === 'state' ? (
                matrixRows.length === 0 || divisions.length === 0 ? (
                    <div className="py-10 text-center text-sm text-slate-400">
                        No billed state division sales recorded for current filters.
                    </div>
                ) : (
                    <>
                        <div className="overflow-x-auto pb-3">
                            <div className="inline-block min-w-full">
                                <div
                                    className="grid"
                                    style={{ gridTemplateColumns: `160px repeat(${divisions.length}, minmax(120px, 1fr)) 140px` }}
                                >
                                    <div className="p-3 text-xs font-semibold text-slate-500 uppercase tracking-wider border-b border-slate-200 dark:border-slate-700">
                                        State
                                    </div>
                                    {divisions.map(div => (
                                        <div key={div} className="p-3 text-xs font-semibold text-slate-500 uppercase tracking-wider text-center border-b border-slate-200 dark:border-slate-700">
                                            {div}
                                        </div>
                                    ))}
                                    <div className="p-3 text-xs font-semibold text-slate-700 dark:text-slate-300 uppercase tracking-wider text-right border-b border-slate-200 dark:border-slate-700">
                                        State Total
                                    </div>

                                    {matrixRows.map(row => (
                                        <React.Fragment key={row.state}>
                                            <div className="p-3 text-sm font-medium text-slate-700 dark:text-slate-300 border-r border-b border-slate-200 dark:border-slate-700 flex items-center">
                                                {row.state}
                                            </div>
                                            {divisions.map(div => {
                                                const val = Math.round(row.divisions[div] || 0);
                                                const bgColor = val > 0 ? colorScale(val) : 'transparent';
                                                const textColor = maxVal > 0 && val > maxVal * 0.55 ? 'text-white' : 'text-slate-700 dark:text-slate-200';

                                                return (
                                                    <div key={`${row.state}-${div}`} className="p-1 border-b border-r border-slate-100 dark:border-slate-800/50">
                                                        <div
                                                            className={`w-full h-full min-h-[42px] rounded flex flex-col items-center justify-center transition-transform hover:scale-[1.02] cursor-default ${textColor}`}
                                                            style={{ backgroundColor: bgColor }}
                                                            title={`${row.state} — ${div}: ${formatINR(val)}`}
                                                        >
                                                            <span className="font-mono text-xs font-bold">{formatINR(val)}</span>
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                            <div className="p-3 text-right font-mono text-sm font-bold text-slate-800 dark:text-slate-100 border-b border-slate-200 dark:border-slate-700 flex items-center justify-end bg-slate-50/70 dark:bg-slate-800/40">
                                                {formatINR(row.revenue)}
                                            </div>
                                        </React.Fragment>
                                    ))}
                                </div>
                            </div>
                        </div>

                        <div className="mt-3 flex items-center justify-end gap-3 text-xs text-slate-500">
                            <span>Low Share</span>
                            <div className="w-24 h-3 rounded bg-gradient-to-r from-blue-50 to-blue-800"></div>
                            <span>High Share</span>
                        </div>
                    </>
                )
            ) : partnerCrossSell.rows.length === 0 ? (
                <div className="py-10 text-center text-sm text-slate-400">
                    No active franchise partners found for cross-sell division mapping.
                </div>
            ) : (
                <>
                    <div className="overflow-x-auto pb-3">
                        <div className="inline-block min-w-full">
                            <div
                                className="grid"
                                style={{ gridTemplateColumns: `210px repeat(${partnerCrossSell.divisions.length}, minmax(120px, 1fr)) 130px` }}
                            >
                                <div className="p-3 text-xs font-semibold text-slate-500 uppercase tracking-wider border-b border-slate-200 dark:border-slate-700">
                                    Franchise Partner
                                </div>
                                {partnerCrossSell.divisions.map((div) => (
                                    <div key={div} className="p-3 text-xs font-semibold text-slate-500 uppercase tracking-wider text-center border-b border-slate-200 dark:border-slate-700">
                                        {div}
                                    </div>
                                ))}
                                <div className="p-3 text-xs font-semibold text-slate-700 dark:text-slate-300 uppercase tracking-wider text-right border-b border-slate-200 dark:border-slate-700">
                                    Monthly Billing
                                </div>

                                {partnerCrossSell.rows.map((row) => (
                                    <React.Fragment key={row.customerId}>
                                        <button
                                            type="button"
                                            onClick={() => navigate(`/call-mode?customerId=${encodeURIComponent(row.customerId)}`)}
                                            className="p-2.5 text-left border-r border-b border-slate-200 dark:border-slate-700 hover:bg-blue-50/50 dark:hover:bg-slate-800/60 transition-colors cursor-pointer"
                                            title="Open partner in Call Mode"
                                        >
                                            <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 block truncate">
                                                {row.customerName}
                                            </span>
                                            <span className="text-[10px] text-slate-500 dark:text-slate-400 block truncate">
                                                {row.district}, {row.state} · {row.tier}
                                            </span>
                                        </button>

                                        {partnerCrossSell.divisions.map((div) => {
                                            const val = row.divisions[div] || 0;
                                            const isAmberCrossSell = row.isHighBillingPartner && val === 0;
                                            const bgColor = val > 0 ? partnerColorScale(val) : undefined;
                                            const textColor = val > partnerMaxVal * 0.55 ? 'text-white' : 'text-slate-800 dark:text-slate-200';

                                            return (
                                                <div key={`${row.customerId}-${div}`} className="p-1 border-b border-r border-slate-100 dark:border-slate-800/50">
                                                    {isAmberCrossSell ? (
                                                        <button
                                                            type="button"
                                                            onClick={() => navigate(`/call-mode?customerId=${encodeURIComponent(row.customerId)}`)}
                                                            className="w-full h-full min-h-[44px] rounded-md bg-amber-50 hover:bg-amber-100/80 border border-amber-200/90 dark:bg-amber-950/30 dark:border-amber-800/50 flex flex-col items-center justify-center px-1.5 transition-colors cursor-pointer"
                                                            title={`Cross-Sell Opportunity: ${row.customerName} bills ${formatINR(row.monthlyBilling)}/mo with ₹0 in ${div}. Click to pitch in Call Mode.`}
                                                        >
                                                            <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-800 dark:text-amber-300">
                                                                <AlertTriangle className="w-3 h-3 text-amber-600 dark:text-amber-400" />
                                                                ₹0 Gap
                                                            </span>
                                                            <span className="text-[9px] font-medium text-amber-700/90 dark:text-amber-400">
                                                                Pitch {div}
                                                            </span>
                                                        </button>
                                                    ) : (
                                                        <div
                                                            className={`w-full h-full min-h-[44px] rounded-md flex items-center justify-center font-mono text-xs font-semibold ${val > 0 ? textColor : 'text-slate-400 bg-slate-50/50 dark:bg-slate-800/30'}`}
                                                            style={bgColor ? { backgroundColor: bgColor } : undefined}
                                                            title={`${row.customerName} — ${div}: ${formatINR(val)}`}
                                                        >
                                                            {formatINR(val)}
                                                        </div>
                                                    )}
                                                </div>
                                            );
                                        })}

                                        <div className="p-3 text-right font-mono text-xs font-bold text-slate-900 dark:text-slate-100 border-b border-slate-200 dark:border-slate-700 flex flex-col items-end justify-center bg-slate-50/70 dark:bg-slate-800/40 tabular-nums">
                                            <span>{formatINR(row.monthlyBilling)}</span>
                                            {row.gapCount > 0 && (
                                                <span className="text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                                                    {row.gapCount} gap{row.gapCount === 1 ? '' : 's'}
                                                </span>
                                            )}
                                        </div>
                                    </React.Fragment>
                                ))}
                            </div>
                        </div>
                    </div>
                </>
            )}
        </div>
    );
};

export default ProductAffinityMatrix;
