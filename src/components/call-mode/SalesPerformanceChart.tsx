import React, { useEffect, useMemo, useState } from 'react';
import {
    Bar,
    CartesianGrid,
    Cell,
    ComposedChart,
    Line,
    ResponsiveContainer,
    Tooltip,
    XAxis,
    YAxis,
} from 'recharts';
import {
    AlertTriangle,
    Banknote,
    BarChart3,
    Calendar,
    Check,
    GitCompare,
    TrendingDown,
    TrendingUp,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { useToast } from '../../contexts/ToastContext';
import { formatActivityRemark } from '../../lib/activityTelemetry';
import { extractOwnerTag } from '../../lib/pacingAndRouting';
import { extractGapReasons, upsertGapReasonTag } from '../../lib/partnerMetadata';
import { computePartnerTrajectory } from '../../lib/partnerTrajectory';
import * as api from '../../services/api';
import { formatINR, formatLakh, formatLakhAxis } from '../crm-dashboard/format';
import type { Customer, Payment, Sale, SalesTimeseriesPoint } from '../../types';

type ChartKind = 'bar' | 'line';
type Granularity = 'monthly' | 'yearly';
type RangePreset = '3M' | '6M' | '1Y' | '2Y' | 'ALL' | 'CUSTOM';

const GAP_REASON_PRESETS = ['Stock Excess', 'Competitor Switch', 'Credit Hold', 'Seasonal Pause'];

interface SalesPerformanceChartProps {
    customer: Customer;
    customerSales: Sale[];
    customerPayments: Payment[];
    onLogZeroOrderGap?: (periodLabel: string) => void;
}

interface MonthDatum {
    key: string;
    label: string;
    currentAmount: number;
    collectionsAmount: number;
    prevYearAmount: number;
    isCurrentMonth: boolean;
    isZeroGap: boolean;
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
    customerPayments,
    onLogZeroOrderGap,
}) => {
    const { isDemoMode, updateCustomer, addRemark } = useApp();
    const { addToast } = useToast();
    const now = useMemo(() => new Date(), []);
    const [chartKind, setChartKind] = useState<ChartKind>('bar');
    const [granularity, setGranularity] = useState<Granularity>('monthly');
    const [preset, setPreset] = useState<RangePreset>('1Y');
    const [compareYoY, setCompareYoY] = useState<boolean>(false);
    const [showCollections, setShowCollections] = useState<boolean>(true);
    const [fromDate, setFromDate] = useState<string>(() => {
        const d = new Date(now.getFullYear(), now.getMonth() - 11, 1);
        return toLocalIsoDate(d);
    });
    const [toDate, setToDate] = useState<string>(() => toLocalIsoDate(now));
    const [rpcSeries, setRpcSeries] = useState<SalesTimeseriesPoint[] | null>(null);
    const [activeGapPicker, setActiveGapPicker] = useState<string | null>(null);
    const [customGapReason, setCustomGapReason] = useState('');

    const gapReasonsMap = useMemo(() => extractGapReasons(customer.tags), [customer.tags]);
    const trajectory = useMemo(
        () => computePartnerTrajectory(customer, customerSales, now),
        [customer, customerSales, now],
    );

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
        setActiveGapPicker(null);
        setCustomGapReason('');
    }, [customer.id]);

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

    const handleSaveGapReason = async (periodLabel: string, reason: string) => {
        const trimmed = reason.trim();
        if (!trimmed) return;
        const owner = extractOwnerTag(customer.tags);
        const nextTags = upsertGapReasonTag(customer.tags, periodLabel, trimmed);
        try {
            await updateCustomer(customer.id, { tags: nextTags });
            await addRemark(
                customer.id,
                formatActivityRemark({
                    channel: 'Call',
                    outcome: 'Connected',
                    execName: owner,
                    body: `Zero-Order Gap (${periodLabel}): ${trimmed}`,
                }),
            );
            setActiveGapPicker(null);
            setCustomGapReason('');
            addToast(`Logged gap reason for ${periodLabel}: ${trimmed}`, 'success');
        } catch (err: any) {
            addToast(err?.message || 'Failed to save gap reason', 'error');
        }
    };

    const { chartData, zeroGaps, kpis, windowSubtitle } = useMemo(() => {
        const monthTotals = new Map<string, number>();
        const paymentMonthTotals = new Map<string, number>();
        const paymentYearTotals = new Map<string, number>();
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

        customerPayments.forEach((p) => {
            const d = new Date(p.date);
            if (Number.isNaN(d.getTime())) return;
            const amt = Number(p.amount) || 0;
            if (amt <= 0) return;
            const mk = toMonthKey(d);
            const yk = String(d.getFullYear());
            paymentMonthTotals.set(mk, (paymentMonthTotals.get(mk) ?? 0) + amt);
            paymentYearTotals.set(yk, (paymentYearTotals.get(yk) ?? 0) + amt);
        });

        const currentMonthKey = toMonthKey(now);
        if ((monthTotals.get(currentMonthKey) ?? 0) === 0 && (customer.salesThisMonth || 0) > 0) {
            monthTotals.set(currentMonthKey, Number(customer.salesThisMonth) || 0);
        }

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

        const rawPoints: Omit<MonthDatum, 'isZeroGap'>[] = [];

        if (rpcSeries && rpcSeries.length > 0) {
            rpcSeries.forEach((pt) => {
                rawPoints.push({
                    key: pt.periodKey,
                    label: pt.periodLabel,
                    currentAmount: pt.currentAmount,
                    collectionsAmount:
                        granularity === 'yearly'
                            ? paymentYearTotals.get(pt.periodKey) ?? 0
                            : paymentMonthTotals.get(pt.periodKey) ?? 0,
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
                rawPoints.push({
                    key: String(yr),
                    label: String(yr),
                    currentAmount: yearTotals.get(yr) ?? 0,
                    collectionsAmount: paymentYearTotals.get(String(yr)) ?? 0,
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

                rawPoints.push({
                    key,
                    label: cursor.toLocaleDateString('en-US', {
                        month: 'short',
                        year:
                            rawPoints.length === 0 || cursor.getMonth() === 0 || guard > 12
                                ? '2-digit'
                                : undefined,
                    }),
                    currentAmount,
                    collectionsAmount: paymentMonthTotals.get(key) ?? 0,
                    prevYearAmount: monthTotals.get(prevYearKey) ?? 0,
                    isCurrentMonth: key === currentMonthKey,
                });
                cursor.setMonth(cursor.getMonth() + 1);
            }
        }

        const points: MonthDatum[] = rawPoints.map((pt) => ({
            ...pt,
            isZeroGap: pt.currentAmount <= 0,
        }));
        const zeroGapPoints = points.filter((p) => p.isZeroGap);

        const periodSales = points.reduce((s, p) => s + p.currentAmount, 0);
        const totalCollections = points.reduce((s, p) => s + p.collectionsAmount, 0);
        const prevYearTotal = points.reduce((s, p) => s + p.prevYearAmount, 0);
        const monthlyAvg = points.length > 0 ? Math.round(periodSales / points.length) : 0;

        const mtdBilled = monthTotals.get(currentMonthKey) ?? Number(customer.salesThisMonth) ?? 0;
        const baseline3m =
            trajectory.rolling3mAvg > 0 ? trajectory.rolling3mAvg : Number(customer.avg6MoSales) || 0;
        const monthlyGoal = Math.max(
            Number(customer.monthlyPotential) || 0,
            Math.round(baseline3m * 1.15),
        );
        const mtdVsGoalPct =
            monthlyGoal > 0 ? Math.round((mtdBilled / monthlyGoal) * 100) : null;

        let peakPoint = points[0];
        for (const p of points) {
            if (!peakPoint || p.currentAmount > peakPoint.currentAmount) peakPoint = p;
        }

        let growthPct: number | null = null;
        let growthLabel = 'MoM Growth';

        if (compareYoY && prevYearTotal > 0) {
            growthPct = Math.round(((periodSales - prevYearTotal) / prevYearTotal) * 1000) / 10;
            growthLabel = 'YoY Growth';
        } else if (points.length >= 2) {
            const latest = points[points.length - 1];
            const prev = points[points.length - 2];
            const priorPrev = points.length >= 3 ? points[points.length - 3] : null;

            if (latest.currentAmount > 0 && prev.currentAmount > 0) {
                growthPct =
                    Math.round(((latest.currentAmount - prev.currentAmount) / prev.currentAmount) * 1000) / 10;
                growthLabel = `${latest.label} vs ${prev.label} MoM`;
            } else if (priorPrev && prev.currentAmount > 0 && priorPrev.currentAmount > 0) {
                growthPct =
                    Math.round(((prev.currentAmount - priorPrev.currentAmount) / priorPrev.currentAmount) * 1000) / 10;
                growthLabel = `${prev.label} vs ${priorPrev.label} MoM`;
            } else {
                growthPct = null;
                growthLabel = 'MoM (No Prior Base)';
            }
        }

        const startLabel = points[0]?.label || '—';
        const endLabel = points[points.length - 1]?.label || '—';

        return {
            chartData: points,
            zeroGaps: zeroGapPoints,
            windowSubtitle: `${startLabel} – ${endLabel} (${points.length} ${granularity === 'yearly' ? 'yr' : 'mo'})`,
            kpis: {
                periodSales,
                totalCollections,
                monthlyAvg,
                mtdBilled,
                baseline3m,
                monthlyGoal,
                mtdVsGoalPct,
                mtdVsAvgPct:
                    baseline3m > 0
                        ? Math.round(((mtdBilled - baseline3m) / baseline3m) * 1000) / 10
                        : null,
                peakMonthLabel: peakPoint && peakPoint.currentAmount > 0 ? peakPoint.label : '—',
                peakMonthValue: peakPoint?.currentAmount ?? 0,
                growthPct,
                growthLabel,
            },
        };
    }, [
        customerSales,
        customerPayments,
        customer.salesThisMonth,
        customer.avg6MoSales,
        trajectory.rolling3mAvg,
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
        <section className="rounded-xl border border-border bg-card p-4 shadow-sm text-foreground">
            {/* Top Header & Interactive Controls */}
            <div className="flex flex-wrap items-center justify-between gap-2.5 mb-3.5">
                <div className="flex flex-wrap items-center gap-2">
                    <BarChart3 className="h-4 w-4 text-primary" />
                    <h3 className="text-sm font-bold text-foreground">Sales performance</h3>
                    <span className="rounded border border-border bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                        {windowSubtitle}
                    </span>
                    {kpis.monthlyGoal > 0 ? (
                        <span
                            className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold tabular-nums ${
                                (kpis.mtdVsGoalPct ?? 0) >= 85
                                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                                    : 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                            }`}
                        >
                            MTD {formatLakh(kpis.mtdBilled)} vs. {formatLakh(kpis.monthlyGoal)} Goal ({kpis.mtdVsGoalPct ?? 0}%)
                        </span>
                    ) : kpis.baseline3m > 0 ? (
                        <span
                            className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold tabular-nums ${
                                (kpis.mtdVsAvgPct ?? 0) >= 0
                                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                                    : 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                            }`}
                        >
                            MTD {formatLakh(kpis.mtdBilled)} vs {formatLakh(kpis.baseline3m)} 3M Avg (
                            {(kpis.mtdVsAvgPct ?? 0) >= 0 ? '+' : ''}
                            {kpis.mtdVsAvgPct}%)
                        </span>
                    ) : null}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                    {/* Bar | Line Switcher */}
                    <div className="inline-flex rounded-lg border border-border bg-muted/60 p-0.5 text-[11px]">
                        <button
                            type="button"
                            onClick={() => setChartKind('bar')}
                            className={`rounded-md px-2.5 py-1 font-semibold transition-colors cursor-pointer ${
                                chartKind === 'bar'
                                    ? 'bg-primary text-primary-foreground shadow-sm'
                                    : 'text-muted-foreground hover:text-foreground'
                            }`}
                        >
                            Bar
                        </button>
                        <button
                            type="button"
                            onClick={() => setChartKind('line')}
                            className={`rounded-md px-2.5 py-1 font-semibold transition-colors cursor-pointer ${
                                chartKind === 'line'
                                    ? 'bg-primary text-primary-foreground shadow-sm'
                                    : 'text-muted-foreground hover:text-foreground'
                            }`}
                        >
                            Line
                        </button>
                    </div>

                    {/* Monthly | Yearly */}
                    <div className="inline-flex rounded-lg border border-border bg-muted/60 p-0.5 text-[11px]">
                        <button
                            type="button"
                            onClick={() => setGranularity('monthly')}
                            className={`rounded-md px-2 py-1 font-semibold transition-colors cursor-pointer ${
                                granularity === 'monthly'
                                    ? 'bg-card text-foreground shadow-sm'
                                    : 'text-muted-foreground hover:text-foreground'
                            }`}
                        >
                            Mo
                        </button>
                        <button
                            type="button"
                            onClick={() => setGranularity('yearly')}
                            className={`rounded-md px-2 py-1 font-semibold transition-colors cursor-pointer ${
                                granularity === 'yearly'
                                    ? 'bg-card text-foreground shadow-sm'
                                    : 'text-muted-foreground hover:text-foreground'
                            }`}
                        >
                            Yr
                        </button>
                    </div>

                    {/* Presets */}
                    <div className="inline-flex rounded-lg border border-border bg-muted/60 p-0.5 text-[11px]">
                        {(['3M', '6M', '1Y', '2Y', 'ALL'] as const).map((r) => (
                            <button
                                key={r}
                                type="button"
                                onClick={() => setPreset(r)}
                                className={`rounded-md px-2 py-1 font-semibold transition-colors cursor-pointer ${
                                    preset === r
                                        ? 'bg-card text-foreground shadow-sm'
                                        : 'text-muted-foreground hover:text-foreground'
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
                                ? 'border-primary/50 bg-primary/10 text-foreground'
                                : 'border-border bg-muted/60 text-foreground'
                        }`}
                    >
                        <Calendar className="h-3 w-3 text-muted-foreground shrink-0" />
                        <input
                            type="date"
                            aria-label="Custom range from"
                            value={fromDate}
                            onChange={(e) => {
                                setFromDate(e.target.value);
                                setPreset('CUSTOM');
                            }}
                            className="bg-transparent text-[11px] text-foreground focus:outline-none w-[100px]"
                        />
                        <span className="text-muted-foreground">–</span>
                        <input
                            type="date"
                            aria-label="Custom range to"
                            value={toDate}
                            onChange={(e) => {
                                setToDate(e.target.value);
                                setPreset('CUSTOM');
                            }}
                            className="bg-transparent text-[11px] text-foreground focus:outline-none w-[100px]"
                        />
                    </div>

                    {/* Compare YoY Toggle */}
                    <button
                        type="button"
                        onClick={() => setCompareYoY((prev) => !prev)}
                        className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                            compareYoY
                                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                : 'border-border bg-muted/60 text-muted-foreground hover:text-foreground'
                        }`}
                    >
                        <GitCompare className="h-3 w-3" />
                        YoY
                    </button>

                    {/* Show Collections Overlay Toggle */}
                    <button
                        type="button"
                        onClick={() => setShowCollections((prev) => !prev)}
                        className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                            showCollections
                                ? 'border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                : 'border-border bg-muted/60 text-muted-foreground hover:text-foreground'
                        }`}
                    >
                        <Banknote className="h-3 w-3" />
                        Collections
                    </button>
                </div>
            </div>

            {/* 4 Summary KPIs (Borderless Soft Surface Fills) */}
            <div className="mb-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <div className="rounded-lg bg-slate-50/80 dark:bg-slate-800/60 px-3 py-2">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground block">
                        Period Sales {showCollections ? '· Collected' : ''}
                    </span>
                    <div className="mt-0.5 flex items-baseline gap-2">
                        <span className="text-base font-bold tabular-nums text-foreground">
                            {formatLakh(kpis.periodSales)}
                        </span>
                        {showCollections && (
                            <span className="text-xs font-semibold tabular-nums text-amber-600 dark:text-amber-300">
                                ({formatLakh(kpis.totalCollections)})
                            </span>
                        )}
                    </div>
                </div>
                <div className="rounded-lg bg-slate-50/80 dark:bg-slate-800/60 px-3 py-2">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground block">
                        Monthly Avg
                    </span>
                    <span className="mt-0.5 block text-base font-bold tabular-nums text-primary">
                        {formatLakh(kpis.monthlyAvg)}
                    </span>
                </div>
                <div className="rounded-lg bg-slate-50/80 dark:bg-slate-800/60 px-3 py-2">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground block">
                        Peak ({kpis.peakMonthLabel})
                    </span>
                    <span className="mt-0.5 block text-base font-bold tabular-nums text-emerald-600 dark:text-emerald-300">
                        {kpis.peakMonthValue > 0 ? formatLakh(kpis.peakMonthValue) : '—'}
                    </span>
                </div>
                <div className="rounded-lg bg-slate-50/80 dark:bg-slate-800/60 px-3 py-2">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground block truncate">
                        {kpis.growthLabel}
                    </span>
                    {kpis.growthPct !== null ? (
                        <span
                            className={`mt-0.5 inline-flex items-center gap-1 text-base font-bold tabular-nums ${
                                kpis.growthPct >= 0
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-red-600 dark:text-red-400'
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
                        <span className="mt-0.5 block text-sm font-semibold text-muted-foreground">
                            N/A
                        </span>
                    )}
                </div>
            </div>

            {/* Interactive Recharts Canvas (Semantic Light/Dark Theme Tokens) */}
            <div className="h-[215px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart
                        data={chartData}
                        margin={{ top: 8, right: 10, left: -12, bottom: 0 }}
                        onClick={(state: any) => {
                            const active = state?.activePayload?.[0]?.payload as MonthDatum | undefined;
                            if (active?.isZeroGap) {
                                setActiveGapPicker(active.label);
                            }
                        }}
                    >
                        <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
                        <XAxis
                            dataKey="label"
                            interval={chartData.length <= 12 ? 0 : 'preserveStartEnd'}
                            minTickGap={12}
                            tick={{ fill: 'var(--muted-foreground)', fontSize: 11 }}
                            axisLine={{ stroke: 'var(--border)' }}
                            tickLine={false}
                        />
                        <YAxis
                            tickFormatter={formatLakhAxis}
                            tick={{ fill: 'var(--muted-foreground)', fontSize: 11 }}
                            axisLine={false}
                            tickLine={false}
                        />
                        <Tooltip
                            cursor={{ fill: 'rgba(59, 130, 246, 0.08)' }}
                            contentStyle={{
                                backgroundColor: 'var(--popover)',
                                borderColor: 'var(--border)',
                                borderRadius: '0.75rem',
                                fontSize: '12px',
                                color: 'var(--popover-foreground)',
                                boxShadow: '0 8px 24px rgba(15, 23, 42, 0.14)',
                            }}
                            formatter={(value: any, name: any) => [
                                formatINR(Number(value) || 0),
                                name === 'prevYearAmount'
                                    ? 'Prior Year (YoY)'
                                    : name === 'collectionsAmount'
                                      ? 'Collections Received'
                                      : 'Billed Sales',
                            ]}
                        />
                        {chartKind === 'bar' ? (
                            <Bar
                                dataKey="currentAmount"
                                name="currentAmount"
                                radius={[5, 5, 0, 0]}
                                maxBarSize={32}
                            >
                                {chartData.map((entry) => (
                                    <Cell
                                        key={entry.key}
                                        fill={entry.isZeroGap ? '#f59e0b' : '#3b82f6'}
                                        fillOpacity={entry.isZeroGap ? 0.35 : 0.92}
                                    />
                                ))}
                            </Bar>
                        ) : (
                            <Line
                                type="monotone"
                                dataKey="currentAmount"
                                name="currentAmount"
                                stroke="#3b82f6"
                                strokeWidth={2.5}
                                dot={(props: any) => {
                                    const { cx, cy, payload } = props;
                                    if (typeof cx !== 'number' || typeof cy !== 'number') return <g />;
                                    return (
                                        <circle
                                            key={payload?.key}
                                            cx={cx}
                                            cy={cy}
                                            r={payload?.isZeroGap ? 4.5 : 3.5}
                                            fill={payload?.isZeroGap ? '#f59e0b' : '#3b82f6'}
                                            stroke={payload?.isZeroGap ? '#fcd34d' : 'none'}
                                            strokeWidth={payload?.isZeroGap ? 1.5 : 0}
                                        />
                                    );
                                }}
                                activeDot={{ r: 5 }}
                            />
                        )}

                        {showCollections &&
                            (chartKind === 'bar' ? (
                                <Bar
                                    dataKey="collectionsAmount"
                                    name="collectionsAmount"
                                    fill="#f59e0b"
                                    radius={[4, 4, 0, 0]}
                                    maxBarSize={24}
                                />
                            ) : (
                                <Line
                                    type="monotone"
                                    dataKey="collectionsAmount"
                                    name="collectionsAmount"
                                    stroke="#f59e0b"
                                    strokeWidth={2}
                                    dot={{ r: 2.5, fill: '#f59e0b' }}
                                />
                            ))}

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
                </ResponsiveContainer>
            </div>

            {/* Persistent Zero-Order Gap Indicators */}
            {zeroGaps.length > 0 && (
                <div className="mt-3 space-y-2 rounded-lg bg-slate-50/80 dark:bg-slate-800/50 px-3 py-2 text-[11px]">
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-amber-800 dark:text-amber-300 shrink-0">
                            <AlertTriangle className="h-3.5 w-3.5" />
                            Zero-Order Gaps ({zeroGaps.length}):
                        </span>
                        <div className="flex flex-wrap items-center gap-1.5">
                            {zeroGaps.slice(0, 8).map((gap) => {
                                const loggedReason = gapReasonsMap[gap.label];
                                return (
                                    <button
                                        key={gap.key}
                                        type="button"
                                        onClick={() =>
                                            setActiveGapPicker((prev) =>
                                                prev === gap.label ? null : gap.label,
                                            )
                                        }
                                        className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-semibold transition-colors cursor-pointer ${
                                            loggedReason
                                                ? 'border-emerald-200/80 bg-emerald-50/70 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-200'
                                                : 'bg-amber-50/60 text-amber-800 border-amber-200/80 hover:bg-amber-100/70 dark:bg-amber-500/10 dark:text-amber-200 dark:border-amber-500/30 dark:hover:bg-amber-500/20'
                                        }`}
                                    >
                                        {loggedReason ? (
                                            <>
                                                <Check className="h-2.5 w-2.5" />
                                                {gap.label}: {loggedReason}
                                            </>
                                        ) : (
                                            `${gap.label} (₹0) + Log Reason`
                                        )}
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    {activeGapPicker && (
                        <div className="flex flex-wrap items-center gap-1.5 border-t border-border pt-2">
                            <span className="text-[10px] font-semibold text-foreground mr-1">
                                Log pause reason for {activeGapPicker}:
                            </span>
                            {GAP_REASON_PRESETS.map((reason) => (
                                <button
                                    key={reason}
                                    type="button"
                                    onClick={() => void handleSaveGapReason(activeGapPicker, reason)}
                                    className="rounded border border-border bg-card px-2 py-0.5 text-[10px] font-medium text-foreground hover:border-primary hover:text-primary cursor-pointer"
                                >
                                    {reason}
                                </button>
                            ))}
                            <input
                                type="text"
                                value={customGapReason}
                                onChange={(e) => setCustomGapReason(e.target.value)}
                                placeholder="Custom reason…"
                                className="rounded border border-border bg-background px-2 py-0.5 text-[10px] text-foreground focus:border-primary focus:outline-none"
                            />
                            <button
                                type="button"
                                disabled={!customGapReason.trim()}
                                onClick={() => void handleSaveGapReason(activeGapPicker, customGapReason)}
                                className="rounded bg-primary px-2 py-0.5 text-[10px] font-semibold text-primary-foreground disabled:opacity-45 cursor-pointer"
                            >
                                Save
                            </button>
                            {onLogZeroOrderGap && (
                                <button
                                    type="button"
                                    onClick={() => onLogZeroOrderGap(activeGapPicker)}
                                    className="ml-auto text-[10px] font-medium text-primary hover:underline cursor-pointer"
                                >
                                    Open in Call Log →
                                </button>
                            )}
                        </div>
                    )}
                </div>
            )}
        </section>
    );
};
