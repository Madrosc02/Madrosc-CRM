import React, { useEffect, useMemo, useState } from 'react';
import {
    AlertTriangle,
    Check,
    Copy,
    ExternalLink,
    FileCheck2,
    FileUp,
    Mail,
    MapPin,
    Phone,
    ShieldAlert,
    Target,
    TrendingUp,
    User,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { useToast } from '../../contexts/ToastContext';
import { computePartnerTrajectory } from '../../lib/partnerTrajectory';
import { formatDisplayDate, formatINR, formatLakh } from '../crm-dashboard/format';
import type { Customer, Goal, Invoice, Remark, Sale, Task } from '../../types';

interface CallModeLeftColumnProps {
    customer: Customer;
    customerSales: Sale[];
    customerInvoices: Invoice[];
    customerRemarks: Remark[];
    customerTasks: Task[];
    onOpenFullProfile: () => void;
    onOpenInvoiceScan: () => void;
}

const TIER_BADGE_CLASSES: Record<string, string> = {
    Platinum: 'bg-cyan-500/15 text-cyan-300 border-cyan-400/30',
    Gold: 'bg-amber-500/15 text-amber-300 border-amber-400/30',
    Silver: 'bg-slate-400/15 text-slate-200 border-slate-400/30',
    Bronze: 'bg-orange-500/15 text-orange-300 border-orange-400/30',
    Dead: 'bg-red-500/15 text-red-300 border-red-400/30',
};

export const CallModeLeftColumn: React.FC<CallModeLeftColumnProps> = ({
    customer,
    customerSales,
    customerInvoices,
    customerRemarks,
    customerTasks,
    onOpenFullProfile,
    onOpenInvoiceScan,
}) => {
    const { getGoalsForCustomer } = useApp();
    const { addToast } = useToast();
    const [activeGoal, setActiveGoal] = useState<Goal | null>(null);
    const [copiedField, setCopiedField] = useState<'phone' | 'email' | null>(null);

    useEffect(() => {
        let cancelled = false;
        getGoalsForCustomer(customer.id)
            .then(({ goals }) => {
                if (!cancelled) {
                    const ongoing = (goals || []).find((g) => g.status === 'InProgress') || goals?.[0] || null;
                    setActiveGoal(ongoing);
                }
            })
            .catch(() => {
                if (!cancelled) setActiveGoal(null);
            });
        return () => {
            cancelled = true;
        };
    }, [customer.id, getGoalsForCustomer]);

    const handleCopy = async (value: string | undefined, field: 'phone' | 'email') => {
        if (!value) return;
        try {
            await navigator.clipboard.writeText(value);
            setCopiedField(field);
            addToast(`${field === 'phone' ? 'Phone' : 'Email'} copied`, 'success');
            setTimeout(() => setCopiedField((prev) => (prev === field ? null : prev)), 1800);
        } catch {
            addToast('Failed to copy to clipboard', 'error');
        }
    };

    const cutoffEnd = useMemo(() => {
        const d = new Date();
        return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);
    }, []);

    const trajectory = useMemo(
        () => computePartnerTrajectory(customer, customerSales, cutoffEnd),
        [customer, customerSales, cutoffEnd],
    );

    // Overdue Aging Buckets (0-30d, 31-60d, 60d+) reconciled to outstandingBalance
    const aging = useMemo(() => {
        const outstanding = Number(customer.outstandingBalance) || 0;
        let d0_30 = 0;
        let d31_60 = 0;
        let d60_plus = 0;

        if (outstanding > 0) {
            const sortedInv = [...customerInvoices].sort(
                (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime(),
            );
            let remaining = outstanding;
            const nowMs = cutoffEnd.getTime();

            // Allocate outstanding across oldest invoices first (standard AR aging)
            // Wait: if invoices exist, check newest vs oldest unpaid; allocate oldest-first for unpaid risk visibility
            for (const inv of sortedInv) {
                if (remaining <= 0) break;
                const invAmt = Number(inv.totalAmount) || 0;
                const invMs = new Date(inv.date).getTime();
                if (Number.isNaN(invMs) || invAmt <= 0) continue;
                const ageDays = Math.max(0, Math.floor((nowMs - invMs) / (1000 * 60 * 60 * 24)));
                const alloc = Math.min(remaining, invAmt);
                if (ageDays > 60) d60_plus += alloc;
                else if (ageDays > 30) d31_60 += alloc;
                else d0_30 += alloc;
                remaining -= alloc;
            }

            if (remaining > 0) {
                const days = customer.daysSinceLastOrder || 0;
                if (days > 60) d60_plus += remaining;
                else if (days > 30) d31_60 += remaining;
                else d0_30 += remaining;
            }
        }

        const overdueTotal = d31_60 + d60_plus;
        return { outstanding, d0_30, d31_60, d60_plus, overdueTotal };
    }, [customer.outstandingBalance, customer.daysSinceLastOrder, customerInvoices, cutoffEnd]);

    // Unified Customer Health Score (synced with overdue aging & credit hold risk)
    const health = useMemo(() => {
        const hasCreditHold =
            customer.flag === 'Red' ||
            (customer.tags || []).some((t) => t.toLowerCase().includes('credit hold'));

        // 1. Payment & Overdue Risk (45% weight)
        let paymentScore = 100;
        let paymentLabel = 'Clean';
        if (hasCreditHold || aging.d60_plus > 0) {
            paymentScore = 15;
            paymentLabel = aging.d60_plus > 0 ? '60d+ Overdue' : 'Credit Hold';
        } else if (aging.d31_60 > 0) {
            paymentScore = 40;
            paymentLabel = '31–60d Overdue';
        } else if (aging.outstanding > 0) {
            paymentScore = 78;
            paymentLabel = 'Current Dues';
        }

        // 2. Order Rhythm vs Reorder Cycle (35% weight)
        const days = customer.daysSinceLastOrder ?? 999;
        let orderScore = 100;
        let orderLabel = 'Active';
        if (days > Math.max(45, trajectory.avgReorderCycleDays * 1.5)) {
            orderScore = 20;
            orderLabel = `${days}d Idle`;
        } else if (days > trajectory.avgReorderCycleDays) {
            orderScore = 60;
            orderLabel = 'Due Soon';
        }

        // 3. Engagement (20% weight)
        let engagementScore = 25;
        let engagementLabel = 'Cold';
        if (customerRemarks.length > 0) {
            const latestMs = customerRemarks.reduce((max, r) => {
                const t = new Date(r.timestamp).getTime();
                return Number.isNaN(t) ? max : Math.max(max, t);
            }, -Infinity);
            const daysSinceChat = Number.isFinite(latestMs) ? (Date.now() - latestMs) / (1000 * 3600 * 24) : 999;
            if (daysSinceChat <= 14) {
                engagementScore = 100;
                engagementLabel = 'High';
            } else if (daysSinceChat <= 45) {
                engagementScore = 65;
                engagementLabel = 'Moderate';
            }
        }

        const totalScore = Math.round(paymentScore * 0.45 + orderScore * 0.35 + engagementScore * 0.2);
        const status = totalScore >= 80 ? 'Healthy' : totalScore >= 55 ? 'Watch' : 'At Risk';

        return {
            totalScore,
            status,
            hasCreditHold,
            paymentScore,
            paymentLabel,
            orderScore,
            orderLabel,
            engagementScore,
            engagementLabel,
        };
    }, [customer.flag, customer.tags, customer.daysSinceLastOrder, aging, trajectory.avgReorderCycleDays, customerRemarks]);

    // Credit Limit vs Used (clean deterministic limit derived from avg6MoSales when no explicit field exists)
    const creditMetrics = useMemo(() => {
        const baseLimit = Math.max(300000, Math.ceil(((customer.avg6MoSales || 200000) * 0.5) / 50000) * 50000);
        const limit = Math.max(baseLimit, aging.outstanding);
        const pct = limit > 0 ? Math.min(100, Math.round((aging.outstanding / limit) * 100)) : 0;
        return { used: aging.outstanding, limit, pct };
    }, [customer.avg6MoSales, aging.outstanding]);

    // DL 20B/21B Compliance Check
    const dlStatus = useMemo(() => {
        const dlTask = customerTasks.find(
            (t) => !t.completed && /(dl|drug license|20b|21b|expiry)/i.test(t.task),
        );
        const hasDlTag = (customer.tags || []).some((t) => /(dl|expiry|kyc)/i.test(t));
        if (dlTask) {
            return {
                isWarning: true,
                label: `DL 20B/21B Due: ${formatDisplayDate(dlTask.dueDate.slice(0, 10))}`,
            };
        }
        if (hasDlTag) {
            return { isWarning: true, label: 'DL 20B/21B Renewal Pending' };
        }
        return { isWarning: false, label: 'DL 20B/21B Active' };
    }, [customerTasks, customer.tags]);

    // 1Y 12-Month Sales Sparkline
    const yearlySparkline = useMemo(() => {
        const months: { key: string; label: string; amount: number; isPartial: boolean }[] = [];
        const map = new Map<string, number>();

        for (let offset = 11; offset >= 0; offset--) {
            const d = new Date(cutoffEnd.getFullYear(), cutoffEnd.getMonth() - offset, 1);
            const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
            const label = d.toLocaleDateString('en-US', { month: 'short' });
            months.push({ key, label, amount: 0, isPartial: offset === 0 });
            map.set(key, 0);
        }

        customerSales.forEach((s) => {
            const d = new Date(s.date);
            if (Number.isNaN(d.getTime()) || d > cutoffEnd) return;
            const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
            if (map.has(key)) {
                map.set(key, (map.get(key) ?? 0) + (Number(s.amount) || 0));
            }
        });

        const curKey = months[months.length - 1]?.key;
        if (curKey && (map.get(curKey) ?? 0) === 0 && (customer.salesThisMonth || 0) > 0) {
            map.set(curKey, Number(customer.salesThisMonth) || 0);
        }

        const series = months.map((m) => ({ ...m, amount: map.get(m.key) ?? 0 }));
        const total = series.reduce((s, m) => s + m.amount, 0);
        const max = Math.max(1, ...series.map((m) => m.amount));
        return { series, total, max };
    }, [customerSales, customer.salesThisMonth, cutoffEnd]);

    const goalPct = activeGoal
        ? Math.min(100, Math.round(((Number(activeGoal.currentAmount) || 0) / Math.max(1, Number(activeGoal.targetAmount) || 1)) * 100))
        : null;

    const locationParts = [customer.town, customer.district, customer.state].filter(Boolean);
    const locationLine = locationParts.slice(0, 2).join(', ') || customer.state || 'Unknown';

    return (
        <aside className="flex flex-col gap-3.5">
            {/* 1. Partner Identity & Compliance Header Card */}
            <section className="rounded-xl border border-slate-800/90 bg-[#0e1525] p-4 shadow-sm">
                <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 mb-1.5">
                            <span
                                className={`inline-flex items-center rounded border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                                    TIER_BADGE_CLASSES[customer.tier] || TIER_BADGE_CLASSES.Bronze
                                }`}
                            >
                                {customer.tier || 'Bronze'}
                            </span>
                            <span
                                className={`inline-flex items-center rounded border px-2 py-0.5 text-[10px] font-semibold ${
                                    trajectory.cohort === 'At-Risk'
                                        ? 'bg-red-500/15 text-red-300 border-red-400/30'
                                        : trajectory.cohort === 'Slipping'
                                          ? 'bg-amber-500/15 text-amber-300 border-amber-400/30'
                                          : 'bg-blue-500/15 text-blue-300 border-blue-400/25'
                                }`}
                            >
                                {trajectory.cohort}
                            </span>
                        </div>
                        <h2 className="text-lg font-bold tracking-tight text-white leading-snug">
                            {customer.firmName || customer.name}
                        </h2>
                        <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-400">
                            <MapPin className="h-3.5 w-3.5 shrink-0 text-blue-400" />
                            <span className="truncate">
                                {locationLine} ·{' '}
                                <span className={customer.monopolyStatus === 'Monopoly' ? 'text-emerald-400 font-medium' : ''}>
                                    {customer.monopolyStatus === 'Monopoly' ? 'Monopoly Active' : 'Non-Monopoly'}
                                </span>
                            </span>
                        </p>
                    </div>
                </div>

                {/* Contact Person + Copyable Phone & Email */}
                <div className="mt-3.5 flex flex-col gap-2 rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-xs">
                    <div className="flex items-center gap-2 text-slate-200 font-medium">
                        <User className="h-3.5 w-3.5 text-slate-400" />
                        <span>{customer.personName || 'Primary Contact'}</span>
                    </div>
                    {customer.contact && (
                        <div className="flex items-center justify-between gap-2 text-slate-300">
                            <span className="inline-flex items-center gap-1.5 font-mono">
                                <Phone className="h-3 w-3 text-emerald-400" />
                                {customer.contact}
                            </span>
                            <button
                                type="button"
                                onClick={() => handleCopy(customer.contact, 'phone')}
                                className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-[10px] font-medium text-slate-300 hover:bg-slate-800 hover:text-white cursor-pointer"
                            >
                                {copiedField === 'phone' ? <Check className="h-2.5 w-2.5 text-emerald-400" /> : <Copy className="h-2.5 w-2.5" />}
                                {copiedField === 'phone' ? 'Copied' : 'Copy'}
                            </button>
                        </div>
                    )}
                    {customer.email && (
                        <div className="flex items-center justify-between gap-2 text-slate-300">
                            <span className="inline-flex min-w-0 items-center gap-1.5 truncate">
                                <Mail className="h-3 w-3 shrink-0 text-blue-400" />
                                <span className="truncate">{customer.email}</span>
                            </span>
                            <button
                                type="button"
                                onClick={() => handleCopy(customer.email, 'email')}
                                className="inline-flex shrink-0 items-center gap-1 rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-[10px] font-medium text-slate-300 hover:bg-slate-800 hover:text-white cursor-pointer"
                            >
                                {copiedField === 'email' ? <Check className="h-2.5 w-2.5 text-emerald-400" /> : <Copy className="h-2.5 w-2.5" />}
                                {copiedField === 'email' ? 'Copied' : 'Copy'}
                            </button>
                        </div>
                    )}
                </div>

                {/* DL 20B/21B Compliance Badge */}
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                    <span
                        className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-semibold ${
                            dlStatus.isWarning
                                ? 'border-amber-500/35 bg-amber-500/10 text-amber-300'
                                : 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                        }`}
                    >
                        <FileCheck2 className="h-3.5 w-3.5" />
                        {dlStatus.label}
                    </span>
                    {health.hasCreditHold && (
                        <span className="inline-flex items-center gap-1 rounded-md border border-red-500/40 bg-red-500/15 px-2 py-1 text-[11px] font-bold text-red-300">
                            <ShieldAlert className="h-3.5 w-3.5" />
                            Credit Hold
                        </span>
                    )}
                </div>

                {/* Annual Milestone Bar */}
                {activeGoal && goalPct !== null && (
                    <div className="mt-3.5 rounded-lg border border-slate-800 bg-slate-950/60 p-3">
                        <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-200 truncate">
                                <Target className="h-3.5 w-3.5 shrink-0 text-blue-400" />
                                <span className="truncate">{activeGoal.title}</span>
                            </span>
                            <span className="font-bold tabular-nums text-emerald-400">{goalPct}%</span>
                        </div>
                        <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-800">
                            <div
                                className="h-full rounded-full bg-gradient-to-r from-blue-500 to-emerald-400 transition-all duration-500"
                                style={{ width: `${goalPct}%` }}
                            />
                        </div>
                        <div className="mt-1.5 flex justify-between text-[11px] tabular-nums text-slate-400">
                            <span>{formatLakh(activeGoal.currentAmount)} achieved</span>
                            <span>Goal {formatLakh(activeGoal.targetAmount)}</span>
                        </div>
                    </div>
                )}
            </section>

            {/* 2. Unified Customer Health Score (Synced with Overdue Risk) */}
            <section className="rounded-xl border border-slate-800/90 bg-[#0e1525] p-4 shadow-sm">
                <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                        Customer Health Score
                    </span>
                    <span
                        className={`rounded-full border px-2.5 py-0.5 text-xs font-bold tabular-nums ${
                            health.status === 'Healthy'
                                ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300'
                                : health.status === 'Watch'
                                  ? 'border-amber-500/35 bg-amber-500/15 text-amber-300'
                                  : 'border-red-500/35 bg-red-500/15 text-red-300'
                        }`}
                    >
                        {health.totalScore}/100 · {health.status}
                    </span>
                </div>

                <div className="mt-3 space-y-2.5 text-xs">
                    <HealthSubBar label="Payment & Overdue" tag={health.paymentLabel} pct={health.paymentScore} />
                    <HealthSubBar label="Order Rhythm" tag={health.orderLabel} pct={health.orderScore} />
                    <HealthSubBar label="Engagement" tag={health.engagementLabel} pct={health.engagementScore} />
                </div>
            </section>

            {/* 3. Credit Limit vs. Used & Overdue Aging (0-30d, 31-60d, 60d+) */}
            <section className="rounded-xl border border-slate-800/90 bg-[#0e1525] p-4 shadow-sm">
                <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold uppercase tracking-wider text-slate-400">
                        Credit Limit vs. Used
                    </span>
                    <span className="font-bold tabular-nums text-white">
                        {formatLakh(creditMetrics.used)} / {formatLakh(creditMetrics.limit)}
                    </span>
                </div>
                <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                        className={`h-full rounded-full transition-all duration-500 ${
                            creditMetrics.pct >= 80 || aging.overdueTotal > 0
                                ? 'bg-red-500'
                                : creditMetrics.pct >= 55
                                  ? 'bg-amber-400'
                                  : 'bg-blue-500'
                        }`}
                        style={{ width: `${creditMetrics.pct}%` }}
                    />
                </div>

                <div className="mt-3.5 border-t border-slate-800 pt-3">
                    <div className="flex items-center justify-between text-[11px] text-slate-400 mb-2">
                        <span className="font-semibold uppercase tracking-wider">Overdue Aging</span>
                        {aging.overdueTotal > 0 && (
                            <span className="inline-flex items-center gap-1 font-semibold text-red-400">
                                <AlertTriangle className="h-3 w-3" />
                                {formatINR(aging.overdueTotal)} past 30d
                            </span>
                        )}
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-center tabular-nums">
                        <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-2">
                            <span className="text-[10px] text-slate-400 block">0–30d</span>
                            <span className="text-xs font-semibold text-slate-200 mt-0.5 block">
                                {aging.d0_30 > 0 ? formatLakh(aging.d0_30) : '₹0'}
                            </span>
                        </div>
                        <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-2">
                            <span className="text-[10px] text-slate-400 block">31–60d</span>
                            <span className={`text-xs font-semibold mt-0.5 block ${aging.d31_60 > 0 ? 'text-amber-400' : 'text-slate-400'}`}>
                                {aging.d31_60 > 0 ? formatLakh(aging.d31_60) : '₹0'}
                            </span>
                        </div>
                        <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-2">
                            <span className="text-[10px] text-slate-400 block">60d+</span>
                            <span className={`text-xs font-semibold mt-0.5 block ${aging.d60_plus > 0 ? 'text-red-400' : 'text-slate-400'}`}>
                                {aging.d60_plus > 0 ? formatLakh(aging.d60_plus) : '₹0'}
                            </span>
                        </div>
                    </div>
                </div>
            </section>

            {/* 4. 1Y 12-Month Sales Sparkline */}
            <section className="rounded-xl border border-slate-800/90 bg-[#0e1525] p-4 shadow-sm">
                <div className="flex items-center justify-between gap-2 mb-3">
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
                        <TrendingUp className="h-3.5 w-3.5 text-blue-400" />
                        1Y Sales Sparkline
                    </span>
                    <span className="text-xs font-bold tabular-nums text-white">
                        {formatLakh(yearlySparkline.total)}
                    </span>
                </div>
                <div className="flex h-16 items-end gap-1">
                    {yearlySparkline.series.map((pt) => {
                        const pct = Math.max(pt.amount > 0 ? 14 : 6, Math.round((pt.amount / yearlySparkline.max) * 100));
                        return (
                            <div key={pt.key} className="flex flex-1 flex-col items-center gap-1 h-full justify-end">
                                <div
                                    title={`${pt.label}: ${formatINR(pt.amount)}${pt.isPartial ? ' (MTD)' : ''}`}
                                    className={`w-full rounded-t-[2px] transition-all ${
                                        pt.amount === 0
                                            ? 'bg-slate-800'
                                            : pt.isPartial
                                              ? 'bg-emerald-400'
                                              : 'bg-blue-500/80 hover:bg-blue-400'
                                    }`}
                                    style={{ height: `${pct}%` }}
                                />
                            </div>
                        );
                    })}
                </div>
                <div className="mt-1.5 flex justify-between text-[9px] text-slate-500">
                    <span>{yearlySparkline.series[0]?.label}</span>
                    <span>{yearlySparkline.series[5]?.label}</span>
                    <span className="text-emerald-400 font-semibold">{yearlySparkline.series[11]?.label}</span>
                </div>

                <div className="mt-3 flex gap-2 border-t border-slate-800 pt-3">
                    <button
                        type="button"
                        onClick={onOpenFullProfile}
                        className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 cursor-pointer"
                    >
                        <ExternalLink className="h-3.5 w-3.5 text-blue-400" />
                        Full Profile
                    </button>
                    <button
                        type="button"
                        onClick={onOpenInvoiceScan}
                        className="flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 cursor-pointer"
                    >
                        <FileUp className="h-3.5 w-3.5 text-emerald-400" />
                        Scan Invoice
                    </button>
                </div>
            </section>
        </aside>
    );
};

function HealthSubBar({ label, tag, pct }: { label: string; tag: string; pct: number }) {
    const barColor = pct >= 75 ? 'bg-emerald-400' : pct >= 50 ? 'bg-amber-400' : 'bg-red-500';
    return (
        <div>
            <div className="flex items-center justify-between text-[11px] mb-1">
                <span className="text-slate-300">{label}</span>
                <span className="font-semibold text-slate-200">{tag}</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                <div className={`h-full rounded-full ${barColor}`} style={{ width: `${pct}%` }} />
            </div>
        </div>
    );
}
