import React, { useEffect, useMemo, useState } from 'react';
import {
    AlertTriangle,
    CalendarCheck2,
    Check,
    Copy,
    ExternalLink,
    FileCheck2,
    FileUp,
    Mail,
    MapPin,
    Pencil,
    Phone,
    ShieldAlert,
    Target,
    User,
    X,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { useToast } from '../../contexts/ToastContext';
import { indianStates, indianStatesAndDistricts } from '../../data/indianStatesAndDistricts';
import {
    extractPartnerMeta,
    normalizeTerritoryPart,
    upsertStructuredTag,
} from '../../lib/partnerMetadata';
import { computePartnerTrajectory } from '../../lib/partnerTrajectory';
import { formatDisplayDate, formatINR, formatLakh } from '../crm-dashboard/format';
import { LocalAreaPulseCard } from './LocalAreaPulseCard';
import type {
    Customer,
    Goal,
    Invoice,
    MonopolyStatus,
    Payment,
    Remark,
    Sale,
    Task,
} from '../../types';

interface CallModeLeftColumnProps {
    customer: Customer;
    customerSales: Sale[];
    customerInvoices: Invoice[];
    customerPayments: Payment[];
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
    customerPayments,
    customerRemarks,
    customerTasks,
    onOpenFullProfile,
    onOpenInvoiceScan,
}) => {
    const { getGoalsForCustomer, healthSummaries, paymentCommitments, updateCustomer } = useApp();
    const { addToast } = useToast();
    const dbHealth = healthSummaries[customer.id];

    const partnerMeta = useMemo(() => extractPartnerMeta(customer), [customer]);

    const activeCommitments = useMemo(
        () =>
            paymentCommitments.filter(
                (pc) => pc.customerId === customer.id && pc.status === 'Promised',
            ),
        [paymentCommitments, customer.id],
    );

    const [activeGoal, setActiveGoal] = useState<Goal | null>(null);
    const [copiedField, setCopiedField] = useState<'phone' | 'email' | 'gstin' | null>(null);

    // Inline Dossier Editor state (City, Pincode, District, State, Monopoly, GSTIN, DL Expiry)
    const [isEditingDossier, setIsEditingDossier] = useState(false);
    const [isSavingDossier, setIsSavingDossier] = useState(false);
    const [editCity, setEditCity] = useState('');
    const [editPincode, setEditPincode] = useState('');
    const [editState, setEditState] = useState('');
    const [editDistrict, setEditDistrict] = useState('');
    const [editMonopoly, setEditMonopoly] = useState<MonopolyStatus>('Non-Monopoly');
    const [editGstin, setEditGstin] = useState('');
    const [editDlExpiry, setEditDlExpiry] = useState('');

    useEffect(() => {
        setIsEditingDossier(false);
        setEditCity(partnerMeta.city);
        setEditPincode(partnerMeta.pincode);
        setEditState(normalizeTerritoryPart(customer.state));
        setEditDistrict(normalizeTerritoryPart(customer.district));
        setEditMonopoly(partnerMeta.monopolyStatus);
        setEditGstin(partnerMeta.gstin);
        setEditDlExpiry(partnerMeta.dlExpiryDate);
    }, [customer.id, customer.state, customer.district, partnerMeta]);

    useEffect(() => {
        let cancelled = false;
        getGoalsForCustomer(customer.id)
            .then(({ goals }) => {
                if (cancelled) return;
                const open = (goals || []).find((g) => g.status === 'InProgress') || goals?.[0] || null;
                setActiveGoal(open);
            })
            .catch(() => {
                if (!cancelled) setActiveGoal(null);
            });
        return () => {
            cancelled = true;
        };
    }, [customer.id, getGoalsForCustomer]);

    const handleCopy = async (text: string, field: 'phone' | 'email' | 'gstin') => {
        if (!text) return;
        try {
            await navigator.clipboard.writeText(text);
            setCopiedField(field);
            addToast(`Copied ${field.toUpperCase()}`, 'success');
            setTimeout(() => setCopiedField((prev) => (prev === field ? null : prev)), 1800);
        } catch {
            addToast('Copy failed', 'error');
        }
    };

    const handleSaveDossier = async (e: React.FormEvent) => {
        e.preventDefault();
        if (isSavingDossier) return;
        setIsSavingDossier(true);
        try {
            let nextTags = upsertStructuredTag(customer.tags, 'City:', editCity);
            nextTags = upsertStructuredTag(nextTags, 'Pin:', editPincode);
            nextTags = upsertStructuredTag(nextTags, 'GSTIN:', editGstin.toUpperCase());
            nextTags = upsertStructuredTag(nextTags, 'DLExp:', editDlExpiry);

            await updateCustomer(customer.id, {
                city: editCity.trim() || undefined,
                pincode: editPincode.trim() || undefined,
                gstin: editGstin.trim().toUpperCase() || undefined,
                dlExpiryDate: editDlExpiry || undefined,
                state: editState.trim() || customer.state || 'Maharashtra',
                district: editDistrict.trim() || customer.district || '',
                monopolyStatus: editMonopoly,
                tags: nextTags,
            });
            setIsEditingDossier(false);
            addToast('Partner location & compliance dossier updated', 'success');
        } catch (err: any) {
            addToast(err?.message || 'Failed to update partner dossier', 'error');
        } finally {
            setIsSavingDossier(false);
        }
    };

    const cutoffEnd = useMemo(() => new Date(), []);
    const trajectory = useMemo(
        () => computePartnerTrajectory(customer, customerSales, cutoffEnd),
        [customer, customerSales, cutoffEnd],
    );

    // Overdue Aging Buckets (0-30d, 31-60d, 60d+) reconciled to outstandingBalance
    const aging = useMemo(() => {
        if (dbHealth) {
            return {
                outstanding: dbHealth.outstandingBalance,
                d0_30: dbHealth.bucket0_30,
                d31_60: dbHealth.bucket31_60,
                d60_plus: dbHealth.bucket60Plus,
                overdueTotal: dbHealth.overdueAmount,
            };
        }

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
    }, [customer.outstandingBalance, customer.daysSinceLastOrder, customerInvoices, cutoffEnd, dbHealth]);

    // Deep Commercial Metrics (YTD Sales, Last Order, AOV, Avg Reorder Cycle, Avg Payment Days)
    const commercialMetrics = useMemo(() => {
        const curYear = cutoffEnd.getFullYear();
        const yearSales = customerSales.filter((s) => {
            const d = new Date(s.date);
            return !Number.isNaN(d.getTime()) && d.getFullYear() === curYear;
        });

        const ytdFromSales = yearSales.reduce((sum, s) => sum + (Number(s.amount) || 0), 0);
        const ytdSales =
            ytdFromSales > 0
                ? ytdFromSales
                : customer.totalSales || customer.salesThisMonth || 0;

        // Last order date & amount
        const sortedSales = [...customerSales]
            .filter((s) => Number(s.amount) > 0 && !Number.isNaN(new Date(s.date).getTime()))
            .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

        const sortedInvoices = [...customerInvoices]
            .filter((i) => Number(i.totalAmount) > 0 && !Number.isNaN(new Date(i.date).getTime()))
            .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

        let lastOrderDateStr = '—';
        let lastOrderAmount = 0;

        if (sortedSales[0]) {
            lastOrderDateStr = formatDisplayDate(sortedSales[0].date.slice(0, 10));
            lastOrderAmount = Number(sortedSales[0].amount) || 0;
        } else if (sortedInvoices[0]) {
            lastOrderDateStr = formatDisplayDate(sortedInvoices[0].date.slice(0, 10));
            lastOrderAmount = Number(sortedInvoices[0].totalAmount) || 0;
        } else if (customer.lastOrderDate) {
            lastOrderDateStr = formatDisplayDate(customer.lastOrderDate.slice(0, 10));
            lastOrderAmount = Number(customer.salesThisMonth) || 0;
        } else if (customer.daysSinceLastOrder < 365) {
            const d = new Date(cutoffEnd.getTime() - customer.daysSinceLastOrder * 24 * 3600 * 1000);
            lastOrderDateStr = formatDisplayDate(d.toISOString().slice(0, 10));
            lastOrderAmount = Number(customer.salesThisMonth) || 0;
        }

        // Average Order Value (AOV)
        const orderAmounts =
            sortedSales.length > 0
                ? sortedSales.map((s) => Number(s.amount) || 0)
                : sortedInvoices.map((i) => Number(i.totalAmount) || 0);
        const aov =
            orderAmounts.length > 0
                ? Math.round(orderAmounts.reduce((a, b) => a + b, 0) / orderAmounts.length)
                : Math.round(customer.avg6MoSales || customer.salesThisMonth || 0);

        // Avg Payment Days
        let avgPaymentDaysLabel = '—';
        let avgPaymentDaysTone: 'good' | 'warn' | 'bad' | 'neutral' = 'neutral';

        if (dbHealth?.avgPaymentDelayDays && dbHealth.avgPaymentDelayDays > 0) {
            avgPaymentDaysLabel = `${Math.round(dbHealth.avgPaymentDelayDays)}d delay`;
            avgPaymentDaysTone =
                dbHealth.avgPaymentDelayDays > 30 ? 'bad' : dbHealth.avgPaymentDelayDays > 15 ? 'warn' : 'good';
        } else if (customerInvoices.length > 0 && customerPayments.length > 0) {
            const oldestInvMs = new Date(
                customerInvoices[customerInvoices.length - 1].date,
            ).getTime();
            const latestPayMs = new Date(customerPayments[0].date).getTime();
            if (!Number.isNaN(oldestInvMs) && !Number.isNaN(latestPayMs)) {
                const diffDays = Math.max(
                    1,
                    Math.round(Math.abs(latestPayMs - oldestInvMs) / (1000 * 3600 * 24)),
                );
                const bounded = Math.min(90, diffDays);
                avgPaymentDaysLabel = `${bounded}d avg`;
                avgPaymentDaysTone = bounded > 45 ? 'bad' : bounded > 30 ? 'warn' : 'good';
            }
        } else if (aging.outstanding <= 0) {
            avgPaymentDaysLabel = 'Clean (0d)';
            avgPaymentDaysTone = 'good';
        } else {
            const estDays = Math.max(15, Math.min(90, customer.daysSinceLastOrder || 21));
            avgPaymentDaysLabel = `~${estDays}d open`;
            avgPaymentDaysTone = estDays > 45 ? 'bad' : estDays > 30 ? 'warn' : 'warn';
        }

        return {
            ytdSales,
            lastOrderDateStr,
            lastOrderAmount,
            aov,
            reorderCycleDays: trajectory.avgReorderCycleDays,
            avgPaymentDaysLabel,
            avgPaymentDaysTone,
        };
    }, [
        customerSales,
        customerInvoices,
        customerPayments,
        customer.totalSales,
        customer.salesThisMonth,
        customer.lastOrderDate,
        customer.daysSinceLastOrder,
        customer.avg6MoSales,
        cutoffEnd,
        dbHealth?.avgPaymentDelayDays,
        aging.outstanding,
        trajectory.avgReorderCycleDays,
    ]);

    // Unified Customer Health Score
    const health = useMemo(() => {
        if (dbHealth) {
            const paymentLabel =
                dbHealth.bucket60Plus > 0
                    ? '60d+ Overdue'
                    : dbHealth.bucket31_60 > 0
                      ? '31–60d Overdue'
                      : dbHealth.hasCreditHold
                        ? 'Credit Hold'
                        : dbHealth.outstandingBalance > 0
                          ? 'Current Dues'
                          : 'Clean';
            const orderLabel =
                dbHealth.daysSinceLastOrder > 45
                    ? `${dbHealth.daysSinceLastOrder}d Idle`
                    : dbHealth.daysSinceLastOrder > 25
                      ? 'Due Soon'
                      : 'Active';
            const engagementLabel =
                dbHealth.engagementScore >= 85
                    ? 'High'
                    : dbHealth.engagementScore >= 55
                      ? 'Moderate'
                      : 'Cold';

            return {
                totalScore: dbHealth.healthScore,
                status: dbHealth.healthStatus,
                hasCreditHold: dbHealth.hasCreditHold,
                paymentScore: dbHealth.paymentScore,
                paymentLabel,
                orderScore: dbHealth.orderScore,
                orderLabel,
                engagementScore: dbHealth.engagementScore,
                engagementLabel,
                isDbSynced: true,
            };
        }

        const hasCreditHold =
            customer.flag === 'Red' ||
            (customer.tags || []).some((t) => t.toLowerCase().includes('credit hold'));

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

        let engagementScore = 25;
        let engagementLabel = 'Cold';
        if (customerRemarks.length > 0) {
            const latestMs = customerRemarks.reduce((max, r) => {
                const t = new Date(r.timestamp).getTime();
                return Number.isNaN(t) ? max : Math.max(max, t);
            }, -Infinity);
            const daysSinceChat = Number.isFinite(latestMs)
                ? (Date.now() - latestMs) / (1000 * 3600 * 24)
                : 999;
            if (daysSinceChat <= 14) {
                engagementScore = 100;
                engagementLabel = 'High';
            } else if (daysSinceChat <= 45) {
                engagementScore = 65;
                engagementLabel = 'Moderate';
            }
        }

        const totalScore = Math.round(
            paymentScore * 0.45 + orderScore * 0.35 + engagementScore * 0.2,
        );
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
            isDbSynced: false,
        };
    }, [
        dbHealth,
        customer.flag,
        customer.tags,
        customer.daysSinceLastOrder,
        aging,
        trajectory.avgReorderCycleDays,
        customerRemarks,
    ]);

    // Credit Limit vs Used
    const creditMetrics = useMemo(() => {
        const baseLimit = Math.max(
            300000,
            Math.ceil(((customer.avg6MoSales || 200000) * 0.5) / 50000) * 50000,
        );
        const limit = Math.max(baseLimit, aging.outstanding);
        const pct = limit > 0 ? Math.min(100, Math.round((aging.outstanding / limit) * 100)) : 0;
        return { used: aging.outstanding, limit, pct };
    }, [customer.avg6MoSales, aging.outstanding]);

    // DL 20B/21B Expiry Status
    const dlStatus = useMemo(() => {
        const dlTask = customerTasks.find(
            (t) => !t.completed && /(dl|drug license|20b|21b|expiry)/i.test(t.task),
        );
        if (partnerMeta.dlExpiryDate) {
            const expMs = new Date(`${partnerMeta.dlExpiryDate}T00:00:00`).getTime();
            const daysLeft = !Number.isNaN(expMs)
                ? Math.ceil((expMs - Date.now()) / (1000 * 3600 * 24))
                : 999;
            return {
                isWarning: daysLeft <= 45,
                isExpired: daysLeft < 0,
                label: `DL 20B/21B Exp: ${formatDisplayDate(partnerMeta.dlExpiryDate)}`,
            };
        }
        if (dlTask) {
            return {
                isWarning: true,
                isExpired: false,
                label: `DL 20B/21B Due: ${formatDisplayDate(dlTask.dueDate.slice(0, 10))}`,
            };
        }
        if (
            (customer.tags || []).some((t) => /(dl|expiry|kyc)/i.test(t)) ||
            dbHealth?.dlRenewalDue
        ) {
            return { isWarning: true, isExpired: false, label: 'DL 20B/21B Renewal Pending' };
        }
        return { isWarning: false, isExpired: false, label: 'DL 20B/21B Active' };
    }, [partnerMeta.dlExpiryDate, customerTasks, customer.tags, dbHealth?.dlRenewalDue]);

    const goalPct = activeGoal
        ? Math.min(
              100,
              Math.round(
                  ((Number(activeGoal.currentAmount) || 0) /
                      Math.max(1, Number(activeGoal.targetAmount) || 1)) *
                      100,
              ),
          )
        : null;

    const cleanCity = partnerMeta.city;
    const cleanDistrict = normalizeTerritoryPart(customer.district);
    const cleanState = normalizeTerritoryPart(customer.state);
    const locationParts = Array.from(
        new Set([cleanCity, cleanDistrict, cleanState].filter(Boolean)),
    );
    const locationLine = locationParts.join(', ') || 'Location unset';

    const stateDistrictOptions = useMemo(
        () => (editState ? indianStatesAndDistricts[editState] || [] : []),
        [editState],
    );

    return (
        <aside className="flex flex-col gap-3.5">
            {/* 1. Top Identity Card with Inline Location & Compliance Editor */}
            <section className="rounded-xl border border-slate-800/90 bg-[#0e1525] p-4 shadow-sm">
                <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5 mb-2">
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
                            <span
                                className={`inline-flex items-center rounded border px-2 py-0.5 text-[10px] font-semibold ${
                                    partnerMeta.monopolyStatus === 'Monopoly'
                                        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30'
                                        : 'bg-slate-800 text-slate-300 border-slate-700'
                                }`}
                            >
                                {partnerMeta.monopolyStatus}
                            </span>
                        </div>

                        <h2 className="text-lg font-bold tracking-tight text-white leading-snug">
                            {customer.firmName || customer.name}
                        </h2>
                        <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-300">
                            <MapPin className="h-3.5 w-3.5 shrink-0 text-blue-400" />
                            <span className="truncate">{locationLine}</span>
                        </p>
                    </div>

                    <button
                        type="button"
                        onClick={() => setIsEditingDossier((prev) => !prev)}
                        title="Edit City, District, State, Monopoly, GSTIN & DL Expiry"
                        className={`shrink-0 inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                            isEditingDossier
                                ? 'border-blue-500 bg-blue-500/20 text-blue-200'
                                : 'border-slate-700 bg-slate-900 text-slate-300 hover:bg-slate-800 hover:text-white'
                        }`}
                    >
                        {isEditingDossier ? <X className="h-3 w-3" /> : <Pencil className="h-3 w-3" />}
                        {isEditingDossier ? 'Close' : 'Edit'}
                    </button>
                </div>

                {/* Inline Editor for City, District, State, Monopoly, GSTIN, DL Expiry */}
                {isEditingDossier && (
                    <form
                        onSubmit={handleSaveDossier}
                        className="mt-3 space-y-2.5 rounded-lg border border-blue-500/30 bg-slate-950/85 p-3 text-xs"
                    >
                        <div className="grid grid-cols-2 gap-2">
                            <div>
                                <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                                    City / Town
                                </label>
                                <input
                                    type="text"
                                    value={editCity}
                                    onChange={(e) => setEditCity(e.target.value)}
                                    placeholder="e.g. Andheri East"
                                    className="w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white focus:border-blue-500 focus:outline-none"
                                />
                            </div>
                            <div>
                                <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                                    Rights
                                </label>
                                <select
                                    value={editMonopoly}
                                    onChange={(e) => setEditMonopoly(e.target.value as MonopolyStatus)}
                                    className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-white focus:border-blue-500 focus:outline-none"
                                >
                                    <option value="Monopoly">Monopoly</option>
                                    <option value="Non-Monopoly">Non-Monopoly</option>
                                </select>
                            </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                            <div>
                                <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                                    State
                                </label>
                                <select
                                    value={editState}
                                    onChange={(e) => {
                                        const nextState = e.target.value;
                                        setEditState(nextState);
                                        const list = indianStatesAndDistricts[nextState] || [];
                                        if (list.length > 0 && !list.includes(editDistrict)) {
                                            setEditDistrict(list[0]);
                                        }
                                    }}
                                    className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-white focus:border-blue-500 focus:outline-none"
                                >
                                    <option value="">Select state</option>
                                    {indianStates.map((st) => (
                                        <option key={st} value={st}>
                                            {st}
                                        </option>
                                    ))}
                                </select>
                            </div>
                            <div>
                                <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                                    District
                                </label>
                                {stateDistrictOptions.length > 0 ? (
                                    <select
                                        value={
                                            stateDistrictOptions.includes(editDistrict) ? editDistrict : ''
                                        }
                                        onChange={(e) => setEditDistrict(e.target.value)}
                                        className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-white focus:border-blue-500 focus:outline-none"
                                    >
                                        <option value="">Select district</option>
                                        {stateDistrictOptions.map((d) => (
                                            <option key={d} value={d}>
                                                {d}
                                            </option>
                                        ))}
                                    </select>
                                ) : (
                                    <input
                                        type="text"
                                        value={editDistrict}
                                        onChange={(e) => setEditDistrict(e.target.value)}
                                        placeholder="District"
                                        className="w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white focus:border-blue-500 focus:outline-none"
                                    />
                                )}
                            </div>
                        </div>

                        <div className="grid grid-cols-3 gap-2">
                            <div className="col-span-2">
                                <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                                    City / Town
                                </label>
                                <input
                                    type="text"
                                    value={editCity}
                                    onChange={(e) => setEditCity(e.target.value)}
                                    placeholder="e.g. Andheri East"
                                    className="w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white focus:border-blue-500 focus:outline-none"
                                />
                            </div>
                            <div>
                                <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                                    Pincode
                                </label>
                                <input
                                    type="text"
                                    maxLength={6}
                                    value={editPincode}
                                    onChange={(e) => setEditPincode(e.target.value.replace(/\D/g, ''))}
                                    placeholder="400069"
                                    className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 font-mono text-xs text-white focus:border-blue-500 focus:outline-none"
                                />
                            </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2">
                            <div>
                                <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                                    GSTIN
                                </label>
                                <input
                                    type="text"
                                    maxLength={15}
                                    value={editGstin}
                                    onChange={(e) => setEditGstin(e.target.value.toUpperCase())}
                                    placeholder="27AABCM1234K1Z5"
                                    className="w-full rounded border border-slate-700 bg-slate-900 px-2.5 py-1.5 font-mono text-xs uppercase text-white focus:border-blue-500 focus:outline-none"
                                />
                            </div>
                            <div>
                                <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                                    DL 20B/21B Expiry
                                </label>
                                <input
                                    type="date"
                                    value={editDlExpiry}
                                    onChange={(e) => setEditDlExpiry(e.target.value)}
                                    className="w-full rounded border border-slate-700 bg-slate-900 px-2 py-1.5 text-xs text-white focus:border-blue-500 focus:outline-none"
                                />
                            </div>
                        </div>

                        <div className="flex justify-end gap-2 pt-1">
                            <button
                                type="button"
                                onClick={() => setIsEditingDossier(false)}
                                className="rounded border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] text-slate-300 hover:bg-slate-800 cursor-pointer"
                            >
                                Cancel
                            </button>
                            <button
                                type="submit"
                                disabled={isSavingDossier}
                                className="rounded bg-blue-600 px-3 py-1 text-[11px] font-semibold text-white hover:bg-blue-500 disabled:opacity-50 cursor-pointer"
                            >
                                {isSavingDossier ? 'Saving…' : 'Save Dossier'}
                            </button>
                        </div>
                    </form>
                )}

                {/* Proprietor, Copyable Phone, Email, GSTIN, DL Expiry */}
                <div className="mt-3.5 flex flex-col gap-2 rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-xs">
                    <div className="flex items-center justify-between gap-2 text-slate-200 font-medium">
                        <span className="inline-flex items-center gap-2 min-w-0 truncate">
                            <User className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                            <span className="truncate">{customer.personName || 'Proprietor Unlisted'}</span>
                        </span>
                        <span className="text-[10px] uppercase tracking-wider text-slate-500">Proprietor</span>
                    </div>

                    {(customer.contact || customer.phone) && (
                        <div className="flex items-center justify-between gap-2 text-slate-300">
                            <span className="inline-flex items-center gap-1.5 font-mono">
                                <Phone className="h-3 w-3 text-emerald-400" />
                                {customer.contact || customer.phone}
                            </span>
                            <button
                                type="button"
                                onClick={() => handleCopy(customer.contact || customer.phone || '', 'phone')}
                                className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-[10px] font-medium text-slate-300 hover:bg-slate-800 hover:text-white cursor-pointer"
                            >
                                {copiedField === 'phone' ? (
                                    <Check className="h-2.5 w-2.5 text-emerald-400" />
                                ) : (
                                    <Copy className="h-2.5 w-2.5" />
                                )}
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
                                onClick={() => handleCopy(customer.email || '', 'email')}
                                className="inline-flex shrink-0 items-center gap-1 rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-[10px] font-medium text-slate-300 hover:bg-slate-800 hover:text-white cursor-pointer"
                            >
                                {copiedField === 'email' ? (
                                    <Check className="h-2.5 w-2.5 text-emerald-400" />
                                ) : (
                                    <Copy className="h-2.5 w-2.5" />
                                )}
                                {copiedField === 'email' ? 'Copied' : 'Copy'}
                            </button>
                        </div>
                    )}

                    <div className="flex items-center justify-between gap-2 border-t border-slate-800/80 pt-2 text-[11px]">
                        <span className="text-slate-400">GSTIN</span>
                        {partnerMeta.gstin ? (
                            <div className="flex items-center gap-1.5">
                                <span className="font-mono font-semibold text-slate-200">
                                    {partnerMeta.gstin}
                                </span>
                                <button
                                    type="button"
                                    onClick={() => handleCopy(partnerMeta.gstin, 'gstin')}
                                    className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-[10px] text-slate-300 hover:text-white cursor-pointer"
                                >
                                    {copiedField === 'gstin' ? 'Copied' : 'Copy'}
                                </button>
                            </div>
                        ) : (
                            <button
                                type="button"
                                onClick={() => setIsEditingDossier(true)}
                                className="text-[11px] font-medium text-blue-400 hover:text-blue-300 cursor-pointer"
                            >
                                + Add GSTIN
                            </button>
                        )}
                    </div>
                </div>

                {/* DL 20B/21B Expiry Date & Credit Hold Pills */}
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                    <span
                        className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-semibold ${
                            dlStatus.isExpired
                                ? 'border-red-500/40 bg-red-500/15 text-red-300'
                                : dlStatus.isWarning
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
                    <div className="mt-3 rounded-lg border border-slate-800 bg-slate-950/60 p-2.5">
                        <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-200 truncate">
                                <Target className="h-3.5 w-3.5 shrink-0 text-blue-400" />
                                <span className="truncate">{activeGoal.title}</span>
                            </span>
                            <span className="font-bold tabular-nums text-emerald-400">{goalPct}%</span>
                        </div>
                        <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                            <div
                                className="h-full rounded-full bg-gradient-to-r from-blue-500 to-emerald-400 transition-all duration-500"
                                style={{ width: `${goalPct}%` }}
                            />
                        </div>
                        <div className="mt-1 flex justify-between text-[10px] tabular-nums text-slate-400">
                            <span>{formatLakh(activeGoal.currentAmount)} achieved</span>
                            <span>Goal {formatLakh(activeGoal.targetAmount)}</span>
                        </div>
                    </div>
                )}
            </section>

            {/* 2. Deep Commercial Metrics Grid */}
            <section className="rounded-xl border border-slate-800/90 bg-[#0e1525] p-4 shadow-sm space-y-3.5">
                <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                        Commercial &amp; Credit Dossier
                    </span>
                    <span
                        className={`rounded-full border px-2 py-0.5 text-[11px] font-bold tabular-nums ${
                            health.status === 'Healthy'
                                ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300'
                                : health.status === 'Watch'
                                  ? 'border-amber-500/35 bg-amber-500/15 text-amber-300'
                                  : 'border-red-500/35 bg-red-500/15 text-red-300'
                        }`}
                    >
                        Health {health.totalScore}/100 · {health.status}
                    </span>
                </div>

                {/* 5-Metric Commercial Grid */}
                <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5">
                        <span className="text-[10px] uppercase tracking-wider text-slate-400 block">
                            YTD Sales
                        </span>
                        <span className="mt-0.5 block text-sm font-bold tabular-nums text-white">
                            {formatLakh(commercialMetrics.ytdSales)}
                        </span>
                    </div>

                    <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5">
                        <span className="text-[10px] uppercase tracking-wider text-slate-400 block">
                            Avg Order Value (AOV)
                        </span>
                        <span className="mt-0.5 block text-sm font-bold tabular-nums text-white">
                            {formatINR(commercialMetrics.aov)}
                        </span>
                    </div>

                    <div className="col-span-2 flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/60 px-2.5 py-2">
                        <div>
                            <span className="text-[10px] uppercase tracking-wider text-slate-400 block">
                                Last Order
                            </span>
                            <span className="text-xs font-semibold text-slate-200">
                                {commercialMetrics.lastOrderDateStr}
                            </span>
                        </div>
                        <span className="text-sm font-bold tabular-nums text-emerald-300">
                            {commercialMetrics.lastOrderAmount > 0
                                ? formatINR(commercialMetrics.lastOrderAmount)
                                : '—'}
                        </span>
                    </div>

                    <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5">
                        <span className="text-[10px] uppercase tracking-wider text-slate-400 block">
                            Avg Reorder Cycle
                        </span>
                        <span className="mt-0.5 block text-sm font-bold tabular-nums text-blue-300">
                            {commercialMetrics.reorderCycleDays} Days
                        </span>
                    </div>

                    <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5">
                        <span className="text-[10px] uppercase tracking-wider text-slate-400 block">
                            Avg Payment Days
                        </span>
                        <span
                            className={`mt-0.5 block text-sm font-bold tabular-nums ${
                                commercialMetrics.avgPaymentDaysTone === 'bad'
                                    ? 'text-red-400'
                                    : commercialMetrics.avgPaymentDaysTone === 'warn'
                                      ? 'text-amber-300'
                                      : 'text-emerald-300'
                            }`}
                        >
                            {commercialMetrics.avgPaymentDaysLabel}
                        </span>
                    </div>
                </div>

                {/* Credit Limit vs Used */}
                <div className="border-t border-slate-800 pt-3">
                    <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold uppercase tracking-wider text-slate-400">
                            Credit Limit vs. Used
                        </span>
                        <span className="font-bold tabular-nums text-white">
                            {formatLakh(creditMetrics.used)} / {formatLakh(creditMetrics.limit)}
                        </span>
                    </div>
                    <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-800">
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
                </div>

                {/* Overdue Aging */}
                <div className="border-t border-slate-800 pt-3">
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
                            <span
                                className={`text-xs font-semibold mt-0.5 block ${
                                    aging.d31_60 > 0 ? 'text-amber-400' : 'text-slate-400'
                                }`}
                            >
                                {aging.d31_60 > 0 ? formatLakh(aging.d31_60) : '₹0'}
                            </span>
                        </div>
                        <div className="rounded-lg border border-slate-800 bg-slate-950/60 p-2">
                            <span className="text-[10px] text-slate-400 block">60d+</span>
                            <span
                                className={`text-xs font-semibold mt-0.5 block ${
                                    aging.d60_plus > 0 ? 'text-red-400' : 'text-slate-400'
                                }`}
                            >
                                {aging.d60_plus > 0 ? formatLakh(aging.d60_plus) : '₹0'}
                            </span>
                        </div>
                    </div>

                    {activeCommitments.length > 0 && (
                        <div className="mt-2.5 space-y-1.5 border-t border-slate-800/80 pt-2.5">
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-emerald-400">
                                <CalendarCheck2 className="h-3 w-3" />
                                Active Payment Commitments ({activeCommitments.length})
                            </span>
                            {activeCommitments.slice(0, 2).map((pc) => (
                                <div
                                    key={pc.id}
                                    className="flex items-center justify-between gap-2 rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-1.5 text-[11px]"
                                >
                                    <span className="font-semibold text-emerald-200 tabular-nums">
                                        {pc.promisedAmount ? formatINR(pc.promisedAmount) : 'Commitment'}
                                    </span>
                                    <span className="text-emerald-300/90 tabular-nums">
                                        Due {formatDisplayDate(pc.promisedDate)}
                                    </span>
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                {/* Health Breakdown */}
                <div className="border-t border-slate-800 pt-3 space-y-2 text-xs">
                    <HealthSubBar label="Payment & Overdue" tag={health.paymentLabel} pct={health.paymentScore} />
                    <HealthSubBar label="Order Rhythm" tag={health.orderLabel} pct={health.orderScore} />
                    <HealthSubBar label="Engagement" tag={health.engagementLabel} pct={health.engagementScore} />
                </div>

                <div className="flex gap-2 border-t border-slate-800 pt-3">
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

            {/* 3. Local Area Weather & Latest News Card */}
            <LocalAreaPulseCard
                customerId={customer.id}
                city={cleanCity}
                district={cleanDistrict}
                state={cleanState}
                pincode={partnerMeta.pincode}
                latitude={customer.latitude}
                longitude={customer.longitude}
            />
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
