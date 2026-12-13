'use client';

import { useMemo } from 'react';
import { ArrowUpRight, ArrowDownRight, Download } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import {
  computeExecutiveLeaderboard,
  computeUnifiedPeriodMetrics,
} from '../../lib/analyticsHubEngine';
import { formatINR } from '../../lib/currencyFormat';
import type { Customer } from '../../types';

interface SalesRepLeaderboardProps {
  filteredCustomers?: Customer[];
}

export default function SalesRepLeaderboard({ filteredCustomers }: SalesRepLeaderboardProps) {
  const {
    customers: allCustomers,
    sales,
    invoices,
    remarks,
    userSettings,
    analyticsFilters,
  } = useApp();
  const scopedCustomers = filteredCustomers ?? allCustomers;

  const repData = useMemo(() => {
    const unified = computeUnifiedPeriodMetrics({
      allCustomers,
      scopedCustomers,
      sales,
      invoices,
      userSettings,
      dateRange: analyticsFilters.dateRange,
    });
    return computeExecutiveLeaderboard({
      customers: scopedCustomers,
      sales,
      invoices,
      remarks,
      monthlyTarget: unified.monthlyTarget,
    });
  }, [allCustomers, scopedCustomers, sales, invoices, remarks, userSettings, analyticsFilters.dateRange]);

  const handleExport = () => {
    const headers = [
      'Rank',
      'Inside Sales Executive',
      'Territory Desk',
      'MTD Revenue (INR)',
      'vs Quota %',
      '30D Touchpoints',
      'Active Partners %',
    ];
    const rows = repData.map((r) =>
      [
        r.rank,
        `"${r.name.replace(/"/g, '""')}"`,
        `"${r.territoryDesk.replace(/"/g, '""')}"`,
        r.revenue,
        r.vsTargetPct !== null ? `${r.vsTargetPct}%` : 'N/A',
        r.touchpoints30d,
        `${r.conversionPct}%`,
      ].join(','),
    );
    const blob = new Blob([[headers.join(','), ...rows].join('\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `inside_sales_leaderboard_${new Date().toISOString().split('T')[0]}.csv`;
    link.click();
  };

  return (
    <div className="bg-card rounded-lg border border-border p-6 h-full flex flex-col">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h3 className="text-lg font-bold text-foreground">Inside Sales Executive Leaderboard</h3>
          <p className="text-sm text-muted-foreground">
            Live MTD billing, allocated quota pacing, 30D touchpoints &amp; active partner conversion
          </p>
        </div>
        <button
          type="button"
          onClick={handleExport}
          className="flex items-center gap-2 text-primary text-sm font-medium hover:text-primary/80 transition-colors cursor-pointer"
        >
          <Download className="w-4 h-4" />
          Export
        </button>
      </div>

      <div className="overflow-x-auto flex-1">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border">
              <th className="text-left py-3 px-3 text-muted-foreground font-semibold">Rank</th>
              <th className="text-left py-3 px-3 text-muted-foreground font-semibold">Executive</th>
              <th className="text-left py-3 px-3 text-muted-foreground font-semibold">Territory Desk</th>
              <th className="text-right py-3 px-3 text-muted-foreground font-semibold">MTD Revenue</th>
              <th className="text-left py-3 px-3 text-muted-foreground font-semibold">vs Quota</th>
              <th className="text-right py-3 px-3 text-muted-foreground font-semibold">30D Calls/WA</th>
              <th className="text-left py-3 px-3 text-muted-foreground font-semibold">Active %</th>
            </tr>
          </thead>
          <tbody>
            {repData.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-8 text-center text-muted-foreground">
                  No inside-sales executive assignments found for current filters.
                </td>
              </tr>
            ) : (
              repData.map((rep) => (
                <tr
                  key={rep.name}
                  className="border-b border-border hover:bg-muted/50 transition-colors"
                >
                  <td className="py-3.5 px-3">
                    <span className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300 font-semibold text-xs tabular-nums">
                      {rep.rank}
                    </span>
                  </td>
                  <td className="py-3.5 px-3">
                    <div className="flex items-center gap-2.5">
                      <span className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-primary/15 text-primary font-semibold text-xs shrink-0">
                        {rep.initials}
                      </span>
                      <div className="min-w-0">
                        <span className="font-medium text-foreground block truncate">{rep.name}</span>
                        <span className="text-[11px] text-muted-foreground">
                          {rep.activeAccounts}/{rep.totalAccounts} partners
                        </span>
                      </div>
                    </div>
                  </td>
                  <td className="py-3.5 px-3 text-foreground text-xs">{rep.territoryDesk}</td>
                  <td className="py-3.5 px-3 text-right font-semibold text-foreground tabular-nums font-mono">
                    {formatINR(rep.revenue)}
                  </td>
                  <td className="py-3.5 px-3">
                    {rep.vsTargetPct !== null ? (
                      <span
                        className={`inline-flex items-center gap-1 font-medium tabular-nums ${
                          rep.vsTargetPct >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {rep.vsTargetPct >= 0 ? (
                          <ArrowUpRight className="w-4 h-4" />
                        ) : (
                          <ArrowDownRight className="w-4 h-4" />
                        )}
                        {rep.vsTargetPct >= 0 ? '+' : ''}
                        {rep.vsTargetPct}%
                      </span>
                    ) : (
                      <span className="text-xs text-muted-foreground">—</span>
                    )}
                  </td>
                  <td className="py-3.5 px-3 text-right text-foreground tabular-nums">
                    {rep.touchpoints30d}
                  </td>
                  <td className="py-3.5 px-3">
                    <div className="flex items-center gap-2">
                      <div className="w-14 bg-muted rounded-full h-2">
                        <div
                          className="bg-primary h-2 rounded-full transition-all"
                          style={{ width: `${Math.min(100, rep.conversionPct)}%` }}
                        />
                      </div>
                      <span className="text-foreground font-medium w-10 text-xs tabular-nums">
                        {rep.conversionPct}%
                      </span>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
