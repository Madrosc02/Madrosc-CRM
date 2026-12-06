'use client';

import React, { useMemo } from 'react';
import { Clock, AlertCircle } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';

export default function CollectionSummary() {
  const { customers } = useApp();

  const { collectionData, totalOutstanding } = useMemo(() => {
    const buckets = [
      { name: 'Current (0-30d)', value: 0, fill: '#10B981', count: 0 },
      { name: '30-60d', value: 0, fill: '#F59E0B', count: 0 },
      { name: '60-90d', value: 0, fill: '#EF5350', count: 0 },
      { name: '90d+ Overdue', value: 0, fill: '#DC2626', count: 0 }
    ];

    let total = 0;
    customers.forEach(c => {
      const bal = Math.max(0, c.outstandingBalance || 0);
      if (bal === 0) return;
      total += bal;
      const days = c.daysSinceLastOrder ?? 0;
      const idx = days <= 30 ? 0 : days <= 60 ? 1 : days <= 90 ? 2 : 3;
      buckets[idx].value += bal / 100000;
      buckets[idx].count += 1;
    });

    return { collectionData: buckets, totalOutstanding: total / 100000 };
  }, [customers]);

  const hasOverdue = collectionData[3].value > 0;

  return (
    <div className="bg-card rounded-lg border border-border p-6">
      <h3 className="text-lg font-bold text-foreground mb-1">Collection Summary</h3>
      <p className="text-sm text-muted-foreground mb-6">Outstanding by aging bucket</p>

      <div className="space-y-3 mb-6">
        {collectionData.map((item, index) => (
          <div key={index} className="flex items-center gap-3">
            <div className="flex items-center gap-2">
              <Clock className="w-5 h-5" style={{ color: item.fill }} />
              <div>
                <p className="text-sm font-medium text-foreground">{item.name}</p>
                <p className="text-xs text-muted-foreground">{item.count} {item.count === 1 ? 'account' : 'accounts'}</p>
              </div>
            </div>
            <div className="ml-auto text-right">
              <p className="text-sm font-semibold text-foreground">₹{item.value.toFixed(2)}L</p>
            </div>
          </div>
        ))}
      </div>

      <div className="pt-4 border-t border-border">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm text-muted-foreground">Total Outstanding</p>
            <p className="text-xl font-bold text-foreground">₹{totalOutstanding.toFixed(2)}L</p>
          </div>
          {hasOverdue && (
            <div className="flex items-center gap-2 text-orange-600 text-sm">
              <AlertCircle className="w-4 h-4" />
              <span>Needs Follow-up</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
