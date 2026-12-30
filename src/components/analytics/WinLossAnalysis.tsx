import React, { useMemo } from 'react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell } from 'recharts';
import { AlertTriangle } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import {
  computePcdPipelineAndDrivers,
  computeUnifiedPeriodMetrics,
} from '../../lib/analyticsHubEngine';
import type { Customer } from '../../types';

interface WinLossAnalysisProps {
  filteredCustomers?: Customer[];
}

const WinLossAnalysis: React.FC<WinLossAnalysisProps> = ({ filteredCustomers }) => {
  const { customers: allCustomers, sales, invoices, quotes, remarks, userSettings, analyticsFilters } =
    useApp();
  const scopedCustomers = filteredCustomers ?? allCustomers;

  const { lossDrivers, totalDropSignals } = useMemo(() => {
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

  return (
    <div className="card-base p-6 bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 h-full flex flex-col">
      <div className="flex justify-between items-start mb-6">
        <div>
          <h3 className="text-lg font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
            PCD Order Drop &amp; Loss Drivers
          </h3>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Active pharma indent blockers across partner tags, credit holds &amp; call logs
          </p>
        </div>
        <div className="w-10 h-10 rounded-xl bg-rose-50 dark:bg-rose-900/30 flex items-center justify-center text-rose-500">
          <AlertTriangle className="w-5 h-5" />
        </div>
      </div>

      <div className="h-[260px] w-full relative">
        {lossDrivers.length === 0 ? (
          <div className="flex h-full items-center justify-center rounded-xl border border-dashed border-slate-200 dark:border-slate-800 text-xs text-slate-500">
            No order-drop signals logged yet.
          </div>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={lossDrivers} layout="vertical" margin={{ top: 4, right: 36, left: 10, bottom: 4 }}>
              <XAxis type="number" hide allowDecimals={false} domain={[0, Math.max(1, ...lossDrivers.map((d) => d.count))]} />
              <YAxis
                dataKey="reason"
                type="category"
                axisLine={false}
                tickLine={false}
                tick={{ fontSize: 12, fill: '#64748B', fontWeight: 500 }}
                width={175}
              />
              <Tooltip
                cursor={{ fill: 'rgba(148, 163, 184, 0.08)' }}
                contentStyle={{
                  borderRadius: '10px',
                  border: '1px solid #e2e8f0',
                  boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.1)',
                  fontSize: '12px',
                }}
                formatter={(value: any) => [`${value} Signal${Number(value) === 1 ? '' : 's'}`, 'Partners / Remarks']}
              />
              <Bar
                dataKey="count"
                radius={[0, 6, 6, 0]}
                barSize={24}
                background={{ fill: 'rgba(148, 163, 184, 0.14)', radius: 6 }}
                label={{ position: 'right', fill: '#475569', fontSize: 12, fontWeight: 700 }}
              >
                {lossDrivers.map((entry, index) => (
                  <Cell key={`cell-${index}`} fill={entry.count > 0 ? entry.color : '#CBD5E1'} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>

      <div className="mt-4 pt-3.5 border-t border-slate-100 dark:border-slate-800 flex flex-wrap justify-between items-center gap-2 text-xs">
        <span className="text-slate-500 dark:text-slate-400">
          {totalDropSignals === 0
            ? 'Clean pipeline — zero active order blockers flagged.'
            : 'Signals aggregated from Credit Hold flags, GapReason tags & call remarks.'}
        </span>
        <div className="inline-flex items-center gap-2 tabular-nums">
          <span className="text-slate-500 dark:text-slate-400 font-medium">Total Signals:</span>
          <span className="font-bold text-rose-600 dark:text-rose-400 text-base">{totalDropSignals}</span>
        </div>
      </div>
    </div>
  );
};

export default WinLossAnalysis;
