import React, { useEffect, useMemo, useState } from 'react';
import {
    AlertCircle,
    Award,
    Plus,
    ShoppingBag,
    Sparkles,
    TrendingDown,
    TrendingUp,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { formatActivityRemark } from '../../lib/activityTelemetry';
import { extractOwnerTag } from '../../lib/pacingAndRouting';
import { exportQuoteForMargErpCsv } from '../../lib/templateEngine';
import * as api from '../../services/api';
import { formatINR, formatLakh } from '../crm-dashboard/format';
import {
    computeFreeStrips,
    type DrawerQuoteLine,
    InCallQuoteDrawer,
    type SlabRule,
} from './InCallQuoteDrawer';
import type {
    ClientProductIntelligenceRow,
    CompanyTopSkuRow,
    Customer,
    Invoice,
    InvoiceItem,
    Product,
    Quote,
    QuoteItem,
} from '../../types';

interface ProductIntelligenceGridProps {
    customer: Customer;
    customerInvoices: Invoice[];
}

interface ClientTopSku {
    key: string;
    brandName: string;
    packing?: string;
    units: number;
    revenue: number;
    schemeLabel: SlabRule;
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
    schemeLabel: SlabRule;
    isCrossSellGap: boolean;
    product: Product;
}

function deriveSchemeSlab(product?: Product): SlabRule {
    if (!product?.segment) return '10+1';
    if (product.segment === 'Antibiotics' || product.segment === 'Gastroenterology') return '10+1';
    if (product.segment === 'Cardiology' || product.segment === 'Diabetology') return '10+2';
    return 'Std PTR';
}

function normalizeSlabRule(raw?: string | null): SlabRule {
    if (raw === '10+2') return '10+2';
    if (raw === 'Std PTR') return 'Std PTR';
    return '10+1';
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
        addRemark,
        quotes,
        saveQuote,
        updateQuoteStatus,
    } = useApp();
    const { user, userRole } = useAuth();
    const { addToast } = useToast();

    const [quoteLines, setQuoteLines] = useState<DrawerQuoteLine[]>([]);
    const [isDrawerOpen, setIsDrawerOpen] = useState(false);
    const [isSavingQuote, setIsSavingQuote] = useState(false);
    const [dbClientRows, setDbClientRows] = useState<ClientProductIntelligenceRow[] | null>(null);
    const [dbCompanyRows, setDbCompanyRows] = useState<CompanyTopSkuRow[] | null>(null);

    useEffect(() => {
        setQuoteLines([]);
        setIsDrawerOpen(false);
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
                if (ageDays <= 90) prev.recentRevenue += amt;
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
                              schemeLabel: normalizeSlabRule(row.schemeLabel),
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
                              schemeLabel: deriveSchemeSlab(prod),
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
                              dropPct = Math.min(100, Math.max(30, Math.round((daysSinceLast / 90) * 100)));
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
                      .filter((item) => item.dropPct >= 30 || item.daysSinceLast > 30)
                      .sort((a, b) => b.dropPct - a.dropPct || b.daysSinceLast - a.daysSinceLast)
                      .slice(0, 5);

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
                              schemeLabel: normalizeSlabRule(row.schemeLabel),
                              isCrossSellGap: !clientKeys.has(row.productKey),
                              product: prod,
                          };
                      })
                      .slice(0, 5)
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
                              schemeLabel: deriveSchemeSlab(prod),
                              isCrossSellGap: !hasClientOrdered,
                              product: prod,
                          };
                      })
                      .sort((a, b) => {
                          if (b.revenue !== a.revenue) return b.revenue - a.revenue;
                          if (b.units !== a.units) return b.units - a.units;
                          return Number(b.isCrossSellGap) - Number(a.isCrossSellGap);
                      })
                      .slice(0, 5);

        return {
            clientTopSkus: topClient,
            clientDecliningSkus: decliningClient,
            companyTopSkus: topCompany,
        };
    }, [customerInvoices, allInvoices, products, productByName, dbClientRows, dbCompanyRows]);

    // Open slide-over Quote Drawer on any + Quote click
    const handleAddToQuoteAndOpen = (product: Product, slab: SlabRule) => {
        setQuoteLines((prev) => {
            const existing = prev.find((l) => l.product.id === product.id);
            if (existing) {
                return prev.map((l) =>
                    l.product.id === product.id ? { ...l, qty: l.qty + 10 } : l,
                );
            }
            return [...prev, { product, qty: 20, slab }];
        });
        setIsDrawerOpen(true);
    };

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
                freeSchemeUnits: computeFreeStrips(line.qty, line.slab),
                ptrRate: ptr,
                gstPercentage: gstPct,
                gstAmount,
                lineTotal: Math.round((sub + gstAmount) * 100) / 100,
            };
        });

    const handleCopyWhatsAppQuote = async () => {
        if (quoteLines.length === 0) return;
        const owner = extractOwnerTag(customer.tags);
        let subtotal = 0;
        let gst = 0;

        const linesText = quoteLines
            .map((l) => {
                const ptr = Number(l.product.purchaseRate) || 0;
                const gstPct = Number(l.product.gstPercentage ?? 12);
                const free = computeFreeStrips(l.qty, l.slab);
                const sub = l.qty * ptr;
                subtotal += sub;
                gst += sub * (gstPct / 100);
                return `• ${l.product.brandName} (${l.product.packing || '10x10'}): ${l.qty} Boxes${
                    free > 0 ? ` + ${free} Free` : ''
                } @ PTR ₹${ptr} [${l.slab}] = ${formatINR(Math.round(sub))}`;
            })
            .join('\n');

        const netTotal = Math.round(subtotal + gst);
        const msg = `*MADROSC PHARMA QUOTATION*\nParty: ${customer.firmName || customer.name}\n\n${linesText}\n\nSubtotal: ${formatINR(Math.round(subtotal))}\nGST: ${formatINR(Math.round(gst))}\n*Net Payable: ${formatINR(netTotal)}*\n\nReply OK to confirm dispatch.`;

        try {
            await navigator.clipboard.writeText(msg);
            await addRemark(
                customer.id,
                formatActivityRemark({
                    channel: 'WhatsApp',
                    outcome: 'QuoteSent',
                    execName: owner,
                    body: `Copied WhatsApp quote (${quoteLines.length} SKUs · Net ${formatINR(netTotal)})`,
                }),
            );
            addToast('WhatsApp quote copied & logged to Interaction History!', 'success');
        } catch (err: any) {
            addToast(err?.message || 'Could not copy quote to clipboard', 'error');
        }
    };

    const handleSaveDraftOrder = async () => {
        if (quoteLines.length === 0 || isSavingQuote) return;
        setIsSavingQuote(true);
        const owner = extractOwnerTag(customer.tags);
        try {
            const saved = await saveQuote({
                customerId: customer.id,
                createdByExec: owner,
                status: 'Draft',
                notes: 'In-call quote punched via Call Mode Quote Drawer',
                items: buildQuoteItems(),
            });
            setQuoteLines([]);
            addToast(`Saved Draft Order ${saved.quoteNo} (${formatINR(saved.totalAmount)})`, 'success');
        } catch (err: any) {
            addToast(err?.message || 'Failed to save draft order', 'error');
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

    return (
        <div className="space-y-3">
            {/* Compact Product Intelligence Header + Open Drawer trigger */}
            <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    3-Way Product &amp; Cross-Sell Intelligence (90D Cohort)
                </span>
                {(quoteLines.length > 0 || customerQuotes.length > 0) && (
                    <button
                        type="button"
                        onClick={() => setIsDrawerOpen(true)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25 cursor-pointer"
                    >
                        <ShoppingBag className="h-3.5 w-3.5" />
                        Open Quote Drawer ({quoteLines.length} Draft · {customerQuotes.length} Saved)
                    </button>
                )}
            </div>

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
                            No invoice SKUs recorded yet for this partner. Use Madrosc Bestsellers to quote.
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
                                        onClick={() => handleAddToQuoteAndOpen(sku.product, sku.schemeLabel)}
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
                            <span>No &gt;30% declining or dropped SKUs in 90d window.</span>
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
                                            handleAddToQuoteAndOpen(sku.product, deriveSchemeSlab(sku.product))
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

                {/* Card 3: MADROSC BESTSELLERS (Never truncates!) */}
                <section className="flex flex-col rounded-xl border border-slate-800/90 bg-[#0e1525] p-4 shadow-sm">
                    <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-2.5 mb-2.5">
                        <div className="flex items-center gap-1.5 min-w-0">
                            <Award className="h-4 w-4 shrink-0 text-emerald-400" />
                            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-200">
                                MADROSC BESTSELLERS
                            </h4>
                        </div>
                        <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300 shrink-0">
                            <Sparkles className="h-2.5 w-2.5" />
                            Cross-Sell
                        </span>
                    </div>

                    {companyTopSkus.length === 0 ? (
                        <p className="py-6 text-center text-xs text-slate-400">
                            Add products in Product Catalog to unlock Madrosc bestsellers.
                        </p>
                    ) : (
                        <ul className="space-y-2 flex-1">
                            {companyTopSkus.map((sku) => (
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
                                        onClick={() => handleAddToQuoteAndOpen(sku.product, sku.schemeLabel)}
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

            {/* Slide-Over In-Call Quote & Order Drawer */}
            <InCallQuoteDrawer
                isOpen={isDrawerOpen}
                onClose={() => setIsDrawerOpen(false)}
                customer={customer}
                quoteLines={quoteLines}
                customerQuotes={customerQuotes}
                userRole={userRole}
                userEmail={user?.email}
                isSaving={isSavingQuote}
                onChangeQty={(productId, qty) =>
                    setQuoteLines((prev) =>
                        prev.map((l) => (l.product.id === productId ? { ...l, qty } : l)),
                    )
                }
                onChangeSlab={(productId, slab) =>
                    setQuoteLines((prev) =>
                        prev.map((l) => (l.product.id === productId ? { ...l, slab } : l)),
                    )
                }
                onRemoveLine={(productId) =>
                    setQuoteLines((prev) => prev.filter((l) => l.product.id !== productId))
                }
                onCopyWhatsAppQuote={handleCopyWhatsAppQuote}
                onSaveDraftOrder={handleSaveDraftOrder}
                onApproveQuote={(quoteId) =>
                    void updateQuoteStatus(quoteId, 'Approved', user?.email || 'Admin').then(() =>
                        addToast('Quote approved', 'success'),
                    )
                }
                onExportMargCsv={handleMargExport}
            />
        </div>
    );
};
