'use client';

import { useMemo } from 'react';
import { useApp } from '../../contexts/AppContext';
import { computeStateDivisionMatrix } from '../../lib/analyticsHubEngine';
import { formatINR } from '../../lib/currencyFormat';
import type { Customer } from '../../types';
import { useAnalyticsDrilldown } from '../analytics/AnalyticsDrilldownContext';

export default function TopStatesByRevenue({ filteredCustomers }: { filteredCustomers?: Customer[] }) {
  const drilldown = useAnalyticsDrilldown();
  const { customers: allCustomers, invoices, allPayments, products, userSettings } = useApp();
  const scopedCustomers = filteredCustomers ?? allCustomers;

  const statesData = useMemo(() => {
    const matrix = computeStateDivisionMatrix({
      customers: scopedCustomers,
      invoices,
      payments: allPayments,
      products,
      monthlyTarget: userSettings?.monthlyRevenueTarget || 4000000,
    });
    const totalRev = matrix.totalRevenue;

    const sorted = matrix.states.slice(0, 6).map((s) => {
      const pct = totalRev > 0 ? Math.round((s.revenue / totalRev) * 100) : 0;
      return {
        name: s.state,
        cities: `${s.districts.length} ${s.districts.length === 1 ? 'district' : 'districts'}`,
        growth: `${s.growthPct >= 0 ? '+' : ''}${s.growthPct.toFixed(1)}%`,
        revenueRaw: s.revenue,
        revenue: formatINR(s.revenue),
        percentage: pct,
        customerList: s.customers,
      };
    });

    const maxPct = sorted.length > 0 && sorted[0].percentage > 0 ? sorted[0].percentage : 100;
    return sorted.map((s, idx) => ({
      ...s,
      rank: idx + 1,
      barWidth: Math.min(100, (s.percentage / maxPct) * 100),
    }));
  }, [scopedCustomers, invoices, allPayments, products, userSettings]);

  return (
    <div className="bg-card rounded-lg border border-border p-6">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h3 className="text-lg font-bold text-foreground">Top States by Revenue</h3>
          <p className="text-sm text-muted-foreground">State-wise contribution reconciled with Territory &amp; Division Matrix</p>
        </div>
        <span className="text-sm text-primary font-medium">📍 {statesData.length} states active</span>
      </div>

      <div className="space-y-4">
        {statesData.length === 0 ? (
          <p className="text-sm text-muted-foreground text-center py-6">No state revenue data available.</p>
        ) : (
          statesData.map((state) => (
            <div
              key={state.name}
              onClick={() =>
                drilldown?.openDrilldown({
                  kind: 'state',
                  stateName: state.name,
                  customers: state.customerList,
                })
              }
              className="flex items-center gap-3 p-1.5 -mx-1.5 rounded-lg hover:bg-slate-50 dark:hover:bg-[#141e33] cursor-pointer transition-colors"
            >
              <span className="text-xs font-semibold text-muted-foreground w-6 text-center tabular-nums">
                {state.rank}
              </span>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-medium text-foreground mb-1 truncate">
                  {state.name} <span className="text-muted-foreground text-xs">{state.cities}</span>
                </p>
                <div className="w-full bg-muted rounded-full h-2">
                  <div
                    className="bg-gradient-to-r from-primary to-purple-600 h-2 rounded-full"
                    style={{ width: `${state.barWidth}%` }}
                  />
                </div>
              </div>
              <div className="text-right min-w-max">
                <p
                  className={`text-xs font-medium mb-1 tabular-nums ${
                    state.growth.startsWith('+') ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'
                  }`}
                >
                  {state.growth}
                </p>
                <p className="text-sm font-semibold text-foreground font-mono tabular-nums">{state.revenue}</p>
                <p className="text-xs text-muted-foreground tabular-nums">{state.percentage}%</p>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
