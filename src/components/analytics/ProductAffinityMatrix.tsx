import React, { useMemo } from 'react';
import { useApp } from '../../contexts/AppContext';
import { scaleLinear } from 'd3-scale';
import { Customer } from '../../types';
import { computeStateDivisionMatrix } from '../../lib/analyticsHubEngine';
import { formatINR } from '../../lib/currencyFormat';

interface ProductAffinityMatrixProps {
    filteredCustomers?: Customer[];
}

const ProductAffinityMatrix: React.FC<ProductAffinityMatrixProps> = ({ filteredCustomers }) => {
    const { customers, invoices, allPayments, products, userSettings } = useApp();
    const activeCustomers = filteredCustomers ?? customers;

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

    const colorScale = scaleLinear<string>().domain([0, Math.max(maxVal, 1)]).range(['#EFF6FF', '#1E3A8A']);

    if (matrixRows.length === 0 || divisions.length === 0) return null;

    return (
        <div className="card-base p-6 bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800">
            <div className="flex justify-between items-start mb-6">
                <div>
                    <h3 className="text-lg font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
                        Regional Product Affinity
                        <span className="bg-indigo-100 text-indigo-700 dark:bg-indigo-900 dark:text-indigo-300 text-[10px] px-2 py-0.5 rounded-full uppercase font-bold tracking-wider">Reconciled</span>
                    </h3>
                    <p className="text-sm text-slate-500 dark:text-slate-400">
                        Therapeutic division sales across states (row sums reconcile identically with Top Performing States & Territory Matrix).
                    </p>
                </div>
                <div className="w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-900/30 flex items-center justify-center text-indigo-500">
                    <i className="fas fa-th text-lg"></i>
                </div>
            </div>

            <div className="overflow-x-auto pb-4">
                <div className="inline-block min-w-full">
                    <div
                        className="grid"
                        style={{ gridTemplateColumns: `160px repeat(${divisions.length}, minmax(130px, 1fr)) 140px` }}
                    >
                        {/* Header Row */}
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

                        {/* Data Rows */}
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
                                                className={`w-full h-full min-h-[42px] rounded flex flex-col items-center justify-center transition-transform hover:scale-[1.03] cursor-default ${textColor}`}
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

            <div className="mt-4 flex items-center justify-end gap-3 text-xs text-slate-500">
                <span>Low Share</span>
                <div className="w-24 h-3 rounded bg-gradient-to-r from-blue-50 to-blue-800"></div>
                <span>High Share</span>
            </div>
        </div>
    );
};

export default ProductAffinityMatrix;
