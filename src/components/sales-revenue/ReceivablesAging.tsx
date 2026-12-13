'use client';

import { useMemo } from 'react';
import { AlertCircle } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { computeReceivablesAgingBuckets } from '../../lib/commercialOverviewMetrics';
import { formatINR, formatLakhs, formatLakhsAxis } from '../../lib/currencyFormat';
import type { Customer } from '../../types';

const CHART_HEIGHT = 280;

const BUCKET_COLORS: Record<string, string> = {
  '0-30d': '#10B981',
  '31-60d': '#F59E0B',
  '61-90d': '#F97316',
  '90d+': '#EF4444',
};

export default function ReceivablesAging({ filteredCustomers }: { filteredCustomers?: Customer[] }) {
  const { customers: allCustomers, invoices, allPayments } = useApp();
  const scopedCustomers = filteredCustomers ?? allCustomers;

  const { buckets, maxVal, overdue90 } = useMemo(() => {
    const res = computeReceivablesAgingBuckets({
      scopedCustomers,
      invoices,
      payments: allPayments,
      cutoffEnd: new Date(),
    });
    const data = res.buckets.map((b) => ({
      label: b.key === '0-30d' ? 'Current (0–30d)' : b.key === '90d+' ? '90d+ Overdue' : b.label,
      value: b.amount,
      color: BUCKET_COLORS[b.key] || '#64748B',
    }));
    const highest = Math.max(...data.map((d) => d.value), 100000);
    const scaleMax = Math.ceil(highest / 400000) * 400000 || 2000000;
    const overdue90Amt = res.buckets.find((b) => b.key === '90d+')?.amount ?? 0;
    return { buckets: data, maxVal: scaleMax, overdue90: overdue90Amt };
  }, [scopedCustomers, invoices, allPayments]);

  const ticks = [1, 0.75, 0.5, 0.25, 0].map((f) => formatLakhsAxis(maxVal * f));

  return (
    <div className="bg-white dark:bg-slate-900 rounded-lg border border-border p-6 mt-6">
      <div className="flex items-start justify-between mb-6">
        <div>
          <h2 className="text-xl font-semibold text-foreground">Receivables Aging</h2>
          <p className="text-sm text-muted-foreground mt-1">
            FIFO invoice-to-payment aging buckets — reconciled with Dashboard &amp; Credit Risk
          </p>
        </div>
        <div className="flex items-center gap-2 text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 px-3 py-2 rounded">
          <AlertCircle className="w-4 h-4" />
          <span className="text-sm font-medium tabular-nums">{formatLakhs(overdue90)} overdue 90d+</span>
        </div>
      </div>

      <div className="flex gap-4 pb-8">
        <div className="flex flex-col justify-between pr-4" style={{ minWidth: '56px', height: `${CHART_HEIGHT}px` }}>
          {ticks.map((t, i) => (
            <span key={`${i}-${t}`} className="text-xs text-muted-foreground font-medium tabular-nums">
              {t}
            </span>
          ))}
        </div>

        <div className="flex-1 relative" style={{ height: `${CHART_HEIGHT}px` }}>
          <div className="absolute inset-0 bg-muted/40 rounded-lg">
            <div className="absolute w-full h-full flex flex-col justify-between pointer-events-none">
              <div className="border-t border-border"></div>
              <div className="border-t border-border"></div>
              <div className="border-t border-border"></div>
              <div className="border-t border-border"></div>
              <div className="border-t border-border"></div>
            </div>
          </div>

          <div className="absolute inset-0 flex items-end justify-around px-4 gap-8 py-0">
            {buckets.map((item) => {
              const heightPercent = Math.min(100, Math.max(0, (item.value / maxVal) * 100));

              return (
                <div key={item.label} className="relative flex flex-col items-center justify-end flex-1 h-full">
                  <div
                    className="w-full rounded-t-md transition-all hover:shadow-md"
                    style={{
                      backgroundColor: item.color,
                      height: `${heightPercent}%`,
                      minHeight: item.value > 0 ? '6px' : '2px',
                      maxWidth: '120px',
                    }}
                    title={`${item.label}: ${formatINR(item.value)}`}
                  />
                  <span className="absolute -bottom-7 text-xs text-muted-foreground text-center font-medium whitespace-nowrap">
                    {item.label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
