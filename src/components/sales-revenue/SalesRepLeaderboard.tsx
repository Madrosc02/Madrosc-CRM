'use client';

import { useMemo } from 'react';
import { Download, MessageCircle, PhoneCall } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import {
  computeExecutiveLeaderboard,
  computeUnifiedPeriodMetrics,
} from '../../lib/analyticsHubEngine';
import { friendlyExecName } from '../../lib/executiveDeskEngine';
import { formatINR, formatLakhs } from '../../lib/currencyFormat';
import type { Customer } from '../../types';
import { useAnalyticsDrilldown } from '../analytics/AnalyticsDrilldownContext';

interface SalesRepLeaderboardProps {
  filteredCustomers?: Customer[];
}

export default function SalesRepLeaderboard({ filteredCustomers }: SalesRepLeaderboardProps) {
  const drilldown = useAnalyticsDrilldown();
  const {
    customers: allCustomers,
    sales,
    invoices,
    remarks,
    quotes,
    userSettings,
    analyticsFilters,
  } = useApp();
  const scopedCustomers = filteredCustomers ?? allCustomers;

  const { repData, unifiedPeriodRevenue, repSumRevenue, repSumQuota } = useMemo(() => {
    const unified = computeUnifiedPeriodMetrics({
      allCustomers,
      scopedCustomers,
      sales,
      invoices,
      userSettings,
      dateRange: analyticsFilters.dateRange,
    });
    const rows = computeExecutiveLeaderboard({
      customers: scopedCustomers,
      sales,
      invoices,
      remarks,
      quotes,
      monthlyTarget: unified.monthlyTarget,
    });
    return {
      repData: rows,
      unifiedPeriodRevenue: unified.periodRevenue,
      repSumRevenue: rows.reduce((s, r) => s + r.revenue, 0),
      repSumQuota: rows.reduce((s, r) => s + r.quota, 0),
    };
  }, [allCustomers, scopedCustomers, sales, invoices, remarks, quotes, userSettings, analyticsFilters.dateRange]);

  const handleExport = () => {
    const headers = [
      'Rank',
      'Inside Sales Executive',
      'Role',
      'Territory Desk',
      'Connected Calls (30D)',
      'WhatsApp Catalogs (30D)',
      'Quotes -> Orders %',
      'Quota Attainment %',
      'MTD Revenue (INR)',
    ];
    const rows = repData.map((r) =>
      [
        r.rank,
        `"${r.name.replace(/"/g, '""')}"`,
        `"${r.role}"`,
        `"${r.territoryDesk.replace(/"/g, '""')}"`,
        r.connectedCalls30d,
        r.whatsappCatalogs30d,
        `${r.quoteToOrderPct}%`,
        `${r.quotaPct}%`,
        r.revenue,
      ].join(','),
    );
    const blob = new Blob([[headers.join(','), ...rows].join('\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `chandigarh_inside_sales_leaderboard_${new Date().toISOString().split('T')[0]}.csv`;
    link.click();
  };

  return (
    <div className="bg-white dark:bg-[#0e1525] rounded-xl border border-slate-200 dark:border-slate-800 p-6 h-full flex flex-col shadow-xs">
      <div className="flex flex-wrap items-start justify-between gap-3 mb-5">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              Inside-Sales Effort-to-Revenue Leaderboard
            </h3>
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-blue-50 text-blue-700 border border-blue-200/80 dark:bg-[#1b2845] dark:text-blue-300 dark:border-blue-500/30">
              Chandigarh Inside-Sales Desk
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Connected calls, WhatsApp catalogs sent, Quotes → Orders conversion, visual quota pacing &amp; MTD billing — click any executive to inspect partners &amp; invoices
          </p>
        </div>
        <button
          type="button"
          onClick={handleExport}
          className="flex items-center gap-1.5 text-blue-600 dark:text-blue-400 text-xs font-semibold hover:text-blue-700 transition-colors cursor-pointer shrink-0"
        >
          <Download className="w-3.5 h-3.5" />
          Export CSV
        </button>
      </div>

      <div className="flex-1 min-w-0 overflow-x-auto">
        <table className="w-full min-w-[780px] text-xs">
          <thead className="border-y border-[#C7D9F2] bg-[#EBF2FC] text-[10.5px] font-semibold uppercase tracking-wider text-[#1E3A5F] dark:border-slate-700 dark:bg-slate-800/95 dark:text-slate-200">
            <tr>
              <th className="text-left py-2.5 px-2.5 font-semibold">#</th>
              <th className="text-left py-2.5 px-2.5 font-semibold">Executive</th>
              <th className="text-right py-2.5 px-2.5 font-semibold">Connected</th>
              <th className="text-right py-2.5 px-2.5 font-semibold">WA</th>
              <th className="text-right py-2.5 px-2.5 font-semibold">Quotes → Orders</th>
              <th className="text-right py-2.5 px-2.5 font-semibold">Monthly Quota</th>
              <th className="text-left py-2.5 px-3 font-semibold min-w-[155px]">Attainment</th>
              <th className="text-right py-2.5 px-2.5 font-semibold">Gap / Surplus</th>
              <th className="text-right py-2.5 px-2.5 font-semibold">MTD Revenue</th>
            </tr>
          </thead>
          <tbody>
            {repData.length === 0 ? (
              <tr>
                <td colSpan={9} className="py-8 text-center text-slate-400 text-xs">
                  No inside-sales executive assignments found for current filters.
                </td>
              </tr>
            ) : (
              repData.map((rep) => {
                const gap = rep.quota - rep.revenue;
                return (
                <tr
                  key={rep.name}
                  onClick={() => drilldown?.openDrilldown({ kind: 'executive', executive: rep })}
                  className="border-b border-slate-100 dark:border-slate-800/70 hover:bg-blue-50/40 dark:hover:bg-[#141e33] transition-colors cursor-pointer group"
                >
                  <td className="py-3 px-2.5">
                    <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-amber-50 text-amber-800 border border-amber-200/70 dark:bg-amber-900/30 dark:text-amber-300 font-semibold text-[11px] tabular-nums">
                      {rep.rank}
                    </span>
                  </td>
                  <td className="py-3 px-2.5">
                    <div className="flex items-center gap-2.5">
                      <span className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-blue-50 text-blue-700 border border-blue-200/70 dark:bg-[#1b2845] dark:text-blue-300 font-semibold text-xs shrink-0">
                        {rep.initials}
                      </span>
                      <div>
                        <span className="font-semibold text-slate-900 dark:text-slate-100 group-hover:text-blue-600 dark:group-hover:text-blue-400 block whitespace-nowrap">
                          {friendlyExecName(rep.name)}
                        </span>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 block whitespace-nowrap">
                          {rep.role} · {rep.activeAccounts}/{rep.totalAccounts} active
                        </span>
                      </div>
                    </div>
                  </td>
                  <td className="py-3 px-2.5 text-right tabular-nums">
                    <span className="inline-flex items-center gap-1 font-semibold text-slate-800 dark:text-slate-200">
                      <PhoneCall className="w-3 h-3 text-blue-500" />
                      {rep.connectedCalls30d}
                    </span>
                  </td>
                  <td className="py-3 px-2.5 text-right tabular-nums">
                    <span className="inline-flex items-center gap-1 font-semibold text-slate-800 dark:text-slate-200">
                      <MessageCircle className="w-3 h-3 text-emerald-500" />
                      {rep.whatsappCatalogs30d}
                    </span>
                  </td>
                  <td className="py-3 px-2.5 text-right tabular-nums">
                    <span className="inline-flex px-2 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200/70 dark:bg-[#1b2845] dark:text-indigo-300 dark:border-indigo-500/30">
                      {rep.quoteToOrderPct}%
                    </span>
                  </td>
                  <td className="py-3 px-2.5 text-right font-semibold text-slate-700 dark:text-slate-300 tabular-nums font-mono whitespace-nowrap">
                    {rep.quota > 0 ? formatLakhs(rep.quota) : '—'}
                  </td>
                  <td className="py-3 px-3">
                    <div className="flex items-center gap-2">
                      <div className="flex-1 h-2 bg-slate-100 dark:bg-[#1b2845] rounded-full overflow-hidden min-w-[78px]">
                        <div
                          className={`h-full rounded-full transition-all ${
                            rep.quotaPct >= 100
                              ? 'bg-emerald-500'
                              : rep.quotaPct >= 65
                                ? 'bg-blue-600'
                                : 'bg-amber-500'
                          }`}
                          style={{ width: `${Math.min(100, rep.quotaPct)}%` }}
                        />
                      </div>
                      <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200 tabular-nums w-11 text-right">
                        {rep.quota > 0 ? `${rep.quotaPct}%` : '—'}
                      </span>
                    </div>
                  </td>
                  <td className="py-3 px-2.5 text-right font-bold tabular-nums font-mono whitespace-nowrap">
                    {rep.quota <= 0 ? (
                      <span className="text-slate-400">—</span>
                    ) : gap <= 0 ? (
                      <span className="text-emerald-600 dark:text-emerald-400">+{formatLakhs(Math.abs(gap))}</span>
                    ) : (
                      <span className="text-rose-600 dark:text-rose-400">−{formatLakhs(gap)}</span>
                    )}
                  </td>
                  <td className="py-3 px-2.5 text-right font-semibold text-slate-900 dark:text-slate-100 tabular-nums font-mono whitespace-nowrap">
                    {formatINR(rep.revenue)}
                  </td>
                </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Honest Reconciliation Footer */}
      <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
        <span>
          Customer MTD Sum: <strong className="text-slate-800 dark:text-slate-200">{formatINR(repSumRevenue)}</strong> · Quotas Assigned:{' '}
          <strong className="text-slate-800 dark:text-slate-200">{formatLakhs(repSumQuota)}</strong>
        </span>
        {Math.abs(unifiedPeriodRevenue - repSumRevenue) >= 1000 && (
          <span className="rounded-full border border-amber-200 bg-amber-50 dark:border-amber-800 dark:bg-amber-950/40 px-2.5 py-0.5 font-semibold text-amber-800 dark:text-amber-300">
            Invoice Ledger Period Total: {formatINR(unifiedPeriodRevenue)} (Δ {formatINR(unifiedPeriodRevenue - repSumRevenue)} timing/ledger sync)
          </span>
        )}
      </div>
    </div>
  );
}
