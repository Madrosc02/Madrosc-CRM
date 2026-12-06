'use client';

import React, { useMemo } from 'react';
import { TrendingUp, Target, Activity, Package, Users } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';

export interface KPICardsProps {
  dateRange: { from: string; to: string };
}

const parseLocalDate = (dateStr: string): Date => {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr);
  if (match) return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return new Date(dateStr);
};

export default function KPICards({ dateRange }: KPICardsProps) {
  const { sales, customers, invoices, userSettings } = useApp();

  const kpiData = useMemo(() => {
    const start = parseLocalDate(dateRange.from);
    start.setHours(0, 0, 0, 0);
    const end = parseLocalDate(dateRange.to);
    end.setHours(23, 59, 59, 999);
    const hasValidRange = !Number.isNaN(start.getTime()) && !Number.isNaN(end.getTime());

    const periodSales = sales.filter(s => {
      const d = parseLocalDate(s.date);
      if (Number.isNaN(d.getTime())) return false;
      return !hasValidRange || (d >= start && d <= end);
    });

    const periodRevenue = periodSales.reduce((sum, s) => sum + (Number(s.amount) || 0), 0);
    const target = userSettings?.monthlyRevenueTarget || 3000000;
    const targetPct = target > 0 ? (periodRevenue / target) * 100 : 0;

    // Compare current calendar month vs previous month for MoM
    const now = new Date();
    const curMonthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const prevMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const prevMonthEnd = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);

    const curMonthRev = sales
      .filter(s => parseLocalDate(s.date) >= curMonthStart)
      .reduce((sum, s) => sum + (Number(s.amount) || 0), 0);
    const prevMonthRev = sales
      .filter(s => {
        const d = parseLocalDate(s.date);
        return d >= prevMonthStart && d <= prevMonthEnd;
      })
      .reduce((sum, s) => sum + (Number(s.amount) || 0), 0);
    const momGrowth = prevMonthRev > 0 ? ((curMonthRev - prevMonthRev) / prevMonthRev) * 100 : 0;

    const aov = periodSales.length > 0 ? periodRevenue / periodSales.length : 0;
    const totalOutstanding = customers.reduce((sum, c) => sum + (c.outstandingBalance || 0), 0);
    const activeAccounts = customers.filter(c => (c.salesThisMonth || 0) > 0).length;

    return [
      {
        label: 'REVENUE IN PERIOD',
        value: `₹${(periodRevenue / 100000).toFixed(2)}L`,
        subtext: `${periodSales.length} transactions`,
        trend: `${momGrowth >= 0 ? '+' : ''}${momGrowth.toFixed(1)}%`,
        trendDirection: momGrowth >= 0 ? 'up' : 'down',
        icon: TrendingUp,
        iconBg: '#5B5FFF',
        comparison: 'MoM trend'
      },
      {
        label: 'TARGET ACHIEVEMENT',
        value: `${targetPct.toFixed(1)}%`,
        subtext: `₹${(periodRevenue / 100000).toFixed(2)}L of ₹${(target / 100000).toFixed(1)}L`,
        trend: targetPct >= 100 ? 'On Target' : `${(100 - targetPct).toFixed(1)}% remaining`,
        trendDirection: targetPct >= 80 ? 'up' : 'down',
        icon: Target,
        iconBg: '#8B5FFF',
        comparison: ''
      },
      {
        label: 'MOM GROWTH',
        value: `${momGrowth >= 0 ? '+' : ''}${momGrowth.toFixed(1)}%`,
        subtext: `vs prev ₹${(prevMonthRev / 100000).toFixed(2)}L`,
        trend: momGrowth >= 0 ? 'Trending Up' : 'Trending Down',
        trendDirection: momGrowth >= 0 ? 'up' : 'down',
        icon: Activity,
        iconBg: '#10B981',
        comparison: 'vs last month'
      },
      {
        label: 'AVG. ORDER VALUE',
        value: `₹${Math.round(aov).toLocaleString('en-IN')}`,
        subtext: `${invoices.length} invoices total`,
        trend: `${periodSales.length} orders`,
        trendDirection: 'up',
        icon: Package,
        iconBg: '#F59E0B',
        comparison: 'in range'
      },
      {
        label: 'OUTSTANDING RECEIVABLES',
        value: `₹${(totalOutstanding / 100000).toFixed(2)}L`,
        subtext: `${activeAccounts} active accounts`,
        trend: `${customers.length} total clients`,
        trendDirection: 'up',
        icon: Users,
        iconBg: '#5B5FFF',
        comparison: ''
      }
    ];
  }, [sales, customers, invoices, userSettings, dateRange]);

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
            <p className="text-2xl font-bold text-foreground mb-1">{kpi.value}</p>
            <p className="text-sm text-muted-foreground mb-3">{kpi.subtext}</p>
            <p
              className={`text-sm font-medium ${
                kpi.trendDirection === 'up' ? 'text-green-600' : 'text-red-600'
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
