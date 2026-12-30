import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, Phone, ReceiptText, TrendingDown } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import {
  buildPartnerCallContext,
  computeDecliningAndPushSkus,
  computeGranularPartnerAging,
} from '../../lib/analyticsHubEngine';
import { formatINR } from '../../lib/currencyFormat';
import { formatCleanLocation } from '../../lib/analyticsV2Helpers';
import { smartCleanFirmName } from '../../lib/executiveDeskEngine';
import type { Customer } from '../../types';
import { useAnalyticsDrilldown } from './AnalyticsDrilldownContext';

interface PharmaRiskAndSkuTablesProps {
  customers: Customer[];
}

const PharmaRiskAndSkuTables: React.FC<PharmaRiskAndSkuTablesProps> = ({ customers }) => {
  const navigate = useNavigate();
  const drilldown = useAnalyticsDrilldown();
  const { invoices, allPayments, products } = useApp();
  const [showAllAging, setShowAllAging] = useState(false);

  const agingRows = useMemo(
    () =>
      computeGranularPartnerAging({
        customers,
        invoices,
        payments: allPayments,
      }),
    [customers, invoices, allPayments],
  );

  const scopedInvoices = useMemo(() => {
    const ids = new Set(customers.map((c) => c.id));
    return invoices.filter((inv) => ids.has(inv.customerId));
  }, [customers, invoices]);

  const pushSkus = useMemo(
    () =>
      computeDecliningAndPushSkus({
        products,
        invoices: scopedInvoices,
      }),
    [products, scopedInvoices],
  );

  const visibleAging = showAllAging ? agingRows : agingRows.slice(0, 8);

  return (
    <div className="space-y-6">
      {/* Table (a): Receivables Aging & Collection Efficiency */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-6 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-3 mb-5">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                Receivables Aging &amp; Collection Efficiency
              </h3>
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-rose-50 text-rose-700 border border-rose-200/80 dark:bg-rose-950/35 dark:text-rose-300">
                {agingRows.length} Accounts
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              FIFO invoice-to-payment aging across 0–15d, 16–30d, 31–60d, and 60+ days overdue with direct Call Mode escalation
            </p>
          </div>
          <span className="w-9 h-9 rounded-lg bg-rose-50 border border-rose-200/80 dark:bg-rose-950/35 flex items-center justify-center text-rose-600 dark:text-rose-400">
            <ReceiptText className="w-4 h-4" />
          </span>
        </div>

        {agingRows.length === 0 ? (
          <div className="py-10 text-center text-sm text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-xl">
            Zero pending receivables or open invoices for the selected partner filters.
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    <th className="text-left py-2.5 px-2.5 font-semibold">Partner</th>
                    <th className="text-right py-2.5 px-2.5 font-semibold">0–15 Days</th>
                    <th className="text-right py-2.5 px-2.5 font-semibold">16–30 Days</th>
                    <th className="text-right py-2.5 px-2.5 font-semibold text-amber-700 dark:text-amber-300">31–60 Days</th>
                    <th className="text-right py-2.5 px-2.5 font-semibold text-rose-700 dark:text-rose-300">60+ Overdue</th>
                    <th className="text-right py-2.5 px-2.5 font-semibold">Total Open</th>
                    <th className="text-right py-2.5 px-2.5 font-semibold">Coll. Eff.</th>
                    <th className="text-right py-2.5 px-2.5 font-semibold">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleAging.map((row) => {
                    const ctx = buildPartnerCallContext({
                      customer: row.customer,
                      invoices,
                      payments: allPayments,
                      products,
                      source: 'Receivables Aging',
                    });

                    return (
                      <tr
                        key={row.customerId}
                        className="border-b border-slate-100 dark:border-slate-800/70 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                      >
                        <td className="py-3 px-2.5">
                          <button
                            type="button"
                            onClick={() => drilldown?.openDrilldown({ kind: 'partner', customer: row.customer })}
                            className="text-left group cursor-pointer"
                          >
                            <div className="font-semibold text-slate-900 dark:text-slate-100 group-hover:text-blue-600 dark:group-hover:text-blue-400">
                              {smartCleanFirmName(row.customerName)}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              {formatCleanLocation(row.district, row.state)}
                            </div>
                          </button>
                        </td>
                        <td className="py-3 px-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {formatINR(row.bucket0_15)}
                        </td>
                        <td className="py-3 px-2.5 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                          {formatINR(row.bucket16_30)}
                        </td>
                        <td className="py-3 px-2.5 text-right font-mono tabular-nums font-semibold text-amber-700 dark:text-amber-300">
                          {formatINR(row.bucket31_60)}
                        </td>
                        <td className="py-3 px-2.5 text-right font-mono tabular-nums font-bold text-rose-600 dark:text-rose-400">
                          {formatINR(row.bucket60Plus)}
                        </td>
                        <td className="py-3 px-2.5 text-right font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">
                          {formatINR(row.totalOutstanding)}
                        </td>
                        <td className="py-3 px-2.5 text-right tabular-nums">
                          {row.collectionEfficiencyPct !== null ? (
                            <span
                              className={`inline-flex px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                                row.collectionEfficiencyPct >= 85
                                  ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/80'
                                  : row.collectionEfficiencyPct >= 60
                                    ? 'bg-amber-50 text-amber-800 border border-amber-200/80'
                                    : 'bg-rose-50 text-rose-700 border border-rose-200/80'
                              }`}
                            >
                              {row.collectionEfficiencyPct}%
                            </span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="py-3 px-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => navigate(ctx.callModeUrl)}
                            title={ctx.bannerText}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white px-2.5 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <Phone className="w-3 h-3" />
                            Call for Payment
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {agingRows.length > 8 && (
              <div className="mt-4 text-center">
                <button
                  type="button"
                  onClick={() => setShowAllAging((prev) => !prev)}
                  className="text-xs font-semibold text-blue-600 hover:text-blue-700 cursor-pointer"
                >
                  {showAllAging ? 'Show Top 8 Accounts' : `View All ${agingRows.length} Receivable Accounts`}
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {/* Table (b): Declining Molecules & Push-Priority SKUs */}
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-6 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-3 mb-5">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                Declining Molecules &amp; Push-Priority SKUs
              </h3>
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200/80 dark:bg-amber-950/35 dark:text-amber-300">
                {pushSkus.length} Priority SKU{pushSkus.length === 1 ? '' : 's'}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Molecules with &gt;20% 30-day dispatch drop or Marg ERP batches within 6 months of expiry — pitch free-goods schemes during calls
            </p>
          </div>
          <span className="w-9 h-9 rounded-lg bg-amber-50 border border-amber-200/80 dark:bg-amber-950/35 flex items-center justify-center text-amber-600 dark:text-amber-400">
            <TrendingDown className="w-4 h-4" />
          </span>
        </div>

        {pushSkus.length === 0 ? (
          <div className="py-8 px-4 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-xl bg-slate-50/50 dark:bg-slate-800/20">
            <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
              No SKUs currently show a &gt;20% 30-day volume decline or &lt;6-month Marg ERP batch expiry.
            </p>
            <p className="text-xs text-slate-400 mt-1">
              As prior 30–60d invoice history or Marg ERP batch expiry dates populate, push-priority molecules will surface here automatically.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <th className="text-left py-2.5 px-2.5 font-semibold">Brand / Molecule</th>
                  <th className="text-left py-2.5 px-2.5 font-semibold">Division</th>
                  <th className="text-right py-2.5 px-2.5 font-semibold">Prior 30D Qty</th>
                  <th className="text-right py-2.5 px-2.5 font-semibold">Last 30D Qty</th>
                  <th className="text-right py-2.5 px-2.5 font-semibold">30D Change</th>
                  <th className="text-right py-2.5 px-2.5 font-semibold">Last 30D Rev</th>
                  <th className="text-right py-2.5 px-2.5 font-semibold">Push Signal</th>
                </tr>
              </thead>
              <tbody>
                {pushSkus.map((sku) => (
                  <tr
                    key={sku.id}
                    className="border-b border-slate-100 dark:border-slate-800/70 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="py-3 px-2.5">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        {sku.brandName}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[260px]">
                        {sku.composition} · {sku.packing}
                      </div>
                    </td>
                    <td className="py-3 px-2.5 text-slate-700 dark:text-slate-300">
                      {sku.segment}
                    </td>
                    <td className="py-3 px-2.5 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      {sku.unitsPrior30d.toLocaleString('en-IN')}
                    </td>
                    <td className="py-3 px-2.5 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                      {sku.unitsLast30d.toLocaleString('en-IN')}
                    </td>
                    <td className="py-3 px-2.5 text-right font-mono tabular-nums font-bold text-rose-600 dark:text-rose-400">
                      {sku.dropPct}%
                    </td>
                    <td className="py-3 px-2.5 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                      {formatINR(sku.revenueLast30d)}
                    </td>
                    <td className="py-3 px-2.5 text-right">
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200/80 dark:bg-amber-950/35 dark:text-amber-300">
                        <AlertTriangle className="w-3 h-3 text-amber-600" />
                        {sku.batchExpiryLabel ? `${sku.reasonTag} (${sku.batchExpiryLabel})` : sku.reasonTag}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};

export default PharmaRiskAndSkuTables;
