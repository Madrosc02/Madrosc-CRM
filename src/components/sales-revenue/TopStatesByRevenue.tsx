'use client';

import React, { useMemo } from 'react';
import { useApp } from '../../contexts/AppContext';

export default function TopStatesByRevenue() {
  const { customers } = useApp();

  const statesData = useMemo(() => {
    const map: Record<string, { revenue: number; prev: number; districts: Set<string> }> = {};
    let totalRev = 0;

    customers.forEach(c => {
      const state = c.state?.trim() || 'Unknown';
      if (!map[state]) map[state] = { revenue: 0, prev: 0, districts: new Set() };
      const rev = c.salesThisMonth || 0;
      map[state].revenue += rev;
      map[state].prev += c.avg6MoSales || 0;
      if (c.district) map[state].districts.add(c.district);
      totalRev += rev;
    });

    const sorted = Object.entries(map)
      .map(([name, info]) => {
        const pct = totalRev > 0 ? Math.round((info.revenue / totalRev) * 100) : 0;
        const growthNum = info.prev > 0 ? ((info.revenue - info.prev) / info.prev) * 100 : 0;
        return {
          name,
          cities: `${info.districts.size} ${info.districts.size === 1 ? 'district' : 'districts'}`,
          growth: `${growthNum >= 0 ? '+' : ''}${growthNum.toFixed(1)}%`,
          revenueRaw: info.revenue,
          revenue: `₹${(info.revenue / 100000).toFixed(2)}L`,
          percentage: pct
        };
      })
      .sort((a, b) => b.revenueRaw - a.revenueRaw)
      .slice(0, 6);

    const maxPct = sorted.length > 0 && sorted[0].percentage > 0 ? sorted[0].percentage : 100;
    return sorted.map((s, idx) => ({
      ...s,
      rank: idx + 1,
      barWidth: Math.min(100, (s.percentage / maxPct) * 100)
    }));
  }, [customers]);

  return (
    <div className="bg-card rounded-lg border border-border p-6">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h3 className="text-lg font-bold text-foreground">Top States by Revenue</h3>
          <p className="text-sm text-muted-foreground">State-wise contribution with MoM growth signal</p>
        </div>
        <span className="text-sm text-primary font-medium">📍 {statesData.length} states active</span>
      </div>

      <div className="space-y-4">
        {statesData.length === 0 ? (
          <p className="text-sm text-muted-foreground text-center py-6">No state revenue data available.</p>
        ) : (
          statesData.map((state) => (
            <div key={state.name} className="flex items-center gap-3">
              <span className="text-xs font-semibold text-muted-foreground w-6 text-center">
                {state.rank}
              </span>
              <div className="flex-1">
                <p className="text-sm font-medium text-foreground mb-1">
                  {state.name} <span className="text-muted-foreground text-xs">{state.cities}</span>
                </p>
                <div className="w-full bg-muted rounded-full h-2">
                  <div
                    className="bg-gradient-to-r from-primary to-purple-600 h-2 rounded-full"
                    style={{ width: `${state.barWidth}%` }}
                  ></div>
                </div>
              </div>
              <div className="text-right min-w-max">
                <p
                  className={`text-xs font-medium mb-1 ${
                    state.growth.startsWith('+') ? 'text-green-600' : 'text-red-600'
                  }`}
                >
                  {state.growth}
                </p>
                <p className="text-sm font-semibold text-foreground">{state.revenue}</p>
                <p className="text-xs text-muted-foreground">{state.percentage}%</p>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
