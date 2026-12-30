import React, { useMemo, useState, useEffect, lazy, Suspense } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useApp } from '../../contexts/AppContext';
import DashboardSkeleton from '../skeletons/DashboardSkeleton';
import FadeIn from '../ui/FadeIn';
import AnalyticsTabs from './AnalyticsTabs';
import { useAnalyticsData } from '../../hooks/useAnalyticsData';
import AnalyticsControlBar from './AnalyticsControlBar';
import { AnalyticsKpiStripV2 } from './AnalyticsKpiStripV2';
import { RevenueDiagnosticStageV2 } from './RevenueDiagnosticStageV2';
import { RevenueOpportunityMatrixV2, type OpportunityTab } from './RevenueOpportunityMatrixV2';
import { AiInsightsDrawerV2 } from './AiInsightsDrawerV2';
import {
    AnalyticsDrilldownProvider,
    type IntelligenceDrilldownTarget,
} from './AnalyticsDrilldownContext';
import IntelligenceDrawer from './IntelligenceDrawer';
import {
    buildStateFilterOptions,
    indianStates,
    indianStatesAndDistricts,
    resolveMasterStateName,
    UNION_TERRITORIES,
} from '../../data/indianStatesAndDistricts';
import {
    analyzeUnifiedClientRisks,
    buildReconciledOrders,
    computeUnifiedPeriodMetrics,
    PRIORITY_TARGET_STATES,
} from '../../lib/analyticsHubEngine';
import {
    computeDsoDays,
    computeFourPillarHealth,
    computeParetoConcentration,
} from '../../lib/analyticsV2Helpers';
import { computeReceivablesAgingBuckets } from '../../lib/commercialOverviewMetrics';
import { computeSeasonalPacingTarget } from '../../lib/pacingAndRouting';
import { formatLakhs } from '../../lib/currencyFormat';
import { getIndianFyInfo, smartCleanFirmName } from '../../lib/executiveDeskEngine';

// Lazy load heavy chart components
const CustomerPerformanceDetail = lazy(() => import('./CustomerPerformanceDetail'));
const ActionableInsights = lazy(() => import('./ActionableInsights'));
const ExecutiveSummary = lazy(() => import('./ExecutiveSummary'));
const CustomerSegmentation = lazy(() => import('./CustomerSegmentation'));
const ChurnRiskDashboard = lazy(() => import('./ChurnRiskDashboard'));
const ReorderCycleDriftRadar = lazy(() => import('./ReorderCycleDriftRadar'));
const SmartAlerts = lazy(() => import('./SmartAlerts'));
const TerritoryHeatmap = lazy(() => import('./TerritoryHeatmap'));
const StateLeaderboard = lazy(() => import('./StateLeaderboard'));
const TerritoryMatrix = lazy(() => import('./TerritoryMatrix'));
const TerritoryCommandBlock = lazy(() => import('../territory/TerritoryCommandBlock'));
const MonthlySalesPaymentsMatrix = lazy(() => import('../reports/MonthlySalesPaymentsMatrix'));
const TerritoryKPIRow = lazy(() => import('./TerritoryKPIRow'));
const MonopolyDistrictCoverage = lazy(() => import('./MonopolyDistrictCoverage'));
const PharmaRiskAndSkuTables = lazy(() => import('./PharmaRiskAndSkuTables'));
const PerformanceSnapshot = lazy(() => import('./PerformanceSnapshot'));
const RevenueChart = lazy(() => import('./RevenueChart'));
const KPICards = lazy(() => import('../sales-revenue/KPICards'));
const PerformanceChartsRow = lazy(() => import('../sales-revenue/PerformanceChartsRow'));
const CommercialHealthStrip = lazy(() => import('../sales-revenue/CommercialHealthStrip'));
const PortfolioExpiryPushPulse = lazy(() => import('../sales-revenue/PortfolioExpiryPushPulse'));
const ZoneDistribution = lazy(() => import('../sales-revenue/ZoneDistribution'));
const TopProductsByRevenue = lazy(() => import('../sales-revenue/TopProductsByRevenue'));
const TopStatesByRevenue = lazy(() => import('../sales-revenue/TopStatesByRevenue'));
const ReceivablesAging = lazy(() => import('../sales-revenue/ReceivablesAging'));
const CollectionSummary = lazy(() => import('../sales-revenue/CollectionSummary'));
const SalesRepLeaderboard = lazy(() => import('../sales-revenue/SalesRepLeaderboard'));
const CategoryMix = lazy(() => import('../sales-revenue/CategoryMix'));
const CreditRiskExposure = lazy(() => import('./CreditRiskExposure'));
const CrossSellMatrix = lazy(() => import('./CrossSellMatrix'));
const ProductAffinityMatrix = lazy(() => import('./ProductAffinityMatrix'));
const QuotaPacingChart = lazy(() => import('./QuotaPacingChart'));
const PipelineFunnel = lazy(() => import('./PipelineFunnel'));
const WinLossAnalysis = lazy(() => import('./WinLossAnalysis'));
const TierDistributionChart = lazy(() => import('./TierDistributionChart'));

const ChartFallback = () => <div className="h-64 rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 flex items-center justify-center"><div className="animate-pulse flex flex-col items-center"><div className="w-8 h-8 border-4 border-indigo-200 border-t-indigo-600 rounded-full animate-spin mb-4"></div><div className="h-4 bg-slate-200 dark:bg-slate-700 rounded w-24"></div></div></div>;

const AnalyticsPage: React.FC = () => {
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();
    const { loading, analyticsFilters, setAnalyticsFilters, customers, sales, invoices, allPayments, userSettings } = useApp();
    const initialTab = searchParams.get('tab');
    const [activeTab, setActiveTab] = useState(
        initialTab && ['overview', 'sales', 'customers', 'territory'].includes(initialTab)
            ? initialTab
            : 'overview',
    );
    const [salesSubTab, setSalesSubTab] = useState('performance');

    useEffect(() => {
        const paramTab = searchParams.get('tab');
        if (paramTab && ['overview', 'sales', 'customers', 'territory'].includes(paramTab)) {
            setActiveTab(paramTab);
        }
    }, [searchParams]);
    const [customersSubTab, setCustomersSubTab] = useState('risk');
    const [isSidebarOpen, setIsSidebarOpen] = useState(false);
    const [opportunityTab, setOpportunityTab] = useState<OpportunityTab>('engagement');
    const [highlightHealth, setHighlightHealth] = useState(false);
    const [drilldownTarget, setDrilldownTarget] = useState<IntelligenceDrilldownTarget | null>(null);

    const [globalTier, setGlobalTier] = useState('all');
    const [globalState, setGlobalState] = useState('all');
    const [districtFilter, setDistrictFilter] = useState('all');
    const [barSearch, setBarSearch] = useState('');
    const [territoryInspectorState, setTerritoryInspectorState] = useState('Punjab');
    const [coverageScopeMode, setCoverageScopeMode] = useState<'priority' | 'all36'>('priority');

    const activeCoverageStates = useMemo(
        () => (coverageScopeMode === 'all36' ? indianStates : PRIORITY_TARGET_STATES),
        [coverageScopeMode]
    );

    const setGlobalDateRange = (range: { start: string; end: string }) => {
        setAnalyticsFilters(prev => ({ ...prev, dateRange: range }));
    };

    const availableStates = useMemo(
        () => buildStateFilterOptions(customers),
        [customers]
    );

    const availableDistricts = useMemo(() => {
        if (globalState === 'all') return [];
        return indianStatesAndDistricts[globalState] || [];
    }, [globalState]);

    const handleStateChange = (nextState: string) => {
        setGlobalState(nextState);
        setDistrictFilter('all');
        if (nextState !== 'all') {
            setTerritoryInspectorState(nextState);
        }
    };

    const filteredAnalyticsCustomers = useMemo(() => {
        const q = barSearch.trim().toLowerCase();
        return customers.filter(c => {
            if (globalTier !== 'all' && c.tier !== globalTier) return false;
            if (globalState !== 'all') {
                const canonical = resolveMasterStateName(c.state, c.district);
                if (canonical !== globalState) return false;
            }
            if (districtFilter !== 'all') {
                if ((c.district || '').trim().toLowerCase() !== districtFilter.trim().toLowerCase()) return false;
            }
            if (q) {
                const matches =
                    (c.firmName || c.name || '').toLowerCase().includes(q) ||
                    (c.personName || '').toLowerCase().includes(q) ||
                    (c.state || '').toLowerCase().includes(q) ||
                    (c.district || '').toLowerCase().includes(q);
                if (!matches) return false;
            }
            return true;
        });
    }, [customers, globalTier, globalState, districtFilter, barSearch]);

    const analyticsData = useAnalyticsData(filteredAnalyticsCustomers);

    const filteredCustomerIds = useMemo(
        () => new Set(filteredAnalyticsCustomers.map(c => c.id)),
        [filteredAnalyticsCustomers]
    );

    const v2Metrics = useMemo(() => {
        const now = new Date();
        const unified = computeUnifiedPeriodMetrics({
            allCustomers: customers,
            scopedCustomers: filteredAnalyticsCustomers,
            sales,
            invoices,
            userSettings,
            dateRange: analyticsFilters.dateRange,
            now,
        });
        const allOrders = buildReconciledOrders(sales, invoices, filteredCustomerIds);
        const startMs = analyticsFilters.dateRange.start ? new Date(`${analyticsFilters.dateRange.start}T00:00:00`).getTime() : NaN;
        const endMs = analyticsFilters.dateRange.end ? new Date(`${analyticsFilters.dateRange.end}T23:59:59`).getTime() : NaN;
        const periodDays =
            !Number.isNaN(startMs) && !Number.isNaN(endMs) && endMs >= startMs
                ? Math.max(1, Math.round((endMs - startMs) / 86_400_000))
                : now.getDate();

        const aging = computeReceivablesAgingBuckets({
            scopedCustomers: filteredAnalyticsCustomers,
            invoices,
            payments: allPayments.filter(p => filteredCustomerIds.has(p.customerId)),
            cutoffEnd: now,
        });

        const revByCustomer = new Map<string, number>();
        for (const o of unified.periodOrders) {
            revByCustomer.set(o.customerId, (revByCustomer.get(o.customerId) ?? 0) + o.amount);
        }
        const pareto = computeParetoConcentration(filteredAnalyticsCustomers, revByCustomer);
        const dsoDays = computeDsoDays(unified.totalOutstanding, unified.periodRevenue, periodDays);

        const seasonal = computeSeasonalPacingTarget(
            sales.filter(s => filteredCustomerIds.has(s.customerId)),
            unified.monthlyTarget,
            now,
        );
        const risks = analyzeUnifiedClientRisks({
            customers: filteredAnalyticsCustomers,
            invoices,
            payments: allPayments,
            now,
        });
        const highRiskCount = risks.filter(r => r.riskLevel === 'High').length;

        const health = computeFourPillarHealth({
            mtdBilled: unified.mtdBilledRevenue,
            targetToDate: seasonal.targetToDate,
            openReceivables: unified.totalOutstanding,
            overdue31Plus: aging.overdue31Plus,
            activeCount: unified.activeAccountCount,
            totalCount: unified.totalAccountCount,
            highRiskCount,
        });

        // Build honest 10-point daily revenue sparkline from real orders (never flat placeholder!)
        const spark: { label: string; value: number }[] = [];
        for (let i = 9; i >= 0; i--) {
            const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
            const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
            const daySum = allOrders
                .filter(o => o.date === key)
                .reduce((s, o) => s + o.amount, 0);
            spark.push({ label: key.slice(5), value: daySum });
        }

        // Honest integer count of newly onboarded clients in current month
        const curMonthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
        const newClientsCount = filteredAnalyticsCustomers.filter(
            c => typeof (c as any).createdAt === 'string' && (c as any).createdAt.startsWith(curMonthKey),
        ).length;

        // 4-Quadrant partner health summary for Clients & Risk tab parity
        const quad = {
            champions: { count: 0, mtd: 0 },
            loyal: { count: 0, mtd: 0 },
            atRisk: { count: 0, mtd: 0 },
            dormant: { count: 0, mtd: 0 },
        };
        const riskMap = new Map(risks.map(r => [r.customerId, r]));
        for (const c of filteredAnalyticsCustomers) {
            const mtd = Number(c.salesThisMonth) || 0;
            const rk = riskMap.get(c.id);
            if (mtd > 0 && (c.tier === 'Platinum' || c.tier === 'Gold')) {
                quad.champions.count += 1;
                quad.champions.mtd += mtd;
            } else if (mtd > 0) {
                quad.loyal.count += 1;
                quad.loyal.mtd += mtd;
            } else if (rk?.riskLevel === 'High' || rk?.riskLevel === 'Medium') {
                quad.atRisk.count += 1;
                quad.atRisk.mtd += mtd;
            } else {
                quad.dormant.count += 1;
                quad.dormant.mtd += mtd;
            }
        }

        const topOpportunities = filteredAnalyticsCustomers
            .filter(c => (c.salesThisMonth || 0) === 0 && (c.avg6MoSales || 0) > 1000)
            .sort((a, b) => (b.avg6MoSales || 0) - (a.avg6MoSales || 0))
            .slice(0, 5)
            .map(c => ({ name: c.firmName || c.name, avg3m: c.avg6MoSales || 0 }));

        return {
            unified,
            allOrders,
            aging,
            pareto,
            dsoDays,
            health,
            spark,
            newClientsCount,
            quad,
            topOpportunities,
        };
    }, [customers, filteredAnalyticsCustomers, filteredCustomerIds, sales, invoices, allPayments, userSettings, analyticsFilters.dateRange]);

    const filteredInvoicesForBar = useMemo(() => {
        if (globalTier === 'all' && globalState === 'all' && districtFilter === 'all' && !barSearch.trim()) return invoices;
        return invoices.filter(inv => filteredCustomerIds.has(inv.customerId));
    }, [invoices, filteredCustomerIds, globalTier, globalState, districtFilter, barSearch]);

    const filteredSalesForBar = useMemo(() => {
        if (globalTier === 'all' && globalState === 'all' && districtFilter === 'all' && !barSearch.trim()) return analyticsData.filteredSales;
        return analyticsData.filteredSales.filter(s => filteredCustomerIds.has(s.customerId));
    }, [analyticsData.filteredSales, filteredCustomerIds, globalTier, globalState, districtFilter, barSearch]);

    const inspectedStateSummary = useMemo(() => {
        const masterDistricts = indianStatesAndDistricts[territoryInspectorState] || [];
        const matchedPartners = customers.filter(
            c => resolveMasterStateName(c.state, c.district) === territoryInspectorState
        );
        const occupiedSet = new Set(
            matchedPartners.map(c => (c.district || '').trim().toLowerCase()).filter(Boolean)
        );
        const occupiedDistricts = masterDistricts.filter(d => occupiedSet.has(d.toLowerCase()));
        const vacantDistricts = masterDistricts.filter(d => !occupiedSet.has(d.toLowerCase()));
        const revenue = matchedPartners.reduce((s, c) => s + (c.salesThisMonth || 0), 0);
        const isUT = UNION_TERRITORIES.has(territoryInspectorState);
        return {
            stateName: territoryInspectorState,
            isUT,
            masterDistricts,
            occupiedDistricts,
            vacantDistricts,
            partners: matchedPartners,
            revenue,
        };
    }, [customers, territoryInspectorState]);

    const handleExportAnalyticsCsv = () => {
        const headers = ['Firm Name', 'Person Name', 'Tier', 'State', 'District', 'Sales This Month', '6-Mo Avg Sales', 'Outstanding Balance', 'Days Since Last Order'];
        const rows = filteredAnalyticsCustomers.map(c => [
            `"${(c.firmName || c.name || '').replace(/"/g, '""')}"`,
            `"${(c.personName || '').replace(/"/g, '""')}"`,
            `"${c.tier || ''}"`,
            `"${c.state || ''}"`,
            `"${c.district || ''}"`,
            c.salesThisMonth || 0,
            c.avg6MoSales || 0,
            c.outstandingBalance || 0,
            c.daysSinceLastOrder ?? ''
        ].join(','));
        const csv = [headers.join(','), ...rows].join('\n');
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = `analytics_export_${new Date().toISOString().split('T')[0]}.csv`;
        link.click();
    };

    const selectedCustomerData = useMemo(() => {
        if (analyticsFilters.selectedCustomer === 'all') return null;
        return customers.find(c => c.id === analyticsFilters.selectedCustomer);
    }, [analyticsFilters.selectedCustomer, customers]);

    const activeScopeLabel = useMemo(() => {
        const parts: string[] = [];
        if (globalState !== 'all') parts.push(globalState);
        if (districtFilter !== 'all') parts.push(districtFilter);
        if (globalTier !== 'all') parts.push(`${globalTier} Tier`);
        return parts.length > 0 ? parts.join(' · ') : 'All India · All Tiers';
    }, [globalState, districtFilter, globalTier]);

    const scrollToOpportunityTab = (tab: OpportunityTab) => {
        setOpportunityTab(tab);
        const el = document.getElementById('revenue-opportunity-matrix');
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };

    const fyInfo = useMemo(() => getIndianFyInfo(new Date()), []);

    if (loading) {
        return <DashboardSkeleton />;
    }
    return (
        <AnalyticsDrilldownProvider onOpen={setDrilldownTarget}>
        <div className="w-full min-w-0 max-w-full rounded-2xl bg-[#F3F6FA] dark:bg-[#070D19] p-1 md:p-2 -mx-1 md:-mx-2 space-y-3.5">
            {/* Main Content Area */}
            <div className="w-full max-w-full space-y-3.5 min-w-0">
                {/* ZONE 1 Row 1: Deep Midnight Sapphire Executive Hero + 4-Tab Switcher */}
                <header className="rounded-2xl border border-[#264785] bg-gradient-to-r from-[#0F1E3D] via-[#162C56] to-[#1B3A6B] px-4 py-3.5 sm:px-5 text-white shadow-md">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                                <span className="rounded-full bg-white/15 border border-white/20 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-sky-100">
                                    Analytics Hub
                                </span>
                                <span className="rounded-full bg-blue-400/20 border border-blue-300/30 px-2 py-0.5 text-[10px] font-semibold text-sky-100 tabular-nums">
                                    {fyInfo.fyLabel} · Q{fyInfo.quarter}
                                </span>
                                <span className="text-[11px] text-sky-200/85 tabular-nums">
                                    {v2Metrics.unified.activeAccountCount}/{v2Metrics.unified.totalAccountCount} active · {formatLakhs(v2Metrics.unified.periodRevenue)} billed
                                </span>
                            </div>
                            <h1 className="mt-1 text-lg sm:text-xl font-bold tracking-tight truncate">
                                Commercial &amp; Franchise Intelligence
                            </h1>
                            <p className="text-[11.5px] text-sky-100/80 mt-0.5 truncate">
                                Reconciled inside-sales, receivables, risk &amp; pan-India territory analytics · {activeScopeLabel}
                            </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                            {selectedCustomerData ? (
                                <button
                                    type="button"
                                    onClick={() => setAnalyticsFilters(prev => ({ ...prev, selectedCustomer: 'all' }))}
                                    className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white text-[#0F1E3D] text-xs font-bold hover:bg-sky-50 cursor-pointer"
                                >
                                    <span>Viewing: {smartCleanFirmName(selectedCustomerData.firmName || selectedCustomerData.name)}</span>
                                    <span>×</span>
                                </button>
                            ) : (
                                <>
                                    <button
                                        type="button"
                                        onClick={() => navigate('/dashboard')}
                                        className="hidden sm:inline-flex items-center gap-1 rounded-lg bg-white/10 hover:bg-white/20 border border-white/15 px-2.5 py-1.5 text-[11px] font-semibold text-sky-100 cursor-pointer whitespace-nowrap"
                                    >
                                        Targets Command →
                                    </button>
                                    <AnalyticsTabs variant="hero" activeTab={activeTab} setActiveTab={setActiveTab} />
                                </>
                            )}
                        </div>
                    </div>
                </header>

                {/* ZONE 1 Row 2: Single Crisp Filter Strip */}
                <AnalyticsControlBar
                    dateRange={analyticsFilters.dateRange}
                    setDateRange={setGlobalDateRange}
                    tierFilter={globalTier}
                    setTierFilter={setGlobalTier}
                    stateFilter={globalState}
                    setStateFilter={handleStateChange}
                    districtFilter={districtFilter}
                    setDistrictFilter={setDistrictFilter}
                    availableStates={availableStates}
                    availableDistricts={availableDistricts}
                    searchQuery={barSearch}
                    setSearchQuery={setBarSearch}
                    onExport={handleExportAnalyticsCsv}
                    isInsightsOpen={isSidebarOpen}
                    onToggleInsights={() => setIsSidebarOpen(prev => !prev)}
                />

                {selectedCustomerData ? (
                    <FadeIn>
                        <Suspense fallback={<ChartFallback />}>
                            <CustomerPerformanceDetail customer={selectedCustomerData} />
                        </Suspense>
                    </FadeIn>
                ) : (
                    <div className="space-y-4">
                        <Suspense fallback={<ChartFallback />}>
                            {/* OVERVIEW TAB — 4-ZONE MNC EXECUTIVE COCKPIT */}
                            {activeTab === 'overview' && (
                                <FadeIn className="space-y-4">
                                    <AnalyticsKpiStripV2
                                        periodRevenue={v2Metrics.unified.periodRevenue}
                                        invoiceCount={v2Metrics.unified.orderCount}
                                        avgOrderValue={v2Metrics.unified.avgOrderValue}
                                        momDeltaPct={v2Metrics.unified.momGrowthPct}
                                        sparkline={v2Metrics.spark}
                                        activeCount={v2Metrics.unified.activeAccountCount}
                                        totalCount={v2Metrics.unified.totalAccountCount}
                                        newClientsCount={v2Metrics.newClientsCount}
                                        openReceivables={v2Metrics.unified.totalOutstanding}
                                        overdue31Plus={v2Metrics.aging.overdue31Plus}
                                        dsoDays={v2Metrics.dsoDays}
                                        pareto={v2Metrics.pareto}
                                        health={v2Metrics.health}
                                        onInspectRevenue={() => setActiveTab('sales')}
                                        onClickZeroOrder={() => scrollToOpportunityTab('zero-order')}
                                        onInspectReceivables={() => {
                                            setActiveTab('sales');
                                            setSalesSubTab('receivables');
                                        }}
                                        onInspectHealth={() => {
                                            setHighlightHealth(true);
                                            const el = document.getElementById('executive-health-scorecard');
                                            if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                                            window.setTimeout(() => setHighlightHealth(false), 1800);
                                        }}
                                    />

                                    <RevenueDiagnosticStageV2
                                        customers={filteredAnalyticsCustomers}
                                        sales={sales}
                                        invoices={invoices}
                                        payments={allPayments}
                                        monthlyTarget={v2Metrics.unified.monthlyTarget}
                                        mtdBilledRevenue={v2Metrics.unified.mtdBilledRevenue}
                                        health={v2Metrics.health}
                                        zeroOrderCount={Math.max(0, v2Metrics.unified.totalAccountCount - v2Metrics.unified.activeAccountCount)}
                                        highlighted={highlightHealth}
                                        onLaunchReactivation={() => {
                                            const firstZero = filteredAnalyticsCustomers.find(c => (c.salesThisMonth || 0) === 0);
                                            navigate(firstZero ? `/call-mode?customerId=${encodeURIComponent(firstZero.id)}` : '/call-mode');
                                        }}
                                    />

                                    <RevenueOpportunityMatrixV2
                                        customers={filteredAnalyticsCustomers}
                                        orders={v2Metrics.allOrders}
                                        activeTab={opportunityTab}
                                        onTabChange={setOpportunityTab}
                                    />
                                </FadeIn>
                            )}

                            {/* SALES TAB */}
                            {activeTab === 'sales' && (
                                <FadeIn className="space-y-4">
                                    <div className="flex flex-wrap bg-white dark:bg-[#0F172A] border border-[#E2E8F0] dark:border-[#1E293B] p-1 rounded-lg w-fit gap-1">
                                        {(['performance', 'receivables', 'products_regions', 'fy_ledger'] as const).map(tab => (
                                            <button
                                                key={tab}
                                                onClick={() => setSalesSubTab(tab)}
                                                className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-all cursor-pointer ${salesSubTab === tab ? 'bg-[#0F1E3D] text-white dark:bg-blue-600' : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'}`}
                                            >
                                                {tab === 'products_regions'
                                                    ? 'Products & Regions'
                                                    : tab === 'fy_ledger'
                                                      ? 'Monthly FY Ledger'
                                                      : tab.charAt(0).toUpperCase() + tab.slice(1)}
                                            </button>
                                        ))}
                                    </div>

                                    {salesSubTab === 'performance' && (
                                        <div className="space-y-4">
                                            <KPICards
                                                dateRange={{ from: analyticsFilters.dateRange.start, to: analyticsFilters.dateRange.end }}
                                                filteredCustomers={filteredAnalyticsCustomers}
                                            />
                                            <CommercialHealthStrip filteredCustomers={filteredAnalyticsCustomers} />
                                            {/* Compact Top-10 Partner Pareto Revenue Concentration */}
                                            {v2Metrics.pareto.top10.length > 0 && (
                                                <div className="rounded-xl border border-[#E2E8F0] dark:border-[#1E293B] bg-white dark:bg-[#0F172A] p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)] border-t-[3px] border-t-[#4F46E5]">
                                                    <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                                                        <div>
                                                            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                                                                Top-10 Partner Pareto Concentration
                                                            </h3>
                                                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                                                                Top 5 contribute <strong className="tabular-nums text-foreground">{v2Metrics.pareto.top5Pct}%</strong> ({v2Metrics.pareto.riskLabel}) of period revenue
                                                            </p>
                                                        </div>
                                                        <span className="text-xs font-bold text-slate-800 dark:text-slate-200 tabular-nums">
                                                            Total: {formatLakhs(v2Metrics.pareto.totalRevenue)}
                                                        </span>
                                                    </div>
                                                    <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-2">
                                                        {v2Metrics.pareto.top10.map((row, idx) => (
                                                            <div key={row.customerId} className="space-y-0.5 text-xs tabular-nums">
                                                                <div className="flex items-center justify-between gap-2">
                                                                    <span className="truncate font-medium text-slate-800 dark:text-slate-200">
                                                                        {idx + 1}. {smartCleanFirmName(row.name)}
                                                                    </span>
                                                                    <span className="shrink-0 text-slate-600 dark:text-slate-400">
                                                                        <strong className="text-slate-900 dark:text-white">{formatLakhs(row.revenue)}</strong> · {row.sharePct}%
                                                                    </span>
                                                                </div>
                                                                <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                                                                    <div
                                                                        className="h-full rounded-full bg-[#1E3A8A] dark:bg-blue-500"
                                                                        style={{ width: `${Math.max(4, row.sharePct)}%` }}
                                                                    />
                                                                </div>
                                                            </div>
                                                        ))}
                                                    </div>
                                                </div>
                                            )}
                                            <PerformanceChartsRow filteredCustomers={filteredAnalyticsCustomers} />
                                            
                                            <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                                                <div className="h-full">
                                                    <QuotaPacingChart filteredCustomers={filteredAnalyticsCustomers} />
                                                </div>
                                                <div className="h-full">
                                                    <PipelineFunnel filteredCustomers={filteredAnalyticsCustomers} />
                                                </div>
                                            </div>

                                            <SalesRepLeaderboard filteredCustomers={filteredAnalyticsCustomers} />

                                            <WinLossAnalysis filteredCustomers={filteredAnalyticsCustomers} />
                                        </div>
                                    )}
                                    
                                    {salesSubTab === 'receivables' && (
                                        <div className="space-y-6">
                                            <ReceivablesAging filteredCustomers={filteredAnalyticsCustomers} />
                                            <CollectionSummary filteredCustomers={filteredAnalyticsCustomers} />
                                        </div>
                                    )}

                                    {salesSubTab === 'products_regions' && (
                                        <div className="space-y-6">
                                            <PortfolioExpiryPushPulse filteredInvoices={filteredInvoicesForBar} />
                                            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                                                <TopProductsByRevenue filteredInvoices={filteredInvoicesForBar} />
                                                <CategoryMix />
                                            </div>
                                            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                                                <TopStatesByRevenue filteredCustomers={filteredAnalyticsCustomers} />
                                                <ZoneDistribution filteredCustomers={filteredAnalyticsCustomers} />
                                            </div>
                                        </div>
                                    )}

                                    {salesSubTab === 'fy_ledger' && (
                                        <div className="space-y-6">
                                            <MonthlySalesPaymentsMatrix defaultTab="party" />
                                        </div>
                                    )}
                                </FadeIn>
                            )}

                            {/* CUSTOMERS TAB */}
                            {activeTab === 'customers' && (
                                <FadeIn className="space-y-4">
                                    {/* 4-Quadrant Partner Health Summary */}
                                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 tabular-nums">
                                        {(
                                            [
                                                { label: 'Champions', sub: 'Gold/Plat · Billing MTD', data: v2Metrics.quad.champions, border: 'border-t-[#059669]', text: 'text-emerald-700 dark:text-emerald-400' },
                                                { label: 'Loyal Active', sub: 'Active MTD orders', data: v2Metrics.quad.loyal, border: 'border-t-[#1E3A8A]', text: 'text-[#1E3A8A] dark:text-blue-400' },
                                                { label: 'At-Risk', sub: 'Overdue / Churn risk', data: v2Metrics.quad.atRisk, border: 'border-t-[#E11D48]', text: 'text-rose-700 dark:text-rose-400' },
                                                { label: 'Dormant', sub: 'Zero MTD orders', data: v2Metrics.quad.dormant, border: 'border-t-[#D97706]', text: 'text-amber-700 dark:text-amber-400' },
                                            ]
                                        ).map(q => (
                                            <div key={q.label} className={`rounded-xl border border-[#E2E8F0] dark:border-[#1E293B] border-t-[3px] ${q.border} bg-white dark:bg-[#0F172A] p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]`}>
                                                <p className="text-[10.5px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">{q.label}</p>
                                                <div className="mt-1 flex items-baseline justify-between gap-2">
                                                    <span className={`text-2xl font-bold ${q.text}`}>{q.data.count}</span>
                                                    <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">{formatLakhs(q.data.mtd)}</span>
                                                </div>
                                                <p className="text-[10.5px] text-slate-400 mt-0.5">{q.sub}</p>
                                            </div>
                                        ))}
                                    </div>

                                    <div className="flex bg-white dark:bg-[#0F172A] border border-[#E2E8F0] dark:border-[#1E293B] p-1 rounded-lg w-fit gap-1">
                                        {(['risk', 'segmentation'] as const).map(tab => (
                                            <button
                                                key={tab}
                                                onClick={() => setCustomersSubTab(tab)}
                                                className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-all cursor-pointer ${customersSubTab === tab ? 'bg-[#0F1E3D] text-white dark:bg-blue-600' : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'}`}
                                            >
                                                {tab === 'risk' ? 'Risk & Retention' : 'Segmentation & Cross-Sell'}
                                            </button>
                                        ))}
                                    </div>

                                    {customersSubTab === 'risk' && (
                                        <div className="space-y-6">
                                            <CreditRiskExposure customers={filteredAnalyticsCustomers} />
                                            <div className="bg-white dark:bg-[#0e1525] rounded-xl border border-slate-200 dark:border-slate-800 p-6 shadow-xs">
                                                <ChurnRiskDashboard sales={filteredSalesForBar} filteredCustomers={filteredAnalyticsCustomers} />
                                            </div>
                                            <ReorderCycleDriftRadar customers={filteredAnalyticsCustomers} />
                                            <PharmaRiskAndSkuTables customers={filteredAnalyticsCustomers} />
                                        </div>
                                    )}

                                    {customersSubTab === 'segmentation' && (
                                        <div className="space-y-6">
                                            <CrossSellMatrix customers={filteredAnalyticsCustomers} invoices={filteredInvoicesForBar} />
                                            <div className="card-base p-6">
                                                <CustomerSegmentation sales={filteredSalesForBar} />
                                            </div>
                                            <div className="card-base p-6">
                                                <TierDistributionChart filteredCustomers={filteredAnalyticsCustomers} />
                                            </div>
                                        </div>
                                    )}
                                </FadeIn>
                            )}

                            {/* TERRITORY TAB */}
                            {activeTab === 'territory' && (
                                <FadeIn className="space-y-6">
                                    <TerritoryCommandBlock customers={filteredAnalyticsCustomers} />

                                    {/* Dedicated All-36 State / UT Quick Inspector */}
                                    <div className="bg-white dark:bg-[#0e1525] rounded-xl border border-slate-200 dark:border-slate-800 p-4 shadow-xs">
                                        <div className="flex flex-wrap items-center justify-between gap-4">
                                            <div className="flex items-center gap-3 flex-wrap">
                                                <div className="flex items-center gap-2">
                                                    <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 text-xs font-bold border border-indigo-200 dark:border-indigo-800">
                                                        <i className="fas fa-map-marked-alt"></i>
                                                    </span>
                                                    <div>
                                                        <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                                                            Select State / UT (All 28 States + 8 UTs)
                                                        </p>
                                                        <p className="text-xs text-slate-400 dark:text-slate-500">
                                                            Inspect district coverage, active partners &amp; white-space opportunities
                                                        </p>
                                                    </div>
                                                </div>
                                                <select
                                                    aria-label="Inspect State or Union Territory"
                                                    value={territoryInspectorState}
                                                    onChange={(e) => setTerritoryInspectorState(e.target.value)}
                                                    className="bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 text-xs font-semibold rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer min-w-[220px]"
                                                >
                                                    {availableStates.map(opt => (
                                                        <option key={opt.value} value={opt.value}>
                                                            {opt.label}{opt.isUnionTerritory ? ' [UT]' : ''}
                                                        </option>
                                                    ))}
                                                </select>
                                            </div>

                                            <div className="flex flex-wrap items-center gap-4">
                                                <div className="flex items-center gap-3 text-xs">
                                                    <span className="px-2.5 py-1 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-semibold">
                                                        {inspectedStateSummary.isUT ? 'Union Territory' : 'State'}
                                                    </span>
                                                    <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                                                        {inspectedStateSummary.occupiedDistricts.length} Occupied
                                                    </span>
                                                    <span className="text-slate-300 dark:text-slate-700">/</span>
                                                    <span className="font-semibold text-amber-700 dark:text-amber-400">
                                                        {inspectedStateSummary.vacantDistricts.length} Vacant
                                                    </span>
                                                    <span className="text-slate-400 dark:text-slate-500">
                                                        ({inspectedStateSummary.masterDistricts.length} Districts)
                                                    </span>
                                                    <span className="px-2 py-1 rounded-md bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-bold tabular-nums">
                                                        {formatLakhs(inspectedStateSummary.revenue)} MTD · {inspectedStateSummary.partners.length} Partners
                                                    </span>
                                                </div>
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        setDrilldownTarget({
                                                            kind: 'state',
                                                            stateName: inspectedStateSummary.stateName,
                                                            customers: inspectedStateSummary.partners,
                                                        })
                                                    }
                                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer"
                                                >
                                                    Inspect State Details <i className="fas fa-arrow-right text-[10px]"></i>
                                                </button>
                                            </div>
                                        </div>

                                        {inspectedStateSummary.vacantDistricts.length > 0 && (
                                            <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-1.5">
                                                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mr-1">
                                                    Open Monopoly Districts ({inspectedStateSummary.vacantDistricts.length}):
                                                </span>
                                                {inspectedStateSummary.vacantDistricts.slice(0, 14).map(dist => (
                                                    <span
                                                        key={dist}
                                                        className="px-2 py-0.5 rounded-md text-[11px] font-medium bg-amber-50/80 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 border border-amber-200/70 dark:border-amber-800/60"
                                                    >
                                                        {dist}
                                                    </span>
                                                ))}
                                                {inspectedStateSummary.vacantDistricts.length > 14 && (
                                                    <span className="text-[11px] font-semibold text-slate-400 dark:text-slate-500 px-1.5">
                                                        +{inspectedStateSummary.vacantDistricts.length - 14} more in coverage matrix below
                                                    </span>
                                                )}
                                            </div>
                                        )}
                                    </div>

                                    <TerritoryKPIRow
                                        customers={filteredAnalyticsCustomers}
                                        targetStates={activeCoverageStates}
                                        scopeMode={coverageScopeMode}
                                    />
                                    <MonopolyDistrictCoverage
                                        customers={filteredAnalyticsCustomers}
                                        scopeMode={coverageScopeMode}
                                        onScopeModeChange={setCoverageScopeMode}
                                    />
                                    <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                                        <div className="h-full">
                                            <TerritoryHeatmap filteredCustomers={filteredAnalyticsCustomers} />
                                        </div>
                                        <div className="h-full">
                                            <StateLeaderboard customers={filteredAnalyticsCustomers} />
                                        </div>
                                    </div>
                                    <ProductAffinityMatrix filteredCustomers={filteredAnalyticsCustomers} />
                                    <div>
                                        <TerritoryMatrix customers={filteredAnalyticsCustomers} />
                                    </div>
                                </FadeIn>
                            )}
                        </Suspense>
                    </div>
                )}
            </div>

            {/* Fixed Right-Side CEO Diagnostic AI Insights Drawer (0px page height impact) */}
            <AiInsightsDrawerV2
                open={isSidebarOpen}
                onClose={() => setIsSidebarOpen(false)}
                context={{
                    scopeLabel: activeScopeLabel,
                    dateRangeLabel: `${analyticsFilters.dateRange.start} → ${analyticsFilters.dateRange.end}`,
                    periodRevenue: v2Metrics.unified.periodRevenue,
                    activationPct:
                        v2Metrics.unified.totalAccountCount > 0
                            ? (v2Metrics.unified.activeAccountCount / v2Metrics.unified.totalAccountCount) * 100
                            : 0,
                    activeCount: v2Metrics.unified.activeAccountCount,
                    totalCount: v2Metrics.unified.totalAccountCount,
                    dsoDays: v2Metrics.dsoDays,
                    paretoTop5Pct: v2Metrics.pareto.top5Pct,
                    overdueAmount: v2Metrics.aging.overdue31Plus,
                    topOpportunities: v2Metrics.topOpportunities,
                }}
            />
        </div>
        <IntelligenceDrawer
            target={drilldownTarget}
            onClose={() => setDrilldownTarget(null)}
            onSelectTarget={setDrilldownTarget}
        />
        </AnalyticsDrilldownProvider>
    );
};

export default AnalyticsPage;
