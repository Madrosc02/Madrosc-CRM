'use client';

import { useMemo } from 'react';
import { Banknote, Gift, Percent, Users } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { computeCommercialHealthStrip } from '../../lib/analyticsHubEngine';
import { formatINR, formatLakhs } from '../../lib/currencyFormat';
import type { Customer } from '../../types';

interface CommercialHealthStripProps {
  filteredCustomers?: Customer[];
}

export default function CommercialHealthStrip({ filteredCustomers }: CommercialHealthStripProps) {
  const {
    customers: allCustomers,
    sales,
    invoices,
    allPayments,
    quotes,
    userSettings,
    analyticsFilters,
  } = useApp();
  const scopedCustomers = filteredCustomers ?? allCustomers;

  const strip = useMemo(
    () =>
      computeCommercialHealthStrip({
        allCustomers,
        scopedCustomers,
        sales,
        invoices,
        payments: allPayments,
        quotes,
        userSettings,
        dateRange: analyticsFilters.dateRange,
      }),
    [
      allCustomers,
      scopedCustomers,
      sales,
      invoices,
      allPayments,
      quotes,
      userSettings,
      analyticsFilters.dateRange,
    ],
  );

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
      {/* Gross vs Net Realized */}
      <div className="bg-white dark:bg-[#0e1525] rounded-xl border border-slate-200 dark:border-slate-800 px-4 py-3.5 shadow-xs flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Gross vs. Net Realized
          </p>
          <p className="text-base font-bold text-slate-900 dark:text-slate-100 mt-0.5 tabular-nums">
            {formatLakhs(strip.grossBilled)}{' '}
            <span className="text-xs font-medium text-slate-400">→</span>{' '}
            <span className="text-emerald-700 dark:text-emerald-400">{formatLakhs(strip.netRealized)}</span>
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
            CN / Expiry Returns: {formatINR(strip.creditNotesAndExpiryReturns)}
          </p>
          {strip.creditNotesAndExpiryReturns === 0 && (
            <p className="text-[10px] text-slate-400 dark:text-slate-500 mt-0.5">
              (Synced from Marg ERP CN &amp; free-qty columns)
            </p>
          )}
        </div>
        <span className="w-9 h-9 rounded-lg bg-blue-50 border border-blue-200/80 dark:bg-[#141e33] dark:border-slate-700 flex items-center justify-center text-blue-600 dark:text-blue-400 shrink-0">
          <Banknote className="w-4 h-4" />
        </span>
      </div>

      {/* Collection-to-Billing Ratio */}
      <div className="bg-white dark:bg-[#0e1525] rounded-xl border border-slate-200 dark:border-slate-800 px-4 py-3.5 shadow-xs flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Collection-to-Billing Ratio
          </p>
          <p className="text-base font-bold text-slate-900 dark:text-slate-100 mt-0.5 tabular-nums">
            {strip.collectionToBillingPct.toFixed(1)}%
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
            {formatINR(strip.collectionsInPeriod)} collected in range
          </p>
        </div>
        <span className="w-9 h-9 rounded-lg bg-emerald-50 border border-emerald-200/80 dark:bg-[#141e33] dark:border-slate-700 flex items-center justify-center text-emerald-600 dark:text-emerald-400 shrink-0">
          <Percent className="w-4 h-4" />
        </span>
      </div>

      {/* Active Ordering Partners */}
      <div className="bg-white dark:bg-[#0e1525] rounded-xl border border-slate-200 dark:border-slate-800 px-4 py-3.5 shadow-xs flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Active Ordering Partners
          </p>
          <p className="text-base font-bold text-slate-900 dark:text-slate-100 mt-0.5 tabular-nums">
            {strip.activePartnersCount} / {strip.totalPartnersCount}
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
            {strip.totalPartnersCount > 0
              ? `${Math.round((strip.activePartnersCount / strip.totalPartnersCount) * 100)}% billing MTD`
              : 'No partners in scope'}
          </p>
        </div>
        <span className="w-9 h-9 rounded-lg bg-indigo-50 border border-indigo-200/80 dark:bg-[#141e33] dark:border-slate-700 flex items-center justify-center text-indigo-600 dark:text-indigo-400 shrink-0">
          <Users className="w-4 h-4" />
        </span>
      </div>

      {/* Scheme / Free-Goods % */}
      <div className="bg-white dark:bg-[#0e1525] rounded-xl border border-slate-200 dark:border-slate-800 px-4 py-3.5 shadow-xs flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Scheme / Free-Goods %
          </p>
          <p className="text-base font-bold text-amber-700 dark:text-amber-300 mt-0.5 tabular-nums">
            {strip.schemePct.toFixed(1)}%
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
            {formatINR(strip.freeGoodsValue)} free-goods / promo value
          </p>
          {strip.freeGoodsValue === 0 && (
            <p className="text-[10px] text-slate-400 dark:text-slate-500 mt-0.5">
              (Synced from Marg ERP CN &amp; free-qty columns)
            </p>
          )}
        </div>
        <span className="w-9 h-9 rounded-lg bg-amber-50 border border-amber-200/80 dark:bg-[#141e33] dark:border-slate-700 flex items-center justify-center text-amber-600 dark:text-amber-400 shrink-0">
          <Gift className="w-4 h-4" />
        </span>
      </div>
    </div>
  );
}
