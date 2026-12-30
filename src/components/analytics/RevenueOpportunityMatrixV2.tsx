import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, ArrowUpDown, Play, PhoneCall } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useApp } from '../../contexts/AppContext';
import { formatINR } from '../../lib/currencyFormat';
import {
  analyzeUnifiedClientRisks,
  buildPartnerCallContext,
  type ReconciledOrderRecord,
} from '../../lib/analyticsHubEngine';
import {
  computeTrueLastBilled,
  formatCleanLocation,
} from '../../lib/analyticsV2Helpers';
import { smartCleanFirmName } from '../../lib/executiveDeskEngine';
import type { Customer } from '../../types';

export type OpportunityTab = 'engagement' | 'zero-order' | 'churn';

interface RevenueOpportunityMatrixV2Props {
  customers: Customer[];
  orders: ReconciledOrderRecord[];
  activeTab: OpportunityTab;
  onTabChange: (tab: OpportunityTab) => void;
}

type SortMode = 'avg3m' | 'balance' | 'recency';

const TIER_CLS: Record<string, string> = {
  Platinum: 'bg-indigo-50 text-indigo-700 ring-1 ring-indigo-200/70 dark:bg-indigo-950/50 dark:text-indigo-300',
  Gold: 'bg-amber-50 text-amber-800 ring-1 ring-amber-200/70 dark:bg-amber-950/50 dark:text-amber-300',
  Silver: 'bg-slate-100 text-slate-700 ring-1 ring-slate-200 dark:bg-slate-800 dark:text-slate-300',
  Bronze: 'bg-orange-50 text-orange-700 ring-1 ring-orange-200/70 dark:bg-orange-950/40 dark:text-orange-300',
  Dead: 'bg-rose-50 text-rose-700 ring-1 ring-rose-200/70 dark:bg-rose-950/40 dark:text-rose-300',
};

export const RevenueOpportunityMatrixV2: React.FC<RevenueOpportunityMatrixV2Props> = ({
  customers,
  orders,
  activeTab,
  onTabChange,
}) => {
  const navigate = useNavigate();
  const { invoices, allPayments, products, openDetailModal } = useApp();
  const [sortMode, setSortMode] = useState<SortMode>('avg3m');

  const highRiskIds = useMemo(() => {
    const risks = analyzeUnifiedClientRisks({ customers, invoices, payments: allPayments });
    return new Set(risks.filter((r) => r.riskLevel === 'High').map((r) => r.customerId));
  }, [customers, invoices, allPayments]);

  const enriched = useMemo(() => {
    const now = new Date();
    const ninetyDaysAgo = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 90);
    const rev90ById = new Map<string, number>();
    for (const o of orders) {
      if (o.dateObj >= ninetyDaysAgo) {
        rev90ById.set(o.customerId, (rev90ById.get(o.customerId) ?? 0) + o.amount);
      }
    }

    return customers.map((c) => {
      const lastBilled = computeTrueLastBilled(c.id, orders, now);
      const rev90 = rev90ById.get(c.id) ?? 0;
      const avg3m = rev90 > 0 ? Math.round(rev90 / 3) : Math.round(Number(c.avg6MoSales) || 0);
      const callCtx = buildPartnerCallContext({
        customer: c,
        invoices,
        payments: allPayments,
        products,
        source: activeTab === 'churn' ? 'Churn Risk Alert' : activeTab === 'zero-order' ? 'Zero-Order MTD' : 'Engagement Opportunity',
      });
      return {
        customer: c,
        cleanLocation: formatCleanLocation(c.district, c.state),
        lastBilled,
        avg3m,
        outstanding: Number(c.outstandingBalance) || 0,
        callCtx,
        isHighRisk: highRiskIds.has(c.id),
      };
    });
  }, [customers, orders, invoices, allPayments, products, highRiskIds, activeTab]);

  const lists = useMemo(() => {
    const engagement = enriched.filter((e) => e.avg3m > 1000 && (e.customer.salesThisMonth || 0) === 0);
    const zeroOrder = enriched.filter((e) => (e.customer.salesThisMonth || 0) === 0);
    const churn = enriched.filter((e) => e.isHighRisk);
    return { engagement, zeroOrder, churn };
  }, [enriched]);

  const activeRows = useMemo(() => {
    const raw =
      activeTab === 'engagement'
        ? lists.engagement
        : activeTab === 'zero-order'
          ? lists.zeroOrder
          : lists.churn;
    return [...raw].sort((a, b) => {
      if (sortMode === 'balance') return b.outstanding - a.outstanding || b.avg3m - a.avg3m;
      if (sortMode === 'recency') {
        const ad = a.lastBilled.daysAgo ?? 9999;
        const bd = b.lastBilled.daysAgo ?? 9999;
        return bd - ad || b.avg3m - a.avg3m;
      }
      return b.avg3m - a.avg3m || b.outstanding - a.outstanding;
    });
  }, [activeTab, lists, sortMode]);

  const handleStartCallSession = () => {
    if (activeRows.length === 0) {
      navigate('/call-mode');
      return;
    }
    const first = activeRows[0];
    navigate(first.callCtx?.callModeUrl || `/call-mode?customerId=${encodeURIComponent(first.customer.id)}`);
  };

  return (
    <section
      id="revenue-opportunity-matrix"
      className="rounded-xl border border-[#E2E8F0] dark:border-[#1E293B] bg-white dark:bg-[#0F172A] shadow-[0_1px_2px_rgba(15,23,42,0.04)] overflow-hidden"
    >
      {/* Single-Row Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 px-4 py-2.5">
        <div role="tablist" aria-label="Revenue intelligence queues" className="flex flex-wrap items-center gap-1">
          {(
            [
              { id: 'engagement' as const, label: `Engagement Opportunities (${lists.engagement.length})` },
              { id: 'zero-order' as const, label: `Zero-Order MTD (${lists.zeroOrder.length})` },
              { id: 'churn' as const, label: `Potential Churn Risk (${lists.churn.length})` },
            ]
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={activeTab === t.id}
              onClick={() => onTabChange(t.id)}
              className={cn(
                'rounded-md px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer tabular-nums whitespace-nowrap',
                activeTab === t.id
                  ? 'bg-[#0F1E3D] text-white dark:bg-blue-600'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800',
              )}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 text-[11px]">
            <ArrowUpDown className="size-3 text-slate-400" />
            <select
              aria-label="Sort opportunities"
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as SortMode)}
              className="bg-transparent font-semibold text-slate-700 dark:text-slate-200 focus:outline-none cursor-pointer"
            >
              <option value="avg3m">Highest 3M Avg ↓</option>
              <option value="balance">Highest Balance ↓</option>
              <option value="recency">Oldest Order ↓</option>
            </select>
          </div>

          <button
            type="button"
            onClick={handleStartCallSession}
            className="inline-flex h-7 items-center gap-1.5 rounded-lg bg-[#0F1E3D] hover:bg-[#1E3A8A] dark:bg-blue-600 dark:hover:bg-blue-500 px-3 text-[11px] font-semibold text-white shadow-xs cursor-pointer whitespace-nowrap tabular-nums"
          >
            <Play className="size-3 fill-current" />
            <span>Start Call Session ({activeRows.length})</span>
          </button>
        </div>
      </div>

      {/* Bounded Scrollable Table Frame */}
      <div className="max-h-[420px] overflow-x-auto overflow-y-auto">
        {activeRows.length === 0 ? (
          <div className="py-12 px-6 text-center text-xs text-slate-500 dark:text-slate-400">
            No partners match this opportunity queue for the current filters.
          </div>
        ) : (
          <table className="w-full min-w-[820px] xl:min-w-0 text-left text-[12.5px]">
            <thead className="sticky top-0 z-10 border-b border-[#C7D9F2] bg-[#EBF2FC] text-[10px] font-semibold uppercase tracking-wider text-[#1E3A5F] dark:border-slate-700 dark:bg-slate-800/95 dark:text-slate-200">
              <tr>
                <th className="px-3.5 py-2.5">Franchise Partner</th>
                <th className="px-2.5 py-2.5">Location</th>
                <th className="px-2.5 py-2.5">Last Billed</th>
                <th className="px-2.5 py-2.5 text-right">3M Avg / Mo</th>
                <th className="px-2.5 py-2.5 text-right">Open Balance</th>
                <th className="px-2.5 py-2.5">Call Context / Pitch</th>
                <th className="pl-2 pr-3.5 py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {activeRows.map((row) => {
                const c = row.customer;
                const isOverdue = row.outstanding > 0 && (row.lastBilled.daysAgo ?? 0) >= 30;
                return (
                  <tr
                    key={c.id}
                    className="hover:bg-blue-50/35 dark:hover:bg-slate-800/35 transition-colors"
                  >
                    <td className="max-w-[200px] px-3.5 py-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <button
                          type="button"
                          onClick={() => openDetailModal(c)}
                          title={smartCleanFirmName(c.firmName || c.name)}
                          className="truncate font-semibold text-slate-900 dark:text-white hover:text-[#1E3A8A] dark:hover:text-blue-400 text-left cursor-pointer"
                        >
                          {smartCleanFirmName(c.firmName || c.name)}
                        </button>
                        {c.tier && (
                          <span className={cn('shrink-0 rounded px-1 py-0 text-[9.5px] font-semibold leading-4', TIER_CLS[c.tier] || 'bg-muted text-muted-foreground')}>
                            {c.tier}
                          </span>
                        )}
                      </div>
                    </td>

                    <td className="max-w-[160px] px-2.5 py-2 text-slate-600 dark:text-slate-300">
                      <span className="block truncate" title={row.cleanLocation}>
                        {row.cleanLocation}
                      </span>
                    </td>

                    <td className="px-2.5 py-2 tabular-nums whitespace-nowrap">
                      {row.lastBilled.lastDateIso ? (
                        <span className={cn('text-xs font-medium', (row.lastBilled.daysAgo ?? 0) >= 45 ? 'text-amber-700 dark:text-amber-400' : 'text-slate-700 dark:text-slate-300')}>
                          {row.lastBilled.label}
                        </span>
                      ) : (
                        <span className="text-xs text-slate-400 italic">No billed orders</span>
                      )}
                    </td>

                    <td className="px-2.5 py-2 text-right font-semibold text-slate-900 dark:text-white tabular-nums whitespace-nowrap">
                      {row.avg3m > 0 ? `${formatINR(row.avg3m)}/mo` : '—'}
                    </td>

                    <td className="px-2.5 py-2 text-right font-semibold tabular-nums whitespace-nowrap">
                      {row.outstanding > 0 ? (
                        <span className={isOverdue ? 'text-rose-700 dark:text-rose-400' : 'text-slate-800 dark:text-slate-200'}>
                          {formatINR(row.outstanding)}
                        </span>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>

                    <td className="max-w-[230px] px-2.5 py-2">
                      <span
                        title={row.callCtx?.bannerText}
                        className="inline-flex max-w-full items-center truncate rounded bg-blue-50/80 dark:bg-blue-950/40 border border-blue-200/60 dark:border-blue-800/40 px-2 py-0.5 text-[10.5px] font-medium text-[#1E3A8A] dark:text-blue-300"
                      >
                        {row.callCtx?.bannerText || 'PCD Reorder Check'}
                      </span>
                    </td>

                    <td className="pl-2 pr-3.5 py-2 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => navigate(row.callCtx?.callModeUrl || `/call-mode?customerId=${encodeURIComponent(c.id)}`)}
                        className="inline-flex items-center gap-1 rounded-md border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/50 px-2 py-1 text-[11px] font-semibold text-[#1E3A8A] dark:text-blue-300 hover:bg-[#1E3A8A] hover:text-white cursor-pointer"
                      >
                        <PhoneCall className="size-3" />
                        <span>Call</span>
                        <ArrowRight className="size-3" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
};
