import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Activity, AlertTriangle, Phone } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import {
  buildPartnerCallContext,
  computeReorderCycleDrift,
} from '../../lib/analyticsHubEngine';
import { formatINR } from '../../lib/currencyFormat';
import { formatCleanLocation } from '../../lib/analyticsV2Helpers';
import { smartCleanFirmName } from '../../lib/executiveDeskEngine';
import type { Customer } from '../../types';
import { useAnalyticsDrilldown } from './AnalyticsDrilldownContext';

interface ReorderCycleDriftRadarProps {
  customers: Customer[];
}

const ReorderCycleDriftRadar: React.FC<ReorderCycleDriftRadarProps> = ({ customers }) => {
  const navigate = useNavigate();
  const drilldown = useAnalyticsDrilldown();
  const { sales, invoices, allPayments, products } = useApp();
  const [showAll, setShowAll] = useState(false);

  const driftRows = useMemo(
    () =>
      computeReorderCycleDrift({
        customers,
        sales,
        invoices,
      }),
    [customers, sales, invoices],
  );

  const warningCount = driftRows.filter((r) => r.isSilentAttrition).length;
  const visibleRows = showAll ? driftRows : driftRows.slice(0, 6);

  return (
    <div className="bg-white dark:bg-[#0e1525] rounded-xl border border-slate-200 dark:border-slate-800 p-6 shadow-xs">
      <div className="flex flex-wrap items-start justify-between gap-3 mb-5">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">
              Reorder Cycle Drift Radar
            </h3>
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200/80 dark:bg-amber-950/35 dark:text-amber-300 dark:border-amber-800/50">
              {warningCount} Silent Attrition Warning{warningCount === 1 ? '' : 's'}
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Compares each partner&apos;s average reorder interval against days since last order to flag silent attrition before churn hits
          </p>
        </div>
        <span className="w-9 h-9 rounded-lg bg-amber-50 border border-amber-200/80 dark:bg-[#141e33] dark:border-slate-700 flex items-center justify-center text-amber-600 dark:text-amber-400">
          <Activity className="w-4 h-4" />
        </span>
      </div>

      {driftRows.length === 0 ? (
        <div className="py-10 text-center text-sm text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
          No partner order history available for reorder cycle drift analysis.
        </div>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <th className="text-left py-2.5 px-2.5 font-semibold">Partner</th>
                  <th className="text-right py-2.5 px-2.5 font-semibold">Avg Interval</th>
                  <th className="text-right py-2.5 px-2.5 font-semibold">Last Order</th>
                  <th className="text-left py-2.5 px-2.5 font-semibold">Expected Date</th>
                  <th className="text-left py-2.5 px-2.5 font-semibold">Drift Status</th>
                  <th className="text-right py-2.5 px-2.5 font-semibold">Avg Billing</th>
                  <th className="text-right py-2.5 px-2.5 font-semibold">Action</th>
                </tr>
              </thead>
              <tbody>
                {visibleRows.map((row) => {
                  const ctx = buildPartnerCallContext({
                    customer: row.customer,
                    invoices,
                    payments: allPayments,
                    products,
                    source: 'Reorder Drift Radar',
                  });

                  return (
                    <tr
                      key={row.customerId}
                      className="border-b border-slate-100 dark:border-slate-800/70 hover:bg-slate-50/70 dark:hover:bg-[#141e33]/70 transition-colors"
                    >
                      <td className="py-3 px-2.5">
                        <button
                          type="button"
                          onClick={() => drilldown?.openDrilldown({ kind: 'partner', customer: row.customer })}
                          className="text-left group cursor-pointer"
                        >
                          <span className="font-semibold text-slate-900 dark:text-slate-100 group-hover:text-blue-600 dark:group-hover:text-blue-400 block">
                            {smartCleanFirmName(row.customerName)}
                          </span>
                          <span className="text-[11px] text-slate-500 dark:text-slate-400">
                            {formatCleanLocation(row.district, row.state)} · {row.tier}
                          </span>
                        </button>
                      </td>
                      <td className="py-3 px-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {row.avgReorderIntervalDays}d{' '}
                        <span className="text-[10px] text-slate-400">
                          ({row.intervalSource === 'ledger' ? 'avg' : 'est'})
                        </span>
                      </td>
                      <td className="py-3 px-2.5 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                        {row.daysSinceLastOrder === 0 ? 'Today' : `${row.daysSinceLastOrder}d ago`}
                      </td>
                      <td className="py-3 px-2.5 font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        {row.expectedReorderDateIso || '—'}
                      </td>
                      <td className="py-3 px-2.5">
                        {row.isSilentAttrition ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200/80 dark:bg-amber-950/35 dark:text-amber-300 dark:border-amber-800/50">
                            <AlertTriangle className="w-3 h-3 text-amber-600 dark:text-amber-400" />
                            Silent Attrition (+{row.daysPastExpected}d past cycle)
                          </span>
                        ) : (
                          <span className="inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200/80 dark:bg-emerald-950/35 dark:text-emerald-300 dark:border-emerald-800/50">
                            On Cycle ({Math.abs(row.daysPastExpected)}d left)
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-2.5 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                        {formatINR(row.avgMonthlyBilling)}
                      </td>
                      <td className="py-3 px-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => navigate(ctx.callModeUrl)}
                          title={ctx.bannerText}
                          className="inline-flex items-center gap-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white px-2.5 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap"
                        >
                          <Phone className="w-3 h-3" />
                          Call Mode
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {driftRows.length > 6 && (
            <div className="mt-4 text-center">
              <button
                type="button"
                onClick={() => setShowAll((prev) => !prev)}
                className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
              >
                {showAll ? 'Show Top 6 Partners' : `View All ${driftRows.length} Partner Cycles`}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
};

export default ReorderCycleDriftRadar;
