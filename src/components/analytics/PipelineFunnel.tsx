import React, { useMemo } from 'react';
import { Repeat, ShieldCheck } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import {
  computePcdPipelineAndDrivers,
  computeUnifiedPeriodMetrics,
} from '../../lib/analyticsHubEngine';
import { formatINR, formatLakhs } from '../../lib/currencyFormat';
import type { Customer } from '../../types';

interface PipelineFunnelProps {
  filteredCustomers?: Customer[];
}

const PipelineFunnel: React.FC<PipelineFunnelProps> = ({ filteredCustomers }) => {
  const { customers: allCustomers, sales, invoices, quotes, remarks, userSettings, analyticsFilters } =
    useApp();
  const scopedCustomers = filteredCustomers ?? allCustomers;

  const pipeline = useMemo(() => {
    const unified = computeUnifiedPeriodMetrics({
      allCustomers,
      scopedCustomers,
      sales,
      invoices,
      userSettings,
      dateRange: analyticsFilters.dateRange,
    });
    return computePcdPipelineAndDrivers({
      customers: scopedCustomers,
      periodOrders: unified.periodOrders,
      quotes,
      remarks,
    });
  }, [allCustomers, scopedCustomers, sales, invoices, quotes, remarks, userSettings, analyticsFilters.dateRange]);

  const maxCount = Math.max(1, pipeline.onboardingStages[0]?.count ?? 1);
  const leadToDispatchRate =
    pipeline.onboardingStages[0]?.count > 0
      ? ((pipeline.onboardingStages[3].count / pipeline.onboardingStages[0].count) * 100).toFixed(1)
      : '0.0';

  return (
    <div className="card-base p-6 bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 h-full flex flex-col">
      <div className="flex justify-between items-start mb-4">
        <div>
          <h3 className="text-lg font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
            Franchise Onboarding &amp; Repeat Orders
          </h3>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            New Franchise Onboarding separated from Repeat Partner Orders
          </p>
        </div>
        <div className="w-10 h-10 rounded-xl bg-indigo-50 dark:bg-indigo-900/30 flex items-center justify-center text-indigo-500">
          <ShieldCheck className="w-5 h-5" />
        </div>
      </div>

      {/* Repeat Partner Orders (Distinct from New Franchise Onboarding) */}
      <div className="mb-5 rounded-xl border border-emerald-200/80 bg-emerald-50/55 dark:border-emerald-800/40 dark:bg-emerald-950/20 p-3.5">
        <div className="flex items-center justify-between gap-2 mb-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
            <Repeat className="w-3.5 h-3.5" />
            Repeat Partner Orders (Period)
          </span>
          <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
            {pipeline.openQuotesCount} active Rate quote{pipeline.openQuotesCount === 1 ? '' : 's'}
          </span>
        </div>
        <div className="grid grid-cols-3 gap-3 text-xs">
          <div>
            <span className="text-slate-500 dark:text-slate-400 block">Orders Booked</span>
            <span className="text-base font-bold text-slate-900 dark:text-white tabular-nums">
              {pipeline.repeatOrdersCount}
            </span>
          </div>
          <div>
            <span className="text-slate-500 dark:text-slate-400 block">Ordering Stockists</span>
            <span className="text-base font-bold text-slate-900 dark:text-white tabular-nums">
              {pipeline.repeatPartnersCount}
            </span>
          </div>
          <div className="text-right">
            <span className="text-slate-500 dark:text-slate-400 block">Repeat Volume</span>
            <span className="text-base font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
              {formatLakhs(pipeline.repeatOrdersRevenue)}
            </span>
          </div>
        </div>
      </div>

      {/* New Franchise Onboarding Funnel: Lead -> Sample Kit Sent -> Monopoly Reserved -> First Dispatch */}
      <div className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
        New Franchise Onboarding
      </div>
      <div className="flex-1 flex flex-col justify-center space-y-4">
        {pipeline.onboardingStages.map((stage, idx) => {
          const widthPercent = (stage.count / maxCount) * 100;
          const prevStage = idx > 0 ? pipeline.onboardingStages[idx - 1] : null;
          const conversionRate =
            prevStage && prevStage.count > 0
              ? ((stage.count / prevStage.count) * 100).toFixed(1)
              : '0.0';

          return (
            <div key={stage.id} className="relative group">
              {idx > 0 && (
                <div className="text-right text-[10px] font-bold text-slate-400 dark:text-slate-500 pr-1 mb-0.5">
                  {conversionRate}% step conversion
                </div>
              )}

              <div className="flex items-center gap-3">
                <div
                  className={`w-36 py-2 px-2.5 rounded-lg text-xs font-bold ${stage.color} flex-shrink-0 text-center`}
                >
                  {stage.name}
                </div>
                <div className="flex-1 h-10 relative flex items-center bg-slate-50 dark:bg-slate-800/40 rounded-r-lg">
                  <div
                    className={`h-full ${stage.barColor} rounded-r-lg transition-all duration-700 ease-out flex items-center justify-end px-3`}
                    style={{ width: `${Math.max(stage.count > 0 ? 12 : 4, widthPercent)}%` }}
                  >
                    <span className="text-xs font-bold text-white tabular-nums">
                      {stage.count}
                    </span>
                  </div>
                </div>
                <div className="w-28 text-right flex-shrink-0">
                  <div className="font-mono font-bold text-slate-700 dark:text-slate-200 text-xs tabular-nums">
                    {formatINR(stage.value)}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="mt-5 pt-3.5 border-t border-slate-100 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
        <span className="font-semibold text-slate-700 dark:text-slate-300">Onboarding Pace:</span>{' '}
        {leadToDispatchRate}% of active pipeline partners hold Monopoly First Dispatch status (
        {pipeline.onboardingStages[3]?.count ?? 0} of {pipeline.onboardingStages[0]?.count ?? 0}).
      </div>
    </div>
  );
};

export default PipelineFunnel;
