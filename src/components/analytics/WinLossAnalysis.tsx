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

      <div className="flex-1 min-h-[250px] relative">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={lossDrivers} layout="vertical" margin={{ top: 0, right: 30, left: 10, bottom: 0 }}>
            <XAxis type="number" hide allowDecimals={false} />
            <YAxis
              dataKey="reason"
              type="category"
              axisLine={false}
              tickLine={false}
              tick={{ fontSize: 12, fill: '#64748B' }}
              width={165}
            />
            <Tooltip
              cursor={{ fill: 'transparent' }}
              contentStyle={{
                borderRadius: '12px',
                border: '1px solid #e2e8f0',
                boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.1)',
              }}
              formatter={(value: any) => [`${value} Signals`, 'Partners / Remarks']}
            />
            <Bar
              dataKey="count"
              radius={[0, 4, 4, 0]}
              barSize={24}
              label={{ position: 'right', fill: '#64748B', fontSize: 12, fontWeight: 'bold' }}
            >
              {lossDrivers.map((entry, index) => (
                <Cell key={`cell-${index}`} fill={entry.color} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>

      <div className="mt-4 pt-4 border-t border-slate-100 dark:border-slate-800 flex justify-between items-center text-sm">
        <span className="text-slate-500 dark:text-slate-400 font-medium">
          Total Tracked Drop Signals:
        </span>
        <span className="font-bold text-rose-600 dark:text-rose-400 text-lg tabular-nums">
          {totalDropSignals}
        </span>
      </div>
    </div>
  );
};

export default WinLossAnalysis;
