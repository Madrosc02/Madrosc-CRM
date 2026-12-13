'use client';

import { useMemo } from 'react';
import { Clock, AlertCircle } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { computeReceivablesAgingBuckets } from '../../lib/commercialOverviewMetrics';
import { formatINR, formatLakhs } from '../../lib/currencyFormat';
import type { Customer } from '../../types';

const BUCKET_FILLS: Record<string, string> = {
  '0-30d': '#10B981',
  '31-60d': '#F59E0B',
  '61-90d': '#F97316',
  '90d+': '#DC2626',
};

export default function CollectionSummary({ filteredCustomers }: { filteredCustomers?: Customer[] }) {
  const { customers: allCustomers, invoices, allPayments } = useApp();
  const scopedCustomers = filteredCustomers ?? allCustomers;

  const { collectionData, totalOutstanding, overdue31Plus } = useMemo(() => {
    const res = computeReceivablesAgingBuckets({
      scopedCustomers,
      invoices,
      payments: allPayments,
      cutoffEnd: new Date(),
    });
    return {
      collectionData: res.buckets.map((b) => ({
        name: b.key === '0-30d' ? 'Current (0–30d)' : b.key === '90d+' ? '90d+ Overdue' : b.label,
        value: b.amount,
        fill: BUCKET_FILLS[b.key] || '#64748B',
        count: b.accountCount,
      })),
      totalOutstanding: res.totalOutstanding,
      overdue31Plus: res.overdue31Plus,
    };
  }, [scopedCustomers, invoices, allPayments]);

  const hasOverdue = overdue31Plus > 0;

  return (
    <div className="bg-card rounded-lg border border-border p-6">
      <h3 className="text-lg font-bold text-foreground mb-1">Collection Summary</h3>
      <p className="text-sm text-muted-foreground mb-6">Outstanding by FIFO invoice aging bucket</p>

      <div className="space-y-3 mb-6">
        {collectionData.map((item, index) => (
          <div key={index} className="flex items-center gap-3">
            <div className="flex items-center gap-2">
              <Clock className="w-5 h-5" style={{ color: item.fill }} />
              <div>
                <p className="text-sm font-medium text-foreground">{item.name}</p>
                <p className="text-xs text-muted-foreground">
                  {item.count} {item.count === 1 ? 'account' : 'accounts'}
                </p>
              </div>
            </div>
            <div className="ml-auto text-right">
              <p className="text-sm font-semibold text-foreground font-mono tabular-nums">
                {formatINR(item.value)}
              </p>
            </div>
          </div>
        ))}
      </div>

      <div className="pt-4 border-t border-border">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm text-muted-foreground">Total Outstanding</p>
            <p className="text-xl font-bold text-foreground tabular-nums">
              {formatLakhs(totalOutstanding)}
            </p>
          </div>
          {hasOverdue && (
            <div className="flex items-center gap-2 text-amber-600 dark:text-amber-400 text-sm font-medium">
              <AlertCircle className="w-4 h-4" />
              <span>{formatLakhs(overdue31Plus)} Overdue (31d+)</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
