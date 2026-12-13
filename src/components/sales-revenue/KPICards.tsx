'use client';

import { useMemo } from 'react';
import { TrendingUp, Target, Activity, Package, Users } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import {
  computeRevenueCollectionTrajectory,
  computeUnifiedPeriodMetrics,
} from '../../lib/analyticsHubEngine';
import { computeReceivablesAgingBuckets } from '../../lib/commercialOverviewMetrics';
import { formatINR, formatLakhs } from '../../lib/currencyFormat';
import type { Customer } from '../../types';

export interface KPICardsProps {
  dateRange: { from: string; to: string };
  filteredCustomers?: Customer[];
}

export default function KPICards({ dateRange, filteredCustomers }: KPICardsProps) {
  const { sales, customers: allCustomers, invoices, allPayments, userSettings } = useApp();
  const scopedCustomers = filteredCustomers ?? allCustomers;

  const metrics = useMemo(() => {
    const unified = computeUnifiedPeriodMetrics({
      allCustomers,
      scopedCustomers,
      sales,
      invoices,
      userSettings,
      dateRange: { start: dateRange.from, end: dateRange.to },
    });

    const trajectory = computeRevenueCollectionTrajectory({
      allCustomers,
      scopedCustomers,
      sales,
      invoices,
      payments: allPayments,
      userSettings,
      dateRange: { start: dateRange.from, end: dateRange.to },
      mode: 'daily',
    });

    const aging = computeReceivablesAgingBuckets({
      scopedCustomers,
      invoices,
      payments: allPayments,
      cutoffEnd: new Date(),
    });

    const scopedIds = new Set(scopedCustomers.map((c) => c.id));
    const ticketBars = invoices
      .filter((inv) => scopedIds.has(inv.customerId) && Number(inv.totalAmount) > 0)
      .slice(-8)
      .map((inv) => Number(inv.totalAmount) || 0);

    if (ticketBars.length === 0) {
      const fallback = scopedCustomers
        .filter((c) => (c.salesThisMonth || 0) > 0)
        .slice(0, 8)
        .map((c) => Number(c.salesThisMonth) || 0);
      ticketBars.push(...(fallback.length > 0 ? fallback : [0, 0, 0, 0, 0, 0]));
    }

    return {
      unified,
      sparkPoints: trajectory.points.map((p) => p.billed),
      aging,
      ticketBars,
    };
  }, [sales, allCustomers, scopedCustomers, invoices, allPayments, userSettings, dateRange]);

  const { unified, sparkPoints, aging, ticketBars } = metrics;
  const targetPct = unified.targetAchievementPct;
  const momGrowth = unified.momGrowthPct;

  // Sparkline SVG path for Card 1
  const sparkSvg = useMemo(() => {
    const pts = sparkPoints.length >= 2 ? sparkPoints : [0, unified.periodRevenue];
    const w = 120;
    const h = 34;
    const maxVal = Math.max(...pts, 1);
    const minVal = Math.min(...pts, 0);
    const span = Math.max(1, maxVal - minVal);
    const coords = pts.map((v, i) => {
      const x = pts.length === 1 ? w : (i / (pts.length - 1)) * w;
      const y = h - 4 - ((v - minVal) / span) * (h - 8);
      return [x, y] as const;
    });
    const linePath = coords
      .map(([x, y], idx) => `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`)
      .join(' ');
    const areaPath = `${linePath} L${w},${h} L0,${h} Z`;
    return { linePath, areaPath, w, h };
  }, [sparkPoints, unified.periodRevenue]);

  // Radial gauge metrics for Card 2
  const ringRadius = 18;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const clampedPct = Math.max(0, Math.min(100, targetPct));
  const ringOffset = ringCircumference * (1 - clampedPct / 100);

  // Two-bar comparison metrics for Card 3
  const maxMomBar = Math.max(unified.prevMonthRevenue, unified.periodRevenue, 1);
  const prevBarPct = Math.max(10, Math.round((unified.prevMonthRevenue / maxMomBar) * 100));
  const currBarPct = Math.max(10, Math.round((unified.periodRevenue / maxMomBar) * 100));

  // Ticket distribution bars for Card 4
  const maxTicket = Math.max(...ticketBars, 1);

  // Receivables split for Card 5
  const totalOut = Math.max(0, unified.totalOutstanding);
  const overdueAmt = Math.min(totalOut, Math.max(0, aging.overdue31Plus));
  const currentAmt = Math.max(0, totalOut - overdueAmt);
  const currentPct = totalOut > 0 ? (currentAmt / totalOut) * 100 : 100;
  const overduePct = totalOut > 0 ? (overdueAmt / totalOut) * 100 : 0;

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">
      {/* 1. REVENUE IN PERIOD + Gradient Area Sparkline */}
      <div className="bg-card rounded-xl p-4 border border-border hover:shadow-md transition-shadow flex flex-col justify-between">
        <div>
          <div className="flex items-start justify-between mb-2.5">
            <div className="p-2 rounded-lg bg-[#5B5FFF]/15">
              <TrendingUp className="w-4 h-4 text-[#5B5FFF]" />
            </div>
            <span
              className={`text-xs font-semibold px-2 py-0.5 rounded-full tabular-nums ${
                momGrowth >= 0
                  ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                  : 'bg-red-50 text-red-700 dark:bg-red-950/60 dark:text-red-300'
              }`}
            >
              {momGrowth >= 0 ? '↗' : '↘'} {momGrowth >= 0 ? '+' : ''}
              {momGrowth.toFixed(1)}%
            </span>
          </div>
          <p className="text-[11px] text-muted-foreground uppercase tracking-wide font-semibold mb-1">
            REVENUE IN PERIOD
          </p>
          <p className="text-2xl font-bold text-foreground tabular-nums">
            {formatLakhs(unified.periodRevenue)}
          </p>
          <p className="text-xs text-muted-foreground mt-0.5 tabular-nums">
            {unified.orderCount} transaction{unified.orderCount === 1 ? '' : 's'}
          </p>
        </div>

        <div className="mt-3 pt-2 border-t border-border/60">
          <svg
            viewBox={`0 0 ${sparkSvg.w} ${sparkSvg.h}`}
            className="w-full h-9 overflow-visible"
            preserveAspectRatio="none"
          >
            <defs>
              <linearGradient id="kpiRevSparkGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#5B5FFF" stopOpacity="0.35" />
                <stop offset="100%" stopColor="#5B5FFF" stopOpacity="0.0" />
              </linearGradient>
            </defs>
            <path d={sparkSvg.areaPath} fill="url(#kpiRevSparkGrad)" />
            <path
              d={sparkSvg.linePath}
              fill="none"
              stroke="#5B5FFF"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>
      </div>

      {/* 2. TARGET ACHIEVEMENT + Animated Circular Radial Ring Gauge */}
      <div className="bg-card rounded-xl p-4 border border-border hover:shadow-md transition-shadow flex flex-col justify-between">
        <div>
          <div className="flex items-start justify-between mb-2">
            <div className="p-2 rounded-lg bg-[#8B5FFF]/15">
              <Target className="w-4 h-4 text-[#8B5FFF]" />
            </div>
            {/* Animated Radial Ring */}
            <div className="relative w-11 h-11 flex items-center justify-center shrink-0">
              <svg className="w-11 h-11 -rotate-90" viewBox="0 0 44 44">
                <circle
                  cx="22"
                  cy="22"
                  r={ringRadius}
                  fill="none"
                  stroke="currentColor"
                  className="text-slate-200 dark:text-slate-800"
                  strokeWidth="4"
                />
                <circle
                  cx="22"
                  cy="22"
                  r={ringRadius}
                  fill="none"
                  stroke={targetPct >= 80 ? '#10b981' : targetPct >= 50 ? '#8B5FFF' : '#f59e0b'}
                  strokeWidth="4"
                  strokeLinecap="round"
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={ringOffset}
                  className="transition-all duration-700 ease-out"
                />
              </svg>
              <span className="absolute text-[9px] font-bold text-foreground tabular-nums">
                {Math.round(clampedPct)}%
              </span>
            </div>
          </div>
          <p className="text-[11px] text-muted-foreground uppercase tracking-wide font-semibold mb-1">
            TARGET ACHIEVEMENT
          </p>
          <p className="text-2xl font-bold text-foreground tabular-nums">{targetPct.toFixed(1)}%</p>
          <p className="text-xs text-muted-foreground mt-0.5 tabular-nums">
            {formatLakhs(unified.mtdBilledRevenue)} of {formatLakhs(unified.monthlyTarget)}
          </p>
        </div>

        <p
          className={`mt-3 pt-2 border-t border-border/60 text-xs font-semibold tabular-nums ${
            targetPct >= 80
              ? 'text-emerald-600 dark:text-emerald-400'
              : 'text-amber-600 dark:text-amber-400'
          }`}
        >
          {targetPct >= 100
            ? '↗ Target Achieved'
            : `↘ ${Math.max(0, 100 - targetPct).toFixed(1)}% remaining to quota`}
        </p>
      </div>

      {/* 3. MOM GROWTH + Two-Bar Comparison Graphic */}
      <div className="bg-card rounded-xl p-4 border border-border hover:shadow-md transition-shadow flex flex-col justify-between">
        <div>
          <div className="flex items-start justify-between mb-2.5">
            <div className="p-2 rounded-lg bg-emerald-500/15">
              <Activity className="w-4 h-4 text-emerald-500" />
            </div>
            <span
              className={`text-xs font-semibold px-2 py-0.5 rounded-full ${
                momGrowth >= 0
                  ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                  : 'bg-red-50 text-red-700 dark:bg-red-950/60 dark:text-red-300'
              }`}
            >
              {momGrowth >= 0 ? 'Expanding' : 'Declining'}
            </span>
          </div>
          <p className="text-[11px] text-muted-foreground uppercase tracking-wide font-semibold mb-1">
            MOM GROWTH
          </p>
          <p className="text-2xl font-bold text-foreground tabular-nums">
            {momGrowth >= 0 ? '+' : ''}
            {momGrowth.toFixed(1)}%
          </p>
          <p className="text-xs text-muted-foreground mt-0.5 tabular-nums">
            vs prev {formatLakhs(unified.prevMonthRevenue)}
          </p>
        </div>

        <div className="mt-3 pt-2 border-t border-border/60 flex items-end gap-3 h-11">
          <div className="flex-1 flex flex-col justify-end h-full">
            <div className="flex justify-between text-[10px] text-muted-foreground mb-0.5 tabular-nums">
              <span>Prev</span>
              <span>{formatLakhs(unified.prevMonthRevenue)}</span>
            </div>
            <div className="h-2 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
              <div
                className="h-full bg-slate-400 dark:bg-slate-500 rounded-full transition-all duration-500"
                style={{ width: `${prevBarPct}%` }}
              />
            </div>
          </div>
          <div className="flex-1 flex flex-col justify-end h-full">
            <div className="flex justify-between text-[10px] font-semibold text-foreground mb-0.5 tabular-nums">
              <span>Curr</span>
              <span>{formatLakhs(unified.periodRevenue)}</span>
            </div>
            <div className="h-2 w-full bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  momGrowth >= 0 ? 'bg-emerald-500' : 'bg-red-500'
                }`}
                style={{ width: `${currBarPct}%` }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* 4. AVG. ORDER VALUE + Ticket Distribution Sparkbar */}
      <div className="bg-card rounded-xl p-4 border border-border hover:shadow-md transition-shadow flex flex-col justify-between">
        <div>
          <div className="flex items-start justify-between mb-2.5">
            <div className="p-2 rounded-lg bg-amber-500/15">
              <Package className="w-4 h-4 text-amber-500" />
            </div>
            <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300 tabular-nums">
              {unified.orderCount} invoice{unified.orderCount === 1 ? '' : 's'}
            </span>
          </div>
          <p className="text-[11px] text-muted-foreground uppercase tracking-wide font-semibold mb-1">
            AVG. ORDER VALUE
          </p>
          <p className="text-2xl font-bold text-foreground tabular-nums">
            {formatINR(unified.avgOrderValue)}
          </p>
          <p className="text-xs text-muted-foreground mt-0.5 tabular-nums">
            {unified.orderCount} invoice{unified.orderCount === 1 ? '' : 's'} in range
          </p>
        </div>

        <div className="mt-3 pt-2 border-t border-border/60">
          <div className="flex items-end gap-1.5 h-8" aria-label="Order value distribution">
            {ticketBars.map((amt, i) => {
              const barH = Math.max(18, Math.round((amt / maxTicket) * 100));
              return (
                <div
                  key={i}
                  title={formatINR(amt)}
                  className="flex-1 rounded-t-sm bg-amber-400/80 dark:bg-amber-500/75 hover:bg-amber-500 transition-all"
                  style={{ height: `${barH}%` }}
                />
              );
            })}
          </div>
        </div>
      </div>

      {/* 5. OUTSTANDING RECEIVABLES + Two-Tone Current vs Overdue Bar */}
      <div className="bg-card rounded-xl p-4 border border-border hover:shadow-md transition-shadow flex flex-col justify-between">
        <div>
          <div className="flex items-start justify-between mb-2.5">
            <div className="p-2 rounded-lg bg-[#5B5FFF]/15">
              <Users className="w-4 h-4 text-[#5B5FFF]" />
            </div>
            <span className="text-xs font-semibold text-muted-foreground tabular-nums">
              {unified.activeAccountCount}/{unified.totalAccountCount} active
            </span>
          </div>
          <p className="text-[11px] text-muted-foreground uppercase tracking-wide font-semibold mb-1">
            OUTSTANDING RECEIVABLES
          </p>
          <p className="text-2xl font-bold text-foreground tabular-nums">
            {formatLakhs(unified.totalOutstanding)}
          </p>
          <p className="text-xs text-muted-foreground mt-0.5 tabular-nums">
            {unified.activeAccountCount} active partner{unified.activeAccountCount === 1 ? '' : 's'}
          </p>
        </div>

        <div className="mt-3 pt-2 border-t border-border/60 space-y-1.5">
          <div className="h-2.5 w-full rounded-full overflow-hidden flex bg-slate-100 dark:bg-slate-800">
            <div
              className="bg-emerald-500 transition-all duration-500"
              style={{ width: `${currentPct}%` }}
              title={`Current (0-30d): ${formatLakhs(currentAmt)}`}
            />
            <div
              className="bg-rose-500 transition-all duration-500"
              style={{ width: `${overduePct}%` }}
              title={`Overdue (31d+): ${formatLakhs(overdueAmt)}`}
            />
          </div>
          <div className="flex items-center justify-between text-[10px] font-semibold tabular-nums">
            <span className="text-emerald-600 dark:text-emerald-400">
              0-30d: {formatLakhs(currentAmt)}
            </span>
            <span className="text-rose-600 dark:text-rose-400">
              31d+: {formatLakhs(overdueAmt)}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
