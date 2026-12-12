import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
    Calendar,
    IndianRupee,
    Mail,
    MessageCircle,
    Mic,
    MicOff,
    Phone,
    Send,
    ShoppingCart,
    StickyNote,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { useToast } from '../../contexts/ToastContext';
import {
    formatActivityRemark,
    parseActivityRemark,
    stripActivityPrefix,
    type ActivityOutcome,
} from '../../lib/activityTelemetry';
import { extractOwnerTag } from '../../lib/pacingAndRouting';
import { formatDisplayDate, formatINR } from '../crm-dashboard/format';
import type { Customer, Invoice, Payment, Remark } from '../../types';

interface CallModeRightColumnProps {
    customer: Customer;
    customerRemarks: Remark[];
    customerInvoices: Invoice[];
    customerPayments: Payment[];
    remarkText: string;
    setRemarkText: React.Dispatch<React.SetStateAction<string>>;
    callDuration: number;
    textareaRef?: React.RefObject<HTMLTextAreaElement>;
    onNoteSaved?: () => void;
}

const DISPOSITIONS: {
    value: ActivityOutcome;
    label: string;
    followUpDays: number;
    defaultTask: (name: string) => string;
}[] = [
    { value: 'Connected', label: 'Connected', followUpDays: 5, defaultTask: (n) => `Follow up on order pipeline with ${n}` },
    { value: 'PaymentPromised', label: 'Payment Promised', followUpDays: 2, defaultTask: (n) => `Verify promised NEFT/RTGS payment from ${n}` },
    { value: 'OrderTaken', label: 'Order Taken', followUpDays: 7, defaultTask: (n) => `Confirm stock delivery & reorder check with ${n}` },
    { value: 'NoAnswer', label: 'No Answer', followUpDays: 1, defaultTask: (n) => `Retry unanswered outbound call to ${n}` },
    { value: 'QuoteSent', label: 'Quote Sent', followUpDays: 3, defaultTask: (n) => `Close pending rate card / quote with ${n}` },
];

function addDaysLocalIso(days: number): string {
    const d = new Date();
    d.setDate(d.getDate() + days);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
}

type UnifiedFeedItem = {
    id: string;
    timestampMs: number;
    dateIso: string;
    kind: 'Call' | 'WhatsApp' | 'Email' | 'Note' | 'Order' | 'Payment';
    title: string;
    subtitle: string;
    badge?: string;
};

export const CallModeRightColumn: React.FC<CallModeRightColumnProps> = ({
    customer,
    customerRemarks,
    customerInvoices,
    customerPayments,
    remarkText,
    setRemarkText,
    callDuration,
    textareaRef,
    onNoteSaved,
}) => {
    const { addRemark, addTask, parseRemarkAndExtract } = useApp();
    const { addToast } = useToast();

    const [disposition, setDisposition] = useState<ActivityOutcome>('Connected');
    const [scheduleFollowUp, setScheduleFollowUp] = useState(true);
    const [followUpDate, setFollowUpDate] = useState(() => addDaysLocalIso(5));
    const [isSaving, setIsSaving] = useState(false);
    const [isRecording, setIsRecording] = useState(false);
    const recognitionRef = useRef<any>(null);

    useEffect(() => {
        return () => {
            recognitionRef.current?.stop();
        };
    }, []);

    const handleDispositionSelect = (opt: (typeof DISPOSITIONS)[number]) => {
        setDisposition(opt.value);
        setFollowUpDate(addDaysLocalIso(opt.followUpDays));
    };

    const handleVoiceRecord = () => {
        const SpeechRecognition =
            (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
        if (!SpeechRecognition) {
            addToast('Speech recognition is not supported in this browser.', 'error');
            return;
        }
        if (isRecording) {
            recognitionRef.current?.stop();
            setIsRecording(false);
            return;
        }
        const recognition = new SpeechRecognition();
        recognition.continuous = false;
        recognition.interimResults = false;
        recognition.lang = 'en-IN';
        recognition.onstart = () => setIsRecording(true);
        recognition.onresult = (event: any) => {
            const transcript = event.results[0][0].transcript;
            setRemarkText((prev) => (prev ? `${prev} ${transcript}` : transcript));
        };
        recognition.onerror = () => setIsRecording(false);
        recognition.onend = () => setIsRecording(false);
        recognitionRef.current = recognition;
        recognition.start();
    };

    const formatDuration = (seconds: number) => {
        const m = Math.floor(seconds / 60).toString().padStart(2, '0');
        const s = (seconds % 60).toString().padStart(2, '0');
        return `${m}:${s}`;
    };

    const handleSave = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!remarkText.trim() || isSaving) return;
        setIsSaving(true);
        const owner = extractOwnerTag(customer.tags);
        const dispConfig = DISPOSITIONS.find((d) => d.value === disposition) || DISPOSITIONS[0];

        try {
            const durationTag = callDuration > 0 ? `\n[Call Duration: ${formatDuration(callDuration)}]` : '';
            const formatted = formatActivityRemark({
                channel: 'Call',
                outcome: disposition,
                execName: owner,
                body: `${remarkText.trim()}${durationTag}`,
            });
            const savedRemark = await addRemark(customer.id, formatted);

            if (scheduleFollowUp && followUpDate) {
                await addTask({
                    customerId: customer.id,
                    customerName: customer.firmName || customer.name,
                    task: `${dispConfig.label}: ${dispConfig.defaultTask(customer.firmName || customer.name)}`,
                    dueDate: `${followUpDate}T10:00:00`,
                });
            }

            let aiSummary = '';
            try {
                const extracted = await parseRemarkAndExtract({
                    customerId: customer.id,
                    customerName: customer.firmName || customer.name,
                    remarkId: savedRemark?.id ?? null,
                    remarkText: remarkText.trim(),
                    execName: owner,
                    skipTaskIfAlreadyScheduled: Boolean(scheduleFollowUp && followUpDate),
                });
                const extras: string[] = [];
                if (extracted.createdCommitment) {
                    const amt = extracted.createdCommitment.promisedAmount
                        ? `${formatINR(extracted.createdCommitment.promisedAmount)} `
                        : '';
                    extras.push(
                        `Commitment ${amt}due ${formatDisplayDate(extracted.createdCommitment.promisedDate)}`,
                    );
                }
                if (extracted.createdTask) {
                    extras.push(`AI Task (${formatDisplayDate(extracted.createdTask.dueDate.slice(0, 10))})`);
                }
                if (extras.length > 0) {
                    aiSummary = ` · Extracted: ${extras.join(' & ')}`;
                }
            } catch {
                // Non-blocking AI extraction fallback
            }

            setRemarkText('');
            addToast(
                scheduleFollowUp
                    ? `Call logged (${dispConfig.label}) & follow-up set for ${formatDisplayDate(followUpDate)}${aiSummary}`
                    : `Call logged (${dispConfig.label})${aiSummary}`,
                'success',
            );
            onNoteSaved?.();
        } catch (err: any) {
            addToast(err?.message || 'Failed to save interaction log', 'error');
        } finally {
            setIsSaving(false);
        }
    };

    const unifiedFeed: UnifiedFeedItem[] = useMemo(() => {
        const items: UnifiedFeedItem[] = [];

        customerRemarks.forEach((r) => {
            const parsed = parseActivityRemark(r);
            const t = new Date(r.timestamp).getTime();
            items.push({
                id: `rem-${r.id}`,
                timestampMs: Number.isNaN(t) ? 0 : t,
                dateIso: r.timestamp,
                kind: parsed.channel,
                title: stripActivityPrefix(r.remark),
                subtitle: parsed.execName || r.user || 'Sales Team',
                badge: parsed.outcome || undefined,
            });
        });

        customerInvoices.forEach((inv) => {
            const t = new Date(inv.date).getTime();
            items.push({
                id: `inv-${inv.id}`,
                timestampMs: Number.isNaN(t) ? 0 : t,
                dateIso: inv.date,
                kind: 'Order',
                title: `Invoice ${inv.invoiceNo} · ${formatINR(inv.totalAmount)}`,
                subtitle: inv.items?.length
                    ? inv.items.map((i) => `${i.productName} (${i.quantity})`).slice(0, 2).join(', ')
                    : 'Billed indent',
                badge: 'Order',
            });
        });

        customerPayments.forEach((pay) => {
            const t = new Date(pay.date).getTime();
            items.push({
                id: `pay-${pay.id}`,
                timestampMs: Number.isNaN(t) ? 0 : t,
                dateIso: pay.date,
                kind: 'Payment',
                title: `Payment received · ${formatINR(pay.amount)}`,
                subtitle: `${pay.paymentMode}${pay.referenceNo ? ` · Ref ${pay.referenceNo}` : ''}`,
                badge: 'Payment',
            });
        });

        return items.sort((a, b) => b.timestampMs - a.timestampMs);
    }, [customerRemarks, customerInvoices, customerPayments]);

    return (
        <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2 items-stretch">
            {/* 1. Pinned Add Remark & Disposition Logger */}
            <section className="rounded-xl border border-slate-800/90 bg-[#0e1525] p-4 shadow-sm flex flex-col justify-between">
                <form onSubmit={handleSave} className="flex flex-col gap-3">
                    <div className="flex items-center justify-between gap-2">
                        <h3 className="text-sm font-semibold text-white">Omnichannel Call Log</h3>
                        <button
                            type="button"
                            onClick={handleVoiceRecord}
                            title={isRecording ? 'Stop dictation' : 'Voice dictation'}
                            className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                                isRecording
                                    ? 'border-red-500/50 bg-red-500/15 text-red-300 animate-pulse'
                                    : 'border-slate-700 bg-slate-900 text-slate-300 hover:text-white'
                            }`}
                        >
                            {isRecording ? <MicOff className="h-3 w-3" /> : <Mic className="h-3 w-3" />}
                            {isRecording ? 'Listening…' : 'Voice'}
                        </button>
                    </div>

                    {/* Disposition Chips */}
                    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Call disposition">
                        {DISPOSITIONS.map((opt) => (
                            <button
                                key={opt.value}
                                type="button"
                                onClick={() => handleDispositionSelect(opt)}
                                className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                                    disposition === opt.value
                                        ? 'border-blue-500 bg-blue-500/20 text-blue-200 font-semibold'
                                        : 'border-slate-700/80 bg-slate-900 text-slate-400 hover:text-slate-200'
                                }`}
                            >
                                {opt.label}
                            </button>
                        ))}
                    </div>

                    <textarea
                        ref={textareaRef}
                        rows={3}
                        value={remarkText}
                        onChange={(e) => setRemarkText(e.target.value)}
                        placeholder="Log call outcome, promised UTR date, scheme feedback, or order indent…"
                        className="w-full resize-none rounded-lg border border-slate-700/80 bg-slate-950/70 p-3 text-xs leading-relaxed text-slate-100 placeholder-slate-500 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500/40"
                    />

                    {/* Auto-suggested Follow-Up Task Date */}
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/50 px-3 py-2 text-xs">
                        <label className="inline-flex items-center gap-2 text-slate-300 cursor-pointer">
                            <input
                                type="checkbox"
                                checked={scheduleFollowUp}
                                onChange={(e) => setScheduleFollowUp(e.target.checked)}
                                className="h-3.5 w-3.5 rounded border-slate-600 bg-slate-900 text-blue-500 focus:ring-blue-500"
                            />
                            <span>Auto-schedule follow-up</span>
                        </label>
                        {scheduleFollowUp && (
                            <div className="inline-flex items-center gap-1.5">
                                <Calendar className="h-3.5 w-3.5 text-slate-400" />
                                <input
                                    type="date"
                                    aria-label="Suggested follow-up date"
                                    value={followUpDate}
                                    onChange={(e) => setFollowUpDate(e.target.value)}
                                    className="rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-[11px] font-medium text-slate-200 focus:border-blue-500 focus:outline-none"
                                />
                            </div>
                        )}
                    </div>

                    <button
                        type="submit"
                        disabled={!remarkText.trim() || isSaving}
                        className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-4 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer transition-colors"
                    >
                        <Send className="h-3.5 w-3.5" />
                        {isSaving ? 'Saving Log…' : 'Save Interaction Log'}
                    </button>
                </form>
            </section>

            {/* 2. Unified Omnichannel Interaction History Feed */}
            <section className="flex flex-col rounded-xl border border-slate-800/90 bg-[#0e1525] p-4 shadow-sm">
                <div className="flex items-center justify-between border-b border-slate-800 pb-2.5 mb-3">
                    <h3 className="text-sm font-semibold text-white">Interaction History</h3>
                    <span className="text-[11px] font-medium text-slate-400 tabular-nums">
                        {unifiedFeed.length} events
                    </span>
                </div>

                {unifiedFeed.length === 0 ? (
                    <p className="py-6 text-center text-xs text-slate-400">
                        No calls, WhatsApp messages, orders, or payments recorded yet.
                    </p>
                ) : (
                    <ul className="space-y-2.5 max-h-[340px] overflow-y-auto pr-1">
                        {unifiedFeed.map((item) => (
                            <li
                                key={item.id}
                                className="flex items-start gap-2.5 rounded-lg border border-slate-800/80 bg-slate-950/50 p-2.5 text-xs"
                            >
                                <FeedIcon kind={item.kind} />
                                <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                                            {item.kind}
                                            {item.badge && item.badge !== item.kind ? ` · ${item.badge}` : ''}
                                        </span>
                                        <span className="text-[10px] text-slate-500 tabular-nums">
                                            {item.dateIso ? formatDisplayDate(item.dateIso.slice(0, 10)) : '—'}
                                        </span>
                                    </div>
                                    <p className="mt-0.5 text-slate-100 leading-snug whitespace-pre-line">
                                        {item.title}
                                    </p>
                                    <p className="mt-1 text-[11px] text-slate-400">{item.subtitle}</p>
                                </div>
                            </li>
                        ))}
                    </ul>
                )}
            </section>
        </div>
    );
};

function FeedIcon({ kind }: { kind: UnifiedFeedItem['kind'] }) {
    switch (kind) {
        case 'Call':
            return (
                <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-500/15 text-blue-400">
                    <Phone className="h-3 w-3" />
                </span>
            );
        case 'WhatsApp':
            return (
                <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-400">
                    <MessageCircle className="h-3 w-3" />
                </span>
            );
        case 'Email':
            return (
                <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-indigo-500/15 text-indigo-300">
                    <Mail className="h-3 w-3" />
                </span>
            );
        case 'Order':
            return (
                <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-amber-500/15 text-amber-300">
                    <ShoppingCart className="h-3 w-3" />
                </span>
            );
        case 'Payment':
            return (
                <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-cyan-500/15 text-cyan-300">
                    <IndianRupee className="h-3 w-3" />
                </span>
            );
        default:
            return (
                <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-700/60 text-slate-300">
                    <StickyNote className="h-3 w-3" />
                </span>
            );
    }
}
