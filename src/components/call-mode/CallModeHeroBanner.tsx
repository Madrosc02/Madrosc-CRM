import React, { useState } from 'react';
import {
    AlertTriangle,
    Check,
    CheckCircle2,
    Copy,
    FileSpreadsheet,
    Lock,
    Mail,
    MapPin,
    MessageCircle,
    MessageSquareText,
    Phone,
    Unlock,
    User,
} from 'lucide-react';
import { useToast } from '../../contexts/ToastContext';
import { parseActivityRemark, stripActivityPrefix } from '../../lib/activityTelemetry';
import type { PartnerLedgerSnapshot } from '../../lib/partnerLedger';
import { isValidGstin, normalizeTerritoryPart, type ParsedPartnerMeta } from '../../lib/partnerMetadata';
import type { PartnerCohort } from '../../lib/partnerTrajectory';
import type { Customer, Remark } from '../../types';
import { formatDisplayDate, formatLakh } from '../crm-dashboard/format';

interface CallModeHeroBannerProps {
    currentIndex: number;
    totalCustomers: number;
    customer: Customer;
    partnerMeta: ParsedPartnerMeta;
    partnerLedger: PartnerLedgerSnapshot;
    customerRemarks?: Remark[];
    cohort: PartnerCohort;
    hasCreditHold?: boolean;
    isCompact?: boolean;
    onEmail: () => void;
    onWhatsApp: () => void;
    onCallNow: () => void;
    onGenerateProforma?: () => void;
}

const TIER_BORDER_ACCENTS: Record<string, string> = {
    Platinum: 'border-l-[#2563EB] dark:border-l-cyan-400',
    Gold: 'border-l-[#2563EB] dark:border-l-amber-400',
    Silver: 'border-l-[#2563EB] dark:border-l-slate-300',
    Bronze: 'border-l-[#2563EB] dark:border-l-orange-400',
    Dead: 'border-l-rose-500 dark:border-l-rose-500',
};

const TIER_BADGE_CLASSES: Record<string, string> = {
    Platinum: 'bg-cyan-100 text-cyan-900 border-cyan-300 dark:bg-cyan-400/15 dark:text-cyan-200 dark:border-cyan-400/35',
    Gold: 'bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-400/15 dark:text-amber-200 dark:border-amber-400/35',
    Silver: 'bg-slate-200 text-slate-800 border-slate-300 dark:bg-slate-300/15 dark:text-slate-200 dark:border-slate-300/35',
    Bronze: 'bg-orange-100 text-orange-900 border-orange-300 dark:bg-orange-400/15 dark:text-orange-200 dark:border-orange-400/35',
    Dead: 'bg-rose-100 text-rose-900 border-rose-300 dark:bg-rose-500/20 dark:text-rose-200 dark:border-rose-400/40',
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
    customerRemarks = [],
    cohort,
    hasCreditHold = false,
    isCompact = false,
    onEmail,
    onWhatsApp,
    onCallNow,
    onGenerateProforma,
}) => {
    const { addToast } = useToast();
    const [copiedPhone, setCopiedPhone] = useState(false);

    const cleanCity = partnerMeta.city;
    const cleanDistrict = normalizeTerritoryPart(customer.district);
    const cleanState = normalizeTerritoryPart(customer.state);
    const cityStateParts = Array.from(
        new Set([cleanCity, cleanDistrict, cleanState].filter(Boolean)),
    );
    const locationLine = `${cityStateParts.join(', ') || 'Location unset'}${
        partnerMeta.pincode ? ` · ${partnerMeta.pincode}` : ''
    }`;

    const proprietorName =
        customer.personName?.trim() ||
        partnerMeta.buyingCommittee.find((c) => c.role === 'Proprietor')?.name ||
        'Proprietor';
    const primaryPhone = (customer.contact || customer.phone || '').trim();

    const monopolyBadgeText = cleanDistrict
        ? `${partnerMeta.monopolyStatus} · ${cleanDistrict}`
        : partnerMeta.monopolyStatus;

    const latestRemark = customerRemarks[0];
    const latestRemarkParsed = latestRemark ? parseActivityRemark(latestRemark) : null;
    const latestRemarkBody = latestRemark
        ? stripActivityPrefix(latestRemark.remark).replace(/\s+/g, ' ').trim()
        : '';
    const lastCallNoteText = latestRemarkBody
        ? `${latestRemarkParsed?.channel ? `[${latestRemarkParsed.channel}] ` : ''}${latestRemarkBody}${
              latestRemark.timestamp ? ` (${formatDisplayDate(latestRemark.timestamp.slice(0, 10))})` : ''
          }`
        : 'No previous call notes logged yet.';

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

    const handleCopyPrimaryPhone = async () => {
        if (!primaryPhone) return;
        try {
            await navigator.clipboard.writeText(primaryPhone);
            setCopiedPhone(true);
            addToast(`Copied ${primaryPhone}`, 'success');
            setTimeout(() => setCopiedPhone(false), 1800);
        } catch {
            addToast('Failed to copy phone number', 'error');
        }
    };

    const tierAccentBorder = TIER_BORDER_ACCENTS[customer.tier] || TIER_BORDER_ACCENTS.Bronze;

    return (
        <section
            aria-label="Active franchise partner identity header"
            className={`mx-auto w-full max-w-[1680px] shrink-0 rounded-xl border border-[#D5E3F8] border-l-4 ${tierAccentBorder} bg-gradient-to-r from-[#EEF4FF] via-[#F6F9FF] to-[#F0F9FF] text-slate-900 shadow-sm dark:border-slate-700/80 dark:from-slate-900 dark:via-slate-900 dark:to-slate-800 dark:text-white dark:shadow-md transition-all duration-200 ease-out ${
                isCompact ? 'px-4 py-2.5' : 'px-4 py-3.5 md:px-5'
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
                        <span className="text-[10px] font-bold uppercase tracking-widest text-slate-600 dark:text-slate-300 tabular-nums">
                            Partner {totalCustomers > 0 ? currentIndex + 1 : 0} of {totalCustomers}
                        </span>
                        <span className="text-slate-300 dark:text-slate-600">•</span>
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
                                    ? 'bg-rose-100 text-rose-800 border-rose-300 dark:bg-rose-500/20 dark:text-rose-200 dark:border-rose-400/40'
                                    : cohort === 'Slipping'
                                      ? 'bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-400/15 dark:text-amber-200 dark:border-amber-400/35'
                                      : 'bg-sky-100 text-sky-900 border-sky-300 dark:bg-sky-400/15 dark:text-sky-200 dark:border-sky-400/35'
                            }`}
                        >
                            {cohort}
                        </span>
                        <span
                            className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-semibold ${
                                partnerMeta.monopolyStatus === 'Monopoly'
                                    ? 'bg-emerald-100 text-emerald-900 border-emerald-300 dark:bg-emerald-500/20 dark:text-emerald-200 dark:border-emerald-400/40'
                                    : 'bg-white/85 text-slate-700 border-slate-300 dark:bg-slate-700/60 dark:text-slate-200 dark:border-slate-600'
                            }`}
                        >
                            {partnerMeta.monopolyStatus === 'Monopoly' ? (
                                <Lock className="h-2.5 w-2.5" />
                            ) : (
                                <Unlock className="h-2.5 w-2.5" />
                            )}
                            {monopolyBadgeText}
                        </span>
                    </div>
                </div>
            </div>

            {/* Main Identity Headline + Metadata + Exclusive Actions */}
            <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
                <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 min-w-0">
                        <h2 className="text-[24px] sm:text-[26px] font-bold tracking-tight text-slate-900 dark:text-white leading-tight truncate max-w-full">
                            {customer.firmName || customer.name}
                        </h2>

                        {isCompact && (
                            <div className="flex flex-wrap items-center gap-1.5">
                                <span
                                    className={`inline-flex shrink-0 items-center rounded border px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                                        TIER_BADGE_CLASSES[customer.tier] || TIER_BADGE_CLASSES.Bronze
                                    }`}
                                >
                                    {customer.tier || 'Bronze'}
                                </span>
                                <span
                                    className={`inline-flex shrink-0 items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                                        partnerMeta.monopolyStatus === 'Monopoly'
                                            ? 'bg-emerald-100 text-emerald-900 border-emerald-300 dark:bg-emerald-500/20 dark:text-emerald-200 dark:border-emerald-400/40'
                                            : 'bg-white/85 text-slate-700 border-slate-300 dark:bg-slate-700/60 dark:text-slate-200 dark:border-slate-600'
                                    }`}
                                >
                                    {partnerMeta.monopolyStatus === 'Monopoly' ? (
                                        <Lock className="h-2.5 w-2.5" />
                                    ) : (
                                        <Unlock className="h-2.5 w-2.5" />
                                    )}
                                    {monopolyBadgeText}
                                </span>
                            </div>
                        )}
                    </div>

                    {/* Proprietor, 1-Click Copy Phone, City/State & Sticky Credit Summary */}
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 dark:text-slate-200">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800 dark:text-white">
                            <User className="h-3.5 w-3.5 text-blue-600 dark:text-cyan-300 shrink-0" />
                            <span>{proprietorName}</span>
                        </span>

                        {primaryPhone && (
                            <button
                                type="button"
                                onClick={handleCopyPrimaryPhone}
                                title="Click to copy primary phone"
                                className="inline-flex items-center gap-1.5 rounded-full border border-slate-300 bg-white px-2.5 py-0.5 font-mono text-xs font-semibold text-slate-900 hover:border-blue-400 hover:bg-blue-50/70 dark:border-slate-600/80 dark:bg-slate-800/85 dark:text-white dark:hover:border-cyan-400/60 dark:hover:bg-slate-700/80 transition-colors cursor-pointer"
                            >
                                <Phone className="h-3 w-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                                <span>{primaryPhone}</span>
                                {copiedPhone ? (
                                    <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400 shrink-0" />
                                ) : (
                                    <Copy className="h-3 w-3 text-slate-400 dark:text-slate-300 shrink-0" />
                                )}
                            </button>
                        )}

                        <span className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300 min-w-0">
                            <MapPin className="h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-sky-400" />
                            <span className="truncate">{locationLine}</span>
                        </span>

                        {isCompact && (
                            <>
                                <span
                                    className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold tabular-nums ${
                                        has31PlusOverdue
                                            ? 'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-400/40 dark:bg-rose-500/20 dark:text-rose-100'
                                            : 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-400/35 dark:bg-emerald-500/15 dark:text-emerald-100'
                                    }`}
                                >
                                    {overdueText}
                                </span>
                                <span className="inline-flex items-center rounded-md border border-[#D5E3F8] bg-white px-2 py-0.5 text-[11px] font-semibold tabular-nums text-slate-800 dark:border-slate-600/80 dark:bg-slate-800/80 dark:text-slate-100">
                                    Avail {formatLakh(partnerLedger.availableCredit)} /{' '}
                                    {formatLakh(partnerLedger.creditLimit)}
                                </span>
                            </>
                        )}
                    </div>

                    {/* Highlighted Last Contact Summary */}
                    <div
                        className="mt-1 inline-flex max-w-full items-center gap-1.5 rounded-md border border-amber-300/90 bg-[#FEF3C7] px-2.5 py-1 text-[11px] text-[#92400E] dark:border-amber-400/25 dark:bg-amber-400/10 dark:text-slate-200 min-w-0"
                        title={lastCallNoteText}
                    >
                        <MessageSquareText className="h-3.5 w-3.5 shrink-0 text-amber-700 dark:text-amber-300" />
                        <span className="font-bold text-[#92400E] dark:text-amber-200 shrink-0">Last contact:</span>
                        <span className="truncate font-medium text-[#78350F] dark:text-slate-100">{lastCallNoteText}</span>
                    </div>
                </div>

                {/* Exclusive Call / WhatsApp / Email Actions */}
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                        type="button"
                        onClick={onEmail}
                        className={`inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white font-semibold text-slate-800 hover:bg-slate-50 shadow-xs dark:border-slate-600 dark:bg-slate-800/90 dark:text-slate-100 dark:hover:bg-slate-700 transition-all cursor-pointer whitespace-nowrap ${
                            isCompact ? 'h-8 px-2.5 text-xs' : 'h-9 px-3 text-xs'
                        }`}
                    >
                        <Mail className="h-3.5 w-3.5 text-blue-600 dark:text-sky-300" />
                        Email
                    </button>
                    {onGenerateProforma && (
                        <button
                            type="button"
                            onClick={onGenerateProforma}
                            className={`inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/30 bg-indigo-600 font-semibold text-white hover:bg-indigo-700 dark:border-indigo-400/50 dark:bg-indigo-600/90 dark:hover:bg-indigo-500 shadow-sm transition-all cursor-pointer whitespace-nowrap ${
                                isCompact ? 'h-8 px-2.5 text-xs' : 'h-9 px-3 text-xs'
                            }`}
                        >
                            <FileSpreadsheet className="h-3.5 w-3.5" />
                            Generate Proforma
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={onWhatsApp}
                        className={`inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 font-semibold text-white hover:bg-emerald-700 dark:hover:bg-emerald-500 shadow-sm transition-all cursor-pointer whitespace-nowrap ${
                            isCompact ? 'h-8 px-2.5 text-xs' : 'h-9 px-3 text-xs'
                        }`}
                    >
                        <MessageCircle className="h-3.5 w-3.5" />
                        WhatsApp
                    </button>
                    <button
                        type="button"
                        onClick={onCallNow}
                        className={`inline-flex items-center gap-1.5 rounded-lg bg-blue-600 font-semibold text-white hover:bg-blue-700 dark:hover:bg-blue-500 shadow-sm transition-all cursor-pointer whitespace-nowrap ${
                            isCompact ? 'h-8 px-3 text-xs' : 'h-9 px-3.5 text-xs'
                        }`}
                    >
                        <Phone className="h-3.5 w-3.5" />
                        Call now
                    </button>
                </div>
            </div>

            {/* 3 Readiness Summary Tiles (Smoothly collapse on scroll) */}
            <div
                className={`grid transition-[grid-template-rows,opacity,margin] duration-200 ease-out ${
                    isCompact
                        ? 'mt-0 grid-rows-[0fr] opacity-0 pointer-events-none'
                        : 'mt-3 grid-rows-[1fr] opacity-100'
                }`}
            >
                <div className="overflow-hidden">
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                        {/* 1. Open Balance */}
                        <div
                            className={`rounded-lg border px-3 py-2.5 ${
                                has31PlusOverdue
                                    ? 'border-rose-200 bg-rose-50/90 dark:border-rose-400/35 dark:bg-rose-500/15'
                                    : 'border-emerald-200 bg-emerald-50/90 dark:border-emerald-400/30 dark:bg-emerald-500/10'
                            }`}
                        >
                            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 block">
                                Open Balance
                            </span>
                            <span
                                className={`mt-0.5 block text-xs font-bold tabular-nums ${
                                    has31PlusOverdue
                                        ? 'text-rose-800 dark:text-rose-100'
                                        : 'text-emerald-800 dark:text-emerald-100'
                                }`}
                            >
                                {overdueText}
                            </span>
                        </div>

                        {/* 2. Available Credit + Visual Progress Bar */}
                        <div className="rounded-lg border border-[#D5E3F8] bg-white/85 px-3 py-2.5 dark:border-slate-700/80 dark:bg-slate-800/60">
                            <div className="flex items-center justify-between gap-2">
                                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                                    Available Credit
                                </span>
                                <span className="text-[10px] font-mono font-bold text-blue-700 dark:text-cyan-200 tabular-nums">
                                    {partnerLedger.creditLimit > 0
                                        ? `${Math.max(
                                              0,
                                              Math.min(
                                                  100,
                                                  Math.round(
                                                      (partnerLedger.availableCredit /
                                                          partnerLedger.creditLimit) *
                                                          100,
                                                  ),
                                              ),
                                          )}% free`
                                        : '—'}
                                </span>
                            </div>
                            <span className="mt-0.5 block text-xs font-bold tabular-nums text-slate-900 dark:text-white">
                                {formatLakh(partnerLedger.availableCredit)} of{' '}
                                {formatLakh(partnerLedger.creditLimit)} limit
                            </span>
                            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700/90">
                                <div
                                    className="h-full rounded-full bg-blue-600 dark:bg-cyan-400 transition-all"
                                    style={{
                                        width: `${
                                            partnerLedger.creditLimit > 0
                                                ? Math.max(
                                                      0,
                                                      Math.min(
                                                          100,
                                                          Math.round(
                                                              (partnerLedger.availableCredit /
                                                                  partnerLedger.creditLimit) *
                                                                  100,
                                                          ),
                                                      ),
                                                  )
                                                : 0
                                        }%`,
                                    }}
                                />
                            </div>
                        </div>

                        {/* 3. Dispatch Eligibility */}
                        <div
                            className={`rounded-lg border px-3 py-2.5 ${
                                allFourStatutoryVerified
                                    ? 'border-emerald-200 bg-emerald-50/90 dark:border-emerald-400/30 dark:bg-emerald-500/10'
                                    : 'border-amber-200 bg-amber-50/90 dark:border-amber-400/35 dark:bg-amber-500/15'
                            }`}
                        >
                            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300 block">
                                Dispatch Eligibility
                            </span>
                            <span
                                className={`mt-0.5 flex items-center gap-1.5 text-xs font-bold ${
                                    allFourStatutoryVerified
                                        ? 'text-emerald-800 dark:text-emerald-100'
                                        : 'text-amber-900 dark:text-amber-100'
                                }`}
                            >
                                {allFourStatutoryVerified ? (
                                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                                ) : (
                                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-300" />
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
