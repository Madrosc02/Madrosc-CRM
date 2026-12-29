import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
    AlertCircle,
    AlertTriangle,
    CheckCircle2,
    Flame,
    Info,
    Layers,
    Plus,
    ShoppingBag,
    Sparkles,
    Stethoscope,
    TrendingDown,
    TrendingUp,
    Users,
    X,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { extractPartnerMeta } from '../../lib/partnerMetadata';
import { computePartnerTrajectory } from '../../lib/partnerTrajectory';
import { getPcdUnitEconomics, loadPcdProductOverrides } from '../../lib/pcdUnitEconomics';
import { computePartnerCrossSellRecommendations } from '../../lib/portfolioWeaponsEngine';
import {
    computeTwinPartnerMissingSkus,
    type NearExpiryBatchBuyerMatch,
} from '../../lib/workingCapitalEngine';
import {
    fetchNearExpiryBuyerMatchesFromDb,
    recordLostOrderEvent,
    type LostOrderEventInput,
} from '../../services/workingCapitalApi';
import * as api from '../../services/api';
import { formatINR, formatLakh } from '../crm-dashboard/format';
import { type DrawerQuoteLine, type SlabRule } from './InCallQuoteDrawer';
import type {
    ClientProductIntelligenceRow,
    CompanyTopSkuRow,
    Customer,
    Invoice,
    InvoiceItem,
    Product,
    Sale,
} from '../../types';

export type PitchSubTab = 'billing' | 'declining' | 'recommended';

interface ProductIntelligenceGridProps {
    customer: Customer;
    customerInvoices: Invoice[];
    customerSales?: Sale[];
    quoteLines: DrawerQuoteLine[];
    savedQuoteCount: number;
    onAddToQuote: (product: Product, slab: SlabRule) => void;
    onOpenQuoteDrawer: () => void;
}

interface UnifiedSkuRow {
    key: string;
    product: Product;
    brandName: string;
    composition: string;
    packing: string;
    segment: string;
    ptr: number;
    netRate: number;
    schemeLabel: SlabRule;
    displaySchemeTag: string;
    clinicalUses: string[];
    pitchNotes: string[];
    // Billing metrics
    units: number;
    revenue: number;
    sharePct: number;
    // Declining metrics
    dropPct: number;
    daysSinceLast: number;
    priorRevenue: number;
    statusLabel?: 'Dropped' | 'Slowing' | 'Overdue';
    // Recommended pitch metrics
    buyerCount: number;
    priorityBadge?: string;
    priorityTone?: 'emerald' | 'violet' | 'blue' | 'slate';
    isActiveSegmentSister?: boolean;
    isSeasonalOrNewLaunch?: boolean;
}

function deriveSchemeSlab(product?: Product, overrideScheme?: string): SlabRule {
    if (overrideScheme === '10+2' || overrideScheme === '10+1' || overrideScheme === 'Std PTR') {
        return overrideScheme;
    }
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
        mrp: Math.round((rate || 100) * 1.4),
        purchaseRate: rate || 100,
        packing: packing || '10x10',
        status: 'Active',
    };
}

function normalizeSegmentName(raw?: string | null): string {
    const s = (raw || '').trim();
    return s || 'General';
}

interface FloatingUsesButtonProps {
    brandName: string;
    segment: string;
    composition: string;
    packing: string;
    ptr: number;
    netRate: number;
    schemeLabel: string;
    clinicalUses: string[];
    pitchNotes: string[];
}

const FloatingUsesButton: React.FC<FloatingUsesButtonProps> = ({
    brandName,
    segment,
    composition,
    packing,
    ptr,
    netRate,
    schemeLabel,
    clinicalUses,
    pitchNotes,
}) => {
    const triggerRef = useRef<HTMLButtonElement>(null);
    const [openMode, setOpenMode] = useState<'closed' | 'hover' | 'pinned'>('closed');
    const [coords, setCoords] = useState<{ top: number; left: number; placeAbove: boolean }>({
        top: 0,
        left: 0,
        placeAbove: true,
    });

    const isOpen = openMode !== 'closed';

    const updatePosition = () => {
        const el = triggerRef.current;
        if (!el || typeof window === 'undefined') return;
        const rect = el.getBoundingClientRect();
        const popoverWidth = 320;
        const estimatedHeight = 230;
        const placeAbove = rect.top > estimatedHeight + 16;
        const rawLeft = rect.left + rect.width / 2 - popoverWidth / 2;
        const clampedLeft = Math.max(12, Math.min(rawLeft, window.innerWidth - popoverWidth - 12));
        const top = placeAbove ? rect.top - 10 : rect.bottom + 10;
        setCoords({ top, left: clampedLeft, placeAbove });
    };

    useEffect(() => {
        if (!isOpen) return;
        updatePosition();
        const handleWindowUpdate = () => {
            if (openMode === 'pinned') updatePosition();
            else setOpenMode('closed');
        };
        const handleKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') setOpenMode('closed');
        };
        const handleClickOutside = (e: MouseEvent) => {
            if (triggerRef.current && !triggerRef.current.contains(e.target as Node)) {
                setOpenMode('closed');
            }
        };
        window.addEventListener('scroll', handleWindowUpdate, true);
        window.addEventListener('resize', handleWindowUpdate);
        window.addEventListener('keydown', handleKey);
        document.addEventListener('mousedown', handleClickOutside);
        return () => {
            window.removeEventListener('scroll', handleWindowUpdate, true);
            window.removeEventListener('resize', handleWindowUpdate);
            window.removeEventListener('keydown', handleKey);
            document.removeEventListener('mousedown', handleClickOutside);
        };
    }, [isOpen, openMode]);

    return (
        <>
            <button
                ref={triggerRef}
                type="button"
                onMouseEnter={() => {
                    updatePosition();
                    if (openMode !== 'pinned') setOpenMode('hover');
                }}
                onMouseLeave={() => {
                    if (openMode === 'hover') setOpenMode('closed');
                }}
                onClick={(e) => {
                    e.stopPropagation();
                    updatePosition();
                    setOpenMode((prev) => (prev === 'pinned' ? 'closed' : 'pinned'));
                }}
                aria-expanded={isOpen}
                aria-label={`View clinical uses and pitch points for ${brandName}`}
                className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    isOpen
                        ? 'border-indigo-400 bg-indigo-600 text-white'
                        : 'border-indigo-500/30 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-500/20'
                }`}
            >
                <Info className="h-3.5 w-3.5 shrink-0" />
                <span>Uses</span>
            </button>

            {isOpen &&
                typeof document !== 'undefined' &&
                createPortal(
                    <div
                        role="dialog"
                        aria-label={`${brandName} clinical uses and pitch points`}
                        style={{
                            position: 'fixed',
                            left: `${coords.left}px`,
                            top: `${coords.top}px`,
                            transform: coords.placeAbove ? 'translateY(-100%)' : 'translateY(0)',
                            zIndex: 9999,
                        }}
                        onMouseEnter={() => {
                            if (openMode !== 'pinned') setOpenMode('hover');
                        }}
                        onMouseLeave={() => {
                            if (openMode === 'hover') setOpenMode('closed');
                        }}
                        className="w-80 rounded-xl border border-slate-700 bg-[#0B1528] p-3.5 text-slate-100 shadow-2xl ring-1 ring-white/10"
                    >
                        <div className="flex items-start justify-between gap-2 border-b border-slate-700/80 pb-2">
                            <div className="min-w-0">
                                <p className="text-xs font-bold text-white truncate">{brandName}</p>
                                <p className="text-[11px] text-sky-300 truncate">
                                    {segment} · {packing}
                                </p>
                            </div>
                            {openMode === 'pinned' && (
                                <button
                                    type="button"
                                    onClick={() => setOpenMode('closed')}
                                    aria-label="Close clinical uses popover"
                                    className="rounded p-0.5 text-slate-400 hover:bg-slate-800 hover:text-white cursor-pointer"
                                >
                                    <X className="h-3.5 w-3.5" />
                                </button>
                            )}
                        </div>

                        <div className="mt-2.5 space-y-2 text-[11px]">
                            <div>
                                <p className="inline-flex items-center gap-1 font-bold uppercase tracking-wider text-indigo-300 text-[10px]">
                                    <Stethoscope className="h-3 w-3" />
                                    Clinical Indications / Uses
                                </p>
                                <ul className="mt-1 list-disc space-y-1 pl-4 text-slate-200 leading-snug">
                                    {clinicalUses.slice(0, 3).map((use, idx) => (
                                        <li key={idx}>{use}</li>
                                    ))}
                                </ul>
                            </div>

                            <div className="rounded-lg border border-slate-700/80 bg-slate-900/90 p-2 space-y-1">
                                <p className="font-bold uppercase tracking-wider text-emerald-300 text-[10px]">
                                    Key Pitch Points
                                </p>
                                <p className="text-slate-300 leading-snug">{composition}</p>
                                <p className="font-mono text-[11px] text-white">
                                    Rate {formatINR(ptr)} · Net {formatINR(netRate)} · Scheme {schemeLabel}
                                </p>
                                {pitchNotes.slice(0, 2).map((note, idx) => (
                                    <p key={idx} className="text-amber-200 leading-snug">
                                        • {note}
                                    </p>
                                ))}
                            </div>
                        </div>
                    </div>,
                    document.body,
                )}
        </>
    );
};

export const ProductIntelligenceGrid: React.FC<ProductIntelligenceGridProps> = ({
    customer,
    customerInvoices,
    customerSales = [],
    quoteLines,
    savedQuoteCount,
    onAddToQuote,
    onOpenQuoteDrawer,
}) => {
    const { isDemoMode, products, invoices: allInvoices, customers: allCustomers } = useApp();
    const { userDisplayName } = useAuth();
    const { addToast } = useToast();

    const [activeTab, setActiveTab] = useState<PitchSubTab>('billing');
    const [selectedSegment, setSelectedSegment] = useState<string | null>(null);
    const [dbClientRows, setDbClientRows] = useState<ClientProductIntelligenceRow[] | null>(null);
    const [dbCompanyRows, setDbCompanyRows] = useState<CompanyTopSkuRow[] | null>(null);
    const [nearExpiryMatches, setNearExpiryMatches] = useState<NearExpiryBatchBuyerMatch[]>([]);
    const [showTwinPanel, setShowTwinPanel] = useState(true);
    const [stockoutModalOpen, setStockoutModalOpen] = useState(false);
    const [stockoutBrand, setStockoutBrand] = useState('');
    const [stockoutProductId, setStockoutProductId] = useState<string>('');
    const [stockoutRate, setStockoutRate] = useState<number>(0);
    const [stockoutReason, setStockoutReason] =
        useState<LostOrderEventInput['reasonCode']>('out_of_stock');
    const [stockoutBoxes, setStockoutBoxes] = useState('20');
    const [stockoutNotes, setStockoutNotes] = useState('');
    const [savingStockout, setSavingStockout] = useState(false);

    useEffect(() => {
        let active = true;
        void fetchNearExpiryBuyerMatchesFromDb(12, isDemoMode).then((rows) => {
            if (active) setNearExpiryMatches(rows);
        });
        return () => {
            active = false;
        };
    }, [isDemoMode, customer.id]);

    const twinMissingSkus = useMemo(
        () =>
            computeTwinPartnerMissingSkus({
                targetCustomer: customer,
                allCustomers,
                allInvoices,
                products,
                limit: 4,
            }),
        [customer, allCustomers, allInvoices, products],
    );

    const partyNearExpiryPushes = useMemo(() => {
        const direct = nearExpiryMatches.filter((m) =>
            m.matchedBuyers.some((b) => b.customerId === customer.id),
        );
        const list = direct.length > 0 ? direct : nearExpiryMatches.slice(0, 3);
        return list.slice(0, 4);
    }, [nearExpiryMatches, customer.id]);

    const trajectory = useMemo(
        () => computePartnerTrajectory(customer, customerSales, new Date()),
        [customer, customerSales],
    );

    useEffect(() => {
        setSelectedSegment(null);
        setActiveTab('billing');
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

    const overrides = useMemo(() => loadPcdProductOverrides(), [products.length]);

    const productByName = useMemo(() => {
        const map = new Map<string, Product>();
        products.forEach((p) => {
            if (p.brandName) map.set(p.brandName.trim().toLowerCase(), p);
        });
        return map;
    }, [products]);

    const quoteQtyByProductId = useMemo(() => {
        const map = new Map<string, number>();
        quoteLines.forEach((l) => map.set(l.product.id, l.qty));
        return map;
    }, [quoteLines]);

    const {
        billingRows,
        decliningRows,
        recommendedRows,
        activeSegments,
        untappedSegments,
    } = useMemo(() => {
        const nowMs = Date.now();
        const DAY_MS = 1000 * 60 * 60 * 24;
        const earlyCycleThreshold = Math.max(25, Math.round(trajectory.avgReorderCycleDays * 1.3));
        const partnerMeta = extractPartnerMeta(customer);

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

        const buildBillingRow = (params: {
            key: string;
            prod: Product;
            units: number;
            revenue: number;
            sharePct: number;
            schemeOverride?: string | null;
        }): UnifiedSkuRow => {
            const econ = getPcdUnitEconomics(params.prod, params.units / 3, overrides);
            const slab = params.schemeOverride
                ? normalizeSlabRule(params.schemeOverride)
                : deriveSchemeSlab(params.prod, econ.schemeLabel);
            return {
                key: params.key,
                product: params.prod,
                brandName: params.prod.brandName,
                composition: params.prod.composition || 'PCD Formulation',
                packing: params.prod.packing || '10x10',
                segment: normalizeSegmentName(params.prod.segment),
                ptr: econ.ptr,
                netRate: econ.netPcdRate,
                schemeLabel: slab,
                displaySchemeTag: econ.schemeLabel || slab,
                clinicalUses: econ.clinicalUses,
                pitchNotes: [
                    `Active volume: ${params.units} boxes (${formatINR(params.revenue)})`,
                    econ.lifecycleTag !== 'Standard' ? `${econ.lifecycleTag} priority SKU` : '',
                ].filter(Boolean),
                units: params.units,
                revenue: params.revenue,
                sharePct: params.sharePct,
                dropPct: 0,
                daysSinceLast: 0,
                priorRevenue: 0,
                buyerCount: 0,
            };
        };

        const rawClientList =
            dbClientRows && dbClientRows.length > 0
                ? dbClientRows.map((row) => {
                      const prod =
                          productByName.get(row.productKey) ||
                          synthesizeFallbackProduct(row.brandName, row.ptrRate, row.packing || undefined);
                      const rev = row.revenue90d > 0 ? row.revenue90d : row.totalRevenue;
                      const units = row.units90d > 0 ? row.units90d : row.totalUnits;
                      return {
                          key: row.productKey,
                          prod,
                          units,
                          revenue: rev,
                          schemeOverride: row.schemeLabel,
                      };
                  })
                : Array.from(clientStats.entries()).map(([key, st]) => {
                      const prod =
                          productByName.get(key) ||
                          synthesizeFallbackProduct(st.brandName, st.lastRate, st.packing);
                      return {
                          key,
                          prod,
                          units: st.units,
                          revenue: st.revenue,
                          schemeOverride: null,
                      };
                  });

        rawClientList.sort((a, b) => b.revenue - a.revenue || b.units - a.units);
        const totalClientRev = rawClientList.reduce((s, r) => s + r.revenue, 0) || 1;
        const billing: UnifiedSkuRow[] = rawClientList.map((r) =>
            buildBillingRow({
                ...r,
                sharePct: Math.min(100, Math.round((r.revenue / totalClientRev) * 100)),
            }),
        );

        // Declining / Watchlist SKUs
        const declining: UnifiedSkuRow[] =
            dbClientRows && dbClientRows.length > 0
                ? dbClientRows
                      .filter(
                          (r) =>
                              r.isDeclining ||
                              r.deltaPct <= -25 ||
                              (r.daysSinceLastOrder !== null && r.daysSinceLastOrder >= earlyCycleThreshold),
                      )
                      .map((row) => {
                          const prod =
                              productByName.get(row.productKey) ||
                              synthesizeFallbackProduct(row.brandName, row.ptrRate, row.packing || undefined);
                          const econ = getPcdUnitEconomics(prod, 0, overrides);
                          const rowDays = row.daysSinceLastOrder ?? 0;
                          const dropPct =
                              Math.abs(Math.min(0, Math.round(row.deltaPct))) ||
                              (row.daysSinceLastOrder !== null
                                  ? Math.min(100, Math.max(25, Math.round((rowDays / 90) * 100)))
                                  : 0);
                          const statusLabel: UnifiedSkuRow['statusLabel'] =
                              dropPct >= 60 ? 'Dropped' : dropPct >= 30 ? 'Slowing' : 'Overdue';
                          const slab = deriveSchemeSlab(prod, econ.schemeLabel);
                          return {
                              key: `dec-${row.productKey}`,
                              product: prod,
                              brandName: prod.brandName,
                              composition: prod.composition || 'PCD Formulation',
                              packing: prod.packing || row.packing || '10x10',
                              segment: normalizeSegmentName(prod.segment),
                              ptr: econ.ptr,
                              netRate: econ.netPcdRate,
                              schemeLabel: slab,
                              displaySchemeTag: econ.schemeLabel || slab,
                              clinicalUses: econ.clinicalUses,
                              pitchNotes: [
                                  row.daysSinceLastOrder === null
                                      ? `Down ${dropPct}% · Never billed`
                                      : `Down ${dropPct}% · Last billed ${rowDays}d ago`,
                                  `Prior 90D volume ${formatLakh(row.revenuePrior90d || row.totalRevenue)}`,
                              ],
                              units: row.units90d || row.totalUnits,
                              revenue: row.revenue90d || row.totalRevenue,
                              sharePct: 0,
                              dropPct,
                              daysSinceLast: rowDays,
                              priorRevenue: row.revenuePrior90d || row.totalRevenue,
                              statusLabel,
                              buyerCount: 0,
                          };
                      })
                      .sort((a, b) => b.dropPct - a.dropPct || b.daysSinceLast - a.daysSinceLast)
                : Array.from(clientStats.entries())
                      .map(([key, st]) => {
                          const daysSinceLast =
                              st.lastDateMs > 0 ? Math.max(0, Math.floor((nowMs - st.lastDateMs) / DAY_MS)) : 0;
                          let dropPct = 0;
                          if (st.priorRevenue > 0 && st.recentRevenue < st.priorRevenue) {
                              dropPct = Math.round(((st.priorRevenue - st.recentRevenue) / st.priorRevenue) * 100);
                          } else if (daysSinceLast >= earlyCycleThreshold) {
                              dropPct = Math.min(100, Math.max(25, Math.round((daysSinceLast / 90) * 100)));
                          }
                          const prod =
                              productByName.get(key) ||
                              synthesizeFallbackProduct(st.brandName, st.lastRate, st.packing);
                          const econ = getPcdUnitEconomics(prod, 0, overrides);
                          const statusLabel: UnifiedSkuRow['statusLabel'] =
                              dropPct >= 60 ? 'Dropped' : dropPct >= 30 ? 'Slowing' : 'Overdue';
                          const slab = deriveSchemeSlab(prod, econ.schemeLabel);
                          return {
                              key: `dec-${key}`,
                              product: prod,
                              brandName: prod.brandName,
                              composition: prod.composition || 'PCD Formulation',
                              packing: prod.packing || st.packing || '10x10',
                              segment: normalizeSegmentName(prod.segment),
                              ptr: econ.ptr,
                              netRate: econ.netPcdRate,
                              schemeLabel: slab,
                              displaySchemeTag: econ.schemeLabel || slab,
                              clinicalUses: econ.clinicalUses,
                              pitchNotes: [
                                  `Down ${dropPct}% · Last billed ${daysSinceLast}d ago`,
                                  `Prior volume ${formatLakh(st.priorRevenue || st.revenue)}`,
                              ],
                              units: st.units,
                              revenue: st.revenue,
                              sharePct: 0,
                              dropPct,
                              daysSinceLast,
                              priorRevenue: st.priorRevenue || st.revenue,
                              statusLabel,
                              buyerCount: 0,
                          };
                      })
                      .filter((item) => item.dropPct >= 25 || item.daysSinceLast >= earlyCycleThreshold)
                      .sort((a, b) => b.dropPct - a.dropPct || b.daysSinceLast - a.daysSinceLast);

        // Segment Penetration & Pitch Bar computation
        const segmentRevenueMap = new Map<string, number>();
        for (const row of billing) {
            segmentRevenueMap.set(row.segment, (segmentRevenueMap.get(row.segment) || 0) + row.revenue);
        }
        // Fallback if partner has contracted divisions in metadata but 0 line-item invoice rows
        if (segmentRevenueMap.size === 0 && partnerMeta.coveredDivisions.length > 0) {
            const equalShare = Math.max(1, Math.round(100 / partnerMeta.coveredDivisions.length));
            partnerMeta.coveredDivisions.forEach((div) => segmentRevenueMap.set(div, equalShare));
        }

        const totalSegRev = Array.from(segmentRevenueMap.values()).reduce((s, v) => s + v, 0) || 1;
        const activeSegList = Array.from(segmentRevenueMap.entries())
            .map(([segment, rev]) => ({
                segment,
                sharePct: Math.max(1, Math.round((rev / totalSegRev) * 100)),
            }))
            .sort((a, b) => b.sharePct - a.sharePct);

        const activeSegLower = new Set(activeSegList.map((s) => s.segment.toLowerCase()));
        const allCatalogSegments = Array.from(
            new Set(
                products
                    .filter((p) => p.status !== 'Inactive')
                    .map((p) => normalizeSegmentName(p.segment)),
            ),
        );
        const untappedSegList = allCatalogSegments.filter(
            (seg) => !activeSegLower.has(seg.toLowerCase()),
        );

        // Company buyer stats for Recommended Segment Pitches
        const buyerCountByBrandKey = new Map<string, number>();
        if (dbCompanyRows && dbCompanyRows.length > 0) {
            dbCompanyRows.forEach((r) => buyerCountByBrandKey.set(r.productKey, r.buyerCount));
        } else {
            const buyersMap = new Map<string, Set<string>>();
            (allInvoices as Invoice[]).forEach((inv) => {
                (inv.items || []).forEach((item: InvoiceItem) => {
                    const key = (item.productName || '').trim().toLowerCase();
                    if (!key || !inv.customerId) return;
                    const set = buyersMap.get(key) || new Set<string>();
                    set.add(inv.customerId);
                    buyersMap.set(key, set);
                });
            });
            buyersMap.forEach((set, key) => buyerCountByBrandKey.set(key, set.size));
        }

        // Recommended Segment Pitches (sister SKUs in active segments + seasonal/new launches + untapped segment SKUs)
        const crossSellRecs = computePartnerCrossSellRecommendations({
            customer,
            customerInvoices,
            products,
        });
        const recByProdId = new Map(crossSellRecs.map((r) => [r.product.id, r]));

        const billedKeys = new Set(billing.map((b) => (b.brandName || '').trim().toLowerCase()).filter(Boolean));
        const unbilledCatalog = products.filter(
            (p) => p.status !== 'Inactive' && !billedKeys.has((p.brandName || '').trim().toLowerCase()),
        );

        const scoredRecommended = unbilledCatalog.map((prod) => {
            const rec = recByProdId.get(prod.id);
            const econ = getPcdUnitEconomics(prod, 0, overrides);
            const seg = normalizeSegmentName(prod.segment);
            const isActiveSister =
                rec?.isSameSegmentSister ||
                activeSegLower.has(seg.toLowerCase()) ||
                Array.from(activeSegLower).some(
                    (as) =>
                        ((as.includes('cardio') || as.includes('diab')) &&
                            (seg.toLowerCase().includes('cardio') || seg.toLowerCase().includes('diab'))) ||
                        seg.toLowerCase().includes(as) ||
                        as.includes(seg.toLowerCase()),
                );
            const isSeasonalOrNew =
                rec?.isSeasonalOrNewLaunch ||
                econ.lifecycleTag === 'Seasonal Peak' ||
                econ.lifecycleTag === 'New Launch';

            const slab = rec
                ? normalizeSlabRule(
                      rec.confidentialTrialScheme.includes('10+2')
                          ? '10+2'
                          : rec.confidentialTrialScheme.includes('10+1')
                            ? '10+1'
                            : econ.schemeLabel,
                  )
                : deriveSchemeSlab(prod, econ.schemeLabel);

            const priorityBadge = isActiveSister
                ? `Active ${seg} Sister SKU`
                : isSeasonalOrNew
                  ? econ.lifecycleTag
                  : 'Untapped Segment';
            const priorityTone: UnifiedSkuRow['priorityTone'] = isActiveSister
                ? 'emerald'
                : isSeasonalOrNew
                  ? 'violet'
                  : 'blue';

            const score = (isActiveSister ? 60 : 0) + (isSeasonalOrNew ? 30 : 0) + (rec ? 20 : 0);
            const buyerCount = buyerCountByBrandKey.get((prod.brandName || '').trim().toLowerCase()) || 0;

            return {
                score,
                row: {
                    key: `rec-${prod.id}`,
                    product: prod,
                    brandName: prod.brandName,
                    composition: prod.composition || 'PCD Formulation',
                    packing: prod.packing || '10x10',
                    segment: seg,
                    ptr: econ.ptr,
                    netRate: econ.netPcdRate,
                    schemeLabel: slab,
                    displaySchemeTag: rec
                        ? rec.confidentialTrialScheme.replace(' (Confidential)', '')
                        : econ.schemeLabel || slab,
                    clinicalUses: rec?.clinicalUses || econ.clinicalUses,
                    pitchNotes: [
                        rec ? rec.trialPitchScript : '',
                        buyerCount > 0 ? `Ordered by ${buyerCount} peer franchise partners` : 'High-margin catalog launch',
                    ].filter(Boolean),
                    units: 0,
                    revenue: 0,
                    sharePct: 0,
                    dropPct: 0,
                    daysSinceLast: 0,
                    priorRevenue: 0,
                    buyerCount,
                    priorityBadge,
                    priorityTone,
                    isActiveSegmentSister: isActiveSister,
                    isSeasonalOrNewLaunch: isSeasonalOrNew,
                } as UnifiedSkuRow,
            };
        });

        scoredRecommended.sort(
            (a, b) =>
                b.score - a.score ||
                b.row.buyerCount - a.row.buyerCount ||
                a.row.brandName.localeCompare(b.row.brandName),
        );

        return {
            billingRows: billing,
            decliningRows: declining,
            recommendedRows: scoredRecommended.map((s) => s.row),
            activeSegments: activeSegList,
            untappedSegments: untappedSegList,
        };
    }, [
        customer,
        customerInvoices,
        allInvoices,
        products,
        productByName,
        dbClientRows,
        dbCompanyRows,
        trajectory.avgReorderCycleDays,
        overrides,
    ]);

    const visibleRows = useMemo(() => {
        const base =
            activeTab === 'billing'
                ? billingRows
                : activeTab === 'declining'
                  ? decliningRows
                  : recommendedRows;
        if (!selectedSegment) return base;
        return base.filter((r) => r.segment.toLowerCase() === selectedSegment.toLowerCase());
    }, [activeTab, billingRows, decliningRows, recommendedRows, selectedSegment]);

    const handleClickActiveSegment = (seg: string) => {
        setSelectedSegment((prev) => (prev === seg ? null : seg));
    };

    const handleClickUntappedSegment = (seg: string) => {
        setActiveTab('recommended');
        setSelectedSegment((prev) => (prev === seg ? null : seg));
    };

    const PRIORITY_PILL_CLASSES: Record<NonNullable<UnifiedSkuRow['priorityTone']>, string> = {
        emerald:
            'border-emerald-500/35 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
        violet:
            'border-violet-500/35 bg-violet-500/15 text-violet-700 dark:text-violet-300',
        blue: 'border-blue-500/35 bg-blue-500/15 text-blue-700 dark:text-blue-300',
        slate: 'border-border bg-muted text-muted-foreground',
    };

    return (
        <section
            aria-label="Client Billing and Pitch Intelligence"
            className="rounded-xl border border-border bg-card shadow-sm overflow-hidden"
        >
            {/* Spacious Header */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-muted/35 px-4 py-3 md:px-5">
                <div className="flex items-center gap-2.5 min-w-0">
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-500/15 text-indigo-600 dark:text-indigo-300">
                        <Layers className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                        <h3 className="text-sm font-bold text-foreground">
                            Client Billing &amp; Pitch Intelligence
                        </h3>
                        <p className="text-[11px] text-muted-foreground truncate">
                            Active billed SKUs, reorder watchlist &amp; segment-aware cross-sell pitches for{' '}
                            {customer.firmName || customer.name}
                        </p>
                    </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                        type="button"
                        onClick={() => {
                            setStockoutBrand('');
                            setStockoutProductId('');
                            setStockoutRate(0);
                            setStockoutReason('out_of_stock');
                            setStockoutModalOpen(true);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-amber-400/50 bg-amber-500/10 px-2.5 py-1.5 text-xs font-semibold text-amber-800 dark:text-amber-300 hover:bg-amber-500/20 cursor-pointer"
                    >
                        <AlertTriangle className="h-3.5 w-3.5" />
                        Log Stockout
                    </button>
                    {(quoteLines.length > 0 || savedQuoteCount > 0) && (
                        <button
                            type="button"
                            onClick={onOpenQuoteDrawer}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/25 cursor-pointer shrink-0"
                        >
                            <ShoppingBag className="h-3.5 w-3.5" />
                            Quote Drawer ({quoteLines.length} Live · {savedQuoteCount} Saved)
                        </button>
                    )}
                </div>
            </div>

            {/* Twin-Partner Missing SKUs & Near-Expiry Push Radar (Rate & MRP Only) */}
            {(twinMissingSkus.length > 0 || partyNearExpiryPushes.length > 0) && (
                <div className="border-b border-border bg-indigo-50/40 dark:bg-indigo-950/20 px-4 py-2.5 md:px-5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-[10.5px] font-extrabold uppercase tracking-wider text-indigo-800 dark:text-indigo-200">
                            <Users className="h-3.5 w-3.5" />
                            <span>
                                Call Mode Alpha ({twinMissingSkus.length} Twin Gaps · {partyNearExpiryPushes.length} Near-Expiry Pushes)
                            </span>
                        </div>
                        <button
                            type="button"
                            onClick={() => setShowTwinPanel((v) => !v)}
                            className="text-[10.5px] font-semibold text-indigo-700 dark:text-indigo-300 hover:underline cursor-pointer"
                        >
                            {showTwinPanel ? 'Minimize' : 'Expand'}
                        </button>
                    </div>
                    {showTwinPanel && (
                        <div className="grid grid-cols-1 xl:grid-cols-2 gap-2.5">
                            {twinMissingSkus.length > 0 && (
                                <div className="rounded-lg border border-indigo-200/80 dark:border-indigo-800/60 bg-card p-2.5 space-y-1.5">
                                    <div className="text-[10px] font-bold uppercase tracking-wider text-indigo-700 dark:text-indigo-300 flex items-center gap-1">
                                        <Users className="h-3 w-3" /> Twin-Partner Fast-Moving Gaps
                                    </div>
                                    <div className="flex flex-wrap gap-1.5">
                                        {twinMissingSkus.map((t) => (
                                            <button
                                                key={t.product.id}
                                                type="button"
                                                title={`${t.pitchLine} Rate ${formatINR(t.rate)} · MRP ${formatINR(t.mrp)}`}
                                                onClick={() => onAddToQuote(t.product, '10+1')}
                                                className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50/60 dark:bg-indigo-950/40 px-2.5 py-1 text-[11px] font-semibold text-foreground hover:border-indigo-500 cursor-pointer"
                                            >
                                                <Plus className="h-3 w-3 text-indigo-600" />
                                                <span>{t.product.brandName}</span>
                                                <span className="text-[10px] font-mono text-muted-foreground tabular-nums">
                                                    {t.peerCount}/{t.peerBuyersTotal} peers · Rate {formatINR(t.rate)}
                                                </span>
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            )}

                            {partyNearExpiryPushes.length > 0 && (
                                <div className="rounded-lg border border-amber-300/80 dark:border-amber-800/60 bg-card p-2.5 space-y-1.5">
                                    <div className="text-[10px] font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300 flex items-center gap-1">
                                        <Flame className="h-3 w-3" /> Near-Expiry Liquidation Push (&lt;12m · Rate &amp; MRP Only)
                                    </div>
                                    <div className="flex flex-wrap gap-1.5">
                                        {partyNearExpiryPushes.map((m) => {
                                            const matchedProd = productByName.get(m.brandName.trim().toLowerCase());
                                            const isExactBuyer = m.matchedBuyers.some((b) => b.customerId === customer.id);
                                            return (
                                                <button
                                                    key={`${m.productId}-${m.batchNo}`}
                                                    type="button"
                                                    onClick={() => {
                                                        if (matchedProd) {
                                                            onAddToQuote(matchedProd, '10+2');
                                                        } else {
                                                            addToast(
                                                                `${m.brandName} Batch ${m.batchNo} (${m.qtyAvailable} left, Scheme ${m.suggestedScheme}) — quote from Proforma if custom.`,
                                                                'info',
                                                            );
                                                        }
                                                    }}
                                                    className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 dark:border-amber-700 bg-amber-50/70 dark:bg-amber-950/40 px-2.5 py-1 text-[11px] font-semibold text-foreground hover:border-amber-500 cursor-pointer"
                                                >
                                                    <Plus className="h-3 w-3 text-amber-600" />
                                                    <span>{m.brandName}</span>
                                                    <span className="font-mono text-[10px] text-amber-800 dark:text-amber-300 tabular-nums">
                                                        {Math.max(1, Math.round(m.daysToExpiry / 30))}m · {m.qtyAvailable}u · Rate {formatINR(m.rate)} · MRP {formatINR(m.mrp)} · {m.suggestedScheme}
                                                        {isExactBuyer ? ' ★Buyer' : ''}
                                                    </span>
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}
                        </div>
                    )}
                </div>
            )}

            {/* Segment Penetration & Pitch Bar */}
            <div className="border-b border-border bg-slate-50/70 dark:bg-slate-900/50 px-4 py-3 md:px-5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                        Segment Penetration &amp; Pitch Bar
                    </span>
                    {selectedSegment && (
                        <button
                            type="button"
                            onClick={() => setSelectedSegment(null)}
                            className="inline-flex items-center gap-1 rounded-full border border-primary/40 bg-primary/10 px-2.5 py-0.5 text-[11px] font-semibold text-primary hover:bg-primary/20 cursor-pointer"
                        >
                            Filtered: {selectedSegment}
                            <X className="h-3 w-3" />
                        </button>
                    )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                    {activeSegments.length > 0 ? (
                        activeSegments.map((seg) => {
                            const isSelected = selectedSegment?.toLowerCase() === seg.segment.toLowerCase();
                            return (
                                <button
                                    key={`active-${seg.segment}`}
                                    type="button"
                                    onClick={() => handleClickActiveSegment(seg.segment)}
                                    title={`Active segment (${seg.sharePct}% share) — click to filter`}
                                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                                        isSelected
                                            ? 'border-emerald-600 bg-emerald-600 text-white'
                                            : 'border-emerald-500/35 bg-emerald-500/12 text-emerald-800 dark:text-emerald-200 hover:bg-emerald-500/20'
                                    }`}
                                >
                                    <CheckCircle2 className="h-3 w-3 shrink-0" />
                                    <span>{seg.segment}</span>
                                    <span
                                        className={`rounded px-1 text-[10px] font-bold tabular-nums ${
                                            isSelected
                                                ? 'bg-white/20 text-white'
                                                : 'bg-emerald-500/15 text-emerald-900 dark:text-emerald-100'
                                        }`}
                                    >
                                        {seg.sharePct}%
                                    </span>
                                </button>
                            );
                        })
                    ) : (
                        <span className="text-[11px] text-muted-foreground">
                            No active billed segments yet
                        </span>
                    )}

                    {untappedSegments.length > 0 && (
                        <span className="mx-1 text-border hidden sm:inline">|</span>
                    )}

                    {untappedSegments.map((seg) => {
                        const isSelected = selectedSegment?.toLowerCase() === seg.toLowerCase();
                        return (
                            <button
                                key={`untapped-${seg}`}
                                type="button"
                                onClick={() => handleClickUntappedSegment(seg)}
                                title={`Untapped segment — click to pitch ${seg} SKUs`}
                                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                                    isSelected
                                        ? 'border-amber-600 bg-amber-600 text-white'
                                        : 'border-dashed border-amber-500/50 bg-amber-500/10 text-amber-800 dark:text-amber-200 hover:border-blue-500/50 hover:bg-blue-500/10 hover:text-blue-700 dark:hover:text-blue-200'
                                }`}
                            >
                                <Plus className="h-3 w-3 shrink-0" />
                                <span>{seg}</span>
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* Clean Sub-Tabs */}
            <div
                role="tablist"
                aria-label="SKU intelligence views"
                className="flex flex-wrap items-center gap-1.5 border-b border-border px-4 py-2.5 md:px-5"
            >
                <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'billing'}
                    onClick={() => setActiveTab('billing')}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                        activeTab === 'billing'
                            ? 'bg-foreground text-card'
                            : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                    }`}
                >
                    <TrendingUp className="h-3.5 w-3.5" />
                    Client Billing SKUs
                    <span
                        className={`rounded px-1.5 py-0.2 text-[10px] font-bold tabular-nums ${
                            activeTab === 'billing'
                                ? 'bg-card/20 text-card'
                                : 'bg-muted text-muted-foreground'
                        }`}
                    >
                        {billingRows.length}
                    </span>
                </button>

                <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'declining'}
                    onClick={() => setActiveTab('declining')}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                        activeTab === 'declining'
                            ? 'bg-foreground text-card'
                            : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                    }`}
                >
                    <TrendingDown className="h-3.5 w-3.5" />
                    Declining / Watchlist
                    <span
                        className={`rounded px-1.5 py-0.2 text-[10px] font-bold tabular-nums ${
                            activeTab === 'declining'
                                ? 'bg-card/20 text-card'
                                : decliningRows.length > 0
                                  ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                  : 'bg-muted text-muted-foreground'
                        }`}
                    >
                        {decliningRows.length}
                    </span>
                </button>

                <button
                    type="button"
                    role="tab"
                    aria-selected={activeTab === 'recommended'}
                    onClick={() => setActiveTab('recommended')}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                        activeTab === 'recommended'
                            ? 'bg-foreground text-card'
                            : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                    }`}
                >
                    <Sparkles className="h-3.5 w-3.5" />
                    Recommended Segment Pitches
                    <span
                        className={`rounded px-1.5 py-0.2 text-[10px] font-bold tabular-nums ${
                            activeTab === 'recommended'
                                ? 'bg-card/20 text-card'
                                : 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300'
                        }`}
                    >
                        {recommendedRows.length}
                    </span>
                </button>
            </div>

            {/* Spacious Full-Width SKU Rows */}
            {visibleRows.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-2 px-6 py-10 text-center">
                    {activeTab === 'declining' && !selectedSegment ? (
                        <>
                            <CheckCircle2 className="h-6 w-6 text-emerald-500" />
                            <p className="text-sm font-semibold text-foreground">
                                Zero declining or overdue SKUs
                            </p>
                            <p className="text-xs text-muted-foreground">
                                All billed SKUs for {customer.firmName || customer.name} are ordering on cycle.
                            </p>
                        </>
                    ) : (
                        <>
                            <AlertCircle className="h-6 w-6 text-muted-foreground" />
                            <p className="text-sm font-semibold text-foreground">
                                {selectedSegment
                                    ? `No SKUs in ${selectedSegment} under this tab`
                                    : activeTab === 'billing'
                                      ? 'No invoice SKUs billed yet for this partner'
                                      : 'All active catalog SKUs are already billed by this partner'}
                            </p>
                            {selectedSegment && (
                                <button
                                    type="button"
                                    onClick={() => setSelectedSegment(null)}
                                    className="mt-1 rounded-md border border-border bg-card px-3 py-1 text-xs font-medium text-foreground hover:bg-muted cursor-pointer"
                                >
                                    Show all segments
                                </button>
                            )}
                        </>
                    )}
                </div>
            ) : (
                <div className="divide-y divide-border max-h-[440px] overflow-y-auto">
                    {visibleRows.map((row, idx) => {
                        const inQuoteQty = quoteQtyByProductId.get(row.product.id) || 0;

                        return (
                            <div
                                key={row.key}
                                className="flex flex-col gap-3 px-4 py-3.5 md:px-5 lg:flex-row lg:items-center lg:justify-between hover:bg-muted/25 transition-colors"
                            >
                                {/* Brand Name, Generic Composition, Pack Size & Badges */}
                                <div className="min-w-0 flex-1 space-y-1">
                                    <div className="flex flex-wrap items-center gap-2">
                                        {activeTab === 'billing' && (
                                            <span
                                                className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-[10px] font-bold tabular-nums ${
                                                    idx === 0
                                                        ? 'bg-blue-600 text-white'
                                                        : 'bg-secondary text-secondary-foreground'
                                                }`}
                                            >
                                                #{idx + 1}
                                            </span>
                                        )}
                                        <span className="text-sm font-bold text-foreground">
                                            {row.brandName}
                                        </span>
                                        <span className="rounded-md bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-[10px] font-semibold text-slate-700 dark:text-slate-300">
                                            {row.segment}
                                        </span>
                                        <span className="rounded-md border border-border bg-background px-2 py-0.5 font-mono text-[10px] font-medium text-muted-foreground">
                                            {row.packing}
                                        </span>
                                        {row.statusLabel && (
                                            <span
                                                className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                                                    row.statusLabel === 'Dropped'
                                                        ? 'bg-red-500/15 text-red-700 dark:text-red-300'
                                                        : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                                }`}
                                            >
                                                {row.statusLabel}
                                            </span>
                                        )}
                                        {row.priorityBadge && row.priorityTone && (
                                            <span
                                                className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                                                    PRIORITY_PILL_CLASSES[row.priorityTone]
                                                }`}
                                            >
                                                {row.priorityBadge}
                                            </span>
                                        )}
                                    </div>

                                    <p className="text-xs text-muted-foreground leading-snug">
                                        {row.composition}
                                    </p>
                                </div>

                                {/* Right Details: PTR / Net Rate, Active Scheme, Client Order Volume, (i) Uses, + Quote */}
                                <div className="flex flex-wrap items-center gap-3 shrink-0">
                                    {/* Rate & Net Rate */}
                                    <div className="rounded-lg border border-border bg-muted/40 px-2.5 py-1.5 text-xs font-mono tabular-nums">
                                        <span className="text-muted-foreground">Rate </span>
                                        <strong className="text-foreground">{formatINR(row.ptr)}</strong>
                                        <span className="mx-1.5 text-border">|</span>
                                        <span className="text-muted-foreground">Net </span>
                                        <strong className="text-primary">{formatINR(row.netRate)}</strong>
                                    </div>

                                    {/* Active Scheme */}
                                    <span className="rounded-full border border-indigo-500/30 bg-indigo-500/10 px-2.5 py-1 text-[11px] font-bold text-indigo-700 dark:text-indigo-300 whitespace-nowrap">
                                        {row.displaySchemeTag}
                                    </span>

                                    {/* Client Order Volume / Context */}
                                    <div className="min-w-[140px] text-xs tabular-nums">
                                        {activeTab === 'billing' ? (
                                            <>
                                                <span className="font-bold text-foreground block">
                                                    {row.units} boxes · {formatINR(row.revenue)}
                                                </span>
                                                <span className="text-[11px] text-blue-600 dark:text-blue-300 font-semibold">
                                                    {row.sharePct}% of billed basket
                                                </span>
                                            </>
                                        ) : activeTab === 'declining' ? (
                                            <>
                                                <span className="font-bold text-rose-600 dark:text-rose-400 block">
                                                    -{row.dropPct}% · {row.daysSinceLast}d ago
                                                </span>
                                                <span className="text-[11px] text-muted-foreground">
                                                    Prior {formatLakh(row.priorRevenue)}
                                                </span>
                                            </>
                                        ) : (
                                            <>
                                                <span className="font-semibold text-foreground block">
                                                    {row.buyerCount > 0
                                                        ? `${row.buyerCount} peer buyers`
                                                        : 'Priority Catalog SKU'}
                                                </span>
                                                <span className="text-[11px] text-emerald-600 dark:text-emerald-300 font-medium">
                                                    {row.isActiveSegmentSister
                                                        ? 'Same-segment gap'
                                                        : row.isSeasonalOrNewLaunch
                                                          ? 'Seasonal / New Launch'
                                                          : 'White-space expansion'}
                                                </span>
                                            </>
                                        )}
                                    </div>

                                    {/* Floating (i) Uses + + Quote Buttons */}
                                    <div className="flex items-center gap-1.5">
                                        <FloatingUsesButton
                                            brandName={row.brandName}
                                            segment={row.segment}
                                            composition={row.composition}
                                            packing={row.packing}
                                            ptr={row.ptr}
                                            netRate={row.netRate}
                                            schemeLabel={row.displaySchemeTag}
                                            clinicalUses={row.clinicalUses}
                                            pitchNotes={row.pitchNotes}
                                        />

                                        <button
                                            type="button"
                                            title="Log missed stockout or rate-gap demand for this SKU"
                                            onClick={() => {
                                                setStockoutBrand(row.brandName);
                                                setStockoutProductId(row.product.id);
                                                setStockoutRate(row.ptr || row.netRate || 0);
                                                setStockoutReason('out_of_stock');
                                                setStockoutBoxes('20');
                                                setStockoutNotes('');
                                                setStockoutModalOpen(true);
                                            }}
                                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-amber-300/70 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 px-2 text-[11px] font-semibold text-amber-800 dark:text-amber-200 hover:bg-amber-100 cursor-pointer"
                                        >
                                            <AlertTriangle className="h-3 w-3" />
                                        </button>

                                        <button
                                            type="button"
                                            onClick={() => onAddToQuote(row.product, row.schemeLabel)}
                                            className={`inline-flex h-8 items-center gap-1 rounded-lg px-3 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                                                inQuoteQty > 0
                                                    ? 'border border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-500'
                                                    : 'border border-border bg-card text-foreground hover:border-primary hover:bg-primary hover:text-primary-foreground'
                                            }`}
                                        >
                                            <Plus className="h-3.5 w-3.5" />
                                            {inQuoteQty > 0 ? `In Quote (${inQuoteQty})` : 'Quote'}
                                        </button>
                                    </div>
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}

            {stockoutModalOpen &&
                typeof document !== 'undefined' &&
                createPortal(
                    <div
                        className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
                        onClick={() => setStockoutModalOpen(false)}
                    >
                        <div
                            className="w-full max-w-sm rounded-2xl border border-border bg-card shadow-2xl overflow-hidden"
                            onClick={(e) => e.stopPropagation()}
                        >
                            <div className="flex items-center justify-between border-b border-border bg-amber-50/70 dark:bg-amber-950/30 px-4 py-3">
                                <div>
                                    <h4 className="text-sm font-bold text-foreground">Log Stockout / Missed Order</h4>
                                    <p className="text-[11px] text-muted-foreground">
                                        {customer.firmName || customer.name} · feeds Purchase Reorder Queue
                                    </p>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setStockoutModalOpen(false)}
                                    className="rounded-lg p-1 text-muted-foreground hover:bg-muted cursor-pointer"
                                >
                                    <X className="h-4 w-4" />
                                </button>
                            </div>
                            <form
                                onSubmit={async (e) => {
                                    e.preventDefault();
                                    if (!stockoutBrand.trim()) {
                                        addToast('Enter product brand name.', 'error');
                                        return;
                                    }
                                    setSavingStockout(true);
                                    try {
                                        const prod =
                                            products.find((p) => p.id === stockoutProductId) ||
                                            productByName.get(stockoutBrand.trim().toLowerCase());
                                        const rate = stockoutRate || Number(prod?.sellingRate) || Number(prod?.mrp) || 0;
                                        const saved = await recordLostOrderEvent({
                                            workspace: 'partner_crm',
                                            customerId: customer.id,
                                            partyName: customer.firmName || customer.name,
                                            productId: prod?.id || null,
                                            brandName: stockoutBrand.trim(),
                                            reasonCode: stockoutReason,
                                            estimatedBoxes: Math.max(1, Number(stockoutBoxes) || 1),
                                            appliedRate: rate,
                                            notes: stockoutNotes.trim() || null,
                                            recordedBy: userDisplayName || 'Executive',
                                            isDemo: isDemoMode,
                                        });
                                        addToast(
                                            `Logged ${saved.brandName} (${saved.estimatedBoxes} boxes · ${formatINR(saved.estimatedValue)}).`,
                                            'success',
                                        );
                                        setStockoutModalOpen(false);
                                    } catch (err: any) {
                                        addToast(err?.message || 'Failed to log stockout.', 'error');
                                    } finally {
                                        setSavingStockout(false);
                                    }
                                }}
                                className="p-4 space-y-3 text-xs"
                            >
                                <div>
                                    <label className="block text-[11px] font-bold mb-1">Product / Brand *</label>
                                    <input
                                        type="text"
                                        list="callmode-stockout-brands"
                                        value={stockoutBrand}
                                        onChange={(e) => {
                                            setStockoutBrand(e.target.value);
                                            const hit = productByName.get(e.target.value.trim().toLowerCase());
                                            if (hit) {
                                                setStockoutProductId(hit.id);
                                                setStockoutRate(Number(hit.sellingRate) || Number(hit.mrp) || 0);
                                            }
                                        }}
                                        placeholder="Enter brand or salt..."
                                        className="w-full h-9 rounded-lg border border-border bg-background px-3 text-xs"
                                        autoFocus
                                    />
                                    <datalist id="callmode-stockout-brands">
                                        {products.slice(0, 250).map((p) => (
                                            <option key={p.id} value={p.brandName} />
                                        ))}
                                    </datalist>
                                </div>
                                <div className="grid grid-cols-2 gap-2.5">
                                    <div>
                                        <label className="block text-[11px] font-bold mb-1">Reason</label>
                                        <select
                                            value={stockoutReason}
                                            onChange={(e) =>
                                                setStockoutReason(e.target.value as LostOrderEventInput['reasonCode'])
                                            }
                                            className="w-full h-9 rounded-lg border border-border bg-background px-2 text-xs"
                                        >
                                            <option value="out_of_stock">Out of Stock</option>
                                            <option value="short_expiry">Short Expiry</option>
                                            <option value="rate_gap">Rate Gap</option>
                                            <option value="not_in_catalog">Not in Catalog</option>
                                            <option value="other">Other</option>
                                        </select>
                                    </div>
                                    <div>
                                        <label className="block text-[11px] font-bold mb-1">Boxes Needed</label>
                                        <input
                                            type="number"
                                            min={1}
                                            value={stockoutBoxes}
                                            onChange={(e) => setStockoutBoxes(e.target.value)}
                                            className="w-full h-9 rounded-lg border border-border bg-background px-3 font-mono font-bold text-xs tabular-nums"
                                        />
                                    </div>
                                </div>
                                <div>
                                    <label className="block text-[11px] font-bold mb-1">Remark</label>
                                    <input
                                        type="text"
                                        value={stockoutNotes}
                                        onChange={(e) => setStockoutNotes(e.target.value)}
                                        placeholder="Optional context..."
                                        className="w-full h-9 rounded-lg border border-border bg-background px-3 text-xs"
                                    />
                                </div>
                                <div className="flex justify-end gap-2 pt-2 border-t border-border">
                                    <button
                                        type="button"
                                        onClick={() => setStockoutModalOpen(false)}
                                        className="rounded-lg border border-border px-3 py-1.5 text-xs font-semibold hover:bg-muted cursor-pointer"
                                    >
                                        Cancel
                                    </button>
                                    <button
                                        type="submit"
                                        disabled={savingStockout}
                                        className="rounded-lg bg-amber-600 hover:bg-amber-700 px-3.5 py-1.5 text-xs font-bold text-white cursor-pointer disabled:opacity-60"
                                    >
                                        {savingStockout ? 'Saving...' : 'Save Stockout'}
                                    </button>
                                </div>
                            </form>
                        </div>
                    </div>,
                    document.body,
                )}
        </section>
    );
};
