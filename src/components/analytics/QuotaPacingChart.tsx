import React, { useMemo } from 'react';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  ReferenceLine,
} from 'recharts';
import { useApp } from '../../contexts/AppContext';
import {
  buildQuotaPacingSummary,
  computeUnifiedPeriodMetrics,
} from '../../lib/analyticsHubEngine';
import { formatINR, formatLakhs, formatLakhsAxis } from '../../lib/currencyFormat';
import type { Customer } from '../../types';

interface QuotaPacingChartProps {
  filteredCustomers?: Customer[];
}

const QUOTA_FIXED_TICKS = [0, 2_000_000, 4_000_000, 6_000_000, 8_000_000];

const QuotaPacingChart: React.FC<QuotaPacingChartProps> = ({ filteredCustomers }) => {
  const { customers: allCustomers, sales, invoices, userSettings, analyticsFilters } = useApp();
  const scopedCustomers = filteredCustomers ?? allCustomers;

  const pacing = useMemo(() => {
    const unified = computeUnifiedPeriodMetrics({
      allCustomers,
      scopedCustomers,
      sales,
      invoices,
      userSettings,
      dateRange: analyticsFilters.dateRange,
    });
    return buildQuotaPacingSummary({
      scopedCustomers,
      sales,
      invoices,
      monthlyTarget: unified.monthlyTarget,
      mtdBilledRevenue: unified.mtdBilledRevenue,
    });
  }, [allCustomers, scopedCustomers, sales, invoices, userSettings, analyticsFilters.dateRange]);

  const { yAxisMax, yAxisTicks } = useMemo(() => {
    const maxPoint = pacing.points.reduce(
      (m, p) => Math.max(m, p.actual ?? 0, p.projected ?? 0, p.target ?? 0),
      pacing.monthlyTarget || 0,
    );
    if (maxPoint <= 8_000_000) {
      return { yAxisMax: 8_000_000, yAxisTicks: QUOTA_FIXED_TICKS };
    }
    const step = Math.ceil(maxPoint / 4 / 2_000_000) * 2_000_000;
    return {
      yAxisMax: step * 4,
      yAxisTicks: [0, step, step * 2, step * 3, step * 4],
    };
  }, [pacing]);

  return (
    <div className="bg-white dark:bg-[#0e1525] rounded-xl border border-slate-200 dark:border-slate-800 p-6 shadow-xs h-full flex flex-col">
      <div className="flex flex-wrap justify-between items-start gap-3 mb-6">
        <div>
          <h3 className="text-lg font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2">
            Quota Pacing &amp; Run-Rate
            <span className="bg-indigo-100 text-indigo-700 dark:bg-indigo-900 dark:text-indigo-300 text-[10px] px-2 py-0.5 rounded-full uppercase font-bold tracking-wider">
              PCD Seasonal
            </span>
          </h3>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Day {pacing.currentDay} of {pacing.daysInMonth} cumulative billing vs. end-of-month run-rate
          </p>
        </div>
        <div className="text-right">
          <div className="text-2xl font-black text-slate-800 dark:text-slate-100 tabular-nums">
            {formatLakhs(pacing.currentBilled)}{' '}
            <span className="text-sm text-slate-400 font-medium">
              / {formatLakhs(pacing.monthlyTarget)}
            </span>
          </div>
          <div
            className={`text-sm font-bold tabular-nums ${
              pacing.isProjectedToHit ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'
            }`}
          >
            Projected: {formatLakhs(pacing.projectedEnd)}
          </div>
        </div>
      </div>

      <div className="flex-1 min-h-[260px] relative">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={pacing.points} margin={{ top: 20, right: 28, left: 4, bottom: 8 }}>
            <defs>
              <linearGradient id="colorActual" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#6366F1" stopOpacity={0.3} />
                <stop offset="95%" stopColor="#6366F1" stopOpacity={0} />
              </linearGradient>
              <linearGradient id="colorProjected" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#F59E0B" stopOpacity={0.3} />
                <stop offset="95%" stopColor="#F59E0B" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" opacity={0.5} />
            <XAxis
              dataKey="day"
              tick={{ fontSize: 10, fill: '#64748B' }}
              axisLine={false}
              tickLine={false}
              interval="preserveStartEnd"
              minTickGap={24}
              padding={{ left: 8, right: 20 }}
            />
            <YAxis
              domain={[0, yAxisMax]}
              ticks={yAxisTicks}
              tick={{ fontSize: 10, fill: '#64748B' }}
              axisLine={false}
              tickLine={false}
              tickFormatter={(val) => formatLakhsAxis(Number(val))}
            />
            <Tooltip
              contentStyle={{
                borderRadius: '12px',
                border: '1px solid #e2e8f0',
                boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.1)',
              }}
              labelStyle={{ color: '#64748B', fontWeight: 'bold', marginBottom: '4px' }}
              formatter={(value: any, name: any) => [
                formatINR(Number(value) || 0),
                name === 'actual'
                  ? 'Billed MTD'
                  : name === 'projected'
                    ? 'Projected Run-Rate'
                    : 'Seasonal Target',
              ]}
            />
            <ReferenceLine
              y={pacing.monthlyTarget}
              label={{
                position: 'top',
                value: `Target ${formatLakhs(pacing.monthlyTarget)}`,
                fill: '#64748B',
                fontSize: 10,
                fontWeight: 'bold',
              }}
              stroke="#94A3B8"
              strokeDasharray="3 3"
            />
            <ReferenceLine x={`Day ${pacing.currentDay}`} stroke="#CBD5E1" />

            <Area
              type="monotone"
              dataKey="target"
              stroke="#94A3B8"
              strokeWidth={2}
              strokeDasharray="5 5"
              fill="none"
            />
            <Area
              type="monotone"
              dataKey="actual"
              stroke="#6366F1"
              strokeWidth={3}
              fillOpacity={1}
              fill="url(#colorActual)"
            />
            <Area
              type="monotone"
              dataKey="projected"
              stroke="#F59E0B"
              strokeWidth={3}
              strokeDasharray="4 4"
              fillOpacity={1}
              fill="url(#colorProjected)"
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-4">
        <div className="bg-slate-50 dark:bg-slate-800/50 p-3 rounded-lg border border-slate-100 dark:border-slate-800">
          <div className="text-[10px] uppercase font-bold text-slate-500 mb-1">
            Current Run Rate
          </div>
          <div className="text-lg font-bold text-indigo-600 dark:text-indigo-400 tabular-nums">
            {formatINR(pacing.currentDailyRunRate)}{' '}
            <span className="text-xs text-slate-400 font-medium">/day</span>
          </div>
        </div>
        <div className="bg-amber-50 dark:bg-amber-900/10 p-3 rounded-lg border border-amber-100 dark:border-amber-900/30">
          <div className="text-[10px] uppercase font-bold text-amber-600 dark:text-amber-500 mb-1">
            Required Run Rate
          </div>
          <div className="text-lg font-bold text-amber-700 dark:text-amber-400 tabular-nums">
            {formatINR(pacing.requiredDailyRunRate)}{' '}
            <span className="text-xs text-amber-500/70 font-medium">/day</span>
          </div>
        </div>
      </div>
    </div>
  );
};

export default QuotaPacingChart;
