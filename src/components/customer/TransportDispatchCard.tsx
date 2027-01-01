import React, { useEffect, useState } from 'react';
import {
    AlertTriangle,
    Check,
    CheckCircle2,
    Copy,
    MapPin,
    Pencil,
    Truck,
    X,
} from 'lucide-react';
import { useToast } from '../../contexts/ToastContext';
import {
    COMMON_PHARMA_TRANSPORTERS,
    formatDispatchCopyText,
    isValidIndianPincode,
    MAX_TRANSPORT_REMARK_CHARS,
    MAX_TRANSPORT_REMARK_LINES,
    type ParsedPartnerMeta,
    sanitizeTwoLineRemark,
    upsertTransportDispatchTags,
} from '../../lib/partnerMetadata';
import type { Customer, CustomerFormData } from '../../types';

interface TransportDispatchCardProps {
    customer: Customer;
    partnerMeta: ParsedPartnerMeta;
    onSave: (customerId: string, patch: Partial<CustomerFormData>) => Promise<unknown>;
    /** Incrementing number that opens the inline editor & scrolls card into view */
    openEditorTrigger?: number;
    /** Compact embedded styling inside Call Mode vs standalone in Drawer */
    variant?: 'call-mode' | 'drawer';
    id?: string;
}

export const TransportDispatchCard: React.FC<TransportDispatchCardProps> = ({
    customer,
    partnerMeta,
    onSave,
    openEditorTrigger = 0,
    variant = 'call-mode',
    id,
}) => {
    const { addToast } = useToast();
    const [isEditing, setIsEditing] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    const [copied, setCopied] = useState(false);

    const [transport, setTransport] = useState('');
    const [remark, setRemark] = useState('');
    const [diffFromDl, setDiffFromDl] = useState(false);
    const [deliveryAddress, setDeliveryAddress] = useState('');
    const [deliveryPincode, setDeliveryPincode] = useState('');

    useEffect(() => {
        setIsEditing(false);
        setTransport(partnerMeta.preferredTransport || '');
        setRemark(partnerMeta.transportRemark || '');
        setDiffFromDl(partnerMeta.deliveryDiffFromDl);
        setDeliveryAddress(partnerMeta.deliveryAddress || '');
        setDeliveryPincode(partnerMeta.deliveryPincode || '');
    }, [
        customer.id,
        partnerMeta.preferredTransport,
        partnerMeta.transportRemark,
        partnerMeta.deliveryDiffFromDl,
        partnerMeta.deliveryAddress,
        partnerMeta.deliveryPincode,
    ]);

    useEffect(() => {
        if (openEditorTrigger > 0) {
            setIsEditing(true);
        }
    }, [openEditorTrigger]);

    const dlPin = partnerMeta.pincode.replace(/\D/g, '').slice(0, 6);
    const cleanEditShipPin = deliveryPincode.replace(/\D/g, '').slice(0, 6);
    const hasConfiguredAny = Boolean(
        partnerMeta.preferredTransport ||
            partnerMeta.transportRemark ||
            partnerMeta.deliveryDiffFromDl,
    );

    const lineCount = remark ? remark.split('\n').length : 0;
    const isAtMaxChars = remark.length >= MAX_TRANSPORT_REMARK_CHARS;
    const isAtMaxLines = lineCount >= MAX_TRANSPORT_REMARK_LINES;

    const shipPinDiffersFromDl =
        partnerMeta.deliveryDiffFromDl &&
        Boolean(partnerMeta.deliveryPincode) &&
        Boolean(dlPin) &&
        partnerMeta.deliveryPincode !== dlPin;

    const editPinInvalid =
        diffFromDl &&
        cleanEditShipPin.length > 0 &&
        !isValidIndianPincode(cleanEditShipPin);

    const editPinSameAsDl =
        diffFromDl &&
        Boolean(dlPin) &&
        cleanEditShipPin.length === 6 &&
        cleanEditShipPin === dlPin;

    const handleRemarkKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
        if (e.key === 'Enter' && lineCount >= MAX_TRANSPORT_REMARK_LINES) {
            e.preventDefault();
            addToast('Dispatch remark is capped at 2 short lines.', 'info');
        }
    };

    const handleCopyDispatch = async () => {
        const text = formatDispatchCopyText({
            firmName: customer.firmName || customer.name,
            dlPincode: dlPin,
            preferredTransport: partnerMeta.preferredTransport,
            transportRemark: partnerMeta.transportRemark,
            deliveryDiffFromDl: partnerMeta.deliveryDiffFromDl,
            deliveryAddress: partnerMeta.deliveryAddress,
            deliveryPincode: partnerMeta.deliveryPincode,
        });
        try {
            await navigator.clipboard.writeText(text);
            setCopied(true);
            addToast('Dispatch & transport details copied!', 'success');
            setTimeout(() => setCopied(false), 1800);
        } catch {
            addToast('Failed to copy dispatch details', 'error');
        }
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (isSaving) return;

        const cleanTransport = transport.trim();
        const cleanRemark = sanitizeTwoLineRemark(remark).trim();
        const cleanAddr = diffFromDl ? deliveryAddress.replace(/\s+/g, ' ').trim() : '';

        if (diffFromDl && !cleanAddr && !cleanEditShipPin) {
            addToast('Enter the different delivery address or pincode, or switch back to Same as DL.', 'error');
            return;
        }
        if (diffFromDl && cleanEditShipPin && !isValidIndianPincode(cleanEditShipPin)) {
            addToast('Enter a valid 6-digit Indian delivery pincode.', 'error');
            return;
        }

        setIsSaving(true);
        try {
            const nextTags = upsertTransportDispatchTags(customer.tags, {
                preferredTransport: cleanTransport || null,
                transportRemark: cleanRemark || null,
                deliveryDiffFromDl: diffFromDl,
                deliveryAddress: cleanAddr || null,
                deliveryPincode: cleanEditShipPin || null,
            });

            await onSave(customer.id, {
                preferredTransport: cleanTransport || undefined,
                transportRemark: cleanRemark || undefined,
                deliveryDiffFromDl: diffFromDl,
                deliveryAddress: cleanAddr || undefined,
                deliveryPincode: cleanEditShipPin || undefined,
                tags: nextTags,
            });
            setIsEditing(false);
            addToast('Transport & delivery instructions saved', 'success');
        } catch (err: any) {
            addToast(err?.message || 'Failed to save transport details', 'error');
        } finally {
            setIsSaving(false);
        }
    };

    const wrapperClass =
        variant === 'call-mode'
            ? 'rounded-xl border border-border bg-card shadow-sm overflow-hidden'
            : 'rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 overflow-hidden';

    return (
        <section id={id} className={wrapperClass}>
            {/* Header */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 bg-amber-50/50 dark:bg-amber-950/20 px-3.5 py-2">
                <span className="inline-flex min-w-0 items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                    <Truck className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                    <span className="truncate">Preferred Transport &amp; Delivery</span>
                    {partnerMeta.deliveryDiffFromDl && (
                        <span className="shrink-0 rounded-full border border-amber-400/70 bg-amber-100 dark:bg-amber-900/50 px-1.5 py-0.2 text-[9px] font-bold uppercase text-amber-900 dark:text-amber-200">
                            ≠ DL
                        </span>
                    )}
                </span>
                <div className="flex shrink-0 items-center gap-1">
                    {hasConfiguredAny && !isEditing && (
                        <button
                            type="button"
                            onClick={() => void handleCopyDispatch()}
                            title="Copy ready-to-send dispatch & transport block"
                            className="inline-flex items-center gap-1 rounded-md border border-border bg-card px-1.5 py-0.5 text-[10px] font-semibold text-foreground hover:bg-muted cursor-pointer"
                        >
                            {copied ? (
                                <Check className="h-2.5 w-2.5 text-emerald-600" />
                            ) : (
                                <Copy className="h-2.5 w-2.5 text-muted-foreground" />
                            )}
                            {copied ? 'Copied' : 'Copy'}
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={() => setIsEditing((p) => !p)}
                        className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-semibold transition-colors cursor-pointer ${
                            isEditing
                                ? 'border-primary bg-primary/15 text-primary'
                                : 'border-border bg-card text-foreground hover:bg-muted'
                        }`}
                    >
                        {isEditing ? <X className="h-2.5 w-2.5" /> : <Pencil className="h-2.5 w-2.5" />}
                        {isEditing ? 'Close' : hasConfiguredAny ? 'Edit' : 'Add'}
                    </button>
                </div>
            </div>

            <div className="p-3.5 text-xs">
                {isEditing ? (
                    <form onSubmit={handleSubmit} className="space-y-2.5">
                        {/* Preferred Transport Input + Quick Chips */}
                        <div>
                            <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                                Preferred Transport / Courier
                            </label>
                            <input
                                type="text"
                                list={`transport-options-${customer.id}`}
                                value={transport}
                                onChange={(e) => setTransport(e.target.value)}
                                placeholder="e.g. VRL Logistics, TCI Freight, Self Pickup..."
                                className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs text-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary/30"
                            />
                            <datalist id={`transport-options-${customer.id}`}>
                                {COMMON_PHARMA_TRANSPORTERS.map((opt) => (
                                    <option key={opt} value={opt} />
                                ))}
                            </datalist>
                            <div className="mt-1.5 flex flex-wrap gap-1">
                                {COMMON_PHARMA_TRANSPORTERS.slice(0, 6).map((opt) => (
                                    <button
                                        key={opt}
                                        type="button"
                                        onClick={() => setTransport(opt)}
                                        className={`rounded-md border px-1.5 py-0.5 text-[10px] font-medium transition-colors cursor-pointer ${
                                            transport.trim().toLowerCase() === opt.toLowerCase()
                                                ? 'border-amber-500 bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200 font-semibold'
                                                : 'border-border bg-muted/40 text-muted-foreground hover:text-foreground hover:bg-muted'
                                        }`}
                                    >
                                        {opt}
                                    </button>
                                ))}
                            </div>
                        </div>

                        {/* Strict 2-Line Transport Remark */}
                        <div>
                            <div className="mb-1 flex items-center justify-between gap-2">
                                <label className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                                    2-Line Dispatch Remark
                                </label>
                                <span
                                    className={`text-[10px] tabular-nums font-medium ${
                                        isAtMaxChars || isAtMaxLines
                                            ? 'text-amber-700 dark:text-amber-300 font-semibold'
                                            : 'text-muted-foreground'
                                    }`}
                                >
                                    {lineCount}/{MAX_TRANSPORT_REMARK_LINES} lines · {remark.length}/
                                    {MAX_TRANSPORT_REMARK_CHARS}
                                </span>
                            </div>
                            <textarea
                                rows={2}
                                value={remark}
                                onKeyDown={handleRemarkKeyDown}
                                onChange={(e) => setRemark(sanitizeTwoLineRemark(e.target.value))}
                                placeholder="e.g. Book to Uppal godown · To-pay bilty&#10;Call store incharge before unloading"
                                className="w-full resize-none rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs leading-snug text-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary/30"
                            />
                        </div>

                        {/* Smart DL vs Delivery Address Toggle */}
                        <div className="space-y-2 rounded-lg border border-border bg-muted/35 p-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-1.5">
                                <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                                    Delivery Address vs DL
                                </span>
                                <div className="inline-flex rounded-md border border-border bg-card p-0.5 text-[10px] font-semibold">
                                    <button
                                        type="button"
                                        onClick={() => setDiffFromDl(false)}
                                        className={`rounded px-2 py-0.5 transition-colors cursor-pointer ${
                                            !diffFromDl
                                                ? 'bg-emerald-600 text-white'
                                                : 'text-muted-foreground hover:text-foreground'
                                        }`}
                                    >
                                        Same as DL
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setDiffFromDl(true)}
                                        className={`rounded px-2 py-0.5 transition-colors cursor-pointer ${
                                            diffFromDl
                                                ? 'bg-amber-600 text-white'
                                                : 'text-muted-foreground hover:text-foreground'
                                        }`}
                                    >
                                        Different
                                    </button>
                                </div>
                            </div>

                            {!diffFromDl ? (
                                <p className="text-[11px] text-muted-foreground flex items-center gap-1.5">
                                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                                    <span>
                                        Goods ship to registered DL address
                                        {dlPin ? (
                                            <span className="font-mono font-semibold text-foreground">
                                                {' '}
                                                (PIN {dlPin})
                                            </span>
                                        ) : null}
                                        .
                                    </span>
                                </p>
                            ) : (
                                <div className="space-y-2">
                                    <div>
                                        <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-amber-800 dark:text-amber-300">
                                            Delivery / Godown Address
                                        </label>
                                        <textarea
                                            rows={2}
                                            value={deliveryAddress}
                                            onChange={(e) =>
                                                setDeliveryAddress(e.target.value.slice(0, 220))
                                            }
                                            placeholder="Plot / Shop / Godown / Transport booking office & landmark"
                                            className="w-full resize-none rounded-md border border-amber-300 dark:border-amber-700 bg-background px-2 py-1.5 text-xs text-foreground focus:border-amber-500 focus:outline-none"
                                        />
                                    </div>
                                    <div className="flex flex-wrap items-center gap-2">
                                        <div className="w-32 shrink-0">
                                            <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-amber-800 dark:text-amber-300">
                                                Delivery Pincode
                                            </label>
                                            <input
                                                type="text"
                                                inputMode="numeric"
                                                maxLength={6}
                                                value={deliveryPincode}
                                                onChange={(e) =>
                                                    setDeliveryPincode(
                                                        e.target.value.replace(/\D/g, '').slice(0, 6),
                                                    )
                                                }
                                                placeholder="6-digit PIN"
                                                className={`w-full rounded-md border bg-background px-2 py-1 font-mono text-xs tabular-nums text-foreground focus:outline-none ${
                                                    editPinInvalid
                                                        ? 'border-red-500 focus:border-red-500'
                                                        : 'border-amber-300 dark:border-amber-700 focus:border-amber-500'
                                                }`}
                                            />
                                        </div>
                                        <div className="flex-1 min-w-[120px] pt-4 text-[10.5px]">
                                            {editPinInvalid ? (
                                                <span className="font-semibold text-red-600 dark:text-red-400">
                                                    Enter valid 6-digit PIN
                                                </span>
                                            ) : editPinSameAsDl ? (
                                                <span className="text-muted-foreground">
                                                    Same PIN as DL ({dlPin}) — different street/godown
                                                </span>
                                            ) : dlPin && cleanEditShipPin.length === 6 ? (
                                                <span className="inline-flex items-center gap-1 rounded bg-amber-100 dark:bg-amber-900/50 px-1.5 py-0.5 font-mono font-bold text-amber-900 dark:text-amber-200 tabular-nums">
                                                    DL {dlPin} → Ship {cleanEditShipPin}
                                                </span>
                                            ) : dlPin ? (
                                                <span className="text-muted-foreground font-mono">
                                                    DL Pin: {dlPin}
                                                </span>
                                            ) : null}
                                        </div>
                                    </div>
                                </div>
                            )}
                        </div>

                        <div className="flex justify-end gap-2 pt-0.5">
                            <button
                                type="button"
                                onClick={() => setIsEditing(false)}
                                className="rounded-md border border-border bg-card px-2.5 py-1 text-[11px] font-medium text-foreground hover:bg-muted cursor-pointer"
                            >
                                Cancel
                            </button>
                            <button
                                type="submit"
                                disabled={isSaving || editPinInvalid}
                                className="rounded-md bg-primary px-3 py-1 text-[11px] font-semibold text-primary-foreground hover:opacity-95 disabled:opacity-50 cursor-pointer"
                            >
                                {isSaving ? 'Saving…' : 'Save Dispatch'}
                            </button>
                        </div>
                    </form>
                ) : !hasConfiguredAny ? (
                    <button
                        type="button"
                        onClick={() => setIsEditing(true)}
                        className="flex w-full items-center justify-between gap-2 rounded-lg border border-dashed border-border bg-muted/25 px-3 py-2 text-left text-[11px] text-muted-foreground hover:border-amber-400 hover:bg-amber-50/40 dark:hover:bg-amber-950/20 hover:text-foreground transition-colors cursor-pointer"
                    >
                        <span>
                            + Set preferred transport, 2-line note &amp; delivery address / PIN
                        </span>
                        <Truck className="h-3.5 w-3.5 shrink-0 opacity-60" />
                    </button>
                ) : (
                    <div className="space-y-2">
                        {/* Transport line */}
                        <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0">
                                <span className="text-[9.5px] font-bold uppercase tracking-wider text-muted-foreground block">
                                    Transporter
                                </span>
                                <span className="font-bold text-foreground truncate block">
                                    {partnerMeta.preferredTransport || 'Not specified'}
                                </span>
                            </div>
                            {!partnerMeta.deliveryDiffFromDl && (
                                <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-200 dark:border-emerald-800 bg-emerald-50/80 dark:bg-emerald-950/40 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 dark:text-emerald-200">
                                    <CheckCircle2 className="h-3 w-3" />
                                    Same as DL{dlPin ? ` · ${dlPin}` : ''}
                                </span>
                            )}
                        </div>

                        {/* 2-line Dispatch Remark */}
                        {partnerMeta.transportRemark && (
                            <p
                                className="rounded-md border border-border/80 bg-muted/40 px-2.5 py-1.5 text-[11px] leading-snug text-foreground/90 whitespace-pre-line line-clamp-2"
                                title={partnerMeta.transportRemark}
                            >
                                {partnerMeta.transportRemark}
                            </p>
                        )}

                        {/* Separate Delivery Address / Pincode Warning Box */}
                        {partnerMeta.deliveryDiffFromDl && (
                            <div className="rounded-lg border border-amber-300/90 dark:border-amber-700/80 bg-amber-50/90 dark:bg-amber-950/40 px-2.5 py-2 text-[11px] text-amber-950 dark:text-amber-100 space-y-1">
                                <div className="flex flex-wrap items-center justify-between gap-1.5">
                                    <span className="inline-flex items-center gap-1 font-bold text-amber-900 dark:text-amber-200">
                                        <AlertTriangle className="h-3 w-3 text-amber-600 dark:text-amber-400 shrink-0" />
                                        Delivery Address ≠ DL
                                    </span>
                                    {partnerMeta.deliveryPincode && (
                                        <span className="rounded bg-amber-200/80 dark:bg-amber-900/70 px-1.5 py-0.2 font-mono text-[10px] font-bold tabular-nums text-amber-950 dark:text-amber-100">
                                            PIN {partnerMeta.deliveryPincode}
                                        </span>
                                    )}
                                </div>
                                {partnerMeta.deliveryAddress && (
                                    <p className="inline-flex items-start gap-1 text-[11px] leading-snug text-amber-900/95 dark:text-amber-100/90">
                                        <MapPin className="h-3 w-3 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                                        <span>{partnerMeta.deliveryAddress}</span>
                                    </p>
                                )}
                                {shipPinDiffersFromDl && (
                                    <p className="text-[10px] font-mono font-semibold text-amber-800 dark:text-amber-300 tabular-nums">
                                        PIN Diff: DL {dlPin} → Delivery {partnerMeta.deliveryPincode}
                                    </p>
                                )}
                            </div>
                        )}
                    </div>
                )}
            </div>
        </section>
    );
};
