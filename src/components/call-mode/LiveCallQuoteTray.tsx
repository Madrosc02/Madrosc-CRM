import React, { useState } from 'react';
import {
    ChevronDown,
    ChevronUp,
    FileSpreadsheet,
    MessageCircle,
    Minus,
    Plus,
    ShoppingBag,
    Trash2,
    X,
} from 'lucide-react';
import { formatINR } from '../crm-dashboard/format';
import { computeFreeStrips, type DrawerQuoteLine, type SlabRule } from './InCallQuoteDrawer';

interface LiveCallQuoteTrayProps {
    quoteLines: DrawerQuoteLine[];
    savedQuoteCount: number;
    isSending?: boolean;
    onChangeQty: (productId: string, qty: number) => void;
    onChangeSlab: (productId: string, slab: SlabRule) => void;
    onRemoveLine: (productId: string) => void;
    onClearQuote: () => void;
    onSendQuoteWhatsApp: () => Promise<void> | void;
    onOpenFullDrawer: () => void;
}

export const LiveCallQuoteTray: React.FC<LiveCallQuoteTrayProps> = ({
    quoteLines,
    savedQuoteCount,
    isSending = false,
    onChangeQty,
    onChangeSlab,
    onRemoveLine,
    onClearQuote,
    onSendQuoteWhatsApp,
    onOpenFullDrawer,
}) => {
    const [isExpanded, setIsExpanded] = useState(true);

    if (quoteLines.length === 0) return null;

    const totals = quoteLines.reduce(
        (acc, line) => {
            const ptr = Number(line.product.purchaseRate) || 0;
            const gstPct = Number(line.product.gstPercentage ?? 12);
            const taxable = line.qty * ptr;
            const gst = taxable * (gstPct / 100);
            acc.boxes += line.qty;
            acc.freeStrips += computeFreeStrips(line.qty, line.slab);
            acc.subtotal += taxable;
            acc.gst += gst;
            return acc;
        },
        { boxes: 0, freeStrips: 0, subtotal: 0, gst: 0 },
    );

    const netPayable = Math.round(totals.subtotal + totals.gst);
    const activeSchemes = Array.from(new Set(quoteLines.map((l) => l.slab))).join(', ');

    return (
        <section
            aria-label="Live Call Quote Tray"
            className="shrink-0 border-t border-emerald-500/35 bg-card/98 px-4 py-2.5 text-foreground backdrop-blur md:px-5 shadow-[0_-6px_24px_rgba(15,23,42,0.1)]"
        >
            <div className="mx-auto max-w-[1680px] space-y-2">
                {/* Expandable Selected SKU Line Items */}
                {isExpanded && (
                    <div className="flex max-h-36 flex-wrap gap-2 overflow-y-auto pr-1 pb-1">
                        {quoteLines.map((line) => {
                            const ptr = Number(line.product.purchaseRate) || 0;
                            const gstPct = Number(line.product.gstPercentage ?? 12);
                            const free = computeFreeStrips(line.qty, line.slab);
                            const lineNet = Math.round(line.qty * ptr * (1 + gstPct / 100));

                            return (
                                <div
                                    key={line.product.id}
                                    className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-muted/45 px-2.5 py-1.5 text-xs"
                                >
                                    <div className="min-w-0">
                                        <span className="font-bold text-foreground">{line.product.brandName}</span>
                                        <span className="ml-1.5 text-[10px] text-muted-foreground font-mono">
                                            Rate ₹{ptr}
                                        </span>
                                    </div>

                                    <div className="inline-flex items-center rounded border border-border bg-background">
                                        <button
                                            type="button"
                                            onClick={() => onChangeQty(line.product.id, Math.max(1, line.qty - 5))}
                                            aria-label={`Decrease quantity for ${line.product.brandName}`}
                                            className="px-1.5 py-0.5 text-muted-foreground hover:text-foreground cursor-pointer"
                                        >
                                            <Minus className="h-3 w-3" />
                                        </button>
                                        <input
                                            type="number"
                                            min={1}
                                            value={line.qty}
                                            onChange={(e) =>
                                                onChangeQty(
                                                    line.product.id,
                                                    Math.max(1, Math.round(Number(e.target.value) || 1)),
                                                )
                                            }
                                            aria-label={`Quantity for ${line.product.brandName}`}
                                            className="w-10 bg-transparent text-center font-mono text-[11px] font-bold text-foreground focus:outline-none"
                                        />
                                        <button
                                            type="button"
                                            onClick={() => onChangeQty(line.product.id, line.qty + 5)}
                                            aria-label={`Increase quantity for ${line.product.brandName}`}
                                            className="px-1.5 py-0.5 text-muted-foreground hover:text-foreground cursor-pointer"
                                        >
                                            <Plus className="h-3 w-3" />
                                        </button>
                                    </div>

                                    <select
                                        value={line.slab}
                                        onChange={(e) => onChangeSlab(line.product.id, e.target.value as SlabRule)}
                                        aria-label={`Scheme for ${line.product.brandName}`}
                                        className="rounded border border-border bg-background px-1.5 py-0.5 text-[11px] font-semibold text-primary focus:outline-none cursor-pointer"
                                    >
                                        <option value="10+1">10+1</option>
                                        <option value="10+2">10+2</option>
                                        <option value="Std PTR">Std Rate</option>
                                    </select>

                                    {free > 0 && (
                                        <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
                                            +{free} free
                                        </span>
                                    )}

                                    <span className="font-mono text-[11px] font-bold text-foreground tabular-nums">
                                        {formatINR(lineNet)}
                                    </span>

                                    <button
                                        type="button"
                                        onClick={() => onRemoveLine(line.product.id)}
                                        aria-label={`Remove ${line.product.brandName}`}
                                        className="rounded p-0.5 text-muted-foreground hover:text-destructive cursor-pointer"
                                    >
                                        <X className="h-3.5 w-3.5" />
                                    </button>
                                </div>
                            );
                        })}
                    </div>
                )}

                {/* Compact Summary & 1-Click Send Quote via WhatsApp */}
                <div className="flex flex-wrap items-center justify-between gap-2.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                        <button
                            type="button"
                            onClick={() => setIsExpanded((p) => !p)}
                            className="inline-flex items-center gap-1.5 rounded-md bg-emerald-500/15 px-2.5 py-1 text-xs font-bold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/25 cursor-pointer"
                        >
                            <ShoppingBag className="h-3.5 w-3.5" />
                            Live Call Quote Tray
                            {isExpanded ? (
                                <ChevronDown className="h-3.5 w-3.5" />
                            ) : (
                                <ChevronUp className="h-3.5 w-3.5" />
                            )}
                        </button>

                        <span className="font-semibold text-foreground tabular-nums">
                            {quoteLines.length} {quoteLines.length === 1 ? 'SKU' : 'SKUs'} · {totals.boxes} boxes
                            {totals.freeStrips > 0 ? ` (+${totals.freeStrips} free)` : ''}
                        </span>

                        <span className="hidden sm:inline rounded bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                            Schemes: <strong className="text-foreground">{activeSchemes}</strong>
                        </span>

                        <span className="text-muted-foreground hidden md:inline tabular-nums">
                            Taxable {formatINR(Math.round(totals.subtotal))} + GST {formatINR(Math.round(totals.gst))}
                        </span>

                        <span className="rounded-md bg-primary/10 px-2 py-0.5 font-mono text-xs font-bold text-primary tabular-nums">
                            Total {formatINR(netPayable)}
                        </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                        <button
                            type="button"
                            onClick={onClearQuote}
                            title="Clear quote tray"
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-border bg-muted/60 px-2.5 text-xs font-medium text-muted-foreground hover:text-destructive hover:bg-muted cursor-pointer"
                        >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span className="hidden sm:inline">Clear</span>
                        </button>

                        <button
                            type="button"
                            onClick={onOpenFullDrawer}
                            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 text-xs font-semibold text-foreground hover:bg-muted cursor-pointer"
                        >
                            <FileSpreadsheet className="h-3.5 w-3.5 text-primary" />
                            <span>Save / Marg{savedQuoteCount > 0 ? ` (${savedQuoteCount})` : ''}</span>
                        </button>

                        <button
                            type="button"
                            disabled={isSending}
                            onClick={() => void onSendQuoteWhatsApp()}
                            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 text-xs font-semibold text-white hover:bg-emerald-500 shadow-sm disabled:opacity-50 cursor-pointer whitespace-nowrap"
                        >
                            <MessageCircle className="h-3.5 w-3.5" />
                            {isSending ? 'Sending…' : 'Send Quote via WhatsApp'}
                        </button>
                    </div>
                </div>
            </div>
        </section>
    );
};
