import React, { useEffect, useMemo, useState } from 'react';
import {
    AlertCircle,
    Award,
    CheckCircle2,
    Download,
    FileText,
    MessageCircle,
    Minus,
    Plus,
    Save,
    Send,
    ShoppingBag,
    Sparkles,
    Trash2,
    TrendingDown,
    TrendingUp,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { formatActivityRemark } from '../../lib/activityTelemetry';
import { extractOwnerTag } from '../../lib/pacingAndRouting';
import { exportQuoteForMargErpCsv } from '../../lib/templateEngine';
import { buildWhatsAppUrl } from '../../utils';
import { formatDisplayDate, formatINR, formatLakh } from '../crm-dashboard/format';
import * as api from '../../services/api';
import type {
    ClientProductIntelligenceRow,
    CompanyTopSkuRow,
    Customer,
    Invoice,
    InvoiceItem,
    Product,
    Quote,
    QuoteItem,
    QuoteStatus,
} from '../../types';

interface ProductIntelligenceGridProps {
    customer: Customer;
    customerInvoices: Invoice[];
}

interface QuoteLine {
    product: Product;
    qty: number;
    schemeLabel: string;
}

interface ClientTopSku {
    key: string;
    brandName: string;
    packing?: string;
    units: number;
    revenue: number;
    schemeLabel: string;
    product: Product;
}

interface ClientDecliningSku {
    key: string;
    brandName: string;
    dropPct: number;
    daysSinceLast: number;
    priorRevenue: number;
    product: Product;
}

interface CompanyTopSku {
    key: string;
    brandName: string;
    units: number;
    revenue: number;
    schemeLabel: string;
    isCrossSellGap: boolean;
    product: Product;
}

function deriveSchemeLabel(product?: Product): string {
    if (!product?.segment) return '10+1';
    if (product.segment === 'Antibiotics' || product.segment === 'Gastroenterology') return '10+1';
    if (product.segment === 'Cardiology' || product.segment === 'Diabetology') return '10+1 Slab';
    return 'Std PTR';
}

function synthesizeFallbackProduct(brandName: string, rate: number, packing?: string): Product {
    return {
        id: `virt-${brandName.toLowerCase().replace(/[^a-z0-9]/g, '-')}`,
        brandName,
        composition: 'PCD Formulation',
        mrp: Math.round(rate * 1.4),
        purchaseRate: rate || 100,
        packing: packing || '10x10',
        status: 'Active',
    };
}

export const ProductIntelligenceGrid: React.FC<ProductIntelligenceGridProps> = ({
    customer,
    customerInvoices,
}) => {
    const {
        isDemoMode,
        products,
        invoices: allInvoices,
        addSale,
        addRemark,
        quotes,
        saveQuote,
        updateQuoteStatus,
    } = useApp();
    const { user, userRole } = useAuth();
    const { addToast } = useToast();

    const [quoteLines, setQuoteLines] = useState<QuoteLine[]>([]);
    const [isSubmittingOrder, setIsSubmittingOrder] = useState(false);
    const [isSavingQuote, setIsSavingQuote] = useState(false);
    const [dbClientRows, setDbClientRows] = useState<ClientProductIntelligenceRow[] | null>(null);
    const [dbCompanyRows, setDbCompanyRows] = useState<CompanyTopSkuRow[] | null>(null);

    useEffect(() => {
        setQuoteLines([]);
    }, [customer.id]);

    useEffect(() => {
        if (isDemoMode || customer.id.startsWith('demo-')) {
            setDbClientRows(null);
            setDbCompanyRows(null);
            return;
        }
        let cancelled = false;
        Promise.all([
            api.fetchClientProductIntelligence(customer.id),
            api.fetchCompanyTopSkus(),
        ])
            .then(([clientRows, companyRows]) => {
                if (cancelled) return;
                setDbClientRows(clientRows.length > 0 ? clientRows : null);
                setDbCompanyRows(companyRows.length > 0 ? companyRows : null);
            })
            .catch(() => {
                if (!cancelled) {
                    setDbClientRows(null);
                    setDbCompanyRows(null);
                }
            });
        return () => {
            cancelled = true;
        };
    }, [isDemoMode, customer.id]);

    const customerQuotes = useMemo(
        () => quotes.filter((q) => q.customerId === customer.id),
        [quotes, customer.id],
    );

    const productByName = useMemo(() => {
        const map = new Map<string, Product>();
        products.forEach((p) => {
            if (p.brandName) map.set(p.brandName.trim().toLowerCase(), p);
        });
        return map;
    }, [products]);

    const { clientTopSkus, clientDecliningSkus, companyTopSkus } = useMemo(() => {
        const nowMs = Date.now();
        const DAY_MS = 1000 * 60 * 60 * 24;

        // 1 & 2. Client SKU stats from customerInvoices
        const clientStats = new Map<
            string,
            {
                brandName: string;
                packing?: string;
                units: number;
                revenue: number;
                recentRevenue: number;
                priorRevenue: number;
                lastDateMs: number;
                lastRate: number;
            }
        >();

        customerInvoices.forEach((inv) => {
            const invMs = new Date(inv.date).getTime();
            const ageDays = !Number.isNaN(invMs) ? Math.floor((nowMs - invMs) / DAY_MS) : 0;

            (inv.items || []).forEach((item) => {
                const name = (item.productName || '').trim();
                if (!name) return;
                const key = name.toLowerCase();
                const qty = Number(item.quantity) || 0;
                const amt = Number(item.amount) || qty * (Number(item.rate) || 0);
                const prev = clientStats.get(key) || {
                    brandName: name,
                    packing: item.pack,
                    units: 0,
                    revenue: 0,
                    recentRevenue: 0,
                    priorRevenue: 0,
                    lastDateMs: 0,
                    lastRate: Number(item.rate) || 0,
                };
                prev.units += qty;
                prev.revenue += amt;
                if (ageDays <= 45) prev.recentRevenue += amt;
                else prev.priorRevenue += amt;
                if (!Number.isNaN(invMs) && invMs > prev.lastDateMs) {
                    prev.lastDateMs = invMs;
                    if (Number(item.rate) > 0) prev.lastRate = Number(item.rate);
                }
                clientStats.set(key, prev);
            });
        });

        const topClient: ClientTopSku[] =
            dbClientRows && dbClientRows.length > 0
                ? dbClientRows
                      .map((row) => {
                          const prod =
                              productByName.get(row.productKey) ||
                              synthesizeFallbackProduct(row.brandName, row.ptrRate, row.packing || undefined);
                          return {
                              key: row.productKey,
                              brandName: row.brandName,
                              packing: row.packing || undefined,
                              units: row.units90d > 0 ? row.units90d : row.totalUnits,
                              revenue: row.revenue90d > 0 ? row.revenue90d : row.totalRevenue,
                              schemeLabel: row.schemeLabel,
                              product: prod,
                          };
                      })
                      .sort((a, b) => b.revenue - a.revenue || b.units - a.units)
                      .slice(0, 5)
                : Array.from(clientStats.entries())
                      .map(([key, st]) => {
                          const prod =
                              productByName.get(key) ||
                              synthesizeFallbackProduct(st.brandName, st.lastRate, st.packing);
                          return {
                              key,
                              brandName: prod.brandName,
                              packing: prod.packing || st.packing,
                              units: st.units,
                              revenue: st.revenue,
                              schemeLabel: deriveSchemeLabel(prod),
                              product: prod,
                          };
                      })
                      .sort((a, b) => b.revenue - a.revenue || b.units - a.units)
                      .slice(0, 5);

        const decliningClient: ClientDecliningSku[] =
            dbClientRows && dbClientRows.length > 0
                ? dbClientRows
                      .filter((r) => r.isDeclining)
                      .map((row) => {
                          const prod =
                              productByName.get(row.productKey) ||
                              synthesizeFallbackProduct(row.brandName, row.ptrRate, row.packing || undefined);
                          return {
                              key: row.productKey,
                              brandName: row.brandName,
                              dropPct: Math.abs(Math.min(0, Math.round(row.deltaPct))) || 40,
                              daysSinceLast: row.daysSinceLastOrder,
                              priorRevenue: row.revenuePrior90d || row.totalRevenue,
                              product: prod,
                          };
                      })
                      .sort((a, b) => b.dropPct - a.dropPct || b.daysSinceLast - a.daysSinceLast)
                      .slice(0, 5)
                : Array.from(clientStats.entries())
                      .map(([key, st]) => {
                          const daysSinceLast =
                              st.lastDateMs > 0 ? Math.max(0, Math.floor((nowMs - st.lastDateMs) / DAY_MS)) : 0;
                          let dropPct = 0;
                          if (st.priorRevenue > 0 && st.recentRevenue < st.priorRevenue) {
                              dropPct = Math.round(((st.priorRevenue - st.recentRevenue) / st.priorRevenue) * 100);
                          } else if (daysSinceLast > 30) {
                              dropPct = Math.min(100, Math.max(25, Math.round((daysSinceLast / 90) * 100)));
                          }
                          const prod =
                              productByName.get(key) ||
                              synthesizeFallbackProduct(st.brandName, st.lastRate, st.packing);
                          return {
                              key,
                              brandName: prod.brandName,
                              dropPct,
                              daysSinceLast,
                              priorRevenue: st.priorRevenue || st.revenue,
                              product: prod,
                          };
                      })
                      .filter((item) => item.dropPct > 0 || item.daysSinceLast > 25)
                      .sort((a, b) => b.dropPct - a.dropPct || b.daysSinceLast - a.daysSinceLast)
                      .slice(0, 5);

        // 3. Company Top Selling SKUs across ALL invoices + catalog flagship SKUs
        const companyStats = new Map<
            string,
            { brandName: string; units: number; revenue: number; lastRate: number; packing?: string }
        >();

        (allInvoices as Invoice[]).forEach((inv) => {
            (inv.items || []).forEach((item: InvoiceItem) => {
                const name = (item.productName || '').trim();
                if (!name) return;
                const key = name.toLowerCase();
                const qty = Number(item.quantity) || 0;
                const amt = Number(item.amount) || qty * (Number(item.rate) || 0);
                const prev = companyStats.get(key) || {
                    brandName: name,
                    units: 0,
                    revenue: 0,
                    lastRate: Number(item.rate) || 0,
                    packing: item.pack,
                };
                prev.units += qty;
                prev.revenue += amt;
                companyStats.set(key, prev);
            });
        });

        // Include active catalog products so bestsellers work even with sparse invoice line items
        products
            .filter((p) => p.status !== 'Inactive')
            .forEach((p) => {
                const key = p.brandName.trim().toLowerCase();
                if (!companyStats.has(key)) {
                    companyStats.set(key, {
                        brandName: p.brandName,
                        units: 0,
                        revenue: 0,
                        lastRate: p.purchaseRate,
                        packing: p.packing,
                    });
                }
            });

        const clientKeys =
            dbClientRows && dbClientRows.length > 0
                ? new Set(dbClientRows.map((r) => r.productKey))
                : new Set(clientStats.keys());

        const topCompany: CompanyTopSku[] =
            dbCompanyRows && dbCompanyRows.length > 0
                ? dbCompanyRows
                      .map((row) => {
                          const prod =
                              productByName.get(row.productKey) ||
                              synthesizeFallbackProduct(row.brandName, row.ptrRate, row.packing || undefined);
                          return {
                              key: row.productKey,
                              brandName: row.brandName,
                              units: row.units90d > 0 ? row.units90d : row.totalUnits,
                              revenue: row.revenue90d > 0 ? row.revenue90d : row.totalRevenue,
                              schemeLabel: row.schemeLabel,
                              isCrossSellGap: !clientKeys.has(row.productKey),
                              product: prod,
                          };
                      })
                      .slice(0, 6)
                : Array.from(companyStats.entries())
                      .map(([key, st]) => {
                          const prod =
                              productByName.get(key) ||
                              synthesizeFallbackProduct(st.brandName, st.lastRate, st.packing);
                          const hasClientOrdered = clientKeys.has(key);
                          return {
                              key,
                              brandName: prod.brandName,
                              units: st.units,
                              revenue: st.revenue,
                              schemeLabel: deriveSchemeLabel(prod),
                              isCrossSellGap: !hasClientOrdered,
                              product: prod,
                          };
                      })
                      .sort((a, b) => {
                          if (b.revenue !== a.revenue) return b.revenue - a.revenue;
                          if (b.units !== a.units) return b.units - a.units;
                          // Prioritize Cross-Sell Gaps first among catalog items with zero invoice history
                          return Number(b.isCrossSellGap) - Number(a.isCrossSellGap);
                      })
                      .slice(0, 6);

        return {
            clientTopSkus: topClient,
            clientDecliningSkus: decliningClient,
            companyTopSkus: topCompany,
        };
    }, [customerInvoices, allInvoices, products, productByName, dbClientRows, dbCompanyRows]);

    const handleAddToQuote = (product: Product, schemeLabel: string) => {
        setQuoteLines((prev) => {
            const existing = prev.find((l) => l.product.id === product.id);
            if (existing) {
                return prev.map((l) =>
                    l.product.id === product.id ? { ...l, qty: l.qty + 10 } : l,
                );
            }
            return [...prev, { product, qty: 20, schemeLabel }];
        });
        addToast(`Added ${product.brandName} to draft quote`, 'success');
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
                productId: line.product.id.startsWith('virt-') ? null : line.product.id,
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

    return (
        <div className="space-y-3.5">
            {/* 3-Column Equal Product Intelligence Grid */}
            <div className="grid grid-cols-1 gap-3.5 xl:grid-cols-3">
                {/* Card 1: Client Top Selling SKUs */}
                <section className="flex flex-col rounded-xl border border-slate-800/90 bg-[#0e1525] p-4 shadow-sm">
                    <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-2.5 mb-2.5">
                        <div className="flex items-center gap-1.5 min-w-0">
                            <TrendingUp className="h-4 w-4 shrink-0 text-blue-400" />
                            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-200 truncate">
                                Client Top Selling SKUs
                            </h4>
                        </div>
                        <span className="rounded bg-blue-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-blue-300 tabular-nums">
                            {clientTopSkus.length}
                        </span>
                    </div>

                    {clientTopSkus.length === 0 ? (
                        <p className="py-6 text-center text-xs text-slate-400">
                            No invoice SKUs recorded yet for this partner. Use Company Bestsellers or Draft Quote to pitch.
                        </p>
                    ) : (
                        <ul className="space-y-2 flex-1">
                            {clientTopSkus.map((sku) => (
                                <li
                                    key={sku.key}
                                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-800/80 bg-slate-950/55 px-2.5 py-2 text-xs"
                                >
                                    <div className="min-w-0">
                                        <p className="font-semibold text-white truncate">{sku.brandName}</p>
                                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400 tabular-nums">
                                            <span>{sku.units} units</span>
                                            <span>·</span>
                                            <span className="font-semibold text-emerald-300">
                                                {formatINR(sku.revenue)}
                                            </span>
                                            <span className="rounded bg-blue-500/15 px-1.5 py-0.2 text-[10px] font-semibold text-blue-300">
                                                {sku.schemeLabel}
                                            </span>
                                        </div>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => handleAddToQuote(sku.product, sku.schemeLabel)}
                                        className="shrink-0 inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[10px] font-semibold text-slate-200 hover:bg-blue-600 hover:border-blue-500 hover:text-white transition-colors cursor-pointer"
                                    >
                                        <Plus className="h-3 w-3" />
                                        Quote
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}
                </section>

                {/* Card 2: Client Declining / Dropped SKUs */}
                <section className="flex flex-col rounded-xl border border-slate-800/90 bg-[#0e1525] p-4 shadow-sm">
                    <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-2.5 mb-2.5">
                        <div className="flex items-center gap-1.5 min-w-0">
                            <TrendingDown className="h-4 w-4 shrink-0 text-amber-400" />
                            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-200 truncate">
                                Declining / Dropped SKUs
                            </h4>
                        </div>
                        <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300 tabular-nums">
                            {clientDecliningSkus.length}
                        </span>
                    </div>

                    {clientDecliningSkus.length === 0 ? (
                        <div className="flex flex-1 flex-col items-center justify-center py-6 text-center text-xs text-slate-400">
                            <AlertCircle className="h-4 w-4 text-emerald-400 mb-1.5" />
                            <span>No declining or dropped SKUs flagged in current billing window.</span>
                        </div>
                    ) : (
                        <ul className="space-y-2 flex-1">
                            {clientDecliningSkus.map((sku) => (
                                <li
                                    key={sku.key}
                                    className="flex items-center justify-between gap-2 rounded-lg border border-amber-500/20 bg-slate-950/55 px-2.5 py-2 text-xs"
                                >
                                    <div className="min-w-0">
                                        <p className="font-semibold text-white truncate">{sku.brandName}</p>
                                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] tabular-nums">
                                            <span className="rounded bg-red-500/15 px-1.5 py-0.2 text-[10px] font-bold text-red-300">
                                                -{sku.dropPct}%
                                            </span>
                                            <span className="text-slate-400">
                                                {sku.daysSinceLast}d since last order
                                            </span>
                                        </div>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() =>
                                            handleAddToQuote(sku.product, deriveSchemeLabel(sku.product))
                                        }
                                        className="shrink-0 inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[10px] font-semibold text-slate-200 hover:bg-blue-600 hover:border-blue-500 hover:text-white transition-colors cursor-pointer"
                                    >
                                        <Plus className="h-3 w-3" />
                                        Quote
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}
                </section>

                {/* Card 3: Company Top Selling SKUs + Cross-Sell Gap */}
                <section className="flex flex-col rounded-xl border border-slate-800/90 bg-[#0e1525] p-4 shadow-sm">
                    <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-2.5 mb-2.5">
                        <div className="flex items-center gap-1.5 min-w-0">
                            <Award className="h-4 w-4 shrink-0 text-emerald-400" />
                            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-200 truncate">
                                Company Top Selling SKUs
                            </h4>
                        </div>
                        <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                            <Sparkles className="h-2.5 w-2.5" />
                            Cross-Sell
                        </span>
                    </div>

                    {companyTopSkus.length === 0 ? (
                        <p className="py-6 text-center text-xs text-slate-400">
                            Add products in Product Catalog to unlock national bestseller cross-sell gaps.
                        </p>
                    ) : (
                        <ul className="space-y-2 flex-1">
                            {companyTopSkus.slice(0, 5).map((sku) => (
                                <li
                                    key={sku.key}
                                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-800/80 bg-slate-950/55 px-2.5 py-2 text-xs"
                                >
                                    <div className="min-w-0">
                                        <div className="flex flex-wrap items-center gap-1.5">
                                            <p className="font-semibold text-white truncate">{sku.brandName}</p>
                                            {sku.isCrossSellGap && (
                                                <span className="rounded-full border border-emerald-500/40 bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-emerald-300">
                                                    Cross-Sell Gap
                                                </span>
                                            )}
                                        </div>
                                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400 tabular-nums">
                                            {sku.revenue > 0 ? (
                                                <>
                                                    <span>{sku.units} units</span>
                                                    <span>·</span>
                                                    <span>{formatLakh(sku.revenue)} co.</span>
                                                </>
                                            ) : (
                                                <span>PTR ₹{sku.product.purchaseRate} · {sku.schemeLabel}</span>
                                            )}
                                        </div>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => handleAddToQuote(sku.product, sku.schemeLabel)}
                                        className="shrink-0 inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[10px] font-semibold text-slate-200 hover:bg-emerald-600 hover:border-emerald-500 hover:text-white transition-colors cursor-pointer"
                                    >
                                        <Plus className="h-3 w-3" />
                                        Quote
                                    </button>
                                </li>
                            ))}
                        </ul>
                    )}
                </section>
            </div>

            {/* Live Quote / Quick Order Tray & Saved Quotes */}
            {(quoteLines.length > 0 || customerQuotes.length > 0) && (
                <section className="rounded-xl border border-slate-800/90 bg-[#0e1525] overflow-hidden shadow-sm">
                    {quoteLines.length > 0 && (
                        <div className="p-4">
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
                                            className="flex items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2 text-xs"
                                        >
                                            <div className="min-w-0">
                                                <span className="font-semibold text-white">
                                                    {line.product.brandName}
                                                </span>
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

                    {customerQuotes.length > 0 && (
                        <div className="border-t border-slate-800 bg-[#0b1120] p-4">
                            <div className="flex items-center justify-between gap-2 mb-2">
                                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                                    <FileText className="h-3.5 w-3.5 text-blue-400" />
                                    Saved Quotes &amp; Marg ERP Export ({customerQuotes.length})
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
            )}
        </div>
    );
};
