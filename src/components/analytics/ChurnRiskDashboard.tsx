import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../../contexts/AppContext';
import { Customer, Sale } from '../../types';
import {
    analyzeUnifiedClientRisks,
    buildPartnerCallContext,
    buildReconciledOrders,
} from '../../lib/analyticsHubEngine';
import { computeTrueLastBilled } from '../../lib/analyticsV2Helpers';
import { formatINR, formatLakhs } from '../../lib/currencyFormat';

interface ChurnRiskDashboardProps {
    sales: Sale[];
    filteredCustomers?: Customer[];
    loading?: boolean;
}

const ChurnRiskDashboard: React.FC<ChurnRiskDashboardProps> = ({ sales, filteredCustomers, loading }) => {
    const navigate = useNavigate();
    const { customers, invoices, allPayments, products, openDetailModal } = useApp();
    const [showAll, setShowAll] = useState(false);

    const activeCustomers = filteredCustomers ?? customers;

    const riskData = useMemo(() => {
        if (!activeCustomers) return [];
        return analyzeUnifiedClientRisks({
            customers: activeCustomers,
            invoices,
            payments: allPayments,
        });
    }, [activeCustomers, invoices, allPayments]);

    const highRiskCustomers = useMemo(
        () => riskData.filter(r => r.riskLevel === 'High'),
        [riskData],
    );

    const callContextById = useMemo(() => {
        const map = new Map<string, ReturnType<typeof buildPartnerCallContext>>();
        for (const r of highRiskCustomers) {
            map.set(
                r.customerId,
                buildPartnerCallContext({
                    customer: r.customer,
                    invoices,
                    payments: allPayments,
                    products,
                    source: 'Churn Risk Alert',
                }),
            );
        }
        return map;
    }, [highRiskCustomers, invoices, allPayments, products]);

    const reconciledOrders = useMemo(
        () => buildReconciledOrders(sales, invoices, new Set(activeCustomers.map(c => c.id))),
        [sales, invoices, activeCustomers],
    );

    const lastBilledById = useMemo(() => {
        const map = new Map<string, ReturnType<typeof computeTrueLastBilled>>();
        const now = new Date();
        for (const r of highRiskCustomers) {
            map.set(r.customerId, computeTrueLastBilled(r.customerId, reconciledOrders, now));
        }
        return map;
    }, [highRiskCustomers, reconciledOrders]);

    if (loading) {
        return <div className="h-48 rounded-xl bg-slate-100 dark:bg-slate-800/50 animate-pulse" />;
    }

    if (!riskData) return null;

    const totalRiskRevenue = highRiskCustomers.reduce((sum, r) => sum + r.avgMonthlyBilling, 0);

    const displayList = showAll ? highRiskCustomers : highRiskCustomers.slice(0, 5);

    if (highRiskCustomers.length === 0) {
        return (
            <div className="card-base p-8 bg-gradient-to-r from-emerald-50 via-teal-50 to-green-50 dark:from-emerald-900/20 dark:via-teal-900/20 dark:to-green-900/20 border-l-4 border-l-emerald-500 overflow-hidden relative group">
                <div className="absolute top-0 right-0 -mt-8 -mr-8 w-32 h-32 bg-emerald-500/10 rounded-full blur-2xl group-hover:bg-emerald-500/20 transition-all duration-500"></div>
                <div className="absolute bottom-0 left-0 -mb-8 -ml-8 w-24 h-24 bg-teal-500/10 rounded-full blur-xl group-hover:bg-teal-500/20 transition-all duration-500"></div>

                <div className="relative flex flex-col items-center text-center">
                    <div className="w-16 h-16 rounded-full bg-white dark:bg-gray-800 shadow-md flex items-center justify-center text-emerald-500 mb-4 border border-emerald-100 dark:border-emerald-800/50">
                        <i className="fas fa-shield-check text-3xl"></i>
                    </div>
                    <h3 className="text-xl font-black text-emerald-900 dark:text-emerald-100 tracking-tight">Optimal Retention Health</h3>
                    <p className="text-emerald-700 dark:text-emerald-300 mt-2 max-w-md mx-auto text-sm">
                        Zero high-risk churn or 31d+ overdue escalation indicators detected in this cohort. Engagement and reorder cycles are healthy.
                    </p>

                    <div className="mt-6 flex gap-4">
                        <div className="px-4 py-2 bg-white/60 dark:bg-gray-900/40 rounded-lg border border-emerald-200/50 dark:border-emerald-700/30">
                            <div className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider mb-1">Active Partners</div>
                            <div className="text-lg font-bold text-gray-900 dark:text-white">{activeCustomers.filter(c => c.tier !== 'Dead').length}</div>
                        </div>
                        <div className="px-4 py-2 bg-white/60 dark:bg-gray-900/40 rounded-lg border border-emerald-200/50 dark:border-emerald-700/30">
                            <div className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider mb-1">Risk Status</div>
                            <div className="text-lg font-bold text-gray-900 dark:text-white">Secure</div>
                        </div>
                    </div>
                </div>
            </div>
        );
    }

    return (
        <div className="card-base p-6 border-l-4 border-l-red-500">
            <div className="flex flex-col md:flex-row md:items-center justify-between mb-6 gap-4">
                <div>
                    <h3 className="text-xl font-bold text-[var(--text-primary-light)] dark:text-[var(--text-primary-dark)] flex items-center gap-2">
                        <i className="fas fa-exclamation-triangle text-red-500"></i>
                        Churn Risk Alert
                    </h3>
                    <p className="text-sm text-[var(--text-secondary-light)] dark:text-[var(--text-secondary-dark)] mt-1">
                        <span className="font-bold text-red-500">{highRiskCustomers.length} High Risk</span> partners identified (matches Credit Risk & Exposure counter)
                    </p>
                </div>
                <div className="text-right">
                    <div className="text-sm text-[var(--text-secondary-light)] dark:text-[var(--text-secondary-dark)]">
                        Monthly Billing at Risk
                    </div>
                    <div className="text-2xl font-bold text-red-600 dark:text-red-400">
                        {formatLakhs(totalRiskRevenue)}
                    </div>
                </div>
            </div>

            <div className="space-y-3">
                {displayList.map((risk) => {
                    const callCtx = callContextById.get(risk.customerId);
                    return (
                        <div key={risk.customerId} className="p-4 rounded-xl bg-rose-50/55 dark:bg-rose-950/20 border border-rose-200/70 dark:border-rose-900/35 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                            <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                    <button
                                        type="button"
                                        onClick={() => openDetailModal(risk.customer, 'actions')}
                                        className="font-semibold text-slate-900 dark:text-slate-100 hover:text-blue-600 text-left cursor-pointer"
                                    >
                                        {risk.customerName}
                                    </button>
                                    <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-300">
                                        Risk: {risk.riskScore}%
                                    </span>
                                    {risk.overdue31Plus > 0 && (
                                        <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                                            Overdue 31d+: {formatINR(risk.overdue31Plus)}
                                        </span>
                                    )}
                                </div>
                                <div className="text-xs text-rose-700 dark:text-rose-300 mt-1 flex flex-wrap gap-2">
                                    {risk.factors.map((factor, i) => (
                                        <span key={i} className="flex items-center gap-1">
                                            <i className="fas fa-circle text-[5px]"></i> {factor}
                                        </span>
                                    ))}
                                </div>
                                {callCtx && (
                                    <div className="mt-2 inline-flex flex-wrap items-center gap-1.5 rounded-md bg-white/90 dark:bg-slate-900/70 border border-rose-200/70 dark:border-rose-800/40 px-2.5 py-1 text-[11px] font-medium text-slate-700 dark:text-slate-200">
                                        <span className="font-bold text-blue-700 dark:text-blue-300">Call Context:</span>
                                        <span>{callCtx.bannerText}</span>
                                    </div>
                                )}
                            </div>

                            <div className="flex items-center gap-2.5 shrink-0">
                                <div className="text-right hidden sm:block mr-1">
                                    <div className="text-[11px] text-slate-500 dark:text-slate-400">Avg Monthly · Last Order</div>
                                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                                        {formatINR(risk.avgMonthlyBilling)} · {lastBilledById.get(risk.customerId)?.label ?? 'No billed orders'}
                                    </div>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => navigate(callCtx?.callModeUrl || `/call-mode?customerId=${encodeURIComponent(risk.customerId)}`)}
                                    className="px-3.5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-xs font-semibold transition-colors shadow-xs cursor-pointer inline-flex items-center gap-1.5"
                                    title={callCtx?.bannerText}
                                >
                                    <i className="fas fa-headset"></i>
                                    <span>Recover in Call Mode</span>
                                </button>
                            </div>
                        </div>
                    );
                })}
            </div>

            {highRiskCustomers.length > 5 && (
                <button
                    onClick={() => setShowAll(!showAll)}
                    className="w-full mt-4 py-2 text-sm text-center text-[var(--text-secondary-light)] dark:text-[var(--text-secondary-dark)] hover:text-[var(--text-primary-light)] dark:hover:text-[var(--text-primary-dark)] transition-colors"
                >
                    {showAll ? 'Show Less' : `View All ${highRiskCustomers.length} At-Risk Partners`}
                </button>
            )}
        </div>
    );
};

export default ChurnRiskDashboard;
