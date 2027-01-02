import React, { useEffect, useRef, useState } from 'react';
import {
    AlertTriangle,
    BookOpen,
    Check,
    CheckCircle2,
    Copy,
    FileSpreadsheet,
    Lock,
    Mail,
    MapPin,
    MessageCircle,
    MessageSquareText,
    MoreVertical,
    Phone,
    Pin,
    PinOff,
    Truck,
    Unlock,
    User,
    X,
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
    pinnedRemarks?: Remark[];
    onUnpinRemark?: (remarkId: string) => void;
    onJumpToActivity?: () => void;
    onOpenTransportEditor?: () => void;
    cohort: PartnerCohort;
    hasCreditHold?: boolean;
    isCompact?: boolean;
    onEmail: () => void;
    onWhatsApp: () => void;
    onCallNow: () => void;
    onGenerateProforma?: () => void;
    pendingProformaCount?: number;
    onOpenLedger?: () => void;
}

const TIER_BADGE_CLASSES: Record<string, string> = {
    Platinum: 'bg-white/10 text-slate-100 border-white/20',
    Gold: 'bg-amber-400/20 text-amber-100 border-amber-300/35',
    Silver: 'bg-white/10 text-slate-100 border-white/20',
    Bronze: 'bg-white/10 text-slate-100 border-white/20',
    Dead: 'bg-[#DC2626] text-white border-red-400/70 shadow-xs',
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
    pinnedRemarks = [],
    onUnpinRemark,
    onJumpToActivity,
    onOpenTransportEditor,
    cohort,
    hasCreditHold = false,
    isCompact = false,
    onEmail,
    onWhatsApp,
    onCallNow,
    onGenerateProforma,
    pendingProformaCount = 0,
    onOpenLedger,
}) => {
    const { addToast } = useToast();
    const [copiedPhone, setCopiedPhone] = useState(false);
    const [moreMenuOpen, setMoreMenuOpen] = useState(false);
    const [pinnedPopoverId, setPinnedPopoverId] = useState<string | null>(null);
    const moreMenuRef = useRef<HTMLDivElement | null>(null);
    const pinnedPopoverRef = useRef<HTMLDivElement | null>(null);

    useEffect(() => {
        setPinnedPopoverId(null);
    }, [customer.id]);

    useEffect(() => {
        if (!moreMenuOpen && !pinnedPopoverId) return;
        const onDocClick = (e: MouseEvent) => {
            if (moreMenuOpen && moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
                setMoreMenuOpen(false);
            }
            if (
                pinnedPopoverId &&
                pinnedPopoverRef.current &&
                !pinnedPopoverRef.current.contains(e.target as Node)
            ) {
                setPinnedPopoverId(null);
            }
        };
        const onEsc = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                setMoreMenuOpen(false);
                setPinnedPopoverId(null);
            }
        };
        document.addEventListener('mousedown', onDocClick);
        document.addEventListener('keydown', onEsc);
        return () => {
            document.removeEventListener('mousedown', onDocClick);
            document.removeEventListener('keydown', onEsc);
        };
    }, [moreMenuOpen, pinnedPopoverId]);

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

    return (
        <section
            aria-label="Active franchise partner identity header"
            className={`mx-auto w-full max-w-[1680px] shrink-0 rounded-2xl border border-[#264785] bg-gradient-to-r from-[#0F1E3D] via-[#162C56] to-[#1B3A6B] text-white shadow-md dark:border-[#264785] dark:from-[#0F1E3D] dark:via-[#162C56] dark:to-[#1B3A6B] transition-all duration-200 ease-out ${
                isCompact ? 'px-4 py-2' : 'px-4 py-2.5 md:px-5'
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
                        <span className="text-[10px] font-bold uppercase tracking-widest text-slate-300 tabular-nums">
                            Partner {totalCustomers > 0 ? currentIndex + 1 : 0} of {totalCustomers}
                        </span>
                        <span className="text-white/30">•</span>
                        <span
                            className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                                TIER_BADGE_CLASSES[customer.tier] || TIER_BADGE_CLASSES.Bronze
                            }`}
                        >
                            {customer.tier || 'Bronze'}
                        </span>
                        <span
                            className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-semibold ${
                                cohort === 'At-Risk'
                                    ? 'bg-[#DC2626] text-white border-red-400/70 shadow-xs'
                                    : cohort === 'Slipping'
                                      ? 'bg-amber-400/20 text-amber-100 border-amber-300/35'
                                      : 'bg-white/10 text-slate-100 border-white/20'
                            }`}
                        >
                            {cohort}
                        </span>
                        <span
                            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-semibold ${
                                partnerMeta.monopolyStatus === 'Monopoly'
                                    ? 'bg-emerald-500/20 text-emerald-100 border-emerald-300/35'
                                    : 'bg-white/10 text-slate-100 border-white/20'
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
                        <h2 className={`font-bold tracking-tight text-white leading-tight truncate max-w-full ${isCompact ? 'text-lg sm:text-xl' : 'text-xl sm:text-2xl'}`}>
                            {customer.firmName || customer.name}
                        </h2>

                        {isCompact && (
                            <div className="flex flex-wrap items-center gap-1.5">
                                <span
                                    className={`inline-flex shrink-0 items-center rounded-md border px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                                        TIER_BADGE_CLASSES[customer.tier] || TIER_BADGE_CLASSES.Bronze
                                    }`}
                                >
                                    {customer.tier || 'Bronze'}
                                </span>
                                <span
                                    className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${
                                        partnerMeta.monopolyStatus === 'Monopoly'
                                            ? 'bg-emerald-500/20 text-emerald-100 border-emerald-300/35'
                                            : 'bg-white/10 text-slate-100 border-white/20'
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
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-200">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-white">
                            <User className="h-3.5 w-3.5 text-sky-300 shrink-0" />
                            <span>{proprietorName}</span>
                        </span>

                        {primaryPhone && (
                            <button
                                type="button"
                                onClick={handleCopyPrimaryPhone}
                                title="Click to copy primary phone"
                                className="inline-flex items-center gap-1.5 rounded-full bg-white px-2.5 py-0.5 font-mono text-xs font-semibold text-slate-900 shadow-xs hover:bg-slate-50 transition-colors cursor-pointer"
                            >
                                <Phone className="h-3 w-3 text-emerald-600 shrink-0" />
                                <span>{primaryPhone}</span>
                                {copiedPhone ? (
                                    <Check className="h-3 w-3 text-emerald-600 shrink-0" />
                                ) : (
                                    <Copy className="h-3 w-3 text-slate-400 shrink-0" />
                                )}
                            </button>
                        )}

                        <span className="inline-flex items-center gap-1 font-medium text-slate-200 min-w-0">
                            <MapPin className="h-3.5 w-3.5 shrink-0 text-sky-300" />
                            <span className="truncate">{locationLine}</span>
                        </span>

                        {onOpenTransportEditor && (partnerMeta.preferredTransport || partnerMeta.deliveryDiffFromDl || !isCompact) && (
                            <button
                                type="button"
                                onClick={onOpenTransportEditor}
                                title={
                                    partnerMeta.deliveryDiffFromDl
                                        ? `Delivery ≠ DL: ${partnerMeta.deliveryAddress || ''} ${
                                              partnerMeta.deliveryPincode ? `(PIN ${partnerMeta.deliveryPincode})` : ''
                                          }${partnerMeta.preferredTransport ? ` · via ${partnerMeta.preferredTransport}` : ''}${
                                              partnerMeta.transportRemark ? ` · ${partnerMeta.transportRemark.replace(/\n+/g, ' / ')}` : ''
                                          }`.trim()
                                        : partnerMeta.preferredTransport
                                          ? `Preferred transport: ${partnerMeta.preferredTransport}${
                                                partnerMeta.transportRemark ? ` · ${partnerMeta.transportRemark.replace(/\n+/g, ' / ')}` : ''
                                            }`
                                          : 'Add preferred transport, 2-line note & delivery address'
                                }
                                className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-semibold transition-colors cursor-pointer ${
                                    partnerMeta.deliveryDiffFromDl
                                        ? 'border-amber-300/80 bg-amber-400/20 text-amber-100 hover:bg-amber-400/30'
                                        : partnerMeta.preferredTransport
                                          ? 'border-white/25 bg-white/10 text-slate-100 hover:bg-white/20'
                                          : 'border-white/20 bg-transparent text-slate-300 hover:bg-white/10 hover:text-white'
                                }`}
                            >
                                <Truck className="h-3 w-3 shrink-0" />
                                {partnerMeta.deliveryDiffFromDl ? (
                                    <span className="tabular-nums">
                                        Ship ≠ DL{partnerMeta.deliveryPincode ? ` · ${partnerMeta.deliveryPincode}` : ''}
                                    </span>
                                ) : partnerMeta.preferredTransport ? (
                                    <span className="max-w-[140px] truncate">{partnerMeta.preferredTransport}</span>
                                ) : (
                                    <span>+ Transport</span>
                                )}
                            </button>
                        )}

                        {isCompact && pinnedRemarks.length > 0 && (
                            <button
                                type="button"
                                onClick={() => setPinnedPopoverId((prev) => (prev ? null : 'ALL'))}
                                className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-300/75 bg-amber-400/25 px-2 py-0.5 text-[10.5px] font-bold text-amber-100 hover:bg-amber-400/35 cursor-pointer tabular-nums"
                                title="View pinned client remarks"
                            >
                                <Pin className="h-2.5 w-2.5" />
                                {pinnedRemarks.length} pinned
                            </button>
                        )}

                        {isCompact && (
                            <>
                                <span
                                    className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold tabular-nums ${
                                        has31PlusOverdue
                                            ? 'border-red-400/70 bg-[#DC2626] text-white shadow-xs'
                                            : 'border-white/20 bg-white/10 text-slate-100'
                                    }`}
                                >
                                    {overdueText}
                                </span>
                                <span className="inline-flex items-center rounded-md border border-white/20 bg-white/10 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-slate-100">
                                    Avail {formatLakh(partnerLedger.availableCredit)} /{' '}
                                    {formatLakh(partnerLedger.creditLimit)}
                                </span>
                            </>
                        )}
                    </div>

                    {/* Highlighted Last Contact Summary + Pinned Remarks Strip */}
                    <div ref={pinnedPopoverRef} className="relative mt-1 flex flex-wrap items-center gap-1.5 min-w-0">
                        <div
                            className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-[#F59E0B]/50 bg-[#FEF3C7] px-2.5 py-1 text-[11px] text-[#78350F] shadow-xs min-w-0"
                            title={lastCallNoteText}
                        >
                            <MessageSquareText className="h-3.5 w-3.5 shrink-0 text-[#B45309]" />
                            <span className="font-bold text-[#78350F] shrink-0">Last contact:</span>
                            <span className="truncate font-medium text-[#78350F]">{lastCallNoteText}</span>
                        </div>

                        {!isCompact && pinnedRemarks.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1.5 min-w-0 max-w-full">
                                {pinnedRemarks.slice(0, 3).map((pr) => {
                                    const parsed = parseActivityRemark(pr);
                                    const body = stripActivityPrefix(pr.remark).replace(/\s+/g, ' ').trim();
                                    const dateShort = pr.timestamp ? formatDisplayDate(pr.timestamp.slice(0, 10)) : '';
                                    const isActive = pinnedPopoverId === pr.id;
                                    return (
                                        <div
                                            key={pr.id}
                                            className={`inline-flex max-w-[320px] items-center gap-1 rounded-lg border px-2 py-1 text-[11px] shadow-xs transition-colors ${
                                                isActive
                                                    ? 'border-sky-300 bg-sky-100 text-slate-900'
                                                    : 'border-sky-300/60 bg-sky-50/95 text-slate-900 hover:bg-sky-100'
                                            }`}
                                        >
                                            <button
                                                type="button"
                                                onClick={() => setPinnedPopoverId((prev) => (prev === pr.id ? null : pr.id))}
                                                title={body}
                                                className="inline-flex min-w-0 items-center gap-1.5 text-left cursor-pointer"
                                            >
                                                <Pin className="h-3 w-3 shrink-0 text-sky-700" />
                                                <span className="truncate font-semibold text-slate-900">{body}</span>
                                                {dateShort && (
                                                    <span className="shrink-0 text-[9.5px] font-medium text-slate-600 tabular-nums">
                                                        {dateShort}
                                                    </span>
                                                )}
                                            </button>
                                            {onUnpinRemark && (
                                                <button
                                                    type="button"
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        onUnpinRemark(pr.id);
                                                        if (pinnedPopoverId === pr.id) setPinnedPopoverId(null);
                                                    }}
                                                    title={`Unpin ${parsed.channel} remark`}
                                                    className="ml-0.5 shrink-0 rounded p-0.5 text-slate-500 hover:bg-slate-200/80 hover:text-slate-900 cursor-pointer"
                                                >
                                                    <X className="h-2.5 w-2.5" />
                                                </button>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        )}

                        {pinnedPopoverId && pinnedRemarks.length > 0 && (
                            <div
                                role="dialog"
                                aria-label="Pinned client remarks"
                                className="absolute left-0 top-full mt-1.5 z-50 w-[min(92vw,440px)] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-3 text-left text-xs text-slate-800 dark:text-slate-100 shadow-2xl space-y-2.5"
                            >
                                <div className="flex items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-1.5">
                                    <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-sky-700 dark:text-sky-300">
                                        <Pin className="h-3.5 w-3.5" />
                                        Pinned Conversations ({pinnedRemarks.length}/3)
                                    </span>
                                    <div className="flex items-center gap-2">
                                        {onJumpToActivity && (
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setPinnedPopoverId(null);
                                                    onJumpToActivity();
                                                }}
                                                className="text-[10.5px] font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                                            >
                                                Activity log →
                                            </button>
                                        )}
                                        <button
                                            type="button"
                                            onClick={() => setPinnedPopoverId(null)}
                                            className="rounded p-0.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                        >
                                            <X className="h-3.5 w-3.5" />
                                        </button>
                                    </div>
                                </div>
                                <div className="space-y-2 max-h-[260px] overflow-y-auto pr-0.5">
                                    {(pinnedPopoverId === 'ALL'
                                        ? pinnedRemarks
                                        : pinnedRemarks.filter((p) => p.id === pinnedPopoverId)
                                    ).map((pr) => {
                                        const parsed = parseActivityRemark(pr);
                                        const cleanBody = stripActivityPrefix(pr.remark);
                                        return (
                                            <div
                                                key={pr.id}
                                                className="rounded-lg border border-sky-200 dark:border-sky-800/70 bg-sky-50/70 dark:bg-sky-950/30 p-2.5 space-y-1"
                                            >
                                                <div className="flex items-center justify-between gap-2 text-[10px]">
                                                    <span className="font-bold uppercase tracking-wider text-sky-800 dark:text-sky-300">
                                                        {parsed.channel}
                                                        {parsed.outcome ? ` · ${parsed.outcome}` : ''}
                                                    </span>
                                                    <div className="flex items-center gap-1.5">
                                                        <span className="text-slate-500 dark:text-slate-400 tabular-nums">
                                                            {pr.timestamp ? formatDisplayDate(pr.timestamp.slice(0, 10)) : '—'}
                                                        </span>
                                                        {onUnpinRemark && (
                                                            <button
                                                                type="button"
                                                                onClick={() => {
                                                                    onUnpinRemark(pr.id);
                                                                    if (pinnedRemarks.length <= 1 || pinnedPopoverId === pr.id) {
                                                                        setPinnedPopoverId(null);
                                                                    }
                                                                }}
                                                                className="inline-flex items-center gap-0.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-1.5 py-0.5 text-[9.5px] font-semibold text-slate-600 dark:text-slate-300 hover:text-rose-600 cursor-pointer"
                                                            >
                                                                <PinOff className="h-2.5 w-2.5" />
                                                                Unpin
                                                            </button>
                                                        )}
                                                    </div>
                                                </div>
                                                <p className="whitespace-pre-line text-[11.5px] leading-relaxed text-slate-900 dark:text-slate-100">
                                                    {cleanBody}
                                                </p>
                                                <p className="text-[10px] text-slate-500 dark:text-slate-400">
                                                    — {parsed.execName || pr.user || 'Sales Team'}
                                                </p>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        )}
                    </div>
                </div>

                {/* Exclusive Call / WhatsApp / Email Actions */}
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                        type="button"
                        onClick={onEmail}
                        className={`inline-flex items-center gap-1.5 rounded-lg bg-white hover:bg-slate-50 font-semibold text-slate-900 shadow-xs transition-all cursor-pointer whitespace-nowrap ${
                            isCompact ? 'h-8 px-2.5 text-xs' : 'h-9 px-3 text-xs'
                        }`}
                    >
                        <Mail className="h-3.5 w-3.5 text-[#1D4ED8]" />
                        Email
                    </button>
                    {onGenerateProforma && (
                        <button
                            type="button"
                            onClick={onGenerateProforma}
                            className={`inline-flex items-center gap-1.5 rounded-lg border border-white/20 bg-[#4F46E5] hover:bg-[#4338CA] font-semibold text-white shadow-sm transition-all cursor-pointer whitespace-nowrap ${
                                isCompact ? 'h-8 px-2.5 text-xs' : 'h-9 px-3 text-xs'
                            }`}
                        >
                            <FileSpreadsheet className="h-3.5 w-3.5" />
                            <span className="hidden xl:inline">Generate Proforma</span>
                            <span className="xl:hidden">Proforma</span>
                            {pendingProformaCount > 0 && (
                                <span
                                    title={`${pendingProformaCount} pending proforma(s)`}
                                    className="rounded-full bg-amber-400 px-1.5 py-0.5 text-[10px] font-black leading-none text-slate-950 tabular-nums"
                                >
                                    {pendingProformaCount}
                                </span>
                            )}
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={onWhatsApp}
                        className={`inline-flex items-center gap-1.5 rounded-lg border border-white/20 bg-[#16A34A] hover:bg-[#15803D] font-semibold text-white shadow-sm transition-all cursor-pointer whitespace-nowrap ${
                            isCompact ? 'h-8 px-2.5 text-xs' : 'h-9 px-3 text-xs'
                        }`}
                    >
                        <MessageCircle className="h-3.5 w-3.5" />
                        WhatsApp
                    </button>
                    <button
                        type="button"
                        onClick={onCallNow}
                        className={`inline-flex items-center gap-1.5 rounded-lg border border-white/20 bg-[#2563EB] hover:bg-[#1D4ED8] font-semibold text-white shadow-sm transition-all cursor-pointer whitespace-nowrap ${
                            isCompact ? 'h-8 px-3 text-xs' : 'h-9 px-3.5 text-xs'
                        }`}
                    >
                        <Phone className="h-3.5 w-3.5" />
                        Call now
                    </button>
                    {(onGenerateProforma || onOpenLedger) && (
                        <div ref={moreMenuRef} className="relative">
                            <button
                                type="button"
                                aria-haspopup="menu"
                                aria-expanded={moreMenuOpen}
                                aria-label="More client actions"
                                title="More actions (Generate Proforma, Party Ledger, Copy Phone)"
                                onClick={() => setMoreMenuOpen((prev) => !prev)}
                                className={`inline-flex items-center justify-center rounded-lg border border-white/25 bg-white/10 hover:bg-white/20 text-white shadow-sm transition-all cursor-pointer ${
                                    isCompact ? 'h-8 w-8' : 'h-9 w-9'
                                }`}
                            >
                                <MoreVertical className="h-4 w-4" />
                            </button>
                            {moreMenuOpen && (
                                <div
                                    role="menu"
                                    className="absolute right-0 mt-1.5 z-50 w-52 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 py-1.5 text-left text-xs text-slate-800 dark:text-slate-100 shadow-2xl"
                                >
                                    {onGenerateProforma && (
                                        <button
                                            type="button"
                                            role="menuitem"
                                            onClick={() => {
                                                setMoreMenuOpen(false);
                                                onGenerateProforma();
                                            }}
                                            className="flex w-full items-center gap-2.5 px-3 py-2 font-semibold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 cursor-pointer"
                                        >
                                            <FileSpreadsheet className="h-3.5 w-3.5 shrink-0" />
                                            Generate Proforma
                                        </button>
                                    )}
                                    {onOpenLedger && (
                                        <button
                                            type="button"
                                            role="menuitem"
                                            onClick={() => {
                                                setMoreMenuOpen(false);
                                                onOpenLedger();
                                            }}
                                            className="flex w-full items-center gap-2.5 px-3 py-2 font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                        >
                                            <BookOpen className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                                            Open Party Ledger
                                        </button>
                                    )}
                                    {primaryPhone && (
                                        <>
                                            <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
                                            <button
                                                type="button"
                                                role="menuitem"
                                                onClick={() => {
                                                    setMoreMenuOpen(false);
                                                    void handleCopyPrimaryPhone();
                                                }}
                                                className="flex w-full items-center gap-2.5 px-3 py-2 font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                                            >
                                                <Copy className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                                                Copy Phone Number
                                            </button>
                                        </>
                                    )}
                                </div>
                            )}
                        </div>
                    )}
                </div>
            </div>

            {/* 3 Readiness Summary Tiles (Floating Solid White Cards) */}
            <div
                className={`grid transition-[grid-template-rows,opacity,margin] duration-200 ease-out ${
                    isCompact
                        ? 'mt-0 grid-rows-[0fr] opacity-0 pointer-events-none'
                        : 'mt-2 grid-rows-[1fr] opacity-100'
                }`}
            >
                <div className="overflow-hidden">
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                        {/* 1. Open Balance */}
                        <div className="rounded-xl border border-white/60 bg-white px-3.5 py-2.5 text-slate-900 shadow-sm dark:border-slate-700 dark:bg-slate-800/85 dark:text-white">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-300 block">
                                Open Balance
                            </span>
                            <span
                                className={`mt-0.5 block text-xs font-bold tabular-nums ${
                                    has31PlusOverdue
                                        ? 'text-rose-700 dark:text-rose-300'
                                        : 'text-emerald-700 dark:text-emerald-300'
                                }`}
                            >
                                {overdueText}
                            </span>
                        </div>

                        {/* 2. Available Credit + Visual Progress Bar */}
                        <div className="rounded-xl border border-white/60 bg-white px-3.5 py-2.5 text-slate-900 shadow-sm dark:border-slate-700 dark:bg-slate-800/85 dark:text-white">
                            <div className="flex items-center justify-between gap-2">
                                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-300">
                                    Available Credit
                                </span>
                                <span className="text-[10px] font-mono font-bold text-[#1D4ED8] dark:text-cyan-300 tabular-nums">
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
                                    className="h-full rounded-full bg-[#2563EB] dark:bg-cyan-400 transition-all"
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
                        <div className="rounded-xl border border-white/60 bg-white px-3.5 py-2.5 text-slate-900 shadow-sm dark:border-slate-700 dark:bg-slate-800/85 dark:text-white">
                            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-300 block">
                                Dispatch Eligibility
                            </span>
                            <span
                                className={`mt-0.5 flex items-center gap-1.5 text-xs font-bold ${
                                    allFourStatutoryVerified
                                        ? 'text-emerald-700 dark:text-emerald-300'
                                        : 'text-amber-800 dark:text-amber-300'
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
