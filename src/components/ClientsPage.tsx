import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BookOpen } from 'lucide-react';
import { useApp, type KpiFilterType } from '../contexts/AppContext';
import CustomerTable from './CustomerTable';
import MonthlySalesPaymentsMatrix from './reports/MonthlySalesPaymentsMatrix';
import FadeIn from './ui/FadeIn';
import { formatLakhs } from '../lib/currencyFormat';

const ClientsPage: React.FC = () => {
    const navigate = useNavigate();
    const [activeSubView, setActiveSubView] = useState<'directory' | 'fy-ledger'>('directory');
    const {
        customers,
        openAddCustomerModal,
        openBulkImportModal,
        kpiFilter,
        setKpiFilter,
    } = useApp();

    const kpis = useMemo(() => {
        const activeCustomers = customers.filter(c => (c.salesThisMonth || 0) > 0);
        const highRiskCustomers = customers.filter(c => (c.outstandingBalance || 0) > 0 && (c.salesThisMonth || 0) === 0);
        const platinumCustomers = customers.filter(c => c.tier === 'Platinum');

        const totalSalesMtd = customers.reduce((sum, c) => sum + (Number(c.salesThisMonth) || 0), 0);
        const activeBilledTotal = activeCustomers.reduce((sum, c) => sum + (Number(c.salesThisMonth) || 0), 0);
        const highRiskBalanceTotal = highRiskCustomers.reduce((sum, c) => sum + (Number(c.outstandingBalance) || 0), 0);
        const platinumBilledTotal = platinumCustomers.reduce((sum, c) => sum + (Number(c.salesThisMonth) || 0), 0);

        return {
            total: customers.length,
            totalSalesMtd,
            active: activeCustomers.length,
            activeBilledTotal,
            highRisk: highRiskCustomers.length,
            highRiskBalanceTotal,
            platinum: platinumCustomers.length,
            platinumBilledTotal,
        };
    }, [customers]);

    const handleKpiClick = (target: KpiFilterType) => {
        if (target === 'all') {
            setKpiFilter(null);
            return;
        }
        setKpiFilter(kpiFilter === target ? null : target);
    };

    const isAllActive = !kpiFilter || kpiFilter === 'all' || kpiFilter === 'total';

    return (
        <div className="w-full max-w-full min-w-0 overflow-x-clip space-y-6">
            {/* Header Section (Delete All safely relocated to Admin Panel) */}
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                <div className="min-w-0">
                    <h1 className="text-2xl font-bold text-slate-800 dark:text-white tracking-tight">Client Management</h1>
                    <p className="text-sm text-slate-500 dark:text-slate-400 mt-1">
                        Manage PCD franchise partners, drug license compliance, monopoly territories &amp; credit limits
                    </p>
                </div>
                <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                    <div className="flex bg-slate-100 dark:bg-slate-800/90 p-1 rounded-lg border border-slate-200 dark:border-slate-700">
                        <button
                            type="button"
                            onClick={() => setActiveSubView('directory')}
                            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-all cursor-pointer ${
                                activeSubView === 'directory'
                                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                            }`}
                        >
                            Directory
                        </button>
                        <button
                            type="button"
                            onClick={() => setActiveSubView('fy-ledger')}
                            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-all cursor-pointer ${
                                activeSubView === 'fy-ledger'
                                    ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-xs'
                                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                            }`}
                        >
                            Monthly FY Ledger
                        </button>
                    </div>
                    <button
                        type="button"
                        onClick={() => navigate('/ledger')}
                        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 border border-indigo-300/70 dark:border-indigo-700 shadow-sm text-sm font-semibold rounded-lg text-indigo-700 dark:text-indigo-300 bg-indigo-50/80 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-950/70 transition-colors cursor-pointer"
                    >
                        <BookOpen className="w-4 h-4" />
                        Party Ledger
                    </button>
                    <button
                        type="button"
                        onClick={openBulkImportModal}
                        className="inline-flex items-center justify-center px-4 py-2 border border-slate-300 dark:border-slate-600 shadow-sm text-sm font-medium rounded-lg text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-brand transition-colors cursor-pointer"
                    >
                        <i className="fas fa-file-import mr-2 text-slate-400"></i>
                        Bulk Import
                    </button>
                    <button
                        type="button"
                        onClick={openAddCustomerModal}
                        className="inline-flex items-center justify-center px-4 py-2 border border-transparent shadow-sm text-sm font-medium rounded-lg text-white bg-primary hover:bg-primary-hover focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-primary transition-colors cursor-pointer"
                    >
                        <i className="fas fa-user-plus mr-2"></i>
                        Add Franchise Client
                    </button>
                </div>
            </div>

            {/* Clickable KPI Summary Strip with Supporting Rupee Totals */}
            <FadeIn className="w-full max-w-full min-w-0">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    <button
                        type="button"
                        onClick={() => handleKpiClick('all')}
                        className={`card-base relative overflow-hidden p-5 text-left transition-all duration-200 hover:-translate-y-0.5 cursor-pointer ${
                            isAllActive ? 'ring-2 ring-blue-500/70 border-blue-400/80' : ''
                        }`}
                    >
                        <div className="absolute inset-x-0 top-0 h-[2px] bg-[#0F4C81] dark:bg-blue-500 opacity-85" />
                        <div className="flex items-start justify-between mb-3">
                            <span className="w-9 h-9 flex items-center justify-center rounded-lg text-[#0F4C81] dark:text-sky-400 bg-blue-50 dark:bg-blue-950/60 ring-1 ring-blue-200/70 dark:ring-blue-500/20">
                                <i className="fas fa-users text-sm"></i>
                            </span>
                            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-blue-50 text-[#0F4C81] border border-blue-200/70 dark:bg-blue-950/60 dark:text-sky-300 dark:border-blue-500/25 tabular-nums">
                                {formatLakhs(kpis.totalSalesMtd)} MTD
                            </span>
                        </div>
                        <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-[0.08em] mb-1">
                            Total Clients
                        </p>
                        <h3 className="text-[26px] font-bold text-slate-900 dark:text-white leading-none tracking-tight tabular-nums">
                            {kpis.total}
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-2 tabular-nums">
                            {formatLakhs(kpis.totalSalesMtd)} total billed this month
                        </p>
                    </button>

                    <button
                        type="button"
                        onClick={() => handleKpiClick('sales')}
                        className={`card-base relative overflow-hidden p-5 text-left transition-all duration-200 hover:-translate-y-0.5 cursor-pointer ${
                            kpiFilter === 'sales' ? 'ring-2 ring-emerald-500/70 border-emerald-400/80' : ''
                        }`}
                    >
                        <div className="absolute inset-x-0 top-0 h-[2px] bg-emerald-600 dark:bg-emerald-500 opacity-85" />
                        <div className="flex items-start justify-between mb-3">
                            <span className="w-9 h-9 flex items-center justify-center rounded-lg text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/60 ring-1 ring-emerald-200/70 dark:ring-emerald-500/20">
                                <i className="fas fa-bolt text-sm"></i>
                            </span>
                            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200/70 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-500/25 tabular-nums">
                                {formatLakhs(kpis.activeBilledTotal)} billed
                            </span>
                        </div>
                        <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-[0.08em] mb-1">
                            Active This Month
                        </p>
                        <h3 className="text-[26px] font-bold text-slate-900 dark:text-white leading-none tracking-tight tabular-nums">
                            {kpis.active}
                        </h3>
                        <p className="text-xs text-emerald-700 dark:text-emerald-400 font-medium mt-2 tabular-nums">
                            {formatLakhs(kpis.activeBilledTotal)} billed across ordering partners
                        </p>
                    </button>

                    <button
                        type="button"
                        onClick={() => handleKpiClick('high-risk')}
                        className={`card-base relative overflow-hidden p-5 text-left transition-all duration-200 hover:-translate-y-0.5 cursor-pointer ${
                            kpiFilter === 'high-risk' ? 'ring-2 ring-rose-500/70 border-rose-400/80' : ''
                        }`}
                    >
                        <div className="absolute inset-x-0 top-0 h-[2px] bg-rose-600 dark:bg-rose-500 opacity-85" />
                        <div className="flex items-start justify-between mb-3">
                            <span className="w-9 h-9 flex items-center justify-center rounded-lg text-rose-700 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/60 ring-1 ring-rose-200/70 dark:ring-rose-500/20">
                                <i className="fas fa-exclamation-triangle text-sm"></i>
                            </span>
                            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200/70 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-500/25 tabular-nums">
                                {formatLakhs(kpis.highRiskBalanceTotal)} at risk
                            </span>
                        </div>
                        <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-[0.08em] mb-1">
                            High Risk Clients
                        </p>
                        <h3 className="text-[26px] font-bold text-slate-900 dark:text-white leading-none tracking-tight tabular-nums">
                            {kpis.highRisk}
                        </h3>
                        <p className="text-xs text-rose-600 dark:text-rose-400 font-medium mt-2 tabular-nums">
                            {formatLakhs(kpis.highRiskBalanceTotal)} at risk (O/S with ₹0 MTD)
                        </p>
                    </button>

                    <button
                        type="button"
                        onClick={() => handleKpiClick('platinum')}
                        className={`card-base relative overflow-hidden p-5 text-left transition-all duration-200 hover:-translate-y-0.5 cursor-pointer ${
                            kpiFilter === 'platinum' ? 'ring-2 ring-slate-700 dark:ring-slate-300 border-slate-500' : ''
                        }`}
                    >
                        <div className="absolute inset-x-0 top-0 h-[2px] bg-slate-700 dark:bg-slate-400 opacity-85" />
                        <div className="flex items-start justify-between mb-3">
                            <span className="w-9 h-9 flex items-center justify-center rounded-lg text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 ring-1 ring-slate-300/70 dark:ring-slate-600/40">
                                <i className="fas fa-star text-sm"></i>
                            </span>
                            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700 tabular-nums">
                                {formatLakhs(kpis.platinumBilledTotal)} billed
                            </span>
                        </div>
                        <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-[0.08em] mb-1">
                            Platinum Clients
                        </p>
                        <h3 className="text-[26px] font-bold text-slate-900 dark:text-white leading-none tracking-tight tabular-nums">
                            {kpis.platinum}
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-2 tabular-nums">
                            {formatLakhs(kpis.platinumBilledTotal)} key-account MTD billing
                        </p>
                    </button>
                </div>
            </FadeIn>

            {/* Directory or Monthly FY Ledger Sub-View */}
            {activeSubView === 'directory' ? (
                <FadeIn className="w-full max-w-full min-w-0">
                    <CustomerTable />
                </FadeIn>
            ) : (
                <FadeIn className="w-full max-w-full min-w-0">
                    <MonthlySalesPaymentsMatrix defaultTab="party" />
                </FadeIn>
            )}
        </div>
    );
};

export default ClientsPage;
