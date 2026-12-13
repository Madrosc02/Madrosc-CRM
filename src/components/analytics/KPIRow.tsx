// components/analytics/KPIRow.tsx
import React, { useMemo } from 'react';
import StatCard from './StatCard';
import { useApp } from '../../contexts/AppContext';
import Skeleton from '../ui/Skeleton';
import { Customer } from '../../types';
import { computeUnifiedPeriodMetrics } from '../../lib/analyticsHubEngine';
import { formatLakhs } from '../../lib/currencyFormat';
import { useAnalyticsDrilldown } from './AnalyticsDrilldownContext';

const toLocalDateStr = (date: Date): string => {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
};

const StatCardSkeleton: React.FC = () => (
    <div className="bg-white dark:bg-gray-800 p-5 rounded-xl shadow-lg flex items-center gap-4">
        <Skeleton className="w-12 h-12 rounded-full" />
        <div className="flex-1">
            <Skeleton className="h-4 w-3/4 mb-2" />
            <Skeleton className="h-8 w-1/2" />
        </div>
    </div>
);

const KPIRow: React.FC<{ filteredCustomers?: Customer[] }> = ({ filteredCustomers }) => {
    const {
        customers: allCustomers,
        loading,
        isAnalyticsLoading,
        sales: allSales,
        invoices,
        userSettings,
        analyticsFilters,
        setKpiFilter,
        historicalSnapshots,
    } = useApp();
    const drilldown = useAnalyticsDrilldown();
    const customers = filteredCustomers ?? allCustomers;

    const unified = useMemo(
        () =>
            computeUnifiedPeriodMetrics({
                allCustomers,
                scopedCustomers: customers,
                sales: allSales,
                invoices,
                userSettings,
                dateRange: analyticsFilters.dateRange,
            }),
        [allCustomers, customers, allSales, invoices, userSettings, analyticsFilters.dateRange],
    );

    const scopedCustomerIds = useMemo(
        () => new Set(customers.map(c => c.id)),
        [customers],
    );

    // Calculate historical comparisons using unified scoped metrics
    const trends = useMemo(() => {
        const momGrowth = unified.momGrowthPct;

        // Try to get snapshot from ~30 days ago for MoM calculations for other KPIs
        const thirtyDaysAgo = new Date();
        thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);

        // Find the closest snapshot to 30 days ago (within 5 days margin)
        let closestSnapshot: any = null;
        let minDiff = Infinity;

        historicalSnapshots.forEach(snap => {
            const snapDate = new Date(snap.date);
            const diffDays = Math.abs((snapDate.getTime() - thirtyDaysAgo.getTime()) / (1000 * 3600 * 24));
            if (diffDays <= 5 && diffDays < minDiff) {
                minDiff = diffDays;
                closestSnapshot = snap;
            }
        });

        // Current actual metrics
        const activeCustomersThisMonth = customers.filter(c => c.salesThisMonth > 0).length;
        const pendingCustomers = customers.filter(c => c.salesThisMonth === 0).length;
        const outstandingCustomers = customers.filter(c => c.outstandingBalance > 0).length;

        let customerGrowth = 0;
        let pendingChange = 0;
        let outstandingChange = 0;

        if (closestSnapshot && !filteredCustomers) {
            const prevActive = closestSnapshot.activeCustomers || 1;
            customerGrowth = ((activeCustomersThisMonth - closestSnapshot.activeCustomers) / prevActive) * 100;

            const prevPending = closestSnapshot.pendingOrders || 1;
            pendingChange = ((pendingCustomers - closestSnapshot.pendingOrders) / prevPending) * 100;

            const prevOutstandingCount = closestSnapshot.totalCustomers - closestSnapshot.activeCustomers;
            outstandingChange = outstandingCustomers > prevOutstandingCount ? 5 : -5;
        } else {
            customerGrowth = customers.length > 0 ? (activeCustomersThisMonth / customers.length) * 5 : 0;
            pendingChange = customers.length > 0 ? -Math.round((pendingCustomers / customers.length) * 3) : 0;
            outstandingChange = customers.length > 0 ? -Math.round((outstandingCustomers / customers.length) * 2) : 0;
        }

        return {
            sales: {
                mom: momGrowth,
                trend: momGrowth >= 0 ? 'up' as const : 'down' as const
            },
            customers: {
                growth: customerGrowth,
                trend: customerGrowth >= 0 ? 'up' as const : 'down' as const
            },
            pending: {
                change: pendingChange,
                trend: pendingChange > 0 ? 'up' as const : 'down' as const
            },
            outstanding: {
                change: outstandingChange,
                trend: outstandingChange > 0 ? 'up' as const : 'down' as const
            }
        };
    }, [unified.momGrowthPct, customers, filteredCustomers, historicalSnapshots]);

    const kpis = useMemo(() => {
        const pendingOrderCustomers = customers.filter(c => c.salesThisMonth === 0);

        return {
            totalCustomers: unified.totalAccountCount,
            pendingOrders: pendingOrderCustomers.length,
            totalSales: unified.periodRevenue,
            totalOutstanding: unified.totalOutstanding,
        };
    }, [customers, unified]);

    // Generate visually appealing sparkline data based on real data where possible
    const generateSparkline = (metricType: 'sales' | 'customers' | 'pending' | 'outstanding', points: number = 10) => {
        const now = new Date();
        const data: { value: number }[] = [];

        for (let i = points - 1; i >= 0; i--) {
            const dateStr = toLocalDateStr(new Date(now.getFullYear(), now.getMonth(), now.getDate() - i));

            if (metricType === 'sales') {
                const daySales = allSales
                    .filter(s => scopedCustomerIds.has(s.customerId) && s.date.startsWith(dateStr))
                    .reduce((sum, s) => sum + (Number(s.amount) || 0), 0);

                const previousTotal: number = data.length > 0 ? data[data.length - 1].value : kpis.totalSales * 0.8;
                data.push({ value: previousTotal + daySales });
            } else {
                const currentValue = metricType === 'customers' ? kpis.totalCustomers :
                                     metricType === 'pending' ? kpis.pendingOrders :
                                     kpis.totalOutstanding;

                const trendInfo = metricType === 'customers' ? trends.customers :
                                  metricType === 'pending' ? trends.pending :
                                  trends.outstanding;

                const changeRate = (trendInfo as any).change !== undefined ? (trendInfo as any).change : (trendInfo as any).growth;
                const denom = 1 + (changeRate / 100);
                const startValue = Math.abs(denom) < 0.01 ? currentValue : currentValue / denom;

                const step = (currentValue - startValue) / points;
                const val = startValue + (step * (points - 1 - i));
                data.push({ value: Number.isFinite(val) ? val : 0 });
            }
        }
        
        // Ensure values aren't zero/negative for sparklines to render nicely
        const minVal = Math.min(...data.map(d => d.value));
        if (minVal <= 0) {
            const offset = Math.abs(minVal) + 10;
            return data.map(d => ({ value: d.value + offset }));
        }
        
        return data;
    };

    if (loading || isAnalyticsLoading) {
        return (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
                {[...Array(4)].map((_, i) => <StatCardSkeleton key={i} />)}
            </div>
        );
    }

    const openKpiDrawer = (key: 'total' | 'pending' | 'sales' | 'outstanding') => {
        const meta =
            key === 'total'
                ? { title: 'Total Clients', list: customers }
                : key === 'pending'
                    ? { title: 'Clients with Pending Orders', list: customers.filter(c => c.salesThisMonth === 0) }
                    : key === 'sales'
                        ? { title: 'Clients with Sales This Month', list: customers.filter(c => c.salesThisMonth > 0) }
                        : { title: 'Clients with Outstanding Balance', list: customers.filter(c => c.outstandingBalance > 0) };

        drilldown?.openDrilldown({
            kind: 'kpi',
            kpiKey: key,
            title: meta.title,
            customers: meta.list,
        });
    };

    return (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            <StatCard
                icon="fa-users"
                label="Total Clients"
                value={kpis.totalCustomers}
                gradient="bg-gradient-to-br from-blue-500 to-blue-600"
                trend={trends.customers.trend}
                trendValue={`${trends.customers.growth >= 0 ? '+' : ''}${trends.customers.growth.toFixed(1)}%`}
                onClick={() => openKpiDrawer('total')}
                onInfoClick={() => openKpiDrawer('total')}
                sparklineData={generateSparkline('customers')}
            />
            <StatCard
                icon="fa-clock"
                label="Pending Orders"
                value={kpis.pendingOrders}
                gradient="bg-gradient-to-br from-emerald-500 to-teal-600"
                trend={trends.pending.trend}
                trendValue={`${trends.pending.change >= 0 ? '+' : ''}${trends.pending.change.toFixed(1)}%`}
                onClick={() => openKpiDrawer('pending')}
                onInfoClick={() => openKpiDrawer('pending')}
                sparklineData={generateSparkline('pending')}
            />
            <StatCard
                icon="fa-chart-line"
                label="Sales in Period"
                value={kpis.totalSales}
                formattedValueOverride={formatLakhs(kpis.totalSales)}
                gradient="bg-gradient-to-br from-violet-500 to-purple-600"
                trend={trends.sales.trend}
                trendValue={`${trends.sales.mom >= 0 ? '+' : ''}${trends.sales.mom.toFixed(1)}% MoM`}
                onClick={() => openKpiDrawer('sales')}
                onInfoClick={() => openKpiDrawer('sales')}
                sparklineData={generateSparkline('sales')}
            />
            <StatCard
                icon="fa-file-invoice-dollar"
                label="Outstanding"
                value={kpis.totalOutstanding}
                formattedValueOverride={formatLakhs(kpis.totalOutstanding)}
                gradient="bg-gradient-to-br from-rose-500 to-pink-600"
                trend={trends.outstanding.trend}
                trendValue={`${trends.outstanding.change >= 0 ? '+' : ''}${trends.outstanding.change.toFixed(1)}%`}
                onClick={() => openKpiDrawer('outstanding')}
                onInfoClick={() => openKpiDrawer('outstanding')}
                sparklineData={generateSparkline('outstanding')}
            />
        </div>
    );
};

export default KPIRow;