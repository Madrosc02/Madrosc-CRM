import React, { useMemo, useState } from 'react';
import {
    CheckCircle2,
    ChevronDown,
    ChevronUp,
    Download,
    FileText,
    MessageCircle,
    Minus,
    Package,
    Plus,
    Save,
    Send,
    ShoppingBag,
    Sparkles,
    Trash2,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { useAIActions } from '../../hooks/useAIActions';
import { formatActivityRemark } from '../../lib/activityTelemetry';
import { extractOwnerTag } from '../../lib/pacingAndRouting';
import { exportQuoteForMargErpCsv } from '../../lib/templateEngine';
import { buildWhatsAppUrl } from '../../utils';
import { formatDisplayDate, formatINR } from '../crm-dashboard/format';
import type { Customer, Invoice, Product, Quote, QuoteItem, QuoteStatus } from '../../types';

interface CallModeCenterColumnProps {
    customer: Customer;
    customerInvoices: Invoice[];
    onUseScript: (snippet: string) => void;
    onOpenAICallPrep: () => void;
}

type ProductBucket = 'All' | 'Top Selling' | 'Declining' | 'Priority Push';
type PitchTab = 'script' | 'objections';

interface ClassifiedSku {
    product: Product;
    bucket: Exclude<ProductBucket, 'All'>;
    lastQty: number;
    schemeLabel: string;
    stockLabel: 'In Stock' | 'Fast Moving';
}

interface QuoteLine {
    product: Product;
    qty: number;
    schemeLabel: string;
}

const OBJECTION_CARDS = [
    {
        objection: '"Competitor is offering 45–60 days credit"',
        rebuttal:
            'Our fast-moving Cardio & Cefixime molecules rotate in 18 days. Pair a smaller 10+1 opening indent with 21-day rotation so your working capital isn’t locked in slow stock.',
    },
    {
        objection: '"Previous batch stock is still on the shelf"',
        rebuttal:
            'Let’s check which 2 SKUs are moving fastest this week and run a short WhatsApp doctor-reminder / chemist push on the slower line rather than pausing core top-sellers.',
    },
    {
        objection: '"Need higher margin / extra free goods"',
        rebuttal:
            'On a ₹50k+ consolidated indent today, we can apply the 10+1 scheme slab on Antibiotics/Gastro and lock your Monopoly district protection for Q4.',
    },
    {
        objection: '"Pending payment is stuck from retail chemists"',
        rebuttal:
            'Clearing even 50% of the overdue bill today via NEFT/UPI unlocks priority dispatch on your fresh indent so you don’t lose peak-season prescriptions.',
    },
];

export const CallModeCenterColumn: React.FC<CallModeCenterColumnProps> = ({
    customer,
    customerInvoices,
    onUseScript,
    onOpenAICallPrep,
}) => {
    const { products, addSale, addRemark, healthSummaries, quotes, saveQuote, updateQuoteStatus } = useApp();
    const { user, userRole } = useAuth();
    const { addToast } = useToast();
    const aiActions = useAIActions(customer, customerInvoices);
    const dbHealth = healthSummaries[customer.id];
    const primaryAction = dbHealth
        ? {
              priority: dbHealth.nextBestActionPriority,
              title: dbHealth.nextBestActionTitle,
              desc: dbHealth.nextBestActionDesc,
              scriptSnippet: dbHealth.nextBestActionScript,
              suggested: `Health ${dbHealth.healthScore}/100 · ${dbHealth.healthStatus}`,
          }
        : aiActions[0];

    const customerQuotes = useMemo(
        () => quotes.filter((q) => q.customerId === customer.id),
        [quotes, customer.id],
    );

    const [isPitchOpen, setIsPitchOpen] = useState(true);
    const [pitchTab, setPitchTab] = useState<PitchTab>('script');
    const [skuFilter, setSkuFilter] = useState<ProductBucket>('All');
    const [quoteLines, setQuoteLines] = useState<QuoteLine[]>([]);
    const [isSubmittingOrder, setIsSubmittingOrder] = useState(false);
    const [isSavingQuote, setIsSavingQuote] = useState(false);

    // Reset draft quote when customer switches
    React.useEffect(() => {
        setQuoteLines([]);
    }, [customer.id]);

    const classifiedSkus: ClassifiedSku[] = useMemo(() => {
        const nowMs = Date.now();
        const skuStats = new Map<string, { qty: number; lastDateMs: number }>();

        customerInvoices.forEach((inv) => {
            const invMs = new Date(inv.date).getTime();
            (inv.items || []).forEach((item) => {
                const key = (item.productName || '').trim().toLowerCase();
                if (!key) return;
                const prev = skuStats.get(key) || { qty: 0, lastDateMs: 0 };
                prev.qty += Number(item.quantity) || 0;
                if (!Number.isNaN(invMs) && invMs > prev.lastDateMs) {
                    prev.lastDateMs = invMs;
                }
                skuStats.set(key, prev);
            });
        });

        const activeProducts = products.filter((p) => p.status !== 'Inactive');

        return activeProducts
            .map((product): ClassifiedSku => {
                const stat = skuStats.get((product.brandName || '').trim().toLowerCase());
                const daysSinceSku =
                    stat && stat.lastDateMs > 0
                        ? Math.floor((nowMs - stat.lastDateMs) / (1000 * 60 * 60 * 24))
                        : null;

                let bucket: Exclude<ProductBucket, 'All'> = 'Priority Push';
                if (stat && stat.qty > 0) {
                    bucket = daysSinceSku !== null && daysSinceSku > 35 ? 'Declining' : 'Top Selling';
                }

                const schemeLabel =
                    product.segment === 'Antibiotics' || product.segment === 'Gastroenterology'
                        ? '10+1'
                        : product.segment === 'Cardiology' || product.segment === 'Diabetology'
                          ? '10+1 Slab'
                          : 'Std PTR';

                const stockLabel: 'In Stock' | 'Fast Moving' =
                    /MADRO-CEF|CARDIOMAD|PANMAD/i.test(product.brandName) ? 'Fast Moving' : 'In Stock';

                return {
                    product,
                    bucket,
                    lastQty: stat?.qty ?? 0,
                    schemeLabel,
                    stockLabel,
                };
            })
            .sort((a, b) => {
                const order = { 'Top Selling': 0, Declining: 1, 'Priority Push': 2 };
                return order[a.bucket] - order[b.bucket] || b.lastQty - a.lastQty;
            });
    }, [products, customerInvoices]);

    const visibleSkus = useMemo(() => {
        if (skuFilter === 'All') return classifiedSkus;
        return classifiedSkus.filter((s) => s.bucket === skuFilter);
    }, [classifiedSkus, skuFilter]);

    const handleAddToQuote = (sku: ClassifiedSku) => {
        setQuoteLines((prev) => {
            const existing = prev.find((l) => l.product.id === sku.product.id);
            if (existing) {
                return prev.map((l) =>
                    l.product.id === sku.product.id ? { ...l, qty: l.qty + 10 } : l,
                );
            }
            return [...prev, { product: sku.product, qty: 20, schemeLabel: sku.schemeLabel }];
        });
    };

    const updateQty = (productId: string, delta: number) => {
        setQuoteLines((prev) =>
            prev
                .map((l) => (l.product.id === productId ? { ...l, qty: Math.max(0, l.qty + delta) } : l))
                .filter((l) => l.qty > 0),
        );
    };

    const computeFreeUnits = (qty: number, schemeLabel: string) =>
        /10\+1/i.test(schemeLabel) ? Math.floor(qty / 10) : 0;

    const buildQuoteItems = (): QuoteItem[] =>
        quoteLines.map((line) => {
            const ptr = Number(line.product.purchaseRate) || 0;
            const gstPct = Number(line.product.gstPercentage ?? 12);
            const sub = line.qty * ptr;
            const gstAmount = Math.round(sub * (gstPct / 100) * 100) / 100;
            return {
                productId: line.product.id,
                brandName: line.product.brandName,
                packing: line.product.packing,
                quantity: line.qty,
                freeSchemeUnits: computeFreeUnits(line.qty, line.schemeLabel),
                ptrRate: ptr,
                gstPercentage: gstPct,
                gstAmount,
                lineTotal: Math.round((sub + gstAmount) * 100) / 100,
            };
        });

    const quoteSubtotal = quoteLines.reduce((s, l) => s + l.qty * (l.product.purchaseRate || 0), 0);
    const quoteGst = quoteLines.reduce(
        (s, l) => s + l.qty * (l.product.purchaseRate || 0) * ((l.product.gstPercentage ?? 12) / 100),
        0,
    );
    const quoteTotal = Math.round(quoteSubtotal + quoteGst);

    const handlePersistQuote = async (status: QuoteStatus, clearDraft = true): Promise<Quote | null> => {
        if (quoteLines.length === 0 || isSavingQuote) return null;
        setIsSavingQuote(true);
        const owner = extractOwnerTag(customer.tags);
        try {
            const saved = await saveQuote({
                customerId: customer.id,
                createdByExec: owner,
                status,
                notes: `In-call ${status.toLowerCase()} punched in Call Mode`,
                items: buildQuoteItems(),
            });
            if (clearDraft) setQuoteLines([]);
            addToast(`${saved.quoteNo} saved (${status})`, 'success');
            return saved;
        } catch (err: any) {
            addToast(err?.message || 'Failed to save quote', 'error');
            return null;
        } finally {
            setIsSavingQuote(false);
        }
    };

    const handleMargExport = async (quoteObj: Quote) => {
        exportQuoteForMargErpCsv(quoteObj, customer);
        if (quoteObj.status !== 'Exported' && quoteObj.status !== 'Cancelled') {
            try {
                await updateQuoteStatus(quoteObj.id, 'Exported');
            } catch {
                // Non-blocking export status update
            }
        }
        addToast(`Exported ${quoteObj.quoteNo} for Marg ERP`, 'success');
    };

    const handleSendQuoteWhatsApp = async () => {
        if (quoteLines.length === 0) return;
        const phone = customer.contact || customer.phone;
        const owner = extractOwnerTag(customer.tags);
        const linesText = quoteLines
            .map((l) => {
                const free = computeFreeUnits(l.qty, l.schemeLabel);
                return `• ${l.product.brandName} (${l.product.packing}): ${l.qty} units${free > 0 ? ` (+${free} free)` : ''} @ ₹${l.product.purchaseRate} [${l.schemeLabel}]`;
            })
            .join('\n');
        const msg = `Hi ${customer.personName || customer.firmName},\nSharing your Madrosc Pharma quotation:\n${linesText}\n\nEst. Total (incl. GST): ${formatINR(quoteTotal)}\nPlease confirm dispatch.`;
        const url = buildWhatsAppUrl(phone, msg);
        if (!url) {
            addToast('No phone number available for WhatsApp', 'error');
            return;
        }
        try {
            await saveQuote({
                customerId: customer.id,
                createdByExec: owner,
                status: 'Sent',
                notes: 'Dispatched on WhatsApp from Call Mode',
                items: buildQuoteItems(),
            });
            await addRemark(
                customer.id,
                formatActivityRemark({
                    channel: 'WhatsApp',
                    outcome: 'QuoteSent',
                    execName: owner,
                    body: `Sent ${quoteLines.length}-SKU quote (${formatINR(quoteTotal)}) via WhatsApp`,
                }),
            );
        } catch {
            // Non-blocking log
        }
        window.open(url, '_blank', 'noopener,noreferrer');
        addToast('Quote saved, logged & opened in WhatsApp', 'success');
    };

    const handleRecordOrder = async () => {
        if (quoteLines.length === 0 || quoteTotal <= 0) return;
        setIsSubmittingOrder(true);
        const owner = extractOwnerTag(customer.tags);
        try {
            const now = new Date();
            const isoDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
            await addSale(customer.id, quoteTotal, isoDate);
            await addRemark(
                customer.id,
                formatActivityRemark({
                    channel: 'Call',
                    outcome: 'OrderTaken',
                    execName: owner,
                    body: `Booked ${quoteLines.length}-SKU order worth ${formatINR(quoteTotal)} (${quoteLines.map((l) => `${l.product.brandName} x${l.qty}`).join(', ')})`,
                }),
            );
            setQuoteLines([]);
            addToast(`Order of ${formatINR(quoteTotal)} recorded!`, 'success');
        } catch (err: any) {
            addToast(err?.message || 'Failed to record order', 'error');
        } finally {
            setIsSubmittingOrder(false);
        }
    };

    const topPushNames = classifiedSkus
        .slice(0, 3)
        .map((s) => s.product.brandName)
        .join(', ');

    return (
        <div className="flex flex-col gap-3.5">
            {/* 1. Pinned AI Next Best Action Card */}
            {primaryAction && (
                <section className="rounded-xl border border-blue-500/30 bg-gradient-to-br from-[#101c36] via-[#0e1525] to-[#0c1322] p-4 shadow-sm">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="flex items-start gap-3 min-w-0 flex-1">
                            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-500/15 border border-blue-400/30 text-blue-300">
                                <Sparkles className="h-4 w-4" />
                            </div>
                            <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                    <span className="text-[10px] font-bold uppercase tracking-wider text-blue-300">
                                        AI Next Best Action
                                    </span>
                                    {dbHealth && (
                                        <span className="rounded bg-blue-500/15 px-1.5 py-0.5 text-[9px] font-semibold uppercase text-blue-200">
                                            Synced DB
                                        </span>
                                    )}
                                    <span
                                        className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                                            primaryAction.priority.includes('HIGH') || primaryAction.priority.includes('URGENT')
                                                ? 'bg-red-500/20 text-red-300'
                                                : 'bg-amber-500/20 text-amber-300'
                                        }`}
                                    >
                                        {primaryAction.priority}
                                    </span>
                                </div>
                                <h3 className="mt-1 text-sm font-bold text-white">{primaryAction.title}</h3>
                                <p className="mt-0.5 text-xs text-slate-300 leading-relaxed">{primaryAction.desc}</p>
                            </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-2">
                            <button
                                type="button"
                                onClick={() => onUseScript(primaryAction.scriptSnippet)}
                                className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-500 cursor-pointer"
                            >
                                Use Script
                            </button>
                            <button
                                type="button"
                                onClick={onOpenAICallPrep}
                                className="rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 cursor-pointer"
                            >
                                Prep ({aiActions.length})
                            </button>
                        </div>
                    </div>
                </section>
            )}

            {/* 2. Collapsible Call Script & Objection Handling Tabs */}
            <section className="rounded-xl border border-slate-800/90 bg-[#0e1525] shadow-sm overflow-hidden">
                <div className="flex items-center justify-between border-b border-slate-800 px-4 py-2.5">
                    <div className="flex items-center gap-1.5" role="tablist" aria-label="Pitch tools">
                        <button
                            type="button"
                            role="tab"
                            aria-selected={pitchTab === 'script'}
                            onClick={() => {
                                setPitchTab('script');
                                setIsPitchOpen(true);
                            }}
                            className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                                pitchTab === 'script'
                                    ? 'bg-blue-600 text-white'
                                    : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                            }`}
                        >
                            Call Script
                        </button>
                        <button
                            type="button"
                            role="tab"
                            aria-selected={pitchTab === 'objections'}
                            onClick={() => {
                                setPitchTab('objections');
                                setIsPitchOpen(true);
                            }}
                            className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                                pitchTab === 'objections'
                                    ? 'bg-blue-600 text-white'
                                    : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                            }`}
                        >
                            Objection Handling
                        </button>
                    </div>
                    <button
                        type="button"
                        onClick={() => setIsPitchOpen((prev) => !prev)}
                        className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-white cursor-pointer"
                    >
                        {isPitchOpen ? 'Collapse' : 'Expand'}
                        {isPitchOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                    </button>
                </div>

                {isPitchOpen && (
                    <div className="p-4 text-xs">
                        {pitchTab === 'script' ? (
                            <div className="space-y-2.5">
                                <p className="rounded-lg border border-slate-800 bg-slate-950/70 p-3 text-slate-200 leading-relaxed">
                                    &ldquo;Namaste <strong className="text-white">{customer.personName || customer.firmName}</strong> ji,
                                    calling from <strong className="text-blue-300">Madrosc Pharma</strong> regarding your{' '}
                                    <span className="text-slate-100">{customer.district || customer.state}</span> desk.{' '}
                                    {customer.outstandingBalance > 0
                                        ? `We noticed an open balance of ${formatINR(customer.outstandingBalance)} — let’s align a quick NEFT/UPI schedule alongside your fresh indent for `
                                        : 'Your account is zero-dues clean — we have priority Q4 scheme slabs live on '}
                                    <strong className="text-emerald-300">{topPushNames || 'our core molecules'}</strong>.&rdquo;
                                </p>
                                <div className="flex justify-end">
                                    <button
                                        type="button"
                                        onClick={() =>
                                            onUseScript(
                                                `Pitched ${topPushNames} scheme slab to ${customer.personName || customer.firmName}.`,
                                            )
                                        }
                                        className="text-[11px] font-semibold text-blue-400 hover:underline cursor-pointer"
                                    >
                                        Copy summary to remark →
                                    </button>
                                </div>
                            </div>
                        ) : (
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                {OBJECTION_CARDS.map((card) => (
                                    <div
                                        key={card.objection}
                                        className="rounded-lg border border-slate-800 bg-slate-950/60 p-2.5"
                                    >
                                        <p className="font-semibold text-amber-300">{card.objection}</p>
                                        <p className="mt-1 text-slate-300 leading-relaxed">{card.rebuttal}</p>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                )}
            </section>

            {/* 3. Partner Product & Scheme Intelligence Table */}
            <section className="rounded-xl border border-slate-800/90 bg-[#0e1525] shadow-sm overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-4 py-3">
                    <div className="flex items-center gap-2">
                        <Package className="h-4 w-4 text-blue-400" />
                        <div>
                            <h3 className="text-sm font-semibold text-white">Partner Product &amp; Scheme Intelligence</h3>
                            <p className="text-[11px] text-slate-400">
                                Top selling, declining &amp; priority push SKUs with PTR and scheme slabs
                            </p>
                        </div>
                    </div>

                    <div className="flex flex-wrap gap-1 rounded-lg border border-slate-800 bg-slate-950/70 p-0.5 text-[11px]">
                        {(['All', 'Top Selling', 'Declining', 'Priority Push'] as const).map((bucket) => (
                            <button
                                key={bucket}
                                type="button"
                                onClick={() => setSkuFilter(bucket)}
                                className={`rounded px-2 py-1 font-medium transition-colors cursor-pointer ${
                                    skuFilter === bucket
                                        ? 'bg-blue-600 text-white'
                                        : 'text-slate-400 hover:text-white'
                                }`}
                            >
                                {bucket}
                            </button>
                        ))}
                    </div>
                </div>

                <div className="overflow-x-auto">
                    <table className="w-full min-w-[560px] text-left text-xs">
                        <thead className="border-b border-slate-800 bg-slate-950/50 text-[11px] font-medium text-slate-400">
                            <tr>
                                <th className="px-4 py-2.5">SKU &amp; Segment</th>
                                <th className="px-2.5 py-2.5">Status</th>
                                <th className="px-2.5 py-2.5 text-right">MRP / PTR</th>
                                <th className="px-2.5 py-2.5">Scheme</th>
                                <th className="px-2.5 py-2.5">Stock</th>
                                <th className="px-4 py-2.5 text-right">Action</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/80">
                            {visibleSkus.length === 0 ? (
                                <tr>
                                    <td colSpan={6} className="px-4 py-6 text-center text-slate-400">
                                        No SKUs in this category for {customer.firmName}.
                                    </td>
                                </tr>
                            ) : (
                                visibleSkus.map((sku) => (
                                    <tr key={sku.product.id} className="hover:bg-slate-900/50 transition-colors">
                                        <td className="px-4 py-2.5">
                                            <p className="font-semibold text-white">{sku.product.brandName}</p>
                                            <p className="text-[11px] text-slate-400 truncate max-w-[200px]">
                                                {sku.product.segment || 'General'} · {sku.product.packing}
                                            </p>
                                        </td>
                                        <td className="px-2.5 py-2.5">
                                            <span
                                                className={`inline-flex rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                                                    sku.bucket === 'Top Selling'
                                                        ? 'bg-emerald-500/15 text-emerald-300'
                                                        : sku.bucket === 'Declining'
                                                          ? 'bg-amber-500/15 text-amber-300'
                                                          : 'bg-blue-500/15 text-blue-300'
                                                }`}
                                            >
                                                {sku.bucket}
                                            </span>
                                        </td>
                                        <td className="px-2.5 py-2.5 text-right tabular-nums">
                                            <span className="text-slate-400">₹{sku.product.mrp}</span>{' '}
                                            <span className="font-semibold text-white">/ ₹{sku.product.purchaseRate}</span>
                                        </td>
                                        <td className="px-2.5 py-2.5">
                                            <span className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                                                {sku.schemeLabel}
                                            </span>
                                        </td>
                                        <td className="px-2.5 py-2.5">
                                            <span
                                                className={`text-[11px] font-medium ${
                                                    sku.stockLabel === 'Fast Moving' ? 'text-emerald-400' : 'text-slate-300'
                                                }`}
                                            >
                                                {sku.stockLabel}
                                            </span>
                                        </td>
                                        <td className="px-4 py-2.5 text-right">
                                            <button
                                                type="button"
                                                onClick={() => handleAddToQuote(sku)}
                                                className="inline-flex items-center gap-1 rounded-md border border-blue-500/35 bg-blue-500/10 px-2 py-1 text-[11px] font-semibold text-blue-300 hover:bg-blue-600 hover:text-white transition-colors cursor-pointer whitespace-nowrap"
                                            >
                                                <Plus className="h-3 w-3" />
                                                Add to Quote/Order
                                            </button>
                                        </td>
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </table>
                </div>

                {/* Live Quote / Quick Order Tray */}
                {quoteLines.length > 0 && (
                    <div className="border-t border-slate-800 bg-slate-950/80 p-4">
                        <div className="flex items-center justify-between gap-2 mb-2.5">
                            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-white">
                                <ShoppingBag className="h-3.5 w-3.5 text-emerald-400" />
                                Draft Quote / Order ({quoteLines.length} SKUs)
                            </span>
                            <span className="text-xs font-bold tabular-nums text-emerald-400">
                                Total (incl. GST): {formatINR(quoteTotal)}
                            </span>
                        </div>
                        <div className="space-y-2 mb-3">
                            {quoteLines.map((line) => {
                                const freeUnits = computeFreeUnits(line.qty, line.schemeLabel);
                                return (
                                    <div
                                        key={line.product.id}
                                        className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#0e1525] px-3 py-2 text-xs"
                                    >
                                        <div className="min-w-0">
                                            <span className="font-semibold text-white">{line.product.brandName}</span>
                                            <span className="ml-2 text-[11px] text-slate-400">
                                                ₹{line.product.purchaseRate}/unit · {line.schemeLabel}
                                            </span>
                                            {freeUnits > 0 && (
                                                <span className="ml-2 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                                                    +{freeUnits} free
                                                </span>
                                            )}
                                        </div>
                                        <div className="flex items-center gap-2 shrink-0">
                                            <div className="flex items-center rounded border border-slate-700 bg-slate-900">
                                                <button
                                                    type="button"
                                                    onClick={() => updateQty(line.product.id, -5)}
                                                    className="px-1.5 py-1 text-slate-300 hover:text-white cursor-pointer"
                                                    aria-label="Decrease quantity"
                                                >
                                                    <Minus className="h-3 w-3" />
                                                </button>
                                                <span className="px-2 font-mono font-semibold text-white tabular-nums">
                                                    {line.qty}
                                                </span>
                                                <button
                                                    type="button"
                                                    onClick={() => updateQty(line.product.id, 5)}
                                                    className="px-1.5 py-1 text-slate-300 hover:text-white cursor-pointer"
                                                    aria-label="Increase quantity"
                                                >
                                                    <Plus className="h-3 w-3" />
                                                </button>
                                            </div>
                                            <span className="w-16 text-right font-semibold tabular-nums text-slate-200">
                                                {formatINR(line.qty * line.product.purchaseRate)}
                                            </span>
                                            <button
                                                type="button"
                                                onClick={() => updateQty(line.product.id, -line.qty)}
                                                className="text-slate-500 hover:text-red-400 cursor-pointer"
                                                aria-label="Remove line"
                                            >
                                                <Trash2 className="h-3.5 w-3.5" />
                                            </button>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                        <div className="flex flex-wrap items-center justify-end gap-2">
                            <button
                                type="button"
                                disabled={isSavingQuote}
                                onClick={() => void handlePersistQuote('Draft')}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                            >
                                <Save className="h-3.5 w-3.5" />
                                Save Draft
                            </button>
                            <button
                                type="button"
                                disabled={isSavingQuote}
                                onClick={() => void handlePersistQuote('Pending Approval')}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/25 disabled:opacity-50 cursor-pointer"
                            >
                                <Send className="h-3.5 w-3.5" />
                                Submit Approval
                            </button>
                            <button
                                type="button"
                                onClick={handleSendQuoteWhatsApp}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 cursor-pointer"
                            >
                                <MessageCircle className="h-3.5 w-3.5" />
                                WhatsApp Quote
                            </button>
                            <button
                                type="button"
                                disabled={isSubmittingOrder}
                                onClick={handleRecordOrder}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50 cursor-pointer"
                            >
                                {isSubmittingOrder ? 'Saving…' : 'Book Order'}
                            </button>
                        </div>
                    </div>
                )}

                {/* Saved Quotes & Marg ERP Queue */}
                {customerQuotes.length > 0 && (
                    <div className="border-t border-slate-800 bg-[#0b1120] p-4">
                        <div className="flex items-center justify-between gap-2 mb-2">
                            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                                <FileText className="h-3.5 w-3.5 text-blue-400" />
                                Saved Quotes &amp; Draft Orders ({customerQuotes.length})
                            </span>
                        </div>
                        <div className="space-y-1.5">
                            {customerQuotes.slice(0, 4).map((q) => (
                                <div
                                    key={q.id}
                                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#0e1525] px-3 py-2 text-xs"
                                >
                                    <div className="flex items-center gap-2 min-w-0">
                                        <span className="font-mono font-bold text-white">{q.quoteNo}</span>
                                        <span
                                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                                q.status === 'Approved' || q.status === 'Exported'
                                                    ? 'bg-emerald-500/15 text-emerald-300'
                                                    : q.status === 'Pending Approval'
                                                      ? 'bg-amber-500/15 text-amber-300'
                                                      : 'bg-slate-800 text-slate-300'
                                            }`}
                                        >
                                            {q.status}
                                        </span>
                                        <span className="text-[11px] text-slate-400 truncate">
                                            {q.items.length} SKUs · {formatDisplayDate(q.createdAt.slice(0, 10))}
                                        </span>
                                    </div>
                                    <div className="flex items-center gap-2 shrink-0">
                                        <span className="font-bold tabular-nums text-slate-100">
                                            {formatINR(q.totalAmount)}
                                        </span>
                                        {userRole === 'admin' &&
                                            q.status !== 'Approved' &&
                                            q.status !== 'Exported' && (
                                                <button
                                                    type="button"
                                                    onClick={() =>
                                                        void updateQuoteStatus(
                                                            q.id,
                                                            'Approved',
                                                            user?.email || 'Admin',
                                                        ).then(() =>
                                                            addToast(`${q.quoteNo} approved`, 'success'),
                                                        )
                                                    }
                                                    className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/15 px-2 py-1 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/25 cursor-pointer"
                                                >
                                                    <CheckCircle2 className="h-3 w-3" />
                                                    Approve
                                                </button>
                                            )}
                                        <button
                                            type="button"
                                            onClick={() => void handleMargExport(q)}
                                            className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-800 cursor-pointer"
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
            </section>
        </div>
    );
};
