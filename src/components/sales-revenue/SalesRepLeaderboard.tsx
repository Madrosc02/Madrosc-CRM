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
    <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-5 h-full flex flex-col shadow-xs">
      <div className="flex items-start justify-between gap-3 mb-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">Sales Rep Leaderboard</h3>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-blue-50 text-blue-700 border border-blue-200/80 dark:bg-blue-950/40 dark:text-blue-300">
              Chandigarh Inside-Sales Desk
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Assigned franchise partners, MTD billing, quota pacing &amp; 30D call/WhatsApp cadence
          </p>
        </div>
        <button
          type="button"
          onClick={handleExport}
          className="flex items-center gap-1.5 text-blue-600 dark:text-blue-400 text-xs font-semibold hover:text-blue-700 transition-colors cursor-pointer shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
          Export
        </button>
      </div>

      <div className="flex-1 min-w-0">
        <table className="w-full table-fixed text-xs">
          <thead>
            <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
              <th className="text-left py-2 px-1.5 font-semibold w-8">#</th>
              <th className="text-left py-2 px-1.5 font-semibold w-[30%]">Executive</th>
              <th className="text-left py-2 px-1.5 font-semibold w-[22%] hidden sm:table-cell">Desk / States</th>
              <th className="text-right py-2 px-1.5 font-semibold w-[16%]">MTD Rev</th>
              <th className="text-right py-2 px-1.5 font-semibold w-[13%]">Quota</th>
              <th className="text-right py-2 px-1.5 font-semibold w-[9%]">30D</th>
              <th className="text-right py-2 px-1.5 font-semibold w-[10%]">Active</th>
            </tr>
          </thead>
          <tbody>
            {repData.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-8 text-center text-slate-400 text-xs">
                  No inside-sales executive assignments found for current filters.
                </td>
              </tr>
            ) : (
              repData.map((rep) => (
                <tr
                  key={rep.name}
                  className="border-b border-slate-100 dark:border-slate-800/70 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                >
                  <td className="py-2.5 px-1.5">
                    <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-amber-50 text-amber-800 border border-amber-200/70 dark:bg-amber-900/30 dark:text-amber-300 font-semibold text-[11px] tabular-nums">
                      {rep.rank}
                    </span>
                  </td>
                  <td className="py-2.5 px-1.5">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-blue-50 text-blue-700 border border-blue-200/70 dark:bg-blue-950/50 dark:text-blue-300 font-semibold text-[11px] shrink-0">
                        {rep.initials}
                      </span>
                      <div className="min-w-0">
                        <span className="font-semibold text-slate-900 dark:text-slate-100 block truncate">{rep.name}</span>
                        <span className="text-[10px] text-slate-500 dark:text-slate-400 block truncate">
                          {rep.role} · {rep.activeAccounts}/{rep.totalAccounts}
                        </span>
                      </div>
                    </div>
                  </td>
                  <td className="py-2.5 px-1.5 text-slate-600 dark:text-slate-300 truncate hidden sm:table-cell" title={rep.territoryDesk}>
                    {rep.territoryDesk}
                  </td>
                  <td className="py-2.5 px-1.5 text-right font-semibold text-slate-900 dark:text-slate-100 tabular-nums font-mono">
                    {formatINR(rep.revenue)}
                  </td>
                  <td className="py-2.5 px-1.5 text-right">
                    {rep.vsTargetPct !== null ? (
                      <span
                        className={`inline-flex items-center justify-end gap-0.5 font-semibold tabular-nums ${
                          rep.vsTargetPct >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {rep.vsTargetPct >= 0 ? (
                          <ArrowUpRight className="w-3 h-3 shrink-0" />
                        ) : (
                          <ArrowDownRight className="w-3 h-3 shrink-0" />
                        )}
                        {rep.vsTargetPct >= 0 ? '+' : ''}
                        {rep.vsTargetPct}%
                      </span>
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                  <td className="py-2.5 px-1.5 text-right text-slate-700 dark:text-slate-300 font-medium tabular-nums">
                    {rep.touchpoints30d}
                  </td>
                  <td className="py-2.5 px-1.5 text-right text-slate-700 dark:text-slate-300 font-semibold tabular-nums">
                    {rep.conversionPct}%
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
