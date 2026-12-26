import React, { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  LineChart,
  Line,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';
import { useApp } from '../../contexts/AppContext';
import { RevenueData } from '../../hooks/useAnalyticsData';
import {
  buildQuotaPacingSummary,
  computeUnifiedPeriodMetrics,
} from '../../lib/analyticsHubEngine';
import { formatINR, formatLakhsAxis } from '../../lib/currencyFormat';
import type { Customer } from '../../types';

interface RevenueChartProps {
  data: RevenueData[];
  filteredCustomers?: Customer[];
}

const REVENUE_FIXED_TICKS = [0, 1_000_000, 2_000_000, 3_000_000, 4_000_000];

const RevenueChart: React.FC<RevenueChartProps> = ({ data, filteredCustomers }) => {
  const [chartType, setChartType] = useState<'line' | 'bar'>('line');
  const { customers: allCustomers, sales, invoices, userSettings, analyticsFilters } = useApp();
  const scopedCustomers = filteredCustomers ?? allCustomers;

  const populatedMonthsCount = useMemo(
    () => data.filter((d) => (Number(d.actual) || 0) > 0).length,
    [data],
  );
  const shouldAutoUseDailyPacing = populatedMonthsCount < 3;
  const [viewOverride, setViewOverride] = useState<'auto' | 'daily' | 'monthly'>('auto');
  const isDailyMode =
    viewOverride === 'daily' || (viewOverride === 'auto' && shouldAutoUseDailyPacing);

  const dailySeries = useMemo(() => {
    const unified = computeUnifiedPeriodMetrics({
      allCustomers,
      scopedCustomers,
      sales,
      invoices,
      userSettings,
      dateRange: analyticsFilters.dateRange,
    });
    const pacing = buildQuotaPacingSummary({
      scopedCustomers,
      sales,
      invoices,
      monthlyTarget: unified.monthlyTarget,
      mtdBilledRevenue: unified.mtdBilledRevenue,
    });
    return pacing.points
      .filter((p) => p.dayNum <= pacing.currentDay)
      .map((p) => ({
        label: p.day,
        actual: p.actual ?? 0,
        target: p.target,
      }));
  }, [allCustomers, scopedCustomers, sales, invoices, userSettings, analyticsFilters.dateRange]);

  const chartSeries = useMemo(() => {
    if (isDailyMode) return dailySeries;
    return data.map((d) => ({
      label: d.month,
      actual: d.actual,
      target: d.target,
    }));
  }, [isDailyMode, dailySeries, data]);

  const { yAxisMax, yAxisTicks } = useMemo(() => {
    const maxVal = chartSeries.reduce(
      (m, p) => Math.max(m, Number(p.actual) || 0, Number(p.target) || 0),
      0,
    );
    if (maxVal <= 4_000_000) {
      return { yAxisMax: 4_000_000, yAxisTicks: REVENUE_FIXED_TICKS };
    }
    const step = Math.ceil(maxVal / 4 / 1_000_000) * 1_000_000;
    return {
      yAxisMax: step * 4,
      yAxisTicks: [0, step, step * 2, step * 3, step * 4],
    };
  }, [chartSeries]);

  const actualLabel = isDailyMode ? 'Cumulative Billed MTD' : 'Billed Revenue';
  const targetLabel = isDailyMode ? 'Seasonal Target Pacing' : 'Monthly Target';

  return (
    <div className="bg-white dark:bg-[#0e1525] rounded-xl border border-slate-200 dark:border-slate-800 p-6 shadow-xs h-full flex flex-col">
      <div className="flex flex-wrap items-start justify-between gap-3 mb-5">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">Revenue Overview</h3>
            <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-blue-50 text-blue-700 border border-blue-200/80 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800/50">
              {isDailyMode ? 'Daily Cumulative MTD Pacing' : 'Monthly Trend'}
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {isDailyMode
              ? 'Auto-switched to Daily Cumulative MTD Pacing (<3 historical months populated)'
              : 'Actual billed revenue vs. authoritative monthly target'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {shouldAutoUseDailyPacing && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setViewOverride((prev) => (prev === 'monthly' ? 'daily' : 'monthly'))}
              className="text-xs text-slate-600 dark:text-slate-300"
            >
              {isDailyMode ? 'Monthly' : 'Daily MTD'}
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            onClick={() => setChartType('line')}
            className={`text-xs ${chartType === 'line' ? 'border-blue-600 text-blue-600 bg-blue-50/70 hover:bg-blue-50' : 'text-slate-500'}`}
          >
            Trend
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setChartType('bar')}
            className={`text-xs ${chartType === 'bar' ? 'border-blue-600 text-blue-600 bg-blue-50/70 hover:bg-blue-50' : 'text-slate-500'}`}
          >
            Bars
          </Button>
        </div>
      </div>

      <div className="flex items-center gap-6 mb-5">
        <div className="flex items-center gap-2">
          <div className="w-3 h-3 bg-blue-600 rounded-full"></div>
          <span className="text-xs font-medium text-slate-600 dark:text-slate-300">{actualLabel}</span>
        </div>
        <div className="flex items-center gap-2">
          <div className="w-3 h-3 bg-slate-300 dark:bg-slate-600 rounded-full"></div>
          <span className="text-xs font-medium text-slate-600 dark:text-slate-300">{targetLabel}</span>
        </div>
      </div>

      <div className="flex-1 min-h-[250px] w-full">
        {chartSeries.length === 0 ? (
          <div className="h-[250px] flex items-center justify-center text-sm text-slate-400">
            No billed revenue recorded for this period yet.
          </div>
        ) : (
          <ResponsiveContainer width="100%" height={250}>
            {chartType === 'line' ? (
              <LineChart data={chartSeries} margin={{ top: 18, right: 28, left: 4, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis
                  dataKey="label"
                  stroke="#94a3b8"
                  style={{ fontSize: '11px' }}
                  interval={isDailyMode ? 'preserveStartEnd' : 0}
                  padding={{ left: 8, right: 18 }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  domain={[0, yAxisMax]}
                  ticks={yAxisTicks}
                  stroke="#94a3b8"
                  style={{ fontSize: '11px' }}
                  tickFormatter={(v) => formatLakhsAxis(Number(v))}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0f172a',
                    border: 'none',
                    borderRadius: '8px',
                    color: '#fff',
                  }}
                  formatter={(value: any, name: any) => [
                    value === null || value === undefined
                      ? 'No prior target'
                      : formatINR(Number(value) || 0),
                    name === 'actual' ? actualLabel : targetLabel,
                  ]}
                />
                <Line
                  type="monotone"
                  dataKey="actual"
                  stroke="#2563eb"
                  dot={{ fill: '#2563eb', r: isDailyMode ? 2.5 : 4 }}
                  activeDot={{ r: 5 }}
                  strokeWidth={2.5}
                />
                <Line
                  type="monotone"
                  dataKey="target"
                  stroke="#94a3b8"
                  dot={false}
                  connectNulls={false}
                  strokeDasharray="5 5"
                  strokeWidth={2}
                />
              </LineChart>
            ) : (
              <BarChart data={chartSeries} margin={{ top: 18, right: 28, left: 4, bottom: 8 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis
                  dataKey="label"
                  stroke="#94a3b8"
                  style={{ fontSize: '11px' }}
                  interval={isDailyMode ? 'preserveStartEnd' : 0}
                  padding={{ left: 8, right: 18 }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  domain={[0, yAxisMax]}
                  ticks={yAxisTicks}
                  stroke="#94a3b8"
                  style={{ fontSize: '11px' }}
                  tickFormatter={(v) => formatLakhsAxis(Number(v))}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: '#0f172a',
                    border: 'none',
                    borderRadius: '8px',
                    color: '#fff',
                  }}
                  cursor={{ fill: '#f1f5f9' }}
                  formatter={(value: any, name: any) => [
                    value === null || value === undefined
                      ? 'No prior target'
                      : formatINR(Number(value) || 0),
                    name === 'actual' ? actualLabel : targetLabel,
                  ]}
                />
                <Bar dataKey="actual" fill="#2563eb" radius={[4, 4, 0, 0]} />
                <Bar dataKey="target" fill="#cbd5e1" radius={[4, 4, 0, 0]} />
              </BarChart>
            )}
          </ResponsiveContainer>
        )}
      </div>
    </div>
  );
};

export default RevenueChart;
