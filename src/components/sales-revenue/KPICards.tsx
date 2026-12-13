'use client';

import { useMemo } from 'react';
import { TrendingUp, Target, Activity, Package, Users } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { computeUnifiedPeriodMetrics } from '../../lib/analyticsHubEngine';
import { formatINR, formatLakhs } from '../../lib/currencyFormat';
import type { Customer } from '../../types';

export interface KPICardsProps {
  dateRange: { from: string; to: string };
  filteredCustomers?: Customer[];
}

export default function KPICards({ dateRange, filteredCustomers }: KPICardsProps) {
  const { sales, customers: allCustomers, invoices, userSettings } = useApp();
  const scopedCustomers = filteredCustomers ?? allCustomers;

  const kpiData = useMemo(() => {
    const unified = computeUnifiedPeriodMetrics({
      allCustomers,
      scopedCustomers,
      sales,
      invoices,
      userSettings,
      dateRange: { start: dateRange.from, end: dateRange.to },
    });

    const targetPct = unified.targetAchievementPct;
    const momGrowth = unified.momGrowthPct;

    return [
      {
        label: 'REVENUE IN PERIOD',
        value: formatLakhs(unified.periodRevenue),
        subtext: `${unified.orderCount} transaction${unified.orderCount === 1 ? '' : 's'}`,
        trend: `${momGrowth >= 0 ? '+' : ''}${momGrowth.toFixed(1)}%`,
        trendDirection: momGrowth >= 0 ? 'up' : 'down',
        icon: TrendingUp,
        iconBg: '#5B5FFF',
        comparison: 'MoM trend',
      },
      {
        label: 'TARGET ACHIEVEMENT',
        value: `${targetPct.toFixed(1)}%`,
        subtext: `${formatLakhs(unified.mtdBilledRevenue)} of ${formatLakhs(unified.monthlyTarget)}`,
        trend:
          targetPct >= 100
            ? 'On Target'
            : `${Math.max(0, 100 - targetPct).toFixed(1)}% remaining`,
        trendDirection: targetPct >= 80 ? 'up' : 'down',
        icon: Target,
        iconBg: '#8B5FFF',
        comparison: '',
      },
      {
        label: 'MOM GROWTH',
        value: `${momGrowth >= 0 ? '+' : ''}${momGrowth.toFixed(1)}%`,
        subtext: `vs prev ${formatLakhs(unified.prevMonthRevenue)}`,
        trend: momGrowth >= 0 ? 'Trending Up' : 'Trending Down',
        trendDirection: momGrowth >= 0 ? 'up' : 'down',
        icon: Activity,
        iconBg: '#10B981',
        comparison: 'vs last month',
      },
      {
        label: 'AVG. ORDER VALUE',
        value: formatINR(unified.avgOrderValue),
        subtext: `${unified.orderCount} invoice${unified.orderCount === 1 ? '' : 's'} in range`,
        trend: `${unified.orderCount} order${unified.orderCount === 1 ? '' : 's'}`,
        trendDirection: 'up',
        icon: Package,
        iconBg: '#F59E0B',
        comparison: 'in range',
      },
      {
        label: 'OUTSTANDING RECEIVABLES',
        value: formatLakhs(unified.totalOutstanding),
        subtext: `${unified.activeAccountCount} active partner${unified.activeAccountCount === 1 ? '' : 's'}`,
        trend: `${unified.totalAccountCount} total partner${unified.totalAccountCount === 1 ? '' : 's'}`,
        trendDirection: 'up',
        icon: Users,
        iconBg: '#5B5FFF',
        comparison: '',
      },
    ];
  }, [sales, allCustomers, scopedCustomers, invoices, userSettings, dateRange]);

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">
      {kpiData.map((kpi, index) => {
        const IconComponent = kpi.icon;
        return (
          <div
            key={index}
            className="bg-card rounded-lg p-4 border border-border hover:shadow-lg transition-shadow"
          >
            <div className="flex items-start justify-between mb-3">
              <div className="p-2 rounded-lg" style={{ backgroundColor: kpi.iconBg + '20' }}>
                <IconComponent className="w-5 h-5" style={{ color: kpi.iconBg }} />
              </div>
            </div>
            <p className="text-xs text-muted-foreground uppercase tracking-wide font-semibold mb-2">
              {kpi.label}
            </p>
            <p className="text-2xl font-bold text-foreground mb-1 tabular-nums">{kpi.value}</p>
            <p className="text-sm text-muted-foreground mb-3 tabular-nums">{kpi.subtext}</p>
            <p
              className={`text-sm font-medium tabular-nums ${
                kpi.trendDirection === 'up' ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'
              }`}
            >
              {kpi.trendDirection === 'up' ? '↗' : '↘'} {kpi.trend} {kpi.comparison}
            </p>
          </div>
        );
      })}
    </div>
  );
}
