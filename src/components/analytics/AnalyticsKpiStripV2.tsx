import React from 'react';
import { Area, AreaChart, ResponsiveContainer } from 'recharts';
import { ArrowUpRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatINR, formatLakhs } from '../../lib/currencyFormat';
import type { FourPillarHealth, ParetoSummary } from '../../lib/analyticsV2Helpers';

interface AnalyticsKpiStripV2Props {
  periodRevenue: number;
  invoiceCount: number;
  avgOrderValue: number;
  momDeltaPct: number;
  sparkline: { label: string; value: number }[];
  activeCount: number;
  totalCount: number;
  newClientsCount: number;
  openReceivables: number;
  overdue31Plus: number;
  dsoDays: number | null;
  pareto: ParetoSummary;
  health: FourPillarHealth;
  onInspectRevenue: () => void;
  onClickZeroOrder: () => void;
  onInspectReceivables: () => void;
  onInspectHealth: () => void;
}

export const AnalyticsKpiStripV2: React.FC<AnalyticsKpiStripV2Props> = ({
  periodRevenue,
  invoiceCount,
  avgOrderValue,
  momDeltaPct,
  sparkline,
  activeCount,
  totalCount,
  newClientsCount,
  openReceivables,
  overdue31Plus,
  dsoDays,
  pareto,
  health,
  onInspectRevenue,
  onClickZeroOrder,
  onInspectReceivables,
  onInspectHealth,
}) => {
  const activationPct = totalCount > 0 ? (activeCount / totalCount) * 100 : 0;
  const zeroOrderCount = Math.max(0, totalCount - activeCount);
  const currentPct =
    openReceivables > 0
      ? Math.max(0, Math.round(((openReceivables - overdue31Plus) / openReceivables) * 100))
      : 100;

  const cardBase =
    'flex flex-col justify-between rounded-xl border border-[#E2E8F0] dark:border-[#1E293B] bg-white dark:bg-[#0F172A] p-3.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] min-h-[124px] overflow-hidden';

  const paretoBadgeCls =
    pareto.riskLabel === 'High Dependency'
      ? 'bg-rose-50 text-rose-700 ring-1 ring-rose-200/70 dark:bg-rose-950/50 dark:text-rose-300 dark:ring-rose-800/50'
      : pareto.riskLabel === 'Moderate'
        ? 'bg-amber-50 text-amber-800 ring-1 ring-amber-200/70 dark:bg-amber-950/50 dark:text-amber-300 dark:ring-amber-800/50'
        : 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/70 dark:bg-emerald-950/50 dark:text-emerald-300 dark:ring-emerald-800/50';

  const healthBadgeCls =
    health.label === 'Strong'
      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
      : health.label === 'Fair'
        ? 'bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
        : 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300';

  return (
    <section
      aria-label="Analytics Executive KPIs"
      className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-5"
    >
      {/* 1. Billed Revenue (Period) */}
      <div className={cn(cardBase, 'border-t-[3px] border-t-[#1E3A8A] dark:border-t-blue-500 bg-gradient-to-b from-[#1E3A8A]/[0.03] to-white dark:from-blue-500/[0.06] dark:to-[#0F172A]')}>
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[10.5px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-slate-400">
              Billed Revenue
            </p>
            <p className="mt-1 text-[24px] font-bold leading-none tracking-tight text-slate-900 dark:text-white tabular-nums">
              {formatLakhs(periodRevenue)}
            </p>
            <span
              className={cn(
                'mt-1.5 inline-block rounded px-1.5 py-0.5 text-[10px] font-bold tabular-nums',
                momDeltaPct >= 0
                  ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                  : 'bg-rose-500/12 text-rose-700 dark:text-rose-300',
              )}
            >
              {momDeltaPct >= 0 ? `+${momDeltaPct.toFixed(1)}%` : `${momDeltaPct.toFixed(1)}%`} vs prior
            </span>
          </div>
          {sparkline.length >= 2 && (
            <div className="h-10 w-16 shrink-0" aria-hidden="true">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={sparkline} margin={{ top: 2, right: 0, bottom: 2, left: 0 }}>
                  <defs>
                    <linearGradient id="an-kpi-spark" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#1E3A8A" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#1E3A8A" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <Area
                    type="monotone"
                    dataKey="value"
                    stroke="#1E3A8A"
                    strokeWidth={1.75}
                    fill="url(#an-kpi-spark)"
                    isAnimationActive={false}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>
        <div className="mt-2.5 flex items-center justify-between gap-1 border-t border-slate-100 dark:border-slate-800 pt-2 text-[10.5px] tabular-nums">
          <span className="text-slate-600 dark:text-slate-400 truncate">
            {invoiceCount} inv · AOV {formatINR(avgOrderValue)}
          </span>
          <button
            type="button"
            onClick={onInspectRevenue}
            className="shrink-0 font-semibold text-[#1E3A8A] dark:text-blue-400 hover:underline cursor-pointer"
            aria-label="Inspect billed revenue"
          >
            <ArrowUpRight className="size-3.5" />
          </button>
        </div>
      </div>

      {/* 2. Partner Activation (FIXES "Pending Orders: 44") */}
      <div className={cn(cardBase, 'border-t-[3px] border-t-[#059669] dark:border-t-emerald-500 bg-gradient-to-b from-[#059669]/[0.03] to-white dark:from-emerald-500/[0.06] dark:to-[#0F172A]')}>
        <div>
          <p className="text-[10.5px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-slate-400">
            Partner Activation
          </p>
          <div className="mt-1 flex items-baseline gap-1.5 tabular-nums">
            <span className="text-[24px] font-bold leading-none tracking-tight text-slate-900 dark:text-white">
              {activationPct.toFixed(1)}%
            </span>
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              {activeCount} / {totalCount}
            </span>
          </div>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
            <div
              className={cn(
                'h-full rounded-full transition-[width] duration-500',
                activationPct >= 50 ? 'bg-emerald-600' : 'bg-amber-500',
              )}
              style={{ width: `${Math.min(100, Math.max(activationPct > 0 ? 4 : 0, activationPct))}%` }}
            />
          </div>
        </div>
        <div className="mt-2.5 flex items-center justify-between border-t border-slate-100 dark:border-slate-800 pt-2 text-[10.5px] tabular-nums">
          <button
            type="button"
            onClick={onClickZeroOrder}
            className="rounded bg-amber-50 px-1.5 py-0.5 font-semibold text-amber-800 ring-1 ring-amber-200/80 hover:bg-amber-100 dark:bg-amber-950/50 dark:text-amber-300 dark:ring-amber-800/50 cursor-pointer truncate"
          >
            {zeroOrderCount} zero-order accounts
          </button>
        </div>
      </div>

      {/* 3. Receivables & DSO */}
      <div
        role="button"
        tabIndex={0}
        onClick={onInspectReceivables}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onInspectReceivables();
          }
        }}
        className={cn(cardBase, 'cursor-pointer border-t-[3px] border-t-[#D97706] dark:border-t-amber-500 bg-gradient-to-b from-[#D97706]/[0.03] to-white dark:from-amber-500/[0.06] dark:to-[#0F172A] hover:shadow-md transition-shadow')}
      >
        <div>
          <p className="text-[10.5px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-slate-400">
            Receivables &amp; DSO
          </p>
          <div className="mt-1 flex flex-wrap items-baseline gap-1.5 tabular-nums">
            <span className="text-[24px] font-bold leading-none tracking-tight text-slate-900 dark:text-white">
              {formatLakhs(openReceivables)}
            </span>
            <span className="rounded bg-amber-50 dark:bg-amber-950/50 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-300 ring-1 ring-amber-200/70 dark:ring-amber-800/50">
              {dsoDays !== null ? `${dsoDays}d DSO` : '— DSO'}
            </span>
          </div>
        </div>
        <div className="mt-2.5 flex items-center justify-between border-t border-slate-100 dark:border-slate-800 pt-2 text-[10.5px] tabular-nums">
          <span className={overdue31Plus > 0 ? 'font-semibold text-rose-700 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400 font-semibold'}>
            {overdue31Plus > 0 ? `${formatLakhs(overdue31Plus)} >30d overdue` : `${currentPct}% Current (0–30d)`}
          </span>
          <ArrowUpRight className="size-3.5 text-amber-700 dark:text-amber-400 shrink-0" />
        </div>
      </div>

      {/* 4. Pareto Concentration (Top-5 Risk) */}
      <div className={cn(cardBase, 'border-t-[3px] border-t-[#4F46E5] dark:border-t-indigo-500 bg-gradient-to-b from-[#4F46E5]/[0.03] to-white dark:from-indigo-500/[0.06] dark:to-[#0F172A]')}>
        <div>
          <p className="text-[10.5px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-slate-400">
            Pareto Top-5 Risk
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-1.5 tabular-nums">
            <span className="text-[24px] font-bold leading-none tracking-tight text-slate-900 dark:text-white">
              {pareto.top5Pct}%
            </span>
            <span className={cn('rounded px-1.5 py-0.5 text-[10px] font-bold whitespace-nowrap', paretoBadgeCls)}>
              {pareto.riskLabel}
            </span>
          </div>
        </div>
        <div className="mt-2.5 flex items-center justify-between border-t border-slate-100 dark:border-slate-800 pt-2 text-[10.5px] tabular-nums text-slate-600 dark:text-slate-400">
          <span>Active portfolio: <strong className="text-slate-800 dark:text-slate-200">{totalCount}</strong></span>
          <span className="font-semibold text-slate-700 dark:text-slate-300">
            {newClientsCount > 0 ? `+${newClientsCount} new` : 'No change'}
          </span>
        </div>
      </div>

      {/* 5. Commercial Health Score */}
      <div
        role="button"
        tabIndex={0}
        onClick={onInspectHealth}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onInspectHealth();
          }
        }}
        className={cn(cardBase, 'cursor-pointer border-t-[3px] border-t-[#E11D48] dark:border-t-rose-500 bg-gradient-to-b from-[#E11D48]/[0.03] to-white dark:from-rose-500/[0.06] dark:to-[#0F172A] hover:shadow-md transition-shadow')}
      >
        <div>
          <p className="text-[10.5px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-slate-400">
            Commercial Health
          </p>
          <div className="mt-1 flex items-center gap-1.5 tabular-nums">
            <span className="text-[24px] font-bold leading-none tracking-tight text-slate-900 dark:text-white">
              {health.overallScore}
              <span className="text-sm font-medium text-slate-400"> / 100</span>
            </span>
            <span className={cn('rounded px-1.5 py-0.5 text-[10px] font-bold', healthBadgeCls)}>
              {health.label}
            </span>
          </div>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
            <div
              className={cn(
                'h-full rounded-full transition-[width] duration-500',
                health.overallScore >= 75
                  ? 'bg-emerald-600'
                  : health.overallScore >= 50
                    ? 'bg-amber-500'
                    : 'bg-rose-600',
              )}
              style={{ width: `${health.overallScore}%` }}
            />
          </div>
        </div>
        <div className="mt-2.5 flex items-center justify-between border-t border-slate-100 dark:border-slate-800 pt-2 text-[10.5px] tabular-nums">
          <span className="text-slate-600 dark:text-slate-400 truncate">
            1 bottleneck · {overdue31Plus > 0 ? 'Overdue due' : '0 overdue blockers'}
          </span>
          <ArrowUpRight className="size-3.5 text-rose-600 dark:text-rose-400 shrink-0" />
        </div>
      </div>
    </section>
  );
};
