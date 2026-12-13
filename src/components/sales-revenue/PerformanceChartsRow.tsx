'use client';

import React, { useMemo, useState } from 'react';
import {
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useApp } from '../../contexts/AppContext';
import {
  computeRevenueCollectionTrajectory,
  computeTherapeuticDivisionTotals,
} from '../../lib/analyticsHubEngine';
import { formatINR, formatLakhs, formatLakhsAxis } from '../../lib/currencyFormat';
import type { Customer } from '../../types';

interface PerformanceChartsRowProps {
  filteredCustomers?: Customer[];
}

const PerformanceChartsRow: React.FC<PerformanceChartsRowProps> = ({ filteredCustomers }) => {
  const {
    customers: allCustomers,
    sales,
    invoices,
    allPayments,
    products,
    userSettings,
    analyticsFilters,
  } = useApp();
  const scopedCustomers = filteredCustomers ?? allCustomers;

  const monthlyData = useMemo(
    () =>
      computeRevenueCollectionTrajectory({
        allCustomers,
        scopedCustomers,
        sales,
        invoices,
        payments: allPayments,
        userSettings,
        dateRange: analyticsFilters.dateRange,
        mode: 'monthly',
      }),
    [allCustomers, scopedCustomers, sales, invoices, allPayments, userSettings, analyticsFilters.dateRange],
  );

  const nonZeroMonthsCount = useMemo(
    () => monthlyData.points.filter((p) => p.billed > 0 || p.collected > 0).length,
    [monthlyData.points],
  );

  const [trajectoryMode, setTrajectoryMode] = useState<'auto' | 'daily' | 'monthly'>('auto');
  const effectiveMode: 'daily' | 'monthly' =
    trajectoryMode === 'auto' ? (nonZeroMonthsCount < 3 ? 'daily' : 'monthly') : trajectoryMode;

  const dailyData = useMemo(
    () =>
      computeRevenueCollectionTrajectory({
        allCustomers,
        scopedCustomers,
        sales,
        invoices,
        payments: allPayments,
        userSettings,
        dateRange: analyticsFilters.dateRange,
        mode: 'daily',
      }),
    [allCustomers, scopedCustomers, sales, invoices, allPayments, userSettings, analyticsFilters.dateRange],
  );

  const chartSeries = effectiveMode === 'daily' ? dailyData : monthlyData;

  const divisionMix = useMemo(
    () =>
      computeTherapeuticDivisionTotals({
        customers: scopedCustomers,
        invoices,
        payments: allPayments,
        products,
        monthlyTarget: userSettings?.monthlyRevenueTarget,
      }),
    [scopedCustomers, invoices, allPayments, products, userSettings?.monthlyRevenueTarget],
  );

  const [activeSliceIdx, setActiveSliceIdx] = useState<number | null>(null);
  const focusedSlice =
    activeSliceIdx !== null && divisionMix.slices[activeSliceIdx]
      ? divisionMix.slices[activeSliceIdx]
      : null;

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
      {/* Left (~65% width): Revenue vs. Cash Collection & Quota Trajectory */}
      <div className="xl:col-span-8 bg-card rounded-xl border border-border p-5 shadow-xs flex flex-col">
        <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
          <div>
            <h3 className="text-base font-bold text-foreground">
              Revenue vs. Cash Collection &amp; Quota Trajectory
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              {effectiveMode === 'daily'
                ? 'Cumulative MTD billed dispatch vs. cash collections & daily quota curve'
                : '6-month billed dispatch vs. cash collections against monthly target'}
            </p>
          </div>

          <div className="flex items-center gap-3">
            <div className="inline-flex bg-slate-100 dark:bg-slate-800/80 p-1 rounded-lg border border-slate-200/70 dark:border-slate-700/70">
              <button
                type="button"
                onClick={() => setTrajectoryMode('daily')}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-all cursor-pointer ${
                  effectiveMode === 'daily'
                    ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-300 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-foreground'
                }`}
              >
                Daily MTD
              </button>
              <button
                type="button"
                onClick={() => setTrajectoryMode('monthly')}
                className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-all cursor-pointer ${
                  effectiveMode === 'monthly'
                    ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-300 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-foreground'
                }`}
              >
                6-Month
              </button>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-3 mb-4">
          <div className="rounded-lg bg-slate-50/80 dark:bg-slate-900/60 border border-border px-3 py-2">
            <p className="text-[11px] font-semibold text-muted-foreground uppercase">Billed Revenue</p>
            <p className="text-sm font-bold text-foreground tabular-nums mt-0.5">
              {formatLakhs(chartSeries.totalBilled)}
            </p>
          </div>
          <div className="rounded-lg bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200/60 dark:border-emerald-900/50 px-3 py-2">
            <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 uppercase">
              Cash Collected
            </p>
            <p className="text-sm font-bold text-emerald-800 dark:text-emerald-200 tabular-nums mt-0.5">
              {formatLakhs(chartSeries.totalCollected)}
            </p>
          </div>
          <div className="rounded-lg bg-indigo-50/70 dark:bg-indigo-950/25 border border-indigo-200/60 dark:border-indigo-900/50 px-3 py-2">
            <p className="text-[11px] font-semibold text-indigo-700 dark:text-indigo-300 uppercase">
              Monthly Quota
            </p>
            <p className="text-sm font-bold text-indigo-800 dark:text-indigo-200 tabular-nums mt-0.5">
              {formatLakhs(chartSeries.monthlyTarget)}
            </p>
          </div>
        </div>

        <div className="w-full h-[270px]">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart
              data={chartSeries.points}
              margin={{ top: 14, right: 22, left: 6, bottom: 4 }}
            >
              <defs>
                <linearGradient id="perfBilledBar" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#6366f1" stopOpacity={0.92} />
                  <stop offset="100%" stopColor="#818cf8" stopOpacity={0.45} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(148,163,184,0.22)" />
              <XAxis
                dataKey="label"
                tick={{ fontSize: 11, fill: '#94a3b8' }}
                axisLine={false}
                tickLine={false}
                interval="preserveStartEnd"
                minTickGap={16}
                padding={{ left: 6, right: 14 }}
              />
              <YAxis
                tick={{ fontSize: 11, fill: '#94a3b8' }}
                axisLine={false}
                tickLine={false}
                tickFormatter={(v) => formatLakhsAxis(Number(v) || 0)}
                domain={[0, (dataMax: number) => Math.ceil((dataMax || 100000) * 1.15)]}
                width={54}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#0f172a',
                  borderColor: '#334155',
                  borderRadius: '10px',
                  color: '#f8fafc',
                  fontSize: '12px',
                }}
                formatter={(value, name) => [formatINR(Number(value) || 0), String(name ?? '')]}
              />
              <Legend wrapperStyle={{ fontSize: '12px', paddingTop: '6px' }} />
              <Bar
                dataKey="billed"
                name="Billed Revenue"
                fill="url(#perfBilledBar)"
                radius={[4, 4, 0, 0]}
                maxBarSize={26}
              />
              <Line
                type="monotone"
                dataKey="collected"
                name="Cash Collected"
                stroke="#10b981"
                strokeWidth={2.5}
                dot={false}
                activeDot={{ r: 4 }}
              />
              <Line
                type="monotone"
                dataKey="target"
                name="Quota Trajectory"
                stroke="#f59e0b"
                strokeWidth={2}
                strokeDasharray="5 4"
                dot={false}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Right (~35% width): Therapeutic Division Mix Donut */}
      <div className="xl:col-span-4 bg-card rounded-xl border border-border p-5 shadow-xs flex flex-col justify-between">
        <div>
          <h3 className="text-base font-bold text-foreground">Therapeutic Division Mix</h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            Billed revenue split across PCD divisions
          </p>
        </div>

        <div className="relative h-[205px] w-full my-2 flex items-center justify-center">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={divisionMix.slices}
                dataKey="amount"
                nameKey="division"
                cx="50%"
                cy="50%"
                innerRadius="60%"
                outerRadius="86%"
                paddingAngle={2}
                onMouseEnter={(_, idx) => setActiveSliceIdx(idx)}
                onMouseLeave={() => setActiveSliceIdx(null)}
              >
                {divisionMix.slices.map((slice, idx) => (
                  <Cell
                    key={slice.division}
                    fill={slice.color}
                    stroke="transparent"
                    opacity={activeSliceIdx === null || activeSliceIdx === idx ? 1 : 0.45}
                  />
                ))}
              </Pie>
              <Tooltip
                contentStyle={{
                  backgroundColor: '#0f172a',
                  borderColor: '#334155',
                  borderRadius: '10px',
                  color: '#f8fafc',
                  fontSize: '12px',
                }}
                formatter={(value, name) => [formatINR(Number(value) || 0), String(name ?? '')]}
              />
            </PieChart>
          </ResponsiveContainer>

          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-6">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              {focusedSlice ? focusedSlice.division : 'Total Revenue'}
            </span>
            <span className="text-lg font-extrabold text-foreground tabular-nums mt-0.5">
              {formatLakhs(focusedSlice ? focusedSlice.amount : divisionMix.totalRevenue)}
            </span>
            {focusedSlice && (
              <span className="text-[11px] font-semibold text-indigo-500 tabular-nums">
                {focusedSlice.sharePct.toFixed(1)}% share
              </span>
            )}
          </div>
        </div>

        {/* Color-Coded Legend with exact ₹ and % share */}
        <div className="space-y-1.5 max-h-[145px] overflow-y-auto pr-1">
          {divisionMix.slices.map((slice, idx) => (
            <div
              key={slice.division}
              onMouseEnter={() => setActiveSliceIdx(idx)}
              onMouseLeave={() => setActiveSliceIdx(null)}
              className="flex items-center justify-between gap-2 px-2 py-1 rounded-md hover:bg-muted/60 transition-colors text-xs cursor-default"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: slice.color }}
                />
                <span className="font-medium text-foreground truncate">{slice.division}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0 tabular-nums">
                <span className="font-mono font-semibold text-foreground">
                  {formatINR(slice.amount)}
                </span>
                <span className="text-[11px] text-muted-foreground w-10 text-right">
                  {slice.sharePct.toFixed(1)}%
                </span>
              </div>
            </div>
          ))}
          {divisionMix.slices.length === 0 && (
            <p className="text-xs text-center text-muted-foreground py-4">
              No therapeutic division billing recorded in scope.
            </p>
          )}
        </div>
      </div>
    </div>
  );
};

export default PerformanceChartsRow;
