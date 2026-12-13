import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, Eye, EyeOff } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { scaleLinear } from 'd3-scale';
import { Customer } from '../../types';
import {
    computePartnerDivisionCrossSell,
    computeStateDivisionMatrix,
} from '../../lib/analyticsHubEngine';
import { formatINR } from '../../lib/currencyFormat';
import { useAnalyticsDrilldown } from './AnalyticsDrilldownContext';

const DIVISION_SHORT_LABELS: Record<string, string> = {
    'Cardio-Diabetic': 'CARDIO-DIAB',
    Antibiotics: 'ANTIBIOTICS',
    Gastroenterology: 'GASTRO',
    'Ortho-Neuro': 'ORTHO-NEURO',
    Pediatrics: 'PEDIATRICS',
    Dermatology: 'DERMA',
    'Critical Care': 'CRITICAL',
    Gynecology: 'GYNECOLOGY',
    General: 'GENERAL',
};

interface ProductAffinityMatrixProps {
    filteredCustomers?: Customer[];
}

const ProductAffinityMatrix: React.FC<ProductAffinityMatrixProps> = ({ filteredCustomers }) => {
    const navigate = useNavigate();
    const drilldown = useAnalyticsDrilldown();
    const { customers, invoices, allPayments, products, userSettings } = useApp();
    const activeCustomers = filteredCustomers ?? customers;
    const [viewMode, setViewMode] = useState<'state' | 'partner'>('state');
    const [showAll36States, setShowAll36States] = useState(false);

    const { matrixRows, zeroCount, divisions, maxVal } = useMemo(() => {
        if (!activeCustomers || activeCustomers.length === 0) {
            return { matrixRows: [], zeroCount: 0, divisions: [], maxVal: 0 };
        }

        const result = computeStateDivisionMatrix({
            customers: activeCustomers,
            invoices,
            payments: allPayments,
            products,
            monthlyTarget: userSettings?.monthlyRevenueTarget,
            includeAllIndianStates: showAll36States,
        });

        let maximum = 0;
        result.states.forEach((row) => {
            result.divisions.forEach((div) => {
                const v = row.divisions[div] || 0;
                if (v > maximum) maximum = v;
            });
        });

        const zeroRows = result.states.filter((r) => r.revenue <= 0).length;
        const visibleRows = showAll36States
            ? result.states
            : result.states.filter((r) => r.revenue > 0);

        return {
            matrixRows: visibleRows,
            zeroCount: zeroRows,
            divisions: result.divisions,
            maxVal: maximum,
        };
    }, [activeCustomers, invoices, allPayments, products, userSettings?.monthlyRevenueTarget, showAll36States]);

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

                <div className="flex flex-wrap items-center gap-2">
                    {viewMode === 'state' && (
                        <button
                            type="button"
                            onClick={() => setShowAll36States((prev) => !prev)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#141e33] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#1b2845] transition-colors cursor-pointer"
                        >
                            {showAll36States ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                            <span>
                                {showAll36States
                                    ? 'Active Billing States Only'
                                    : `All 36 States & UTs (${zeroCount > 0 ? `+${zeroCount} ₹0` : 'Include ₹0'})`}
                            </span>
                        </button>
                    )}

                    <div className="flex bg-slate-100 dark:bg-[#141e33] p-1 rounded-lg border border-slate-200/70 dark:border-slate-700">
                        <button
                            type="button"
                            onClick={() => setViewMode('state')}
                            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-all cursor-pointer ${
                                viewMode === 'state'
                                    ? 'bg-white dark:bg-[#1b2845] text-blue-700 dark:text-blue-300 shadow-xs'
                                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                            }`}
                        >
                            By State
                        </button>
                        <button
                            type="button"
                            onClick={() => setViewMode('partner')}
                            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-all cursor-pointer ${
                                viewMode === 'partner'
                                    ? 'bg-white dark:bg-[#1b2845] text-blue-700 dark:text-blue-300 shadow-xs'
                                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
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
                        <div className="w-full">
                            <div
                                className="grid w-full items-stretch"
                                style={{ gridTemplateColumns: `minmax(125px, 1.25fr) repeat(${divisions.length}, minmax(0, 1fr)) minmax(105px, 1fr)` }}
                            >
                                <div className="px-2.5 py-3 text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider border-b border-slate-200 dark:border-slate-700 flex items-end">
                                    State
                                </div>
                                {divisions.map(div => (
                                    <div
                                        key={div}
                                        title={div}
                                        className="px-2 py-3 text-[10px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wide text-center border-b border-slate-200 dark:border-slate-700 leading-tight flex items-end justify-center"
                                    >
                                        {DIVISION_SHORT_LABELS[div] || div.toUpperCase()}
                                    </div>
                                ))}
                                <div className="px-2.5 py-3 text-[11px] font-semibold text-slate-700 dark:text-slate-300 uppercase tracking-wider text-right border-b border-slate-200 dark:border-slate-700 flex items-end justify-end">
                                    Total
                                </div>

                                {matrixRows.map(row => (
                                    <React.Fragment key={row.state}>
                                        <button
                                            type="button"
                                            onClick={() =>
                                                drilldown?.openDrilldown({
                                                    kind: 'state',
                                                    stateName: row.state,
                                                    customers: row.customers,
                                                })
                                            }
                                            className="px-2.5 py-2.5 text-left text-xs font-semibold text-slate-800 dark:text-slate-200 border-r border-b border-slate-200 dark:border-slate-800 flex items-center hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer truncate"
                                            title={`Inspect ${row.state} territory dossier`}
                                        >
                                            {row.state}
                                        </button>
                                        {divisions.map(div => {
                                            const val = Math.round(row.divisions[div] || 0);
                                            const bgColor = val > 0 ? colorScale(val) : 'transparent';
                                            const textColor = maxVal > 0 && val > maxVal * 0.55 ? 'text-white' : 'text-slate-800 dark:text-slate-200';

                                            return (
                                                <div key={`${row.state}-${div}`} className="p-1 border-b border-r border-slate-100 dark:border-slate-800/60">
                                                    <div
                                                        className={`w-full h-full min-h-[40px] rounded flex items-center justify-center transition-transform hover:scale-[1.02] cursor-default px-1 ${val > 0 ? textColor : 'text-slate-400 dark:text-slate-600'}`}
                                                        style={{ backgroundColor: bgColor }}
                                                        title={`${row.state} — ${div}: ${val > 0 ? formatINR(val) : '₹0'}`}
                                                    >
                                                        <span className="font-mono text-[11px] font-semibold tabular-nums">
                                                            {val > 0 ? formatINR(val) : '—'}
                                                        </span>
                                                    </div>
                                                </div>
                                            );
                                        })}
                                        <div className="px-2.5 py-2.5 text-right font-mono text-xs font-bold text-slate-900 dark:text-slate-100 border-b border-slate-200 dark:border-slate-800 flex items-center justify-end bg-slate-50/70 dark:bg-[#141e33] tabular-nums">
                                            {row.revenue > 0 ? formatINR(row.revenue) : '—'}
                                        </div>
                                    </React.Fragment>
                                ))}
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
                                                            className={`w-full h-full min-h-[44px] rounded-md flex items-center justify-center font-mono text-xs font-semibold ${val > 0 ? textColor : 'text-slate-400 dark:text-slate-600 bg-slate-50/50 dark:bg-slate-800/30'}`}
                                                            style={bgColor ? { backgroundColor: bgColor } : undefined}
                                                            title={`${row.customerName} — ${div}: ${val > 0 ? formatINR(val) : '₹0'}`}
                                                        >
                                                            {val > 0 ? formatINR(val) : '—'}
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
