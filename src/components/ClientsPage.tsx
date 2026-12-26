import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  BookOpen,
  FileSpreadsheet,
  Plus,
  ShieldAlert,
  TrendingUp,
  Users,
} from 'lucide-react';
import { useApp, type KpiFilterType } from '../contexts/AppContext';
import CustomerTable from './CustomerTable';
import MonthlySalesPaymentsMatrix from './reports/MonthlySalesPaymentsMatrix';
import FadeIn from './ui/FadeIn';
import { formatLakhs } from '../lib/currencyFormat';
import { getCustomerDlStatus } from '../lib/partnerMetadata';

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
    const activeCustomers = customers.filter((c) => (c.salesThisMonth || 0) > 0);
    const highRiskCustomers = customers.filter(
      (c) => (c.outstandingBalance || 0) > 0 && (c.salesThisMonth || 0) === 0,
    );
    const monopolyCount = customers.filter((c) => c.monopolyStatus === 'Monopoly').length;
    const creditHoldCount = customers.filter(
      (c) =>
        c.flag === 'Red' ||
        (c.tags || []).some((t) => t.toLowerCase().includes('credit hold')),
    ).length;

    let dlVerified = 0;
    let dlExpiring = 0;
    let dlHold = 0;
    let dlMissing = 0;
    for (const c of customers) {
      const dl = getCustomerDlStatus(c);
      if (dl.status === 'valid') dlVerified += 1;
      else if (dl.status === 'expiring') dlExpiring += 1;
      else if (dl.status === 'hold') dlHold += 1;
      else dlMissing += 1;
    }

    const tiers = {
      Platinum: customers.filter((c) => c.tier === 'Platinum').length,
      Gold: customers.filter((c) => c.tier === 'Gold').length,
      Silver: customers.filter((c) => c.tier === 'Silver').length,
      Bronze: customers.filter((c) => c.tier === 'Bronze').length,
      Dead: customers.filter((c) => c.tier === 'Dead').length,
    };

    const totalSalesMtd = customers.reduce((sum, c) => sum + (Number(c.salesThisMonth) || 0), 0);
    const activePct = customers.length > 0 ? Math.round((activeCustomers.length / customers.length) * 100) : 0;
    const avgBillMtd =
      activeCustomers.length > 0 ? totalSalesMtd / activeCustomers.length : 0;
    const highRiskBalanceTotal = highRiskCustomers.reduce(
      (sum, c) => sum + (Number(c.outstandingBalance) || 0),
      0,
    );

    return {
      total: customers.length,
      monopolyCount,
      openCount: Math.max(0, customers.length - monopolyCount),
      totalSalesMtd,
      active: activeCustomers.length,
      activePct,
      avgBillMtd,
      highRisk: highRiskCustomers.length,
      highRiskBalanceTotal,
      creditHoldCount,
      dlVerified,
      dlExpiring,
      dlHold,
      dlMissing,
      tiers,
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
  const tierTotal = Math.max(1, kpis.total);

  return (
    <div className="w-full max-w-full min-w-0 overflow-x-clip space-y-5 pb-20">
      {/* Executive Single-Row Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
            <h1 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
              Franchise Partners
            </h1>
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums">
              {kpis.total} accounts · {kpis.active} ordering MTD · {kpis.monopolyCount} Monopoly
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Manage PCD partners, drug license compliance, monopoly rights, credit exposure &amp; scheduled calls
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div
            role="tablist"
            aria-label="Clients view mode"
            className="inline-flex bg-slate-100 dark:bg-slate-800/90 p-0.5 rounded-lg border border-slate-200 dark:border-slate-700"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeSubView === 'directory'}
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
              role="tab"
              aria-selected={activeSubView === 'fy-ledger'}
              onClick={() => setActiveSubView('fy-ledger')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-all cursor-pointer ${
                activeSubView === 'fy-ledger'
                  ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-xs'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              FY Ledger
            </button>
          </div>

          <button
            type="button"
            onClick={() => navigate('/ledger')}
            className="inline-flex h-8 items-center gap-1.5 px-3 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-semibold rounded-lg transition-colors cursor-pointer"
          >
            <BookOpen className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
            Party Ledger
          </button>
          <button
            type="button"
            onClick={openBulkImportModal}
            className="inline-flex h-8 items-center gap-1.5 px-3 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 text-xs font-semibold rounded-lg transition-colors cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
            Import
          </button>
          <button
            type="button"
            onClick={openAddCustomerModal}
            className="inline-flex h-8 items-center gap-1.5 px-3.5 bg-[#0F1E3D] hover:bg-[#1E3A8A] dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-xs font-semibold rounded-lg shadow-xs transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Partner
          </button>
        </div>
      </div>

      {/* Calm Executive 4-Card KPI Strip (Neutral Hairlines + 2px Top Accent — Zero Duplicate Metrics) */}
      <FadeIn className="w-full max-w-full min-w-0">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {/* Card 1: Total Partners */}
          <button
            type="button"
            onClick={() => handleKpiClick('all')}
            className={`relative overflow-hidden rounded-xl border bg-white dark:bg-[#0E1525] p-4 text-left transition-all cursor-pointer ${
              isAllActive
                ? 'border-slate-300 dark:border-slate-600 shadow-xs ring-1 ring-[#1D4ED8]/25'
                : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
            }`}
          >
            <div className="absolute inset-x-0 top-0 h-[2px] bg-[#0F1E3D] dark:bg-blue-500" />
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="inline-flex size-7 items-center justify-center rounded-lg bg-slate-100 dark:bg-slate-800 text-[#0F1E3D] dark:text-blue-300">
                <Users className="w-3.5 h-3.5" />
              </span>
              <span className="rounded-full bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200/70 dark:border-indigo-800/50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700 dark:text-indigo-300 tabular-nums">
                {kpis.monopolyCount} Monopoly
              </span>
            </div>
            <p className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Total Partners
            </p>
            <div className="mt-1 flex items-baseline gap-2 tabular-nums">
              <span className="text-2xl font-bold text-slate-900 dark:text-white leading-none">
                {kpis.total}
              </span>
              <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                {kpis.openCount} Open territories
              </span>
            </div>
          </button>

          {/* Card 2: Active Ordering (MTD) */}
          <button
            type="button"
            onClick={() => handleKpiClick('sales')}
            className={`relative overflow-hidden rounded-xl border bg-white dark:bg-[#0E1525] p-4 text-left transition-all cursor-pointer ${
              kpiFilter === 'sales'
                ? 'border-emerald-400 dark:border-emerald-600 shadow-xs ring-1 ring-emerald-500/30'
                : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
            }`}
          >
            <div className="absolute inset-x-0 top-0 h-[2px] bg-emerald-600 dark:bg-emerald-500" />
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="inline-flex size-7 items-center justify-center rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300">
                <TrendingUp className="w-3.5 h-3.5" />
              </span>
              <span className="rounded-full bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200/70 dark:border-emerald-800/50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300 tabular-nums">
                {kpis.activePct}% active
              </span>
            </div>
            <p className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Active Ordering (MTD)
            </p>
            <div className="mt-1 flex items-baseline gap-2 tabular-nums">
              <span className="text-2xl font-bold text-slate-900 dark:text-white leading-none">
                {kpis.active}
              </span>
              <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                {formatLakhs(kpis.totalSalesMtd)} billed
              </span>
            </div>
            <div className="mt-2 flex items-center gap-2">
              <div className="h-1 flex-1 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full rounded-full bg-emerald-500"
                  style={{ width: `${Math.min(100, kpis.activePct)}%` }}
                />
              </div>
              <span className="text-[10px] text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                Avg {formatLakhs(kpis.avgBillMtd)}
              </span>
            </div>
          </button>

          {/* Card 3: Overdue / At Risk (Only Urgent Card Uses Crimson Accent) */}
          <button
            type="button"
            onClick={() => handleKpiClick('high-risk')}
            className={`relative overflow-hidden rounded-xl border p-4 text-left transition-all cursor-pointer ${
              kpiFilter === 'high-risk'
                ? 'border-rose-400 dark:border-rose-600 bg-rose-50/40 dark:bg-rose-950/20 shadow-xs ring-1 ring-rose-500/30'
                : kpis.highRisk > 0
                  ? 'border-rose-200/80 dark:border-rose-900/50 bg-white dark:bg-[#0E1525] hover:border-rose-300'
                  : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525]'
            }`}
          >
            <div className="absolute inset-x-0 top-0 h-[2px] bg-[#BE123C] dark:bg-rose-500" />
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="inline-flex size-7 items-center justify-center rounded-lg bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300">
                <AlertTriangle className="w-3.5 h-3.5" />
              </span>
              <span className="rounded-full bg-rose-50 dark:bg-rose-950/50 border border-rose-200/70 dark:border-rose-800/50 px-2 py-0.5 text-[10px] font-semibold text-rose-700 dark:text-rose-300 tabular-nums">
                {formatLakhs(kpis.highRiskBalanceTotal)} at risk
              </span>
            </div>
            <p className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              High Risk (O/S · ₹0 MTD)
            </p>
            <div className="mt-1 flex items-baseline gap-2 tabular-nums">
              <span className="text-2xl font-bold text-slate-900 dark:text-white leading-none">
                {kpis.highRisk}
              </span>
              <span className="text-[11px] font-medium text-rose-700 dark:text-rose-400">
                {kpis.creditHoldCount > 0 ? `${kpis.creditHoldCount} credit-hold` : 'Follow up needed'}
              </span>
            </div>
          </button>

          {/* Card 4: Portfolio Tier Mix & Statutory DL Health (Replaces empty Platinum: 0) */}
          <button
            type="button"
            onClick={() => handleKpiClick(kpis.dlMissing > 0 ? 'dl-missing' : kpis.dlExpiring > 0 ? 'dl-expiring' : 'all')}
            className={`relative overflow-hidden rounded-xl border bg-white dark:bg-[#0E1525] p-4 text-left transition-all cursor-pointer ${
              kpiFilter === 'dl-missing' || kpiFilter === 'dl-expiring'
                ? 'border-amber-400 dark:border-amber-600 shadow-xs ring-1 ring-amber-500/30'
                : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
            }`}
          >
            <div className="absolute inset-x-0 top-0 h-[2px] bg-indigo-600 dark:bg-indigo-400" />
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="inline-flex size-7 items-center justify-center rounded-lg bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300">
                <ShieldAlert className="w-3.5 h-3.5" />
              </span>
              <span className="rounded-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-2 py-0.5 text-[10px] font-semibold text-slate-700 dark:text-slate-300 tabular-nums">
                {kpis.dlVerified} DL verified
              </span>
            </div>
            <p className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              DL Gaps &amp; Tier Mix
            </p>
            <div className="mt-1 flex items-baseline gap-2 tabular-nums">
              <span className="text-2xl font-bold text-slate-900 dark:text-white leading-none">
                {kpis.dlMissing + kpis.dlExpiring + kpis.dlHold}
              </span>
              <span className="text-[11px] font-medium text-amber-700 dark:text-amber-400 truncate">
                {kpis.dlMissing} missing · {kpis.dlExpiring + kpis.dlHold} due/hold
              </span>
            </div>
            <div
              className="mt-2 flex h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800"
              title={`Platinum ${kpis.tiers.Platinum} · Gold ${kpis.tiers.Gold} · Silver ${kpis.tiers.Silver} · Bronze ${kpis.tiers.Bronze}`}
            >
              <div className="bg-indigo-600" style={{ width: `${(kpis.tiers.Platinum / tierTotal) * 100}%` }} />
              <div className="bg-amber-500" style={{ width: `${(kpis.tiers.Gold / tierTotal) * 100}%` }} />
              <div className="bg-slate-400" style={{ width: `${(kpis.tiers.Silver / tierTotal) * 100}%` }} />
              <div className="bg-stone-300 dark:bg-slate-600" style={{ width: `${(kpis.tiers.Bronze / tierTotal) * 100}%` }} />
            </div>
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
