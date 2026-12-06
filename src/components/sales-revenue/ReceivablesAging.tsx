'use client';

import React, { useMemo } from 'react';
import { AlertCircle } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';

const CHART_HEIGHT = 280;

export default function ReceivablesAging() {
  const { customers } = useApp();

  const { buckets, maxValLakhs, overdue90Lakhs } = useMemo(() => {
    const totals = { b0: 0, b30: 0, b60: 0, b90: 0 };
    customers.forEach(c => {
      const bal = Math.max(0, c.outstandingBalance || 0);
      if (bal === 0) return;
      const days = c.daysSinceLastOrder ?? 0;
      if (days <= 30) totals.b0 += bal;
      else if (days <= 60) totals.b30 += bal;
      else if (days <= 90) totals.b60 += bal;
      else totals.b90 += bal;
    });

    const toLakhs = (v: number) => v / 100000;
    const data = [
      { label: 'Current (0-30d)', value: toLakhs(totals.b0), color: '#10B981' },
      { label: '30-60d', value: toLakhs(totals.b30), color: '#FFA500' },
      { label: '60-90d', value: toLakhs(totals.b60), color: '#FF7F50' },
      { label: '90d+ Overdue', value: toLakhs(totals.b90), color: '#FF4444' }
    ];
    const highest = Math.max(...data.map(d => d.value), 1);
    const scaleMax = Math.ceil(highest / 4) * 4 || 20;
    return { buckets: data, maxValLakhs: scaleMax, overdue90Lakhs: toLakhs(totals.b90) };
  }, [customers]);

  const ticks = [1, 0.75, 0.5, 0.25, 0].map(f => `₹${(maxValLakhs * f).toFixed(maxValLakhs < 4 ? 1 : 0)}L`);

  return (
    <div className="bg-white rounded-lg border border-gray-200 p-6 mt-6">
      {/* Header Section */}
      <div className="flex items-start justify-between mb-6">
        <div>
          <h2 className="text-xl font-semibold text-gray-900">Receivables Aging</h2>
          <p className="text-sm text-gray-500 mt-1">Outstanding payment buckets — critical for cash flow management</p>
        </div>
        <div className="flex items-center gap-2 text-orange-600 bg-orange-50 px-3 py-2 rounded">
          <AlertCircle className="w-4 h-4" />
          <span className="text-sm font-medium">₹{overdue90Lakhs.toFixed(1)}L overdue 90d+</span>
        </div>
      </div>

      {/* Chart Container */}
      <div className="flex gap-4 pb-8">
        {/* Y-Axis Labels aligned to CHART_HEIGHT */}
        <div className="flex flex-col justify-between pr-4" style={{ minWidth: '50px', height: `${CHART_HEIGHT}px` }}>
          {ticks.map(t => (
            <span key={t} className="text-xs text-gray-500 font-medium">{t}</span>
          ))}
        </div>

        {/* Chart Area */}
        <div className="flex-1 relative" style={{ height: `${CHART_HEIGHT}px` }}>
          {/* Background Grid */}
          <div className="absolute inset-0 bg-gray-50 rounded-lg">
            <div className="absolute w-full h-full flex flex-col justify-between pointer-events-none">
              <div className="border-t border-gray-200"></div>
              <div className="border-t border-gray-200"></div>
              <div className="border-t border-gray-200"></div>
              <div className="border-t border-gray-200"></div>
              <div className="border-t border-gray-200"></div>
            </div>
          </div>

          {/* Bars Container */}
          <div className="absolute inset-0 flex items-end justify-around px-4 gap-8 py-0">
            {buckets.map((item) => {
              const heightPercent = Math.min(100, Math.max(0, (item.value / maxValLakhs) * 100));

              return (
                <div key={item.label} className="relative flex flex-col items-center justify-end flex-1 h-full">
                  <div
                    className="w-full rounded-t-md transition-all hover:shadow-md"
                    style={{
                      backgroundColor: item.color,
                      height: `${heightPercent}%`,
                      minHeight: item.value > 0 ? '6px' : '2px',
                      maxWidth: '120px'
                    }}
                    title={`${item.label}: ₹${item.value.toFixed(2)}L`}
                  />
                  <span className="absolute -bottom-7 text-xs text-gray-600 text-center font-medium whitespace-nowrap">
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
