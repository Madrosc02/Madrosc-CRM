'use client';

import { useMemo } from 'react';
import { Flame, PackageCheck, TrendingDown, TrendingUp } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { computePortfolioAndExpiryPulse } from '../../lib/analyticsHubEngine';
import { formatINR } from '../../lib/currencyFormat';
import type { Invoice } from '../../types';

interface PortfolioExpiryPushPulseProps {
  filteredInvoices?: Invoice[];
}

export default function PortfolioExpiryPushPulse({
  filteredInvoices,
}: PortfolioExpiryPushPulseProps) {
  const { products, invoices: allInvoices } = useApp();
  const invoices = filteredInvoices ?? allInvoices;

  const pulse = useMemo(
    () =>
      computePortfolioAndExpiryPulse({
        products,
        invoices,
      }),
    [products, invoices],
  );

  return (
    <div className="bg-white dark:bg-[#0e1525] rounded-xl border border-slate-200 dark:border-slate-800 p-6 shadow-xs">
      <div className="flex flex-wrap items-start justify-between gap-3 mb-5">
        <div>
          <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">
            Portfolio &amp; Expiry Push Pulse
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Top growing molecules, &gt;20% declining SKUs, and near-expiry / slow-stock Marg ERP batches for scheme pitching
          </p>
        </div>
        <span className="w-9 h-9 rounded-lg bg-blue-50 border border-blue-200/80 dark:bg-[#141e33] dark:border-slate-700 flex items-center justify-center text-blue-600 dark:text-blue-400">
          <PackageCheck className="w-4 h-4" />
        </span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {/* Column 1: Top Growing Brands */}
        <div className="rounded-xl border border-emerald-200/70 bg-emerald-50/35 dark:border-emerald-800/40 dark:bg-[#141e33] p-4 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
              <TrendingUp className="w-3.5 h-3.5" />
              Top Growing Brands
            </h4>
            <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
              {pulse.topGrowingBrands.length}
            </span>
          </div>

          {pulse.topGrowingBrands.length === 0 ? (
            <p className="text-xs text-slate-400 italic py-4 text-center">
              Upload recent invoices with SKU line items to track growing brands.
            </p>
          ) : (
            <div className="space-y-2.5 flex-1">
              {pulse.topGrowingBrands.map((sku) => (
                <div
                  key={sku.id}
                  className="rounded-lg bg-white dark:bg-[#1b2845] border border-emerald-200/60 dark:border-slate-700/60 p-2.5 text-xs flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {sku.brandName}
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                      {sku.segment} · {sku.units30d.toLocaleString('en-IN')} units (30d)
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-mono font-bold text-slate-900 dark:text-slate-100 tabular-nums">
                      {formatINR(sku.revenue30d)}
                    </div>
                    <div className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                      +{sku.deltaPct}%
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Column 2: Declining SKUs (>20% Drop) */}
        <div className="rounded-xl border border-rose-200/70 bg-rose-50/35 dark:border-rose-800/40 dark:bg-[#141e33] p-4 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-rose-800 dark:text-rose-300 flex items-center gap-1.5">
              <TrendingDown className="w-3.5 h-3.5" />
              Declining SKUs (&gt;20% Drop)
            </h4>
            <span className="text-[11px] font-semibold text-rose-700 dark:text-rose-400">
              {pulse.decliningSkus.length}
            </span>
          </div>

          {pulse.decliningSkus.length === 0 ? (
            <p className="text-xs text-slate-400 italic py-4 text-center">
              No SKUs dropped &gt;20% over the last 30 days.
            </p>
          ) : (
            <div className="space-y-2.5 flex-1">
              {pulse.decliningSkus.map((sku) => (
                <div
                  key={sku.id}
                  className="rounded-lg bg-white dark:bg-[#1b2845] border border-rose-200/60 dark:border-slate-700/60 p-2.5 text-xs flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {sku.brandName}
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                      Prior 30d: {sku.unitsPrior30d.toLocaleString('en-IN')} → Now: {sku.units30d.toLocaleString('en-IN')}
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300 shrink-0 tabular-nums">
                    {sku.deltaPct}%
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Column 3: Near-Expiry / Overstock Marg ERP Batches */}
        <div className="rounded-xl border border-amber-200/70 bg-amber-50/40 dark:border-amber-800/40 dark:bg-[#141e33] p-4 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
              <Flame className="w-3.5 h-3.5" />
              Scheme Push / Marg Batches
            </h4>
            <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-400">
              {pulse.nearExpiryOrOverstockBatches.length}
            </span>
          </div>

          {pulse.nearExpiryOrOverstockBatches.length === 0 ? (
            <p className="text-xs text-slate-400 italic py-4 text-center">
              All active catalog SKUs dispatched within the last 30 days with healthy expiry buffers.
            </p>
          ) : (
            <div className="space-y-2.5 flex-1">
              {pulse.nearExpiryOrOverstockBatches.map((sku) => (
                <div
                  key={sku.id}
                  className="rounded-lg bg-white dark:bg-[#1b2845] border border-amber-200/70 dark:border-slate-700/60 p-2.5 text-xs flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {sku.brandName}
                    </div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                      {sku.segment} · {sku.packing}
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-100 text-amber-900 dark:bg-amber-950/50 dark:text-amber-300 shrink-0">
                    {sku.batchHint || 'Push Scheme'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
