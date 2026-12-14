import React, { useMemo, useState, useEffect, lazy, Suspense } from 'react';
import { useSearchParams } from 'react-router-dom';
import KPIRow from './KPIRow';
import { useApp } from '../../contexts/AppContext';
import DashboardSkeleton from '../skeletons/DashboardSkeleton';
import FadeIn from '../ui/FadeIn';
import AnalyticsTabs from './AnalyticsTabs';
import { useAnalyticsData } from '../../hooks/useAnalyticsData';
import AnalyticsControlBar from './AnalyticsControlBar';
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
import { PRIORITY_TARGET_STATES } from '../../lib/analyticsHubEngine';
import { formatLakhs } from '../../lib/currencyFormat';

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
    const [searchParams] = useSearchParams();
    const { loading, analyticsFilters, setAnalyticsFilters, customers, invoices } = useApp();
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
                const canonical = resolveMasterStateName(c.state);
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
            c => resolveMasterStateName(c.state) === territoryInspectorState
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
            c.daysSinceLastOrder ?? 0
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

    if (loading) {
        return <DashboardSkeleton />;
    }
    return (
        <AnalyticsDrilldownProvider onOpen={setDrilldownTarget}>
        <div className="flex flex-col lg:flex-row gap-6 relative items-start w-full min-w-0 max-w-full overflow-x-clip">
            {/* Main Content Area (Left) */}
            <div className="flex-1 w-full max-w-full space-y-5 overflow-x-clip min-w-0 transition-all duration-300">
                {/* Header Row */}
                <div className="flex flex-wrap items-center justify-between gap-3 mb-1">
                    <div>
                        <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100 tracking-tight whitespace-nowrap">Analytics Hub</h1>
                        <p className="text-xs text-slate-500 dark:text-slate-400">Madrosc Pharma · Reconciled inside-sales &amp; franchise performance</p>
                    </div>
                    {selectedCustomerData && (
                        <button
                            type="button"
                            onClick={() => setAnalyticsFilters(prev => ({ ...prev, selectedCustomer: 'all' }))}
                            className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-blue-50 text-blue-700 border border-blue-200 text-xs font-semibold hover:bg-blue-100 cursor-pointer"
                        >
                            <span>Viewing: {selectedCustomerData.firmName || selectedCustomerData.name}</span>
                            <i className="fas fa-times"></i>
                        </button>
                    )}
                </div>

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
                    <div className="space-y-6">
                        <AnalyticsTabs
                            activeTab={activeTab}
                            setActiveTab={setActiveTab}
                        />

                        <Suspense fallback={<ChartFallback />}>
                            {/* OVERVIEW TAB */}
                            {activeTab === 'overview' && (
                                <FadeIn className="space-y-6">
                                    <KPIRow filteredCustomers={filteredAnalyticsCustomers} />
                                    <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                                        <div>
                                            <RevenueChart data={analyticsData.revenueOverview} filteredCustomers={filteredAnalyticsCustomers} />
                                        </div>
                                        <div>
                                            <ExecutiveSummary data={analyticsData.healthScore} />
                                        </div>
                                    </div>
                                    <ActionableInsights data={analyticsData.actionableInsights} />
                                </FadeIn>
                            )}

                            {/* SALES TAB */}
                            {activeTab === 'sales' && (
                                <FadeIn className="space-y-6">
                                    <div className="flex flex-wrap bg-slate-100 dark:bg-slate-800 p-1 rounded-lg w-fit mb-4 gap-1">
                                        {(['performance', 'receivables', 'products_regions', 'fy_ledger'] as const).map(tab => (
                                            <button
                                                key={tab}
                                                onClick={() => setSalesSubTab(tab)}
                                                className={`px-4 py-2 text-sm font-medium rounded-md transition-all cursor-pointer ${salesSubTab === tab ? 'bg-white dark:bg-slate-700 shadow-sm text-indigo-600 dark:text-indigo-400' : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'}`}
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
                                        <div className="space-y-6">
                                            <KPICards
                                                dateRange={{ from: analyticsFilters.dateRange.start, to: analyticsFilters.dateRange.end }}
                                                filteredCustomers={filteredAnalyticsCustomers}
                                            />
                                            <CommercialHealthStrip filteredCustomers={filteredAnalyticsCustomers} />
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
                                <FadeIn className="space-y-6">
                                    <div className="flex bg-slate-100 dark:bg-slate-800 p-1 rounded-lg w-fit mb-4">
                                        {(['risk', 'segmentation'] as const).map(tab => (
                                            <button
                                                key={tab}
                                                onClick={() => setCustomersSubTab(tab)}
                                                className={`px-4 py-2 text-sm font-medium rounded-md transition-all ${customersSubTab === tab ? 'bg-white dark:bg-slate-700 shadow-sm text-indigo-600 dark:text-indigo-400' : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'}`}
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

            {/* Collapsible Right Insights Sidebar (toggled from top filter bar) */}
            {isSidebarOpen && (
                <div className="hidden lg:block w-[280px] shrink-0 animate-fade-in pl-2">
                    <div className="flex justify-end mb-2">
                        <button
                            type="button"
                            onClick={() => setIsSidebarOpen(false)}
                            className="text-xs flex items-center gap-1 text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200 font-medium transition-colors cursor-pointer"
                            title="Collapse Insights"
                        >
                            Collapse <i className="fas fa-angle-double-right"></i>
                        </button>
                    </div>
                    <div className="space-y-6 pb-6 mt-1">
                        <Suspense fallback={<ChartFallback />}>
                            <SmartAlerts insights={analyticsData.actionableInsights} />
                            <PerformanceSnapshot customers={filteredAnalyticsCustomers} healthScore={analyticsData.healthScore} />
                        </Suspense>
                    </div>
                </div>
            )}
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
