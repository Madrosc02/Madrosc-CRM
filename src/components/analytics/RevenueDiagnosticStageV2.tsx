import React, { useMemo, useState } from 'react';
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertCircle, ArrowRight, CheckCircle2, Info, PhoneCall, TriangleAlert } from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatINR, formatLakhs, formatLakhsAxis } from '../../lib/currencyFormat';
import {
  buildQuotaPacingSummary,
  buildReconciledOrders,
  parseLocalDate,
} from '../../lib/analyticsHubEngine';
import {
  computeDynamicYAxis,
  detectBulkSpike,
  type FourPillarHealth,
} from '../../lib/analyticsV2Helpers';
import type { Customer, Invoice, Payment, Sale } from '../../types';

interface RevenueDiagnosticStageV2Props {
  customers: Customer[];
  sales: Sale[];
  invoices: Invoice[];
  payments?: Payment[];
  monthlyTarget: number;
  mtdBilledRevenue: number;
  health: FourPillarHealth;
  zeroOrderCount: number;
  highlighted?: boolean;
  onLaunchReactivation: () => void;
}

type ChartMode = 'monthly12' | 'daily_cum' | 'daily_bars';

const PILLAR_BAR: Record<'emerald' | 'blue' | 'amber' | 'rose', string> = {
  emerald: 'bg-emerald-600 dark:bg-emerald-500',
  blue: 'bg-[#1E3A8A] dark:bg-blue-500',
  amber: 'bg-amber-500',
  rose: 'bg-rose-600 dark:bg-rose-500',
};

const PILLAR_TEXT: Record<'emerald' | 'blue' | 'amber' | 'rose', string> = {
  emerald: 'text-emerald-700 dark:text-emerald-400',
  blue: 'text-[#1E3A8A] dark:text-blue-400',
  amber: 'text-amber-700 dark:text-amber-400',
  rose: 'text-rose-700 dark:text-rose-400',
};

export const RevenueDiagnosticStageV2: React.FC<RevenueDiagnosticStageV2Props> = ({
  customers,
  sales,
  invoices,
  payments = [],
  monthlyTarget,
  mtdBilledRevenue,
  health,
  zeroOrderCount,
  highlighted = false,
  onLaunchReactivation,
}) => {
  const allowedIds = useMemo(() => new Set(customers.map((c) => c.id)), [customers]);
  const [showCollections, setShowCollections] = useState(true);

  // FULL historical reconciled orders (NOT sliced to selected MTD dateRange!)
  const allScopedOrders = useMemo(
    () => buildReconciledOrders(sales, invoices, allowedIds),
    [sales, invoices, allowedIds],
  );

  // Build true rolling 12-month series (Sales vs. Collections) from full dataset
  const monthly12Series = useMemo(() => {
    const now = new Date();
    const byKey = new Map<string, number>();
    const colByKey = new Map<string, number>();
    for (const o of allScopedOrders) {
      const k = `${o.dateObj.getFullYear()}-${String(o.dateObj.getMonth() + 1).padStart(2, '0')}`;
      byKey.set(k, (byKey.get(k) ?? 0) + o.amount);
    }
    for (const pay of payments) {
      if (pay.isSuperseded || !allowedIds.has(pay.customerId)) continue;
      const dt = parseLocalDate(pay.date);
      if (Number.isNaN(dt.getTime())) continue;
      const k = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
      colByKey.set(k, (colByKey.get(k) ?? 0) + (Number(pay.amount) || 0));
    }
    const curKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const custMtd = customers.reduce((s, c) => s + (Number(c.salesThisMonth) || 0), 0);
    if ((byKey.get(curKey) ?? 0) === 0 && custMtd > 0) {
      byKey.set(curKey, custMtd);
    }

    const pts: { label: string; actual: number; collections: number; target: number; daily: number }[] = [];
    for (let i = 11; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const actual = byKey.get(k) ?? 0;
      pts.push({
        label: d.toLocaleDateString('en-US', { month: 'short', year: '2-digit' }),
        actual,
        collections: Math.round(colByKey.get(k) ?? 0),
        target: monthlyTarget,
        daily: actual,
      });
    }
    return pts;
  }, [allScopedOrders, payments, allowedIds, customers, monthlyTarget]);

  const populatedHistoricalMonths = useMemo(
    () => monthly12Series.filter((p) => p.actual > 0).length,
    [monthly12Series],
  );

  const [mode, setMode] = useState<ChartMode>(() =>
    populatedHistoricalMonths >= 3 ? 'monthly12' : 'daily_cum',
  );

  // Daily cumulative + daily raw bars for current month
  const { dailySeries, bulkSpike } = useMemo(() => {
    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth();
    const curDay = now.getDate();

    const pacing = buildQuotaPacingSummary({
      scopedCustomers: customers,
      sales,
      invoices,
      monthlyTarget,
      mtdBilledRevenue,
      now,
    });

    const rawDaily = new Map<number, number>();
    const rawDailyCol = new Map<number, number>();
    for (const o of allScopedOrders) {
      const d = o.dateObj;
      if (d.getFullYear() === year && d.getMonth() === month && d.getDate() <= curDay) {
        rawDaily.set(d.getDate(), (rawDaily.get(d.getDate()) ?? 0) + o.amount);
      }
    }
    for (const pay of payments) {
      if (pay.isSuperseded || !allowedIds.has(pay.customerId)) continue;
      const d = parseLocalDate(pay.date);
      if (!Number.isNaN(d.getTime()) && d.getFullYear() === year && d.getMonth() === month && d.getDate() <= curDay) {
        rawDailyCol.set(d.getDate(), (rawDailyCol.get(d.getDate()) ?? 0) + (Number(pay.amount) || 0));
      }
    }

    const dailyForSpike: { date: string; amount: number }[] = [];
    for (let day = 1; day <= curDay; day++) {
      const amt = rawDaily.get(day) ?? 0;
      if (amt > 0) {
        const dt = new Date(year, month, day);
        dailyForSpike.push({
          date: dt.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }),
          amount: amt,
        });
      }
    }

    let cumCol = 0;
    const pts = pacing.points
      .filter((p) => p.dayNum <= pacing.currentDay)
      .map((p) => {
        cumCol += rawDailyCol.get(p.dayNum) ?? 0;
        return {
          label: `D${p.dayNum}`,
          actual: p.actual ?? 0,
          collections: Math.round(cumCol),
          daily: rawDaily.get(p.dayNum) ?? 0,
          target: p.target,
        };
      });

    return {
      dailySeries: pts,
      bulkSpike: detectBulkSpike(dailyForSpike),
    };
  }, [customers, sales, invoices, payments, allowedIds, monthlyTarget, mtdBilledRevenue, allScopedOrders]);

  const activeSeries = mode === 'monthly12' ? monthly12Series : dailySeries;

  const { yAxisMax, yAxisTicks } = useMemo(() => {
    const maxActual = activeSeries.reduce(
      (m, p) => Math.max(m, mode === 'daily_bars' ? p.daily : p.actual),
      0,
    );
    const maxTarget =
      mode === 'daily_bars'
        ? 0
        : activeSeries.reduce((m, p) => Math.max(m, p.target), 0);
    return computeDynamicYAxis(maxActual, maxTarget);
  }, [activeSeries, mode]);

  // SVG radial score ring
  const ringR = 30;
  const ringC = 2 * Math.PI * ringR;
  const ringOffset = ringC * (1 - Math.min(1, health.overallScore / 100));
  const ringStroke =
    health.overallScore >= 75 ? '#059669' : health.overallScore >= 50 ? '#D97706' : '#E11D48';

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-12 items-stretch">
      {/* LEFT (7 cols): Smart Revenue & Trajectory Engine */}
      <div className="xl:col-span-7 flex flex-col rounded-xl border border-[#E2E8F0] dark:border-[#1E293B] bg-white dark:bg-[#0F172A] shadow-[0_1px_2px_rgba(15,23,42,0.04)] overflow-hidden xl:h-[420px]">
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 px-4 py-2.5">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[14px] font-semibold text-slate-900 dark:text-white tracking-tight">
                Revenue Overview
              </h2>
              {bulkSpike && mode !== 'monthly12' && (
                <span
                  title={`${bulkSpike.sharePct}% (${formatLakhs(bulkSpike.amount)}) of MTD invoices are dated ${bulkSpike.date}`}
                  className="inline-flex items-center gap-1 rounded-full border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-300"
                >
                  <Info className="size-3 shrink-0" />
                  Bulk billing/sync spike on {bulkSpike.date}
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {mode === 'monthly12'
                ? `Rolling 12 months · ${populatedHistoricalMonths} active months in full history`
                : mode === 'daily_cum'
                  ? 'Daily cumulative MTD billing vs. seasonal target curve'
                  : 'Daily invoiced billing (true invoice date)'}
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Revenue chart mode"
            className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-0.5 text-[11px] font-semibold"
          >
            {(
              [
                { id: 'monthly12' as const, label: 'Monthly (12M)' },
                { id: 'daily_cum' as const, label: 'Daily Cumulative' },
                { id: 'daily_bars' as const, label: 'Daily Bars' },
              ]
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={mode === t.id}
                onClick={() => setMode(t.id)}
                className={cn(
                  'rounded-md px-2 py-1 transition-colors cursor-pointer whitespace-nowrap',
                  mode === t.id
                    ? 'bg-[#0F1E3D] text-white dark:bg-blue-600'
                    : 'text-slate-600 dark:text-slate-300 hover:text-foreground',
                )}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {/* Legend Strip + Collections Toggle */}
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-4 pt-2.5 text-[11px] text-slate-600 dark:text-slate-400">
          <div className="flex flex-wrap items-center gap-4">
            <span className="inline-flex items-center gap-1.5 font-medium">
              <span className="size-2.5 rounded-sm bg-[#1E3A8A] dark:bg-blue-500" />
              {mode === 'daily_bars' ? 'Daily Billed' : mode === 'daily_cum' ? 'Cumulative MTD' : 'Monthly Billed'}
            </span>
            {mode !== 'daily_bars' && showCollections && (
              <span className="inline-flex items-center gap-1.5 font-medium text-teal-700 dark:text-teal-400">
                <span className="size-2.5 rounded-full bg-[#0D9488]" />
                Collections
              </span>
            )}
            {mode !== 'daily_bars' && (
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3.5 border-t-2 border-dashed border-slate-400" />
                {mode === 'daily_cum' ? 'Seasonal Target Pacing' : 'Monthly Target'}
              </span>
            )}
          </div>
          {mode !== 'daily_bars' && (
            <button
              type="button"
              onClick={() => setShowCollections((v) => !v)}
              className={cn(
                'rounded-full border px-2 py-0.5 text-[10px] font-bold cursor-pointer transition-colors',
                showCollections
                  ? 'border-teal-300 bg-teal-50 text-teal-800 dark:border-teal-800 dark:bg-teal-950/50 dark:text-teal-300'
                  : 'border-slate-200 bg-white text-slate-500 dark:border-slate-700 dark:bg-slate-800',
              )}
            >
              {showCollections ? 'Collections: ON' : 'Collections: OFF'}
            </button>
          )}
        </div>

        {/* Chart Area */}
        <div className="flex-1 min-h-[260px] px-3 pb-3 pt-2">
          {activeSeries.length === 0 ? (
            <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
              No billed revenue recorded for this scope yet.
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              {mode === 'daily_bars' ? (
                <BarChart data={activeSeries} margin={{ top: 10, right: 16, left: 2, bottom: 4 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
                  <XAxis
                    dataKey="label"
                    stroke="#94a3b8"
                    fontSize={11}
                    interval="preserveStartEnd"
                    minTickGap={24}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    domain={[0, yAxisMax]}
                    ticks={yAxisTicks}
                    stroke="#94a3b8"
                    fontSize={11}
                    tickFormatter={(v) => formatLakhsAxis(Number(v))}
                    axisLine={false}
                    tickLine={false}
                    width={46}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0f172a',
                      border: '1px solid #334155',
                      borderRadius: '8px',
                      color: '#f8fafc',
                      fontSize: '12px',
                    }}
                    formatter={(value: any) => [formatINR(Number(value) || 0), 'Daily Billed']}
                  />
                  <Bar dataKey="daily" fill="#1E3A8A" radius={[4, 4, 0, 0]} maxBarSize={28} />
                </BarChart>
              ) : (
                <ComposedChart data={activeSeries} margin={{ top: 10, right: 16, left: 2, bottom: 4 }}>
                  <defs>
                    <linearGradient id="an-rev-area" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#1E3A8A" stopOpacity={0.22} />
                      <stop offset="95%" stopColor="#1E3A8A" stopOpacity={0.01} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
                  <XAxis
                    dataKey="label"
                    stroke="#94a3b8"
                    fontSize={11}
                    interval="preserveStartEnd"
                    minTickGap={28}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    domain={[0, yAxisMax]}
                    ticks={yAxisTicks}
                    stroke="#94a3b8"
                    fontSize={11}
                    tickFormatter={(v) => formatLakhsAxis(Number(v))}
                    axisLine={false}
                    tickLine={false}
                    width={46}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0f172a',
                      border: '1px solid #334155',
                      borderRadius: '8px',
                      color: '#f8fafc',
                      fontSize: '12px',
                    }}
                    formatter={(value: any, name: any) => [
                      formatINR(Number(value) || 0),
                      name === 'actual'
                        ? mode === 'daily_cum' ? 'Cumulative MTD' : 'Monthly Billed'
                        : name === 'collections'
                          ? 'Collections'
                          : name === 'target'
                            ? 'Target'
                            : 'Daily Billed',
                    ]}
                  />
                  <Area
                    type="monotone"
                    dataKey="actual"
                    stroke="#1E3A8A"
                    strokeWidth={2.5}
                    fill="url(#an-rev-area)"
                    activeDot={{ r: 5 }}
                  />
                  {showCollections && (
                    <Line
                      type="monotone"
                      dataKey="collections"
                      stroke="#0D9488"
                      strokeWidth={2.25}
                      dot={{ r: 2.5, fill: '#0D9488' }}
                      activeDot={{ r: 4.5 }}
                    />
                  )}
                  <Line
                    type="monotone"
                    dataKey="target"
                    stroke="#64748b"
                    strokeDasharray="5 5"
                    strokeWidth={1.75}
                    dot={false}
                  />
                </ComposedChart>
              )}
            </ResponsiveContainer>
          )}
        </div>
      </div>

      {/* RIGHT (5 cols): Transparent 4-Pillar Executive Health Scorecard */}
      <div
        id="executive-health-scorecard"
        className={cn(
          'xl:col-span-5 flex flex-col justify-between rounded-xl border bg-white dark:bg-[#0F172A] shadow-[0_1px_2px_rgba(15,23,42,0.04)] overflow-hidden xl:h-[420px] transition-all',
          highlighted
            ? 'border-blue-500 ring-2 ring-blue-500/25'
            : 'border-[#E2E8F0] dark:border-[#1E293B]',
        )}
      >
        {/* Header */}
        <div className="shrink-0 flex items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 px-4 py-2.5">
          <div>
            <h2 className="text-[14px] font-semibold text-slate-900 dark:text-white tracking-tight">
              Executive Health Scorecard
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Weighted 4-pillar commercial diagnostic
            </p>
          </div>
          <span
            className={cn(
              'rounded-full px-2.5 py-0.5 text-[10.5px] font-bold',
              health.label === 'Strong'
                ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200/70 dark:bg-emerald-950/50 dark:text-emerald-300'
                : health.label === 'Fair'
                  ? 'bg-amber-50 text-amber-800 ring-1 ring-amber-200/70 dark:bg-amber-950/50 dark:text-amber-300'
                  : 'bg-rose-50 text-rose-700 ring-1 ring-rose-200/70 dark:bg-rose-950/50 dark:text-rose-300',
            )}
          >
            {health.label}
          </span>
        </div>

        {/* Top: Radial Ring + 4 Live Pillar Bars */}
        <div className="flex flex-col sm:flex-row items-center gap-4 px-4 pt-3.5 pb-2">
          <div className="relative size-20 shrink-0">
            <svg className="size-full -rotate-90" viewBox="0 0 76 76" aria-hidden="true">
              <circle
                cx="38"
                cy="38"
                r={ringR}
                fill="none"
                stroke="currentColor"
                strokeWidth="7"
                className="text-slate-100 dark:text-slate-800"
              />
              <circle
                cx="38"
                cy="38"
                r={ringR}
                fill="none"
                stroke={ringStroke}
                strokeWidth="7"
                strokeLinecap="round"
                strokeDasharray={ringC}
                strokeDashoffset={ringOffset}
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center tabular-nums">
              <span className="text-xl font-bold text-slate-900 dark:text-white leading-none">
                {health.overallScore}
              </span>
              <span className="text-[10px] text-slate-400">/100</span>
            </div>
          </div>

          <div className="w-full flex-1 space-y-2">
            {health.pillars.map((pillar) => (
              <div key={pillar.label} className="space-y-0.5">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-semibold text-slate-700 dark:text-slate-200 truncate">
                    {pillar.label}
                  </span>
                  <span className={cn('font-bold tabular-nums shrink-0', PILLAR_TEXT[pillar.tone])}>
                    {pillar.score}/100
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                  <div
                    className={cn('h-full rounded-full transition-[width] duration-500', PILLAR_BAR[pillar.tone])}
                    style={{ width: `${Math.max(pillar.score > 0 ? 4 : 0, pillar.score)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Bottom: Clean Stacked Decision Strip (Win · #1 Bottleneck · Action) */}
        <div className="flex-1 flex flex-col justify-between px-4 pb-3.5 pt-2 gap-2">
          <div className="space-y-1.5 text-[11.5px]">
            <div className="flex items-start gap-2 rounded-lg border-l-[3px] border-l-emerald-500 bg-emerald-50/50 dark:bg-emerald-950/20 px-2.5 py-1.5 text-slate-700 dark:text-slate-200">
              <CheckCircle2 className="size-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <p className="leading-snug"><strong className="text-slate-900 dark:text-white">Win:</strong> {health.win}</p>
            </div>
            <div className="flex items-start gap-2 rounded-lg border-l-[3px] border-l-amber-500 bg-amber-50/55 dark:bg-amber-950/20 px-2.5 py-1.5 text-slate-700 dark:text-slate-200">
              <TriangleAlert className="size-3.5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <p className="leading-snug"><strong className="text-slate-900 dark:text-white">#1 Bottleneck:</strong> {health.bottleneck}</p>
            </div>
            <div className="flex items-start gap-2 rounded-lg border-l-[3px] border-l-[#1E3A8A] dark:border-l-blue-500 bg-blue-50/50 dark:bg-blue-950/20 px-2.5 py-1.5 text-slate-700 dark:text-slate-200">
              <AlertCircle className="size-3.5 text-[#1E3A8A] dark:text-blue-400 shrink-0 mt-0.5" />
              <p className="leading-snug"><strong className="text-slate-900 dark:text-white">Action:</strong> {health.action}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onLaunchReactivation}
            className="mt-1 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[#0F1E3D] hover:bg-[#1E3A8A] dark:bg-blue-600 dark:hover:bg-blue-500 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition-colors cursor-pointer"
          >
            <PhoneCall className="size-3.5" />
            <span>
              {zeroOrderCount > 0
                ? `Launch Reactivation Queue (${zeroOrderCount})`
                : 'Open Partner Call Mode'}
            </span>
            <ArrowRight className="size-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
