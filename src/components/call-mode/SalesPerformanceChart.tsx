import React, { useEffect, useMemo, useState } from 'react';
import {
    Bar,
    BarChart,
    CartesianGrid,
    ComposedChart,
    Line,
    LineChart,
    ResponsiveContainer,
    Tooltip,
    XAxis,
    YAxis,
} from 'recharts';
import { BarChart3, Calendar, GitCompare, TrendingDown, TrendingUp } from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import * as api from '../../services/api';
import { formatINR, formatLakh, formatLakhAxis } from '../crm-dashboard/format';
import type { Customer, Sale, SalesTimeseriesPoint } from '../../types';

type ChartKind = 'bar' | 'line';
type Granularity = 'monthly' | 'yearly';
type RangePreset = '3M' | '6M' | '1Y' | '2Y' | 'ALL' | 'CUSTOM';

interface SalesPerformanceChartProps {
    customer: Customer;
    customerSales: Sale[];
}

interface MonthDatum {
    key: string;
    label: string;
    currentAmount: number;
    prevYearAmount: number;
    isCurrentMonth: boolean;
}

function toMonthKey(d: Date): string {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function toLocalIsoDate(d: Date): string {
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export const SalesPerformanceChart: React.FC<SalesPerformanceChartProps> = ({
    customer,
    customerSales,
}) => {
    const { isDemoMode } = useApp();
    const now = useMemo(() => new Date(), []);
    const [chartKind, setChartKind] = useState<ChartKind>('bar');
    const [granularity, setGranularity] = useState<Granularity>('monthly');
    const [preset, setPreset] = useState<RangePreset>('1Y');
    const [compareYoY, setCompareYoY] = useState<boolean>(true);
    const [fromDate, setFromDate] = useState<string>(() => {
        const d = new Date(now.getFullYear(), now.getMonth() - 11, 1);
        return toLocalIsoDate(d);
    });
    const [toDate, setToDate] = useState<string>(() => toLocalIsoDate(now));
    const [rpcSeries, setRpcSeries] = useState<SalesTimeseriesPoint[] | null>(null);

    const { resolvedStartIso, resolvedEndIso } = useMemo(() => {
        if (preset === 'CUSTOM' && fromDate && toDate && fromDate <= toDate) {
            return { resolvedStartIso: fromDate, resolvedEndIso: toDate };
        }
        const endIso = toLocalIsoDate(now);
        if (preset === '3M') {
            return {
                resolvedStartIso: toLocalIsoDate(new Date(now.getFullYear(), now.getMonth() - 2, 1)),
                resolvedEndIso: endIso,
            };
        }
        if (preset === '6M') {
            return {
                resolvedStartIso: toLocalIsoDate(new Date(now.getFullYear(), now.getMonth() - 5, 1)),
                resolvedEndIso: endIso,
            };
        }
        if (preset === '2Y') {
            return {
                resolvedStartIso: toLocalIsoDate(new Date(now.getFullYear(), now.getMonth() - 23, 1)),
                resolvedEndIso: endIso,
            };
        }
        if (preset === 'ALL') {
            let earliest = new Date(now.getFullYear(), now.getMonth() - 11, 1);
            customerSales.forEach((s) => {
                const d = new Date(s.date);
                if (!Number.isNaN(d.getTime()) && d < earliest) earliest = d;
            });
            return {
                resolvedStartIso: toLocalIsoDate(new Date(earliest.getFullYear(), earliest.getMonth(), 1)),
                resolvedEndIso: endIso,
            };
        }
        return {
            resolvedStartIso: toLocalIsoDate(new Date(now.getFullYear(), now.getMonth() - 11, 1)),
            resolvedEndIso: endIso,
        };
    }, [preset, fromDate, toDate, customerSales, now]);

    useEffect(() => {
        if (isDemoMode || customer.id.startsWith('demo-')) {
            setRpcSeries(null);
            return;
        }
        let cancelled = false;
        api.fetchClientSalesTimeseries({
            clientId: customer.id,
            startDate: resolvedStartIso,
            endDate: resolvedEndIso,
            granularity,
        })
            .then((rows) => {
                if (!cancelled) setRpcSeries(rows.length > 0 ? rows : null);
            })
            .catch(() => {
                if (!cancelled) setRpcSeries(null);
            });
        return () => {
            cancelled = true;
        };
    }, [isDemoMode, customer.id, resolvedStartIso, resolvedEndIso, granularity]);

    const { chartData, kpis, windowSubtitle } = useMemo(() => {
        // Bucket all recorded customer sales by YYYY-MM
        const monthTotals = new Map<string, number>();
        let earliestMs = new Date(now.getFullYear(), now.getMonth() - 11, 1).getTime();

        customerSales.forEach((s) => {
            const d = new Date(s.date);
            if (Number.isNaN(d.getTime())) return;
            const amt = Number(s.amount) || 0;
            if (amt <= 0) return;
            const k = toMonthKey(d);
            monthTotals.set(k, (monthTotals.get(k) ?? 0) + amt);
            if (d.getTime() < earliestMs) earliestMs = d.getTime();
        });

        // Ensure current month reflects customer.salesThisMonth if sales ledger has 0 for it
        const currentMonthKey = toMonthKey(now);
        if ((monthTotals.get(currentMonthKey) ?? 0) === 0 && (customer.salesThisMonth || 0) > 0) {
            monthTotals.set(currentMonthKey, Number(customer.salesThisMonth) || 0);
        }

        // Determine start & end month window
        let startMonth: Date;
        let endMonth = new Date(now.getFullYear(), now.getMonth(), 1);

        if (preset === 'CUSTOM' && fromDate && toDate) {
            const parsedFrom = new Date(`${fromDate}T00:00:00`);
            const parsedTo = new Date(`${toDate}T23:59:59`);
            if (!Number.isNaN(parsedFrom.getTime()) && !Number.isNaN(parsedTo.getTime()) && parsedFrom <= parsedTo) {
                startMonth = new Date(parsedFrom.getFullYear(), parsedFrom.getMonth(), 1);
                endMonth = new Date(parsedTo.getFullYear(), parsedTo.getMonth(), 1);
            } else {
                startMonth = new Date(now.getFullYear(), now.getMonth() - 11, 1);
            }
        } else if (preset === '3M') {
            startMonth = new Date(now.getFullYear(), now.getMonth() - 2, 1);
        } else if (preset === '6M') {
            startMonth = new Date(now.getFullYear(), now.getMonth() - 5, 1);
        } else if (preset === '2Y') {
            startMonth = new Date(now.getFullYear(), now.getMonth() - 23, 1);
        } else if (preset === 'ALL') {
            const earliest = new Date(earliestMs);
            startMonth = new Date(earliest.getFullYear(), earliest.getMonth(), 1);
        } else {
            startMonth = new Date(now.getFullYear(), now.getMonth() - 11, 1);
        }

        // For CUSTOM date range, optionally respect day-level filtering on sales inside window
        const customStartMs =
            preset === 'CUSTOM' && fromDate ? new Date(`${fromDate}T00:00:00`).getTime() : null;
        const customEndMs =
            preset === 'CUSTOM' && toDate ? new Date(`${toDate}T23:59:59`).getTime() : null;

        const filteredMonthTotals = new Map<string, number>();
        if (customStartMs !== null && customEndMs !== null && !Number.isNaN(customStartMs) && !Number.isNaN(customEndMs)) {
            customerSales.forEach((s) => {
                const d = new Date(s.date);
                const ms = d.getTime();
                if (Number.isNaN(ms) || ms < customStartMs || ms > customEndMs) return;
                const k = toMonthKey(d);
                filteredMonthTotals.set(k, (filteredMonthTotals.get(k) ?? 0) + (Number(s.amount) || 0));
            });
        }

        const points: MonthDatum[] = [];
        if (rpcSeries && rpcSeries.length > 0) {
            rpcSeries.forEach((pt) => {
                points.push({
                    key: pt.periodKey,
                    label: pt.periodLabel,
                    currentAmount: pt.currentAmount,
                    prevYearAmount: pt.prevYearAmount,
                    isCurrentMonth: pt.periodKey === currentMonthKey,
                });
            });
        } else if (granularity === 'yearly') {
            const startYear = new Date(`${resolvedStartIso}T00:00:00`).getFullYear();
            const endYear = new Date(`${resolvedEndIso}T00:00:00`).getFullYear();
            const yearTotals = new Map<number, number>();
            customerSales.forEach((s) => {
                const d = new Date(s.date);
                if (Number.isNaN(d.getTime())) return;
                yearTotals.set(d.getFullYear(), (yearTotals.get(d.getFullYear()) ?? 0) + (Number(s.amount) || 0));
            });
            for (let yr = startYear; yr <= endYear; yr++) {
                points.push({
                    key: String(yr),
                    label: String(yr),
                    currentAmount: yearTotals.get(yr) ?? 0,
                    prevYearAmount: yearTotals.get(yr - 1) ?? 0,
                    isCurrentMonth: yr === now.getFullYear(),
                });
            }
        } else {
            const cursor = new Date(startMonth.getFullYear(), startMonth.getMonth(), 1);
            let guard = 0;
            while (cursor <= endMonth && guard < 60) {
                guard++;
                const key = toMonthKey(cursor);
                const prevYearDate = new Date(cursor.getFullYear() - 1, cursor.getMonth(), 1);
                const prevYearKey = toMonthKey(prevYearDate);

                const currentAmount =
                    preset === 'CUSTOM' && customStartMs !== null
                        ? filteredMonthTotals.get(key) ?? 0
                        : monthTotals.get(key) ?? 0;

                points.push({
                    key,
                    label: cursor.toLocaleDateString('en-US', {
                        month: 'short',
                        year: points.length === 0 || cursor.getMonth() === 0 || guard > 12 ? '2-digit' : undefined,
                    }),
                    currentAmount,
                    prevYearAmount: monthTotals.get(prevYearKey) ?? 0,
                    isCurrentMonth: key === currentMonthKey,
                });
                cursor.setMonth(cursor.getMonth() + 1);
            }
        }

        const periodSales = points.reduce((s, p) => s + p.currentAmount, 0);
        const prevYearTotal = points.reduce((s, p) => s + p.prevYearAmount, 0);
        const monthlyAvg = points.length > 0 ? Math.round(periodSales / points.length) : 0;

        let peakPoint = points[0];
        for (const p of points) {
            if (!peakPoint || p.currentAmount > peakPoint.currentAmount) peakPoint = p;
        }

        // Compute Growth %: YoY comparison when Compare YoY is active & prior year has billing, else 2nd-half vs 1st-half window growth
        let growthPct: number | null = null;
        let growthLabel = 'Window Growth';

        if (compareYoY && prevYearTotal > 0) {
            growthPct = Math.round(((periodSales - prevYearTotal) / prevYearTotal) * 1000) / 10;
            growthLabel = 'vs Prior Year';
        } else if (points.length >= 2) {
            const mid = Math.floor(points.length / 2);
            const firstHalf = points.slice(0, mid).reduce((s, p) => s + p.currentAmount, 0);
            const secondHalf = points.slice(mid).reduce((s, p) => s + p.currentAmount, 0);
            if (firstHalf > 0) {
                growthPct = Math.round(((secondHalf - firstHalf) / firstHalf) * 1000) / 10;
                growthLabel = '2H vs 1H Trend';
            }
        }

        const startLabel = points[0]?.label || '—';
        const endLabel = points[points.length - 1]?.label || '—';

        return {
            chartData: points,
            windowSubtitle: `${startLabel} – ${endLabel} (${points.length} ${granularity === 'yearly' ? 'yr' : 'mo'})`,
            kpis: {
                periodSales,
                monthlyAvg,
                peakMonthLabel: peakPoint && peakPoint.currentAmount > 0 ? peakPoint.label : '—',
                peakMonthValue: peakPoint?.currentAmount ?? 0,
                growthPct,
                growthLabel,
            },
        };
    }, [
        customerSales,
        customer.salesThisMonth,
        preset,
        fromDate,
        toDate,
        compareYoY,
        now,
        rpcSeries,
        granularity,
        resolvedStartIso,
        resolvedEndIso,
    ]);

    return (
        <section className="rounded-xl border border-slate-800/90 bg-[#0e1525] p-4 shadow-sm">
            {/* Top Header & Interactive Controls */}
            <div className="flex flex-wrap items-center justify-between gap-3 mb-3.5">
                <div>
                    <div className="flex items-center gap-2">
                        <BarChart3 className="h-4 w-4 text-blue-400" />
                        <h3 className="text-sm font-bold text-white">Sales Performance Trajectory</h3>
                        <span className="rounded border border-slate-800 bg-slate-950 px-2 py-0.5 text-[10px] font-medium text-slate-400">
                            {windowSubtitle}
                        </span>
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                    {/* Bar | Line Switcher */}
                    <div className="inline-flex rounded-lg border border-slate-700/80 bg-slate-950 p-0.5 text-[11px]">
                        <button
                            type="button"
                            onClick={() => setChartKind('bar')}
                            className={`rounded-md px-2.5 py-1 font-semibold transition-colors cursor-pointer ${
                                chartKind === 'bar'
                                    ? 'bg-blue-600 text-white'
                                    : 'text-slate-400 hover:text-slate-200'
                            }`}
                        >
                            Bar
                        </button>
                        <button
                            type="button"
                            onClick={() => setChartKind('line')}
                            className={`rounded-md px-2.5 py-1 font-semibold transition-colors cursor-pointer ${
                                chartKind === 'line'
                                    ? 'bg-blue-600 text-white'
                                    : 'text-slate-400 hover:text-slate-200'
                            }`}
                        >
                            Line
                        </button>
                    </div>

                    {/* Monthly | Yearly Granularity Switcher */}
                    <div className="inline-flex rounded-lg border border-slate-700/80 bg-slate-950 p-0.5 text-[11px]">
                        <button
                            type="button"
                            onClick={() => setGranularity('monthly')}
                            className={`rounded-md px-2 py-1 font-semibold transition-colors cursor-pointer ${
                                granularity === 'monthly'
                                    ? 'bg-slate-800 text-white'
                                    : 'text-slate-400 hover:text-slate-200'
                            }`}
                        >
                            Mo
                        </button>
                        <button
                            type="button"
                            onClick={() => setGranularity('yearly')}
                            className={`rounded-md px-2 py-1 font-semibold transition-colors cursor-pointer ${
                                granularity === 'yearly'
                                    ? 'bg-slate-800 text-white'
                                    : 'text-slate-400 hover:text-slate-200'
                            }`}
                        >
                            Yr
                        </button>
                    </div>

                    {/* Presets: 3M, 6M, 1Y, 2Y, All */}
                    <div className="inline-flex rounded-lg border border-slate-700/80 bg-slate-950 p-0.5 text-[11px]">
                        {(['3M', '6M', '1Y', '2Y', 'ALL'] as const).map((r) => (
                            <button
                                key={r}
                                type="button"
                                onClick={() => setPreset(r)}
                                className={`rounded-md px-2 py-1 font-semibold transition-colors cursor-pointer ${
                                    preset === r
                                        ? 'bg-slate-800 text-white'
                                        : 'text-slate-400 hover:text-slate-200'
                                }`}
                            >
                                {r === 'ALL' ? 'All' : r}
                            </button>
                        ))}
                    </div>

                    {/* Custom Date Range From - To */}
                    <div
                        className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] ${
                            preset === 'CUSTOM'
                                ? 'border-blue-500/50 bg-blue-500/10 text-blue-200'
                                : 'border-slate-700/80 bg-slate-950 text-slate-300'
                        }`}
                    >
                        <Calendar className="h-3 w-3 text-slate-400 shrink-0" />
                        <input
                            type="date"
                            aria-label="Custom range from"
                            value={fromDate}
                            onChange={(e) => {
                                setFromDate(e.target.value);
                                setPreset('CUSTOM');
                            }}
                            className="bg-transparent text-[11px] text-slate-200 focus:outline-none w-[104px]"
                        />
                        <span className="text-slate-500">–</span>
                        <input
                            type="date"
                            aria-label="Custom range to"
                            value={toDate}
                            onChange={(e) => {
                                setToDate(e.target.value);
                                setPreset('CUSTOM');
                            }}
                            className="bg-transparent text-[11px] text-slate-200 focus:outline-none w-[104px]"
                        />
                    </div>

                    {/* Compare YoY Toggle */}
                    <button
                        type="button"
                        onClick={() => setCompareYoY((prev) => !prev)}
                        className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                            compareYoY
                                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                                : 'border-slate-700 bg-slate-900 text-slate-400 hover:text-slate-200'
                        }`}
                    >
                        <GitCompare className="h-3 w-3" />
                        Compare YoY
                    </button>
                </div>
            </div>

            {/* 4 Summary KPIs */}
            <div className="mb-3.5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <div className="rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 block">
                        Period Sales
                    </span>
                    <span className="mt-0.5 block text-base font-bold tabular-nums text-white">
                        {formatLakh(kpis.periodSales)}
                    </span>
                </div>
                <div className="rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 block">
                        Monthly Avg
                    </span>
                    <span className="mt-0.5 block text-base font-bold tabular-nums text-blue-300">
                        {formatLakh(kpis.monthlyAvg)}
                    </span>
                </div>
                <div className="rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 block">
                        Peak Month ({kpis.peakMonthLabel})
                    </span>
                    <span className="mt-0.5 block text-base font-bold tabular-nums text-emerald-300">
                        {kpis.peakMonthValue > 0 ? formatLakh(kpis.peakMonthValue) : '—'}
                    </span>
                </div>
                <div className="rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 block">
                        Growth % ({kpis.growthLabel})
                    </span>
                    {kpis.growthPct !== null ? (
                        <span
                            className={`mt-0.5 inline-flex items-center gap-1 text-base font-bold tabular-nums ${
                                kpis.growthPct >= 0 ? 'text-emerald-400' : 'text-red-400'
                            }`}
                        >
                            {kpis.growthPct >= 0 ? (
                                <TrendingUp className="h-4 w-4" />
                            ) : (
                                <TrendingDown className="h-4 w-4" />
                            )}
                            {kpis.growthPct >= 0 ? '+' : ''}
                            {kpis.growthPct}%
                        </span>
                    ) : (
                        <span className="mt-0.5 block text-base font-bold text-slate-500">—</span>
                    )}
                </div>
            </div>

            {/* Interactive Recharts Canvas */}
            <div className="h-[225px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                    {chartKind === 'bar' ? (
                        <ComposedChart data={chartData} margin={{ top: 8, right: 10, left: -12, bottom: 0 }}>
                            <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
                            <XAxis
                                dataKey="label"
                                tick={{ fill: '#94a3b8', fontSize: 11 }}
                                axisLine={{ stroke: '#1e293b' }}
                                tickLine={false}
                            />
                            <YAxis
                                tickFormatter={formatLakhAxis}
                                tick={{ fill: '#94a3b8', fontSize: 11 }}
                                axisLine={false}
                                tickLine={false}
                            />
                            <Tooltip
                                cursor={{ fill: 'rgba(59, 130, 246, 0.08)' }}
                                contentStyle={{
                                    backgroundColor: '#0b1220',
                                    borderColor: '#334155',
                                    borderRadius: '0.75rem',
                                    fontSize: '12px',
                                    color: '#f8fafc',
                                }}
                                formatter={(value: any, name: any) => [
                                    formatINR(Number(value) || 0),
                                    name === 'prevYearAmount' ? 'Prior Year (YoY)' : 'Period Sales',
                                ]}
                            />
                            <Bar
                                dataKey="currentAmount"
                                name="currentAmount"
                                fill="#3b82f6"
                                radius={[5, 5, 0, 0]}
                                maxBarSize={38}
                            />
                            {compareYoY && (
                                <Line
                                    type="monotone"
                                    dataKey="prevYearAmount"
                                    name="prevYearAmount"
                                    stroke="#10b981"
                                    strokeWidth={2}
                                    strokeDasharray="4 4"
                                    dot={{ r: 2.5, fill: '#10b981' }}
                                />
                            )}
                        </ComposedChart>
                    ) : (
                        <LineChart data={chartData} margin={{ top: 8, right: 10, left: -12, bottom: 0 }}>
                            <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" vertical={false} />
                            <XAxis
                                dataKey="label"
                                tick={{ fill: '#94a3b8', fontSize: 11 }}
                                axisLine={{ stroke: '#1e293b' }}
                                tickLine={false}
                            />
                            <YAxis
                                tickFormatter={formatLakhAxis}
                                tick={{ fill: '#94a3b8', fontSize: 11 }}
                                axisLine={false}
                                tickLine={false}
                            />
                            <Tooltip
                                contentStyle={{
                                    backgroundColor: '#0b1220',
                                    borderColor: '#334155',
                                    borderRadius: '0.75rem',
                                    fontSize: '12px',
                                    color: '#f8fafc',
                                }}
                                formatter={(value: any, name: any) => [
                                    formatINR(Number(value) || 0),
                                    name === 'prevYearAmount' ? 'Prior Year (YoY)' : 'Period Sales',
                                ]}
                            />
                            <Line
                                type="monotone"
                                dataKey="currentAmount"
                                name="currentAmount"
                                stroke="#3b82f6"
                                strokeWidth={2.5}
                                dot={{ r: 3.5, fill: '#3b82f6', strokeWidth: 0 }}
                                activeDot={{ r: 5 }}
                            />
                            {compareYoY && (
                                <Line
                                    type="monotone"
                                    dataKey="prevYearAmount"
                                    name="prevYearAmount"
                                    stroke="#10b981"
                                    strokeWidth={2}
                                    strokeDasharray="4 4"
                                    dot={{ r: 2.5, fill: '#10b981' }}
                                />
                            )}
                        </LineChart>
                    )}
                </ResponsiveContainer>
            </div>
        </section>
    );
};
