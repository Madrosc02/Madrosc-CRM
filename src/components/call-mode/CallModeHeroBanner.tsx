import React from 'react';
import {
    AlertTriangle,
    CheckCircle2,
    Lock,
    Mail,
    MapPin,
    MessageCircle,
    Phone,
    Unlock,
} from 'lucide-react';
import type { PartnerLedgerSnapshot } from '../../lib/partnerLedger';
import { isValidGstin, normalizeTerritoryPart, type ParsedPartnerMeta } from '../../lib/partnerMetadata';
import type { PartnerCohort } from '../../lib/partnerTrajectory';
import type { Customer } from '../../types';
import { formatLakh } from '../crm-dashboard/format';

interface CallModeHeroBannerProps {
    currentIndex: number;
    totalCustomers: number;
    customer: Customer;
    partnerMeta: ParsedPartnerMeta;
    partnerLedger: PartnerLedgerSnapshot;
    cohort: PartnerCohort;
    hasCreditHold?: boolean;
    isCompact?: boolean;
    onEmail: () => void;
    onWhatsApp: () => void;
    onCallNow: () => void;
}

const TIER_BADGE_CLASSES: Record<string, string> = {
    Platinum:
        'bg-cyan-500/15 text-cyan-800 border-cyan-500/35 dark:text-cyan-300 dark:border-cyan-400/30',
    Gold: 'bg-amber-500/15 text-amber-800 border-amber-500/35 dark:text-amber-300 dark:border-amber-400/30',
    Silver:
        'bg-slate-500/15 text-slate-700 border-slate-400/40 dark:text-slate-200 dark:border-slate-400/30',
    Bronze:
        'bg-orange-500/15 text-orange-800 border-orange-500/35 dark:text-orange-300 dark:border-orange-400/30',
    Dead: 'bg-red-500/15 text-red-800 border-red-500/35 dark:text-red-300 dark:border-red-400/30',
};

function isDateExpired(dateStr: string): boolean {
    if (!dateStr) return false;
    const ms = new Date(`${dateStr}T00:00:00`).getTime();
    if (Number.isNaN(ms)) return false;
    return Math.ceil((ms - Date.now()) / (1000 * 60 * 60 * 24)) < 0;
}

export const CallModeHeroBanner: React.FC<CallModeHeroBannerProps> = ({
    currentIndex,
    totalCustomers,
    customer,
    partnerMeta,
    partnerLedger,
    cohort,
    hasCreditHold = false,
    isCompact = false,
    onEmail,
    onWhatsApp,
    onCallNow,
}) => {
    const cleanCity = partnerMeta.city;
    const cleanDistrict = normalizeTerritoryPart(customer.district);
    const cleanState = normalizeTerritoryPart(customer.state);
    const locationParts = Array.from(
        new Set([cleanCity, cleanDistrict, cleanState].filter(Boolean)),
    );
    const locationLine = `${locationParts.join(', ') || 'Location unset'}${
        partnerMeta.pincode ? ` · ${partnerMeta.pincode}` : ''
    }`;

    const has31PlusOverdue = partnerLedger.overdueTotal > 0;
    const overdueText = `${
        partnerLedger.overdueTotal > 0 ? formatLakh(partnerLedger.overdueTotal) : '₹0'
    } overdue · ${
        partnerLedger.aging0_30 > 0 ? formatLakh(partnerLedger.aging0_30) : '₹0'
    } open 0–30d`;

    // 4-point statutory dispatch gate evaluation
    const gstValid = isValidGstin(partnerMeta.gstin);
    const dl20bMissing = !partnerMeta.dl20bExpiry;
    const dl21bMissing = !partnerMeta.dl21bExpiry;
    const dl20bExpired = !dl20bMissing && isDateExpired(partnerMeta.dl20bExpiry);
    const dl21bExpired = !dl21bMissing && isDateExpired(partnerMeta.dl21bExpiry);
    const agreementSigned = partnerMeta.agreementStatus === 'Signed';

    const missingItems: string[] = [];
    const nonMissingIssues: string[] = [];

    if (!partnerMeta.gstin) missingItems.push('GSTIN');
    else if (!gstValid) nonMissingIssues.push('Invalid GSTIN');

    if (dl20bMissing && dl21bMissing) missingItems.push('Forms 20B/21B');
    else {
        if (dl20bMissing) missingItems.push('Form 20B');
        else if (dl20bExpired) nonMissingIssues.push('Form 20B expired');

        if (dl21bMissing) missingItems.push('Form 21B');
        else if (dl21bExpired) nonMissingIssues.push('Form 21B expired');
    }

    if (!agreementSigned) {
        nonMissingIssues.push(`Agreement ${partnerMeta.agreementStatus.toLowerCase()}`);
    }

    const allFourStatutoryVerified =
        missingItems.length === 0 && nonMissingIssues.length === 0;

    let dispatchSummary = 'Cleared to Dispatch';
    if (!allFourStatutoryVerified) {
        const parts: string[] = [];
        if (missingItems.length > 0) parts.push(`${missingItems.join(' & ')} missing`);
        if (nonMissingIssues.length > 0) parts.push(nonMissingIssues.join(', '));
        dispatchSummary = `Needs review — ${parts.join(' · ')}`;
    } else if (hasCreditHold) {
        dispatchSummary = 'Cleared to Dispatch · Credit Hold active';
    }

    return (
        <section
            aria-label="Active franchise partner summary"
            className={`mx-auto w-full max-w-[1680px] shrink-0 rounded-xl border border-border bg-card shadow-sm transition-all duration-200 ease-out ${
                isCompact ? 'px-4 py-2' : 'px-4 py-3'
            }`}
        >
            {/* Top Micro-Line + Badges (Smoothly collapses on scroll) */}
            <div
                className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out ${
                    isCompact ? 'grid-rows-[0fr] opacity-0 pointer-events-none' : 'grid-rows-[1fr] opacity-100'
                }`}
            >
                <div className="overflow-hidden">
                    <div className="flex flex-wrap items-center gap-2 pb-1.5">
                        <span className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground tabular-nums">
                            Customer {totalCustomers > 0 ? currentIndex + 1 : 0} of {totalCustomers}
                        </span>
                        <span className="text-border">•</span>
                        <span
                            className={`inline-flex items-center rounded border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                                TIER_BADGE_CLASSES[customer.tier] || TIER_BADGE_CLASSES.Bronze
                            }`}
                        >
                            {customer.tier || 'Bronze'}
                        </span>
                        <span
                            className={`inline-flex items-center rounded border px-2 py-0.5 text-[10px] font-semibold ${
                                cohort === 'At-Risk'
                                    ? 'bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/35'
                                    : cohort === 'Slipping'
                                      ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/35'
                                      : 'bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/30'
                            }`}
                        >
                            {cohort}
                        </span>
                        <span
                            className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-semibold ${
                                partnerMeta.monopolyStatus === 'Monopoly'
                                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/35'
                                    : 'bg-muted text-muted-foreground border-border'
                            }`}
                        >
                            {partnerMeta.monopolyStatus === 'Monopoly' ? (
                                <Lock className="h-2.5 w-2.5" />
                            ) : (
                                <Unlock className="h-2.5 w-2.5" />
                            )}
                            {partnerMeta.monopolyStatus}
                        </span>
                    </div>
                </div>
            </div>

            {/* Main Headline / Compact Single-Row Summary Bar */}
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2.5 gap-y-1">
                    <div className="min-w-0">
                        <div className="flex items-center gap-2 min-w-0">
                            <h2
                                className={`font-semibold tracking-tight text-foreground truncate transition-all duration-200 ${
                                    isCompact
                                        ? 'text-sm sm:text-base leading-snug max-w-[260px] xl:max-w-[340px]'
                                        : 'text-[22px] sm:text-2xl leading-tight'
                                }`}
                            >
                                {customer.firmName || customer.name}
                            </h2>
                            {isCompact && (
                                <span
                                    className={`inline-flex shrink-0 items-center rounded border px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider ${
                                        TIER_BADGE_CLASSES[customer.tier] || TIER_BADGE_CLASSES.Bronze
                                    }`}
                                >
                                    {customer.tier || 'Bronze'}
                                </span>
                            )}
                        </div>
                        {!isCompact && (
                            <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                                <MapPin className="h-3.5 w-3.5 shrink-0 text-primary" />
                                <span className="truncate">{locationLine}</span>
                            </p>
                        )}
                    </div>

                    {/* Inline Compact Readiness Summary Pills (Visible when collapsed on scroll) */}
                    {isCompact && (
                        <div className="hidden md:flex flex-wrap items-center gap-1.5 min-w-0">
                            <span
                                className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold tabular-nums ${
                                    has31PlusOverdue
                                        ? 'border-rose-200/90 bg-rose-50/80 text-rose-800 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200'
                                        : 'border-emerald-200/75 bg-emerald-50/50 text-slate-800 dark:border-emerald-500/25 dark:bg-emerald-500/10 dark:text-slate-100'
                                }`}
                            >
                                {overdueText}
                            </span>
                            <span className="inline-flex items-center rounded-md border border-slate-200/80 bg-slate-50/85 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-slate-800 dark:border-slate-700/60 dark:bg-slate-800/55 dark:text-slate-100">
                                Avail {formatLakh(partnerLedger.availableCredit)} /{' '}
                                {formatLakh(partnerLedger.creditLimit)}
                            </span>
                            <span
                                title={dispatchSummary}
                                className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold max-w-[230px] ${
                                    allFourStatutoryVerified
                                        ? 'border-emerald-200/90 bg-emerald-50/70 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200'
                                        : 'border-amber-200/90 bg-amber-50/70 text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200'
                                }`}
                            >
                                {allFourStatutoryVerified ? (
                                    <CheckCircle2 className="h-3 w-3 shrink-0 text-emerald-600 dark:text-emerald-400" />
                                ) : (
                                    <AlertTriangle className="h-3 w-3 shrink-0 text-amber-600 dark:text-amber-400" />
                                )}
                                <span className="truncate">
                                    {allFourStatutoryVerified ? 'Cleared to Dispatch' : 'Dispatch: Needs review'}
                                </span>
                            </span>
                        </div>
                    )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <button
                        type="button"
                        onClick={onEmail}
                        className={`inline-flex items-center gap-1.5 rounded-lg border border-border bg-muted/60 font-semibold text-foreground hover:bg-muted transition-all cursor-pointer whitespace-nowrap ${
                            isCompact ? 'h-7.5 px-2.5 text-[11px]' : 'h-8.5 px-3 text-xs'
                        }`}
                    >
                        <Mail className="h-3.5 w-3.5 text-primary" />
                        Email
                    </button>
                    <button
                        type="button"
                        onClick={onWhatsApp}
                        className={`inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 font-semibold text-white hover:bg-emerald-500 shadow-sm transition-all cursor-pointer whitespace-nowrap ${
                            isCompact ? 'h-7.5 px-2.5 text-[11px]' : 'h-8.5 px-3 text-xs'
                        }`}
                    >
                        <MessageCircle className="h-3.5 w-3.5" />
                        WhatsApp
                    </button>
                    <button
                        type="button"
                        onClick={onCallNow}
                        className={`inline-flex items-center gap-1.5 rounded-lg bg-blue-600 font-semibold text-white hover:bg-blue-500 shadow-sm transition-all cursor-pointer whitespace-nowrap ${
                            isCompact ? 'h-7.5 px-3 text-[11px]' : 'h-8.5 px-3.5 text-xs'
                        }`}
                    >
                        <Phone className="h-3.5 w-3.5" />
                        Call Now
                    </button>
                </div>
            </div>

            {/* 3 Compact Readiness Tiles (Smoothly collapse on scroll) */}
            <div
                className={`grid transition-[grid-template-rows,opacity,margin] duration-200 ease-out ${
                    isCompact
                        ? 'mt-0 grid-rows-[0fr] opacity-0 pointer-events-none'
                        : 'mt-3 grid-rows-[1fr] opacity-100'
                }`}
            >
                <div className="overflow-hidden">
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                        {/* 1. Overdue / Open Balance */}
                        <div
                            className={`rounded-lg border px-3 py-2 ${
                                has31PlusOverdue
                                    ? 'border-rose-200/90 bg-rose-50/80 dark:border-rose-500/30 dark:bg-rose-500/10'
                                    : 'border-emerald-200/75 bg-emerald-50/50 dark:border-emerald-500/25 dark:bg-emerald-500/10'
                            }`}
                        >
                            <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                                Overdue / Open Balance
                            </span>
                            <span
                                className={`mt-0.5 block text-xs font-semibold tabular-nums ${
                                    has31PlusOverdue
                                        ? 'text-rose-800 dark:text-rose-200'
                                        : 'text-slate-800 dark:text-slate-100'
                                }`}
                            >
                                {overdueText}
                            </span>
                        </div>

                        {/* 2. Available Credit */}
                        <div className="rounded-lg border border-slate-200/80 bg-slate-50/85 px-3 py-2 dark:border-slate-700/60 dark:bg-slate-800/55">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                                Available Credit
                            </span>
                            <span className="mt-0.5 block text-xs font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                                {formatLakh(partnerLedger.availableCredit)} of {formatLakh(partnerLedger.creditLimit)} limit
                            </span>
                        </div>

                        {/* 3. Dispatch Eligibility */}
                        <div
                            className={`rounded-lg border px-3 py-2 ${
                                allFourStatutoryVerified
                                    ? 'border-emerald-200/90 bg-emerald-50/70 dark:border-emerald-500/30 dark:bg-emerald-500/10'
                                    : 'border-amber-200/90 bg-amber-50/70 dark:border-amber-500/30 dark:bg-amber-500/10'
                            }`}
                        >
                            <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground block">
                                Dispatch Eligibility
                            </span>
                            <span
                                className={`mt-0.5 flex items-center gap-1.5 text-xs font-semibold ${
                                    allFourStatutoryVerified
                                        ? 'text-emerald-800 dark:text-emerald-200'
                                        : 'text-amber-900 dark:text-amber-200'
                                }`}
                            >
                                {allFourStatutoryVerified ? (
                                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                                ) : (
                                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                                )}
                                <span className="truncate" title={dispatchSummary}>
                                    {dispatchSummary}
                                </span>
                            </span>
                        </div>
                    </div>
                </div>
            </div>
        </section>
    );
};
