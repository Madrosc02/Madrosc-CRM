import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
    BookOpen,
    Calendar,
    Clock,
    CreditCard,
    FilePlus2,
    FileText,
    IndianRupee,
    Mail,
    MessageCircle,
    Mic,
    MicOff,
    Phone,
    Pin,
    PinOff,
    Send,
    ShoppingCart,
    StickyNote,
    Truck,
    Zap,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { useNotifications } from '../notifications/GlobalNotificationCenter';
import { updateCustomerNextFollowUp } from '../../services/api';
import { closeSupersededCallbackTasks, createSmartTask } from '../../services/smartTasksApi';
import {
    buildFutureLocalDateTime,
    emitScheduleUpdated,
    FollowUpDateTimePicker,
    formatCallbackIst,
    localDateTimeToIso,
    smartDefaultTimeForDate,
} from '../common/FollowUpDateTimePicker';
import { checkRemarkQuality, getIstDateKey, logCrmActivity } from '../../services/activityLogger';
import { LiveSelfScorecardPill } from './LiveSelfScorecardPill';
import {
    formatActivityRemark,
    parseActivityRemark,
    stripActivityPrefix,
    type ActivityOutcome,
} from '../../lib/activityTelemetry';
import { MAX_PINNED_REMARKS } from '../../lib/partnerMetadata';
import { extractOwnerTag } from '../../lib/pacingAndRouting';
import { formatDisplayDate, formatINR } from '../crm-dashboard/format';
import { GstInvoiceUploadModal } from '../financial/GstInvoiceUploadModal';
import { PaymentProofModal } from '../financial/PaymentProofModal';
import { BiltyUploadModal } from '../financial/BiltyUploadModal';
import { DocumentPreviewModal } from '../financial/DocumentPreviewModal';
import {
    AIRemarkPolishButton,
    AIRemarkSuggestionCard,
    useAIRemarkPolish,
} from '../common/AIRemarkPolisher';
import { transcribeHinglishAudioViaGemini } from '../../utils/audioDictation';
import type { PolishOutcomeHint } from '../../utils/localRemarkCleaner';
import type { Customer, Invoice, Payment, Remark } from '../../types';

interface CallModeRightColumnProps {
    customer: Customer;
    customerRemarks: Remark[];
    pinnedRemarkIds?: string[];
    pinnedRemarks?: Remark[];
    onTogglePinRemark?: (remarkId: string) => void;
    customerInvoices: Invoice[];
    customerPayments: Payment[];
    remarkText: string;
    setRemarkText: React.Dispatch<React.SetStateAction<string>>;
    callDuration: number;
    textareaRef?: React.RefObject<HTMLTextAreaElement>;
    onNoteSaved?: () => void;
    variant?: 'compact' | 'full';
    onOpenFullActivityTab?: () => void;
}

type ActivityFeedFilter = 'all' | 'Call' | 'WhatsApp' | 'Order' | 'Payment';

const DISPOSITIONS: {
    value: ActivityOutcome;
    label: string;
    followUpDays: number;
    defaultTask: (firm: string) => string;
}[] = [
    {
        value: 'Connected',
        label: 'Connected',
        followUpDays: 5,
        defaultTask: (firm) => `Follow-up call with ${firm}`,
    },
    {
        value: 'PaymentPromised',
        label: 'Payment Promised',
        followUpDays: 2,
        defaultTask: (firm) => `Verify promised NEFT/UTR payment from ${firm}`,
    },
    {
        value: 'OrderTaken',
        label: 'Order Taken',
        followUpDays: 7,
        defaultTask: (firm) => `Confirm LR & dispatch receipt with ${firm}`,
    },
    {
        value: 'NoAnswer',
        label: 'No Answer',
        followUpDays: 1,
        defaultTask: (firm) => `Re-attempt call (no answer) for ${firm}`,
    },
    {
        value: 'QuoteSent',
        label: 'Quote Sent',
        followUpDays: 2,
        defaultTask: (firm) => `Follow up on shared Rate & MRP quotation with ${firm}`,
    },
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
    remarkId?: string;
    isPinned?: boolean;
    timestampMs: number;
    dateIso: string;
    kind: 'Call' | 'WhatsApp' | 'Email' | 'Note' | 'Order' | 'Payment';
    title: string;
    subtitle: string;
    badge?: string;
    docUrl?: string;
    docLabel?: string;
    biltyUrl?: string;
    biltyLr?: string;
};

export const CallModeRightColumn: React.FC<CallModeRightColumnProps> = ({
    customer,
    customerRemarks,
    pinnedRemarkIds = [],
    pinnedRemarks = [],
    onTogglePinRemark,
    customerInvoices,
    customerPayments,
    remarkText,
    setRemarkText,
    callDuration,
    textareaRef,
    onNoteSaved,
    variant = 'compact',
    onOpenFullActivityTab,
}) => {
    const { addRemark, addTask, parseRemarkAndExtract, remarks: allRemarks = [] } = useApp();
    const { user, userDisplayName } = useAuth();
    const { refreshSmartTasks, smartTasks } = useNotifications();
    const { addToast } = useToast();
    const navigate = useNavigate();

    const [disposition, setDisposition] = useState<ActivityOutcome>('Connected');
    const [scheduleFollowUp, setScheduleFollowUp] = useState(true);
    const [followUpDateTime, setFollowUpDateTime] = useState(() =>
        buildFutureLocalDateTime({ daysFromToday: 5, hour: 11, minute: 0 }),
    );
    const [isSaving, setIsSaving] = useState(false);
    const [remarkQualityError, setRemarkQualityError] = useState<string | null>(null);
    const [isRecording, setIsRecording] = useState(false);
    const [isGeminiMicActive, setIsGeminiMicActive] = useState(false);
    const [isTranscribingAudio, setIsTranscribingAudio] = useState(false);
    const [voiceTriggerKey, setVoiceTriggerKey] = useState(0);
    const [feedFilter, setFeedFilter] = useState<ActivityFeedFilter>('all');
    const [showGstModal, setShowGstModal] = useState(false);
    const [showPaymentModal, setShowPaymentModal] = useState(false);
    const [showBiltyModal, setShowBiltyModal] = useState(false);
    const [previewDoc, setPreviewDoc] = useState<{ title: string; subtitle?: string; url: string } | null>(null);
    const recognitionRef = useRef<any>(null);
    const mediaRecorderRef = useRef<MediaRecorder | null>(null);
    const audioChunksRef = useRef<BlobPart[]>([]);
    const audioStreamRef = useRef<MediaStream | null>(null);
    const cardOpenedAtRef = useRef<number>(Date.now());
    const usedAiPolishRef = useRef<boolean>(false);

    // Reset card dwell timer whenever customer changes
    useEffect(() => {
        cardOpenedAtRef.current = Date.now();
        usedAiPolishRef.current = false;
        setRemarkQualityError(null);
    }, [customer.id]);

    const handleApplyOutcomeHint = (hint: Exclude<PolishOutcomeHint, null>) => {
        const map: Record<string, ActivityOutcome> = {
            'Payment Promised': 'PaymentPromised',
            'Order Taken': 'OrderTaken',
            'Quote Sent': 'QuoteSent',
            'No Answer': 'NoAnswer',
            'High Interest': 'Connected',
            'Sample Requested': 'QuoteSent',
            'DL Under Process': 'Connected',
        };
        const targetVal = map[hint];
        const match = DISPOSITIONS.find((d) => d.value === targetVal);
        if (match) {
            handleDispositionSelect(match);
            addToast(`Outcome tagged: ${match.label}`, 'info');
        }
    };

    const currentDispositionLabel =
        DISPOSITIONS.find((d) => d.value === disposition)?.label || '';

    const remarkPolish = useAIRemarkPolish({
        value: remarkText,
        onApply: (nextText) => {
            usedAiPolishRef.current = true;
            setRemarkText(nextText);
            setRemarkQualityError(null);
        },
        workspace: 'partner_crm',
        voiceTriggerKey,
        autoSuggestDefault: true,
    });

    useEffect(() => {
        return () => {
            recognitionRef.current?.stop();
        };
    }, []);

    const handleDispositionSelect = (opt: (typeof DISPOSITIONS)[number]) => {
        setDisposition(opt.value);
        setFollowUpDateTime(
            buildFutureLocalDateTime({ daysFromToday: opt.followUpDays, hour: 11, minute: 0 }),
        );
    };

    const handleGeminiAudioRecord = async () => {
        if (isTranscribingAudio) return;
        if (isGeminiMicActive && mediaRecorderRef.current) {
            mediaRecorderRef.current.stop();
            setIsGeminiMicActive(false);
            return;
        }
        if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
            addToast('Audio recording is not supported in this browser.', 'error');
            return;
        }
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            audioStreamRef.current = stream;
            audioChunksRef.current = [];
            const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
                ? 'audio/webm;codecs=opus'
                : MediaRecorder.isTypeSupported('audio/webm')
                  ? 'audio/webm'
                  : '';
            const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
            recorder.ondataavailable = (ev) => {
                if (ev.data && ev.data.size > 0) audioChunksRef.current.push(ev.data);
            };
            recorder.onstop = async () => {
                audioStreamRef.current?.getTracks().forEach((t) => t.stop());
                audioStreamRef.current = null;
                const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
                audioChunksRef.current = [];
                if (blob.size < 400) return;
                setIsTranscribingAudio(true);
                try {
                    const transcript = await transcribeHinglishAudioViaGemini(blob);
                    if (transcript) {
                        setRemarkText((prev) => (prev ? `${prev.trim()} ${transcript}` : transcript));
                        setVoiceTriggerKey((k) => k + 1);
                        addToast('Hinglish voice note transcribed cleanly.', 'success');
                    } else {
                        addToast('No speech detected in recording.', 'info');
                    }
                } catch (err: any) {
                    addToast(err?.message || 'Hinglish audio transcription failed.', 'error');
                } finally {
                    setIsTranscribingAudio(false);
                }
            };
            mediaRecorderRef.current = recorder;
            recorder.start();
            setIsGeminiMicActive(true);
            addToast('Recording Hinglish voice note... click Stop when done.', 'info');
        } catch (err: any) {
            setIsGeminiMicActive(false);
            addToast(err?.message || 'Microphone access denied.', 'error');
        }
    };

    const handleVoiceRecord = () => {
        const SpeechRecognition =
            (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
        if (!SpeechRecognition) {
            void handleGeminiAudioRecord();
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
            setVoiceTriggerKey((k) => k + 1);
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

    const handleSpeedDisposition = async (preset: {
        outcome: ActivityOutcome;
        note: string;
        taskTitle: string;
        dueIso: string;
        label: string;
    }) => {
        if (isSaving) return;
        setIsSaving(true);
        const owner = extractOwnerTag(customer.tags);
        try {
            const formatted = formatActivityRemark({
                channel: 'Call',
                outcome: preset.outcome,
                execName: owner,
                body: preset.note,
            });
            await addRemark(customer.id, formatted);

            const firmName = customer.firmName || customer.name;
            const senderName = userDisplayName || user?.email?.split('@')[0] || owner || 'Team';
            void closeSupersededCallbackTasks({
                entityType: 'customer',
                entityId: customer.id,
                completedByUserId: user?.id || null,
                completedByName: senderName,
                reason: `Rescheduled via 1-click (${preset.label})`,
            });
            try {
                await createSmartTask({
                    title: preset.taskTitle,
                    description: preset.note,
                    priority: preset.outcome === 'NoAnswer' ? 'Medium' : 'High',
                    category: 'Scheduled Callback',
                    workspace: 'partner_crm',
                    dueDateIso: preset.dueIso,
                    assignedToUserId: user?.id || null,
                    assignedToName: senderName,
                    assignedToRole: 'Executive',
                    createdByUserId: user?.id || null,
                    createdByName: senderName,
                    customerId: customer.id,
                    customerName: firmName,
                    entityName: firmName,
                });
                void refreshSmartTasks();
            } catch {
                await addTask({
                    customerId: customer.id,
                    customerName: firmName,
                    task: preset.taskTitle,
                    dueDate: preset.dueIso,
                });
            }

            void updateCustomerNextFollowUp(customer.id, {
                nextFollowUpAt: preset.dueIso,
                ownerId: user?.id || null,
                note: preset.note,
            });
            emitScheduleUpdated();

            // Silent immutable Phase 10 audit log (zero extra clicks!)
            const dwellSecs = Math.max(0, Math.round((Date.now() - cardOpenedAtRef.current) / 1000));
            void logCrmActivity({
                userId: user?.id || null,
                userEmail: user?.email || null,
                userName: senderName,
                workspace: 'partner_crm',
                actionType: 'call_logged',
                entityType: 'customer',
                entityId: customer.id,
                entityName: firmName,
                districtState: [customer.district, customer.state].filter(Boolean).join(', ') || null,
                outcome: preset.outcome,
                summaryText: preset.note,
                metadata: {
                    dwell_seconds: dwellSecs,
                    is_connected: false,
                    remark_length: preset.note.length,
                    scheduled_for: preset.dueIso,
                },
            });
            cardOpenedAtRef.current = Date.now();

            addToast(`Logged "${preset.label}" · Alarm set for ${formatCallbackIst(preset.dueIso)}`, 'success');
            onNoteSaved?.();
        } catch (err: any) {
            addToast(err?.message || 'Failed to save quick outcome', 'error');
        } finally {
            setIsSaving(false);
        }
    };

    const handleSave = async (e: React.FormEvent) => {
        e.preventDefault();
        if (isSaving) return;
        const dispConfig = DISPOSITIONS.find((d) => d.value === disposition) || DISPOSITIONS[0];
        const isFastOutcome = disposition === 'NoAnswer';

        // Phase 10: Smart Remark Quality Guard (Connected outcomes only; No Answer stays 1-click fast!)
        const quality = checkRemarkQuality(dispConfig.label, remarkText);
        if (!quality.ok) {
            setRemarkQualityError(quality.reason || 'Please enter a short meaningful remark.');
            return;
        }
        setRemarkQualityError(null);
        const effectiveRemark = remarkText.trim() || (isFastOutcome ? dispConfig.label : '');
        if (!effectiveRemark) return;

        setIsSaving(true);
        const owner = extractOwnerTag(customer.tags);

        try {
            const durationTag = callDuration > 0 ? `\n[Call Duration: ${formatDuration(callDuration)}]` : '';
            const formatted = formatActivityRemark({
                channel: 'Call',
                outcome: disposition,
                execName: owner,
                body: `${effectiveRemark}${durationTag}`,
            });
            const savedRemark = await addRemark(customer.id, formatted);
            const exactFollowUpIso = scheduleFollowUp ? localDateTimeToIso(followUpDateTime) : null;
            const firmName = customer.firmName || customer.name;
            const senderName = userDisplayName || user?.email?.split('@')[0] || owner || 'Team';

            // Close all prior open Scheduled Callback tasks so saving never leaves duplicate alarms
            await closeSupersededCallbackTasks({
                entityType: 'customer',
                entityId: customer.id,
                completedByUserId: user?.id || null,
                completedByName: senderName,
                reason: `Completed / superseded by call remark (${dispConfig.label})`,
            });

            if (scheduleFollowUp && exactFollowUpIso) {
                const taskTitle = `${dispConfig.label}: ${dispConfig.defaultTask(firmName)}`;
                try {
                    await createSmartTask({
                        title: taskTitle,
                        description: remarkText.trim(),
                        priority: disposition === 'PaymentPromised' ? 'High' : 'Medium',
                        category: 'Scheduled Callback',
                        workspace: 'partner_crm',
                        dueDateIso: exactFollowUpIso,
                        assignedToUserId: user?.id || null,
                        assignedToName: senderName,
                        assignedToRole: 'Executive',
                        createdByUserId: user?.id || null,
                        createdByName: senderName,
                        customerId: customer.id,
                        customerName: firmName,
                        entityName: firmName,
                    });
                    void refreshSmartTasks();
                } catch {
                    await addTask({
                        customerId: customer.id,
                        customerName: firmName,
                        task: taskTitle,
                        dueDate: exactFollowUpIso,
                    });
                }

                void updateCustomerNextFollowUp(customer.id, {
                    nextFollowUpAt: exactFollowUpIso,
                    ownerId: user?.id || null,
                    note: remarkText.trim().slice(0, 300),
                });
                emitScheduleUpdated();
            }

            // Silent Phase 10 immutable telemetry event
            const dwellSecs = Math.max(0, Math.round((Date.now() - cardOpenedAtRef.current) / 1000));
            const isConn = disposition !== 'NoAnswer';
            void logCrmActivity({
                userId: user?.id || null,
                userEmail: user?.email || null,
                userName: senderName,
                workspace: 'partner_crm',
                actionType:
                    disposition === 'PaymentPromised'
                        ? 'payment_committed'
                        : disposition === 'OrderTaken'
                          ? 'order_booked'
                          : disposition === 'QuoteSent'
                            ? 'price_list_shared'
                            : 'call_logged',
                entityType: 'customer',
                entityId: customer.id,
                entityName: firmName,
                districtState: [customer.district, customer.state].filter(Boolean).join(', ') || null,
                outcome: dispConfig.label,
                summaryText: remarkText.trim(),
                metadata: {
                    dwell_seconds: dwellSecs,
                    is_connected: isConn,
                    used_ai_polish: usedAiPolishRef.current,
                    remark_length: remarkText.trim().length,
                    ...(exactFollowUpIso ? { scheduled_for: exactFollowUpIso } : {}),
                },
            });
            cardOpenedAtRef.current = Date.now();
            usedAiPolishRef.current = false;

            let aiSummary = '';
            try {
                const extracted = await parseRemarkAndExtract({
                    customerId: customer.id,
                    customerName: firmName,
                    remarkId: savedRemark?.id ?? null,
                    remarkText: remarkText.trim(),
                    execName: owner,
                    skipTaskIfAlreadyScheduled: Boolean(scheduleFollowUp && exactFollowUpIso),
                    assignedToUserId: user?.id || null,
                    assignedToName: senderName,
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
                scheduleFollowUp && exactFollowUpIso
                    ? `Call logged (${dispConfig.label}) · Alarm set for ${formatCallbackIst(exactFollowUpIso)}${aiSummary}`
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

    const pinnedIdSet = useMemo(() => new Set(pinnedRemarkIds), [pinnedRemarkIds]);

    const unifiedFeed: UnifiedFeedItem[] = useMemo(() => {
        const items: UnifiedFeedItem[] = [];

        customerRemarks.forEach((r) => {
            const parsed = parseActivityRemark(r);
            const t = new Date(r.timestamp).getTime();
            items.push({
                id: `rem-${r.id}`,
                remarkId: r.id,
                isPinned: pinnedIdSet.has(r.id),
                timestampMs: Number.isNaN(t) ? 0 : t,
                dateIso: r.timestamp,
                kind: parsed.channel,
                title: stripActivityPrefix(r.remark),
                subtitle: parsed.execName || r.user || 'Sales Team',
                badge: parsed.outcome || undefined,
            });
        });

        customerInvoices
            .filter((inv) => !inv.isSuperseded && inv.reconciliationSource !== 'SUPERSEDED_BY_MARG')
            .forEach((inv) => {
            const t = new Date(inv.date).getTime();
            const lrText = inv.biltyLrNumber || inv.transportLr;
            const isProv = Boolean(
                inv.isProvisional ||
                inv.isProvisionalCrmSale ||
                inv.dataSource === 'proforma_conversion',
            );
            items.push({
                id: `inv-${inv.id}`,
                timestampMs: Number.isNaN(t) ? 0 : t,
                dateIso: inv.date,
                kind: 'Order',
                title: `Invoice ${inv.invoiceNo} · ${formatINR(inv.totalAmount)}`,
                subtitle: [
                    inv.items?.length
                        ? inv.items.map((i) => `${i.productName} (${i.quantity})`).slice(0, 2).join(', ')
                        : 'Billed indent',
                    lrText ? `LR: ${lrText}` : null,
                ]
                    .filter(Boolean)
                    .join(' · '),
                badge: isProv ? 'Temporary PI' : 'Marg Final',
                docUrl: inv.gstInvoiceFileUrl || inv.pdfUrl || undefined,
                docLabel: 'View GST Bill',
                biltyUrl: inv.biltyFileUrl || undefined,
                biltyLr: lrText || undefined,
            });
        });

        customerPayments
            .filter((pay) => !pay.isSuperseded && pay.reconciliationSource !== 'SUPERSEDED_BY_MARG')
            .forEach((pay) => {
            const t = new Date(pay.date).getTime();
            const ref = pay.utrReference || pay.referenceNo;
            items.push({
                id: `pay-${pay.id}`,
                timestampMs: Number.isNaN(t) ? 0 : t,
                dateIso: pay.date,
                kind: 'Payment',
                title: `Payment received · ${formatINR(pay.amount)}`,
                subtitle: `${pay.paymentMode}${ref ? ` · UTR ${ref}` : ''}`,
                badge: pay.reconciliationSource?.startsWith('MARG') ? 'Marg Final' : 'Payment',
                docUrl: pay.proofFileUrl || undefined,
                docLabel: 'View Proof',
            });
        });

        return items.sort((a, b) => b.timestampMs - a.timestampMs);
    }, [customerRemarks, customerInvoices, customerPayments, pinnedIdSet]);

    const filteredFeed = useMemo(() => {
        if (feedFilter === 'all') return unifiedFeed;
        return unifiedFeed.filter((item) => item.kind === feedFilter);
    }, [unifiedFeed, feedFilter]);

    const firmLabel = customer.firmName || customer.name;
    const plus2hIso = new Date(Date.now() + 2 * 3600 * 1000).toISOString();
    const tomorrow11Iso = localDateTimeToIso(
        buildFutureLocalDateTime({ daysFromToday: 1, hour: 11, minute: 0 }),
    )!;

    const logCallCard = (
        <section className="rounded-xl border border-border bg-card shadow-sm flex flex-col overflow-hidden">
            <div className="flex items-center justify-between gap-2 border-b border-border/80 bg-blue-50/50 dark:bg-blue-950/30 px-4 py-2.5">
                <h3 className="text-sm font-bold text-foreground">Log a call</h3>
                <div className="inline-flex items-center gap-1.5">
                    <AIRemarkPolishButton
                        onClick={remarkPolish.triggerManualPolish}
                        disabled={!remarkText.trim()}
                        isLoading={remarkPolish.isLoading}
                        autoEnabled={remarkPolish.autoEnabled}
                        onToggleAuto={remarkPolish.toggleAutoSuggest}
                        variant="partner"
                    />
                    <button
                        type="button"
                        onClick={handleVoiceRecord}
                        title={isRecording ? 'Stop dictation' : 'Live browser speech dictation'}
                        className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10.5px] font-semibold transition-colors cursor-pointer ${
                            isRecording
                                ? 'border-red-500/50 bg-red-500/15 text-red-700 dark:text-red-300 animate-pulse'
                                : 'border-border bg-card/80 text-foreground hover:bg-muted'
                        }`}
                    >
                        {isRecording ? <MicOff className="h-3 w-3" /> : <Mic className="h-3 w-3" />}
                        {isRecording ? 'Listening…' : 'Voice note'}
                    </button>
                    <button
                        type="button"
                        disabled={isTranscribingAudio}
                        onClick={() => void handleGeminiAudioRecord()}
                        title="Record Hinglish audio & transcribe via Gemini AI"
                        className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10.5px] font-semibold transition-colors cursor-pointer disabled:opacity-60 ${
                            isGeminiMicActive
                                ? 'border-rose-500 bg-rose-600 text-white animate-pulse'
                                : 'border-emerald-300/70 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100'
                        }`}
                    >
                        {isGeminiMicActive ? <MicOff className="h-3 w-3" /> : <Mic className="h-3 w-3" />}
                        {isTranscribingAudio ? 'AI Transcribing…' : isGeminiMicActive ? 'Stop AI Mic' : 'Hinglish AI'}
                    </button>
                </div>
            </div>

            <form onSubmit={handleSave} className="flex flex-1 flex-col justify-between gap-3 p-4">
                {(() => {
                    const todayKey = getIstDateKey();
                    const todayRemarks = (allRemarks || []).filter((r: Remark) => getIstDateKey(r.timestamp) === todayKey);
                    const myName = (userDisplayName || user?.email?.split('@')[0] || '').trim().toLowerCase();
                    const mineToday = todayRemarks.filter((r: Remark) => {
                        const u = (r.user || '').toLowerCase();
                        return !myName || !u || u.includes(myName) || myName.includes(u);
                    });
                    const todayTasks = smartTasks.filter(
                        (t) =>
                            t.workspace === 'partner_crm' &&
                            (!t.assignedToUserId || t.assignedToUserId === user?.id) &&
                            getIstDateKey(t.dueDate) <= todayKey,
                    );
                    const cleared = todayTasks.filter((t) => t.completed).length;
                    const dueLeft = todayTasks.filter((t) => !t.completed).length;
                    return (
                        <LiveSelfScorecardPill
                            callsToday={mineToday.length}
                            connectedToday={mineToday.filter((r: Remark) => !/no\s*answer|busy|switched\s*off|not\s*reachable/i.test(r.remark)).length}
                            quotesToday={mineToday.filter((r: Remark) => /quote|proforma|price list/i.test(r.remark)).length}
                            scheduledClearedToday={cleared}
                            scheduledDueToday={dueLeft}
                        />
                    );
                })()}
                {/* 1-Click Speed Dispositions */}
                <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-border bg-muted/35 px-2.5 py-2 text-[10px]">
                    <span className="inline-flex items-center gap-1 font-bold uppercase tracking-wider text-muted-foreground mr-1">
                        <Zap className="h-3 w-3 text-amber-500" />
                        1-Click Log:
                    </span>
                    <button
                        type="button"
                        disabled={isSaving}
                        onClick={() =>
                            void handleSpeedDisposition({
                                outcome: 'NoAnswer',
                                note: 'Dialed partner — no answer / ringing. Retry tomorrow.',
                                taskTitle: `Retry Call (No Answer): ${firmLabel}`,
                                dueIso: tomorrow11Iso,
                                label: 'No Answer +1d (11 AM)',
                            })
                        }
                        className="inline-flex items-center gap-1 rounded border border-border bg-card px-2 py-0.5 font-semibold text-foreground hover:border-primary hover:text-primary cursor-pointer"
                    >
                        No Answer · +1d
                    </button>
                    <button
                        type="button"
                        disabled={isSaving}
                        onClick={() =>
                            void handleSpeedDisposition({
                                outcome: 'Connected',
                                note: 'Line busy / asked to call back in 2 hours.',
                                taskTitle: `Callback Busy Line: ${firmLabel}`,
                                dueIso: plus2hIso,
                                label: 'Busy +2h',
                            })
                        }
                        className="inline-flex items-center gap-1 rounded border border-border bg-card px-2 py-0.5 font-semibold text-foreground hover:border-primary hover:text-primary cursor-pointer"
                    >
                        <Clock className="h-2.5 w-2.5" />
                        Busy · +2h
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
                                    ? 'border-primary bg-primary/15 text-primary font-semibold'
                                    : 'border-border bg-muted/40 text-muted-foreground hover:text-foreground'
                            }`}
                        >
                            {opt.label}
                        </button>
                    ))}
                </div>

                <div className="space-y-2">
                    <textarea
                        ref={textareaRef}
                        rows={variant === 'full' ? 4 : 3}
                        value={remarkText}
                        onChange={(e) => {
                            setRemarkText(e.target.value);
                            if (remarkQualityError) setRemarkQualityError(null);
                        }}
                        placeholder="Log call outcome, promised UTR date, scheme feedback, or order indent…"
                        className={`w-full resize-none rounded-lg border bg-background p-3 text-xs leading-relaxed text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 ${
                            remarkQualityError
                                ? 'border-amber-500 focus:border-amber-500 focus:ring-amber-500/40'
                                : 'border-border focus:border-primary focus:ring-primary/40'
                        }`}
                    />
                    {remarkQualityError && (
                        <p className="text-[11px] font-medium text-amber-700 dark:text-amber-300">
                            {remarkQualityError}
                        </p>
                    )}
                    <AIRemarkSuggestionCard
                        isLoading={remarkPolish.isLoading}
                        suggestion={remarkPolish.suggestion}
                        selectedStyle={remarkPolish.selectedStyle}
                        onSelectStyle={remarkPolish.setSelectedStyle}
                        onApply={remarkPolish.applySuggestion}
                        onDismiss={remarkPolish.dismissSuggestion}
                        undoAvailable={remarkPolish.undoText !== null}
                        onUndo={remarkPolish.undoApply}
                        currentOutcomeLabel={currentDispositionLabel}
                        onApplyFollowUpDate={(isoDate) => {
                            const smartTime = smartDefaultTimeForDate(isoDate);
                            setScheduleFollowUp(true);
                            setFollowUpDateTime(`${isoDate}T${smartTime}`);
                            addToast(`Follow-up set to ${formatCallbackIst(`${isoDate}T${smartTime}`)}`, 'info');
                        }}
                        onApplyOutcomeHint={handleApplyOutcomeHint}
                        variant="partner"
                    />
                </div>

                {/* Auto-suggested Exact Date + Time Follow-Up Scheduler */}
                <div className="space-y-2 rounded-lg border border-border bg-muted/40 px-3 py-2.5 text-xs">
                    <label className="inline-flex items-center gap-2 font-semibold text-foreground cursor-pointer">
                        <input
                            type="checkbox"
                            checked={scheduleFollowUp}
                            onChange={(e) => setScheduleFollowUp(e.target.checked)}
                            className="h-3.5 w-3.5 rounded border-border bg-card text-primary focus:ring-primary"
                        />
                        <span>Auto-schedule callback &amp; screen alarm</span>
                    </label>
                    {scheduleFollowUp && (
                        <FollowUpDateTimePicker
                            value={followUpDateTime}
                            onChange={setFollowUpDateTime}
                            variant="partner"
                        />
                    )}
                </div>

                <button
                    type="submit"
                    disabled={(!remarkText.trim() && disposition !== 'NoAnswer') || isSaving}
                    className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-primary px-4 text-xs font-semibold text-primary-foreground hover:opacity-95 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer transition-opacity"
                >
                    <Send className="h-3.5 w-3.5" />
                    {isSaving ? 'Saving Log…' : 'Save Interaction Log'}
                </button>
            </form>
        </section>
    );

    const activityCard = (
        <section className="flex flex-col rounded-xl border border-border bg-card shadow-sm overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-slate-50/60 dark:bg-slate-800/30 px-4 py-2.5">
                <div className="flex items-center gap-2">
                    <h3 className="text-sm font-bold text-foreground">Account activity</h3>
                    <span className="text-[11px] font-medium text-muted-foreground tabular-nums">
                        {filteredFeed.length} events
                    </span>
                </div>
                {variant === 'compact' && onOpenFullActivityTab && (
                    <button
                        type="button"
                        onClick={onOpenFullActivityTab}
                        className="text-[11px] font-semibold text-primary hover:underline cursor-pointer"
                    >
                        Full timeline →
                    </button>
                )}
            </div>

            {variant === 'full' && (
                <div className="flex flex-wrap items-center gap-1.5 border-b border-border/70 bg-muted/25 px-4 py-2 text-[11px]">
                    {(
                        [
                            { id: 'all', label: 'All activity' },
                            { id: 'Call', label: 'Calls' },
                            { id: 'WhatsApp', label: 'WhatsApp' },
                            { id: 'Order', label: 'Invoices' },
                            { id: 'Payment', label: 'Payments' },
                        ] as const
                    ).map((f) => (
                        <button
                            key={f.id}
                            type="button"
                            onClick={() => setFeedFilter(f.id)}
                            className={`rounded-full border px-2.5 py-0.5 font-semibold transition-colors cursor-pointer ${
                                feedFilter === f.id
                                    ? 'border-primary bg-primary text-primary-foreground'
                                    : 'border-border bg-card text-muted-foreground hover:text-foreground'
                            }`}
                        >
                            {f.label}
                        </button>
                    ))}
                </div>
            )}

            {/* Pinned Remarks Section (Always visible above scrollable feed — zero scrolling!) */}
            {pinnedRemarks.length > 0 && (
                <div className="border-b border-sky-200 dark:border-sky-800/70 bg-sky-50/75 dark:bg-sky-950/30 px-4 py-2.5 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-sky-800 dark:text-sky-200 tabular-nums">
                            <Pin className="h-3 w-3 shrink-0" />
                            Pinned Remarks ({pinnedRemarks.length}/{MAX_PINNED_REMARKS})
                        </span>
                        <span className="text-[10px] text-sky-700/80 dark:text-sky-300/80">
                            Always shown on top
                        </span>
                    </div>
                    <ul className="space-y-1.5">
                        {pinnedRemarks.map((pr) => {
                            const parsed = parseActivityRemark(pr);
                            return (
                                <li
                                    key={`pinned-${pr.id}`}
                                    className="rounded-lg border border-sky-200/90 dark:border-sky-800 bg-white dark:bg-slate-900/90 px-2.5 py-2 text-xs shadow-xs"
                                >
                                    <div className="flex items-start justify-between gap-2">
                                        <div className="min-w-0 flex-1">
                                            <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                                                <span className="font-bold uppercase tracking-wider text-sky-700 dark:text-sky-300">
                                                    {parsed.channel}
                                                    {parsed.outcome ? ` · ${parsed.outcome}` : ''}
                                                </span>
                                                <span className="text-muted-foreground tabular-nums">
                                                    {pr.timestamp ? formatCallbackIst(pr.timestamp) : '—'}
                                                </span>
                                            </div>
                                            <p className="mt-0.5 text-foreground leading-snug whitespace-pre-line">
                                                {stripActivityPrefix(pr.remark)}
                                            </p>
                                            <p className="mt-0.5 text-[10px] text-muted-foreground">
                                                {parsed.execName || pr.user || 'Sales Team'}
                                            </p>
                                        </div>
                                        {onTogglePinRemark && (
                                            <button
                                                type="button"
                                                onClick={() => onTogglePinRemark(pr.id)}
                                                title="Unpin remark"
                                                className="shrink-0 inline-flex items-center gap-1 rounded-md border border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/60 px-1.5 py-0.5 text-[10px] font-semibold text-sky-800 dark:text-sky-200 hover:bg-rose-50 hover:border-rose-300 hover:text-rose-700 dark:hover:bg-rose-950/40 dark:hover:text-rose-300 transition-colors cursor-pointer"
                                            >
                                                <PinOff className="h-2.5 w-2.5" />
                                                Unpin
                                            </button>
                                        )}
                                    </div>
                                </li>
                            );
                        })}
                    </ul>
                </div>
            )}

            <div className="p-4 flex-1">
                {filteredFeed.length === 0 ? (
                    <p className="py-6 text-center text-xs text-muted-foreground">
                        No calls, WhatsApp messages, orders, or payments recorded for this filter.
                    </p>
                ) : (
                    <ul
                        className={`space-y-2.5 overflow-y-auto pr-1 ${
                            variant === 'full' ? 'max-h-[540px]' : 'max-h-[275px]'
                        }`}
                    >
                        {(variant === 'full' ? filteredFeed : filteredFeed.slice(0, 8)).map((item) => (
                            <li
                                key={item.id}
                                className={`flex items-start gap-2.5 rounded-lg border p-2.5 text-xs transition-colors ${
                                    item.isPinned
                                        ? 'border-sky-300/90 dark:border-sky-700 bg-sky-50/55 dark:bg-sky-950/25'
                                        : 'border-border bg-muted/35'
                                }`}
                            >
                                <FeedIcon kind={item.kind} />
                                <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                                        <div className="flex flex-wrap items-center gap-1.5">
                                            <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                                                {item.kind}
                                                {item.badge && item.badge !== item.kind ? ` · ${item.badge}` : ''}
                                            </span>
                                            {item.isPinned && (
                                                <span className="inline-flex items-center gap-0.5 rounded-full bg-sky-100 dark:bg-sky-900/60 px-1.5 py-0.2 text-[9px] font-bold uppercase text-sky-800 dark:text-sky-200">
                                                    <Pin className="h-2 w-2" />
                                                    Pinned
                                                </span>
                                            )}
                                        </div>
                                        <div className="flex items-center gap-1.5 shrink-0">
                                            <span className="text-[10px] text-muted-foreground tabular-nums">
                                                {item.dateIso ? formatCallbackIst(item.dateIso) : '—'}
                                            </span>
                                            {item.remarkId && onTogglePinRemark && (
                                                <button
                                                    type="button"
                                                    onClick={() => onTogglePinRemark(item.remarkId!)}
                                                    title={
                                                        item.isPinned
                                                            ? 'Unpin remark'
                                                            : `Pin important remark to top (max ${MAX_PINNED_REMARKS})`
                                                    }
                                                    aria-label={item.isPinned ? 'Unpin remark' : 'Pin remark'}
                                                    className={`inline-flex items-center gap-0.5 rounded border px-1.5 py-0.5 text-[9.5px] font-semibold transition-colors cursor-pointer ${
                                                        item.isPinned
                                                            ? 'border-sky-300 dark:border-sky-700 bg-sky-100 dark:bg-sky-900/60 text-sky-800 dark:text-sky-200 hover:bg-rose-50 hover:border-rose-300 hover:text-rose-700'
                                                            : 'border-border bg-card text-muted-foreground hover:border-sky-300 hover:text-sky-700 dark:hover:text-sky-300'
                                                    }`}
                                                >
                                                    {item.isPinned ? (
                                                        <PinOff className="h-2.5 w-2.5" />
                                                    ) : (
                                                        <Pin className="h-2.5 w-2.5" />
                                                    )}
                                                    <span>{item.isPinned ? 'Unpin' : 'Pin'}</span>
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                    <p className="mt-0.5 text-foreground leading-snug whitespace-pre-line">
                                        {item.title}
                                    </p>
                                    <p className="mt-1 text-[11px] text-muted-foreground">{item.subtitle}</p>
                                    {(item.docUrl || item.biltyUrl || item.biltyLr) && (
                                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                                            {item.docUrl && (
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        setPreviewDoc({
                                                            title: item.title,
                                                            subtitle: item.subtitle,
                                                            url: item.docUrl!,
                                                        })
                                                    }
                                                    className="inline-flex items-center gap-1 rounded-md border border-blue-500/35 bg-blue-500/10 px-2 py-0.5 text-[10px] font-semibold text-blue-700 dark:text-blue-300 hover:bg-blue-500/20 cursor-pointer"
                                                >
                                                    <FileText className="h-2.5 w-2.5" />
                                                    {item.docLabel || 'View Doc'}
                                                </button>
                                            )}
                                            {item.biltyUrl ? (
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        setPreviewDoc({
                                                            title: `Bilty / LR ${item.biltyLr || ''}`,
                                                            subtitle: item.title,
                                                            url: item.biltyUrl!,
                                                        })
                                                    }
                                                    className="inline-flex items-center gap-1 rounded-md border border-amber-500/35 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-300 hover:bg-amber-500/20 cursor-pointer"
                                                >
                                                    <Truck className="h-2.5 w-2.5" />
                                                    View Bilty {item.biltyLr ? `(${item.biltyLr})` : ''}
                                                </button>
                                            ) : item.biltyLr ? (
                                                <span className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                                                    <Truck className="h-2.5 w-2.5" />
                                                    LR: {item.biltyLr}
                                                </span>
                                            ) : null}
                                        </div>
                                    )}
                                </div>
                            </li>
                        ))}
                    </ul>
                )}
            </div>
        </section>
    );

    const quickFinancialToolbar = (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-3.5 py-2.5 shadow-sm">
            <div className="flex flex-wrap items-center gap-2">
                <button
                    type="button"
                    onClick={() => setShowGstModal(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 transition-colors cursor-pointer"
                >
                    <FilePlus2 className="h-3.5 w-3.5" />
                    + Upload GST Invoice
                </button>
                <button
                    type="button"
                    onClick={() => setShowPaymentModal(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 transition-colors cursor-pointer"
                >
                    <CreditCard className="h-3.5 w-3.5" />
                    + Payment (Screenshot/Msg)
                </button>
                <button
                    type="button"
                    onClick={() => setShowBiltyModal(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-700 transition-colors cursor-pointer"
                >
                    <Truck className="h-3.5 w-3.5" />
                    + Upload Bilty
                </button>
            </div>
            <button
                type="button"
                onClick={() => navigate(`/ledger/${customer.id}`)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-primary/35 bg-primary/10 px-3 py-1.5 text-xs font-bold text-primary hover:bg-primary/20 transition-colors cursor-pointer"
            >
                <BookOpen className="h-3.5 w-3.5" />
                Open Full Ledger →
            </button>
        </div>
    );

    const modalsPortal = (
        <>
            <GstInvoiceUploadModal
                isOpen={showGstModal}
                onClose={() => setShowGstModal(false)}
                customer={customer}
                onSaved={onNoteSaved}
            />
            <PaymentProofModal
                isOpen={showPaymentModal}
                onClose={() => setShowPaymentModal(false)}
                customer={customer}
                onSaved={onNoteSaved}
            />
            <BiltyUploadModal
                isOpen={showBiltyModal}
                onClose={() => setShowBiltyModal(false)}
                customer={customer}
                onSaved={onNoteSaved}
            />
            {previewDoc && (
                <DocumentPreviewModal
                    isOpen={Boolean(previewDoc)}
                    onClose={() => setPreviewDoc(null)}
                    title={previewDoc.title}
                    subtitle={previewDoc.subtitle}
                    fileUrlOrPath={previewDoc.url}
                />
            )}
        </>
    );

    if (variant === 'full') {
        return (
            <div className="mx-auto flex w-full max-w-[1680px] flex-col gap-3.5 text-foreground">
                {quickFinancialToolbar}
                <div className="grid w-full grid-cols-1 gap-4 lg:grid-cols-12 items-start">
                    <div className="lg:col-span-7">{activityCard}</div>
                    <div className="lg:col-span-5">{logCallCard}</div>
                </div>
                {modalsPortal}
            </div>
        );
    }

    return (
        <div className="flex flex-col gap-3 text-foreground">
            {quickFinancialToolbar}
            <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2 items-stretch">
                {activityCard}
                {logCallCard}
            </div>
            {modalsPortal}
        </div>
    );
};

function FeedIcon({ kind }: { kind: UnifiedFeedItem['kind'] }) {
    switch (kind) {
        case 'Call':
            return (
                <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-500/15 text-blue-600 dark:text-blue-400">
                    <Phone className="h-3 w-3" />
                </span>
            );
        case 'WhatsApp':
            return (
                <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                    <MessageCircle className="h-3 w-3" />
                </span>
            );
        case 'Email':
            return (
                <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-indigo-500/15 text-indigo-600 dark:text-indigo-300">
                    <Mail className="h-3 w-3" />
                </span>
            );
        case 'Order':
            return (
                <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-300">
                    <ShoppingCart className="h-3 w-3" />
                </span>
            );
        case 'Payment':
            return (
                <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-cyan-500/15 text-cyan-600 dark:text-cyan-300">
                    <IndianRupee className="h-3 w-3" />
                </span>
            );
        default:
            return (
                <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
                    <StickyNote className="h-3 w-3" />
                </span>
            );
    }
}
