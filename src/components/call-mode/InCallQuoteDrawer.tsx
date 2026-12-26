import React from 'react';
import {
    CheckCircle2,
    Copy,
    Download,
    FileText,
    Minus,
    Plus,
    Save,
    ShoppingBag,
    Trash2,
    X,
} from 'lucide-react';
import { formatDisplayDate, formatINR } from '../crm-dashboard/format';
import type { Customer, Product, Quote } from '../../types';

export type SlabRule = '10+1' | '10+2' | 'Std PTR';

export interface DrawerQuoteLine {
    product: Product;
    qty: number;
    slab: SlabRule;
}

export function computeFreeStrips(qty: number, slab: SlabRule): number {
    if (qty <= 0) return 0;
    if (slab === '10+2') return Math.floor(qty / 10) * 2;
    if (slab === '10+1') return Math.floor(qty / 10);
    return 0;
}

interface InCallQuoteDrawerProps {
    isOpen: boolean;
    onClose: () => void;
    customer: Customer;
    quoteLines: DrawerQuoteLine[];
    customerQuotes: Quote[];
    userRole: string | null;
    userEmail?: string | null;
    isSaving: boolean;
    onChangeQty: (productId: string, qty: number) => void;
    onChangeSlab: (productId: string, slab: SlabRule) => void;
    onRemoveLine: (productId: string) => void;
    onCopyWhatsAppQuote: () => void;
    onSaveDraftOrder: () => void;
    onApproveQuote: (quoteId: string) => void;
    onExportMargCsv: (quote: Quote) => void;
}

export const InCallQuoteDrawer: React.FC<InCallQuoteDrawerProps> = ({
    isOpen,
    onClose,
    customer,
    quoteLines,
    customerQuotes,
    userRole,
    isSaving,
    onChangeQty,
    onChangeSlab,
    onRemoveLine,
    onCopyWhatsAppQuote,
    onSaveDraftOrder,
    onApproveQuote,
    onExportMargCsv,
}) => {
    if (!isOpen) return null;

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

    return (
        <div
            className="fixed inset-0 z-50 flex justify-end bg-black/55 backdrop-blur-sm"
            onClick={onClose}
        >
            <aside
                className="flex h-full w-full max-w-lg flex-col border-l border-border bg-card text-foreground shadow-2xl"
                onClick={(e) => e.stopPropagation()}
            >
                {/* Header */}
                <div className="flex items-center justify-between border-b border-border bg-muted/50 px-5 py-4">
                    <div className="flex items-center gap-2.5 min-w-0">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-emerald-500/35 bg-emerald-500/15 text-emerald-600 dark:text-emerald-300">
                            <ShoppingBag className="h-4 w-4" />
                        </div>
                        <div className="min-w-0">
                            <h2 className="text-sm font-bold text-foreground truncate">
                                In-Call Quote &amp; Order Drawer
                            </h2>
                            <p className="text-[11px] text-muted-foreground truncate">
                                {customer.firmName || customer.name} · Auto 10+1 / 10+2 Scheme Slabs
                            </p>
                        </div>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Close quote drawer"
                        className="rounded-lg border border-border bg-card p-1.5 text-muted-foreground hover:text-foreground cursor-pointer"
                    >
                        <X className="h-4 w-4" />
                    </button>
                </div>

                {/* Body */}
                <div className="flex-1 overflow-y-auto p-5 space-y-5">
                    {quoteLines.length === 0 ? (
                        <div className="rounded-xl border border-dashed border-border bg-muted/40 p-6 text-center text-xs text-muted-foreground">
                            No SKUs in draft quote yet. Click <strong>+ Quote</strong> on any product card to punch boxes and scheme slabs.
                        </div>
                    ) : (
                        <div className="space-y-2.5">
                            {quoteLines.map((line) => {
                                const ptr = Number(line.product.purchaseRate) || 0;
                                const gstPct = Number(line.product.gstPercentage ?? 12);
                                const free = computeFreeStrips(line.qty, line.slab);
                                const taxable = line.qty * ptr;
                                const lineGst = Math.round(taxable * (gstPct / 100));
                                const lineNet = Math.round(taxable + lineGst);

                                return (
                                    <div
                                        key={line.product.id}
                                        className="rounded-xl border border-border bg-muted/35 p-3.5 space-y-2.5 text-xs"
                                    >
                                        <div className="flex items-start justify-between gap-2">
                                            <div className="min-w-0">
                                                <h4 className="font-bold text-foreground truncate">
                                                    {line.product.brandName}
                                                </h4>
                                                <p className="text-[11px] text-muted-foreground">
                                                    {line.product.packing || '10x10'} · Rate{' '}
                                                    <strong className="text-foreground">₹{ptr}</strong> · GST{' '}
                                                    {gstPct}%
                                                </p>
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => onRemoveLine(line.product.id)}
                                                className="text-muted-foreground hover:text-destructive p-1 cursor-pointer"
                                                aria-label="Remove SKU"
                                            >
                                                <Trash2 className="h-3.5 w-3.5" />
                                            </button>
                                        </div>

                                        <div className="flex flex-wrap items-center justify-between gap-2">
                                            <div className="flex items-center gap-1.5">
                                                <span className="text-[10px] font-semibold uppercase text-muted-foreground">
                                                    Boxes
                                                </span>
                                                <div className="inline-flex items-center rounded-lg border border-border bg-background">
                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            onChangeQty(line.product.id, Math.max(1, line.qty - 5))
                                                        }
                                                        className="px-2 py-1 text-muted-foreground hover:text-foreground cursor-pointer"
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
                                                        className="w-12 bg-transparent text-center font-mono text-xs font-bold text-foreground focus:outline-none"
                                                    />
                                                    <button
                                                        type="button"
                                                        onClick={() => onChangeQty(line.product.id, line.qty + 5)}
                                                        className="px-2 py-1 text-muted-foreground hover:text-foreground cursor-pointer"
                                                    >
                                                        <Plus className="h-3 w-3" />
                                                    </button>
                                                </div>
                                            </div>

                                            <div className="flex items-center gap-1.5">
                                                <span className="text-[10px] font-semibold uppercase text-muted-foreground">
                                                    Slab
                                                </span>
                                                <select
                                                    value={line.slab}
                                                    onChange={(e) =>
                                                        onChangeSlab(line.product.id, e.target.value as SlabRule)
                                                    }
                                                    className="rounded border border-border bg-background px-2 py-1 text-[11px] font-semibold text-primary focus:border-primary focus:outline-none cursor-pointer"
                                                >
                                                    <option value="10+1">10+1 Free</option>
                                                    <option value="10+2">10+2 Free</option>
                                                    <option value="Std PTR">Std Rate (0 Free)</option>
                                                </select>
                                                {free > 0 && (
                                                    <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300 tabular-nums">
                                                        +{free} free
                                                    </span>
                                                )}
                                            </div>
                                        </div>

                                        <div className="flex items-center justify-between border-t border-border pt-2 text-[11px] text-muted-foreground tabular-nums">
                                            <span>
                                                Taxable {formatINR(taxable)} + GST {formatINR(lineGst)}
                                            </span>
                                            <span className="font-bold text-foreground">{formatINR(lineNet)}</span>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}

                    {/* Saved Quotes & Marg ERP Queue */}
                    {customerQuotes.length > 0 && (
                        <div className="border-t border-border pt-4">
                            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-2">
                                <FileText className="h-3.5 w-3.5 text-primary" />
                                Saved Quotes &amp; Marg ERP ({customerQuotes.length})
                            </span>
                            <div className="space-y-2">
                                {customerQuotes.slice(0, 5).map((q) => (
                                    <div
                                        key={q.id}
                                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs"
                                    >
                                        <div className="min-w-0">
                                            <div className="flex items-center gap-2">
                                                <span className="font-mono font-bold text-foreground">{q.quoteNo}</span>
                                                <span className="rounded-full bg-secondary px-2 py-0.5 text-[10px] font-semibold text-secondary-foreground">
                                                    {q.status}
                                                </span>
                                            </div>
                                            <span className="text-[10px] text-muted-foreground">
                                                {q.items.length} SKUs · {formatDisplayDate(q.createdAt.slice(0, 10))}
                                            </span>
                                        </div>
                                        <div className="flex items-center gap-1.5">
                                            <span className="font-bold tabular-nums text-foreground mr-1">
                                                {formatINR(q.totalAmount)}
                                            </span>
                                            {userRole === 'admin' &&
                                                q.status !== 'Approved' &&
                                                q.status !== 'Exported' && (
                                                    <button
                                                        type="button"
                                                        onClick={() => onApproveQuote(q.id)}
                                                        className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/15 px-2 py-1 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300 cursor-pointer"
                                                    >
                                                        <CheckCircle2 className="h-3 w-3" />
                                                        Approve
                                                    </button>
                                                )}
                                            <button
                                                type="button"
                                                onClick={() => onExportMargCsv(q)}
                                                className="inline-flex items-center gap-1 rounded border border-border bg-card px-2 py-1 text-[10px] font-medium text-foreground hover:bg-muted cursor-pointer"
                                            >
                                                <Download className="h-3 w-3" />
                                                Marg CSV
                                            </button>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                </div>

                {/* Drawer Footer Totals + 2 Action Buttons */}
                <div className="border-t border-border bg-muted/50 p-5 space-y-3">
                    <div className="grid grid-cols-3 gap-2 rounded-lg border border-border bg-background px-3 py-2 text-xs tabular-nums">
                        <div>
                            <span className="text-[10px] text-muted-foreground block">Boxes + Free</span>
                            <span className="font-bold text-foreground">
                                {totals.boxes} +{' '}
                                <span className="text-emerald-600 dark:text-emerald-300">
                                    {totals.freeStrips}
                                </span>
                            </span>
                        </div>
                        <div>
                            <span className="text-[10px] text-muted-foreground block">Rate + GST</span>
                            <span className="font-semibold text-foreground">
                                {formatINR(Math.round(totals.subtotal))} + {formatINR(Math.round(totals.gst))}
                            </span>
                        </div>
                        <div className="text-right">
                            <span className="text-[10px] text-muted-foreground block">Net Payable</span>
                            <span className="text-sm font-bold text-emerald-600 dark:text-emerald-300">
                                {formatINR(netPayable)}
                            </span>
                        </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                        <button
                            type="button"
                            disabled={quoteLines.length === 0}
                            onClick={onCopyWhatsAppQuote}
                            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-45 cursor-pointer"
                        >
                            <Copy className="h-3.5 w-3.5" />
                            Copy WhatsApp Quote
                        </button>
                        <button
                            type="button"
                            disabled={quoteLines.length === 0 || isSaving}
                            onClick={onSaveDraftOrder}
                            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-3 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-45 cursor-pointer"
                        >
                            <Save className="h-3.5 w-3.5" />
                            {isSaving ? 'Saving…' : 'Save Draft Order'}
                        </button>
                    </div>
                </div>
            </aside>
        </div>
    );
};
