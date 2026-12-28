import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckSquare,
  CornerDownLeft,
  FlaskConical,
  Search,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import { formatINR } from '../../lib/currencyFormat';
import {
  formatShortDateIN,
  type ClientPreviousRateEntry,
  type ProductCostSignal,
  type ProformaWorkspaceMode,
} from '../../lib/partnerProforma';
import { searchProductsSmart } from '../../lib/smartProductSearch';
import { sanitizePharmaText } from '../../lib/textSanitizer';
import type { PitchCatalogProduct } from '../../types';

export type ItemMasterSearchMode = 'brand' | 'salt';

interface MargProductSelectModalProps {
  isOpen: boolean;
  workspaceMode?: ProformaWorkspaceMode;
  initialQuery?: string;
  initialSearchMode?: ItemMasterSearchMode;
  initialSelectedProductId?: string | null;
  replaceRowLabel?: string | null;
  products: PitchCatalogProduct[];
  rateBasis?: 'PTS' | 'PTR';
  rateResolver?: (product: PitchCatalogProduct) => number;
  prevRateLookup?: (product: PitchCatalogProduct) => number | null;
  prevDealLookup?: (product: PitchCatalogProduct) => ClientPreviousRateEntry | null;
  costIncreasedLookup?: (product: PitchCatalogProduct) => boolean;
  costSignalLookup?: (product: PitchCatalogProduct) => ProductCostSignal | null;
  isSuperAdmin?: boolean;
  showAdminCost?: boolean;
  onSelect: (product: PitchCatalogProduct) => void;
  onSelectMultiple?: (products: PitchCatalogProduct[]) => void;
  onClose: () => void;
}

function getStockPill(product: PitchCatalogProduct): { label: string; className: string } {
  const qty = product.stockQty;
  const status =
    product.stockStatus ||
    (qty === null || qty === undefined
      ? 'In Stock'
      : qty <= 0
        ? 'Out of Stock'
        : qty <= 50
          ? 'Low Stock'
          : 'In Stock');
  const suffix = qty !== null && qty !== undefined ? ` · ${Math.round(qty)}` : '';
  if (status === 'Out of Stock') {
    return {
      label: `Out${suffix}`,
      className: 'border-rose-500/40 bg-rose-500/15 text-rose-700 dark:text-rose-300',
    };
  }
  if (status === 'Low Stock') {
    return {
      label: `Low${suffix}`,
      className: 'border-amber-500/40 bg-amber-500/15 text-amber-800 dark:text-amber-300',
    };
  }
  return {
    label: `In Stock${suffix}`,
    className: 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  };
}

/**
 * Clean High-Density Marg ERP Item Master Selection Overlay (Light & Dark Mode parity):
 * - Instant initials carry-over + F7/F8 Brand vs. Salt/Composition Search
 * - Mode 3 editing support: opens pre-parked & scrolled onto initialSelectedProductId
 * - Spacebar / Ctrl+Space Multi-Pick + Alt+Enter batch insert
 * - Sticky bottom SKU Inspector Bar (strictly Rate & MRP; Cost/Margin hidden unless Partner CRM + Super Admin ON)
 */
export const MargProductSelectModal: React.FC<MargProductSelectModalProps> = ({
  isOpen,
  workspaceMode = 'partner_crm',
  initialQuery = '',
  initialSearchMode = 'brand',
  initialSelectedProductId = null,
  replaceRowLabel = null,
  products,
  rateResolver,
  prevRateLookup,
  prevDealLookup,
  costIncreasedLookup,
  costSignalLookup,
  isSuperAdmin = false,
  showAdminCost = false,
  onSelect,
  onSelectMultiple,
  onClose,
}) => {
  const isAcquisition = workspaceMode === 'acquisition';
  // Hard trade-secret wall: NEVER expose internal cost or margin inside Acquisition
  const canShowInspectorCost = !isAcquisition && isSuperAdmin && showAdminCost;

  const [query, setQuery] = useState(initialQuery);
  const [searchMode, setSearchMode] = useState<ItemMasterSearchMode>(initialSearchMode);
  const [activeIndex, setActiveIndex] = useState(0);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const inputRef = useRef<HTMLInputElement | null>(null);
  const activeRowRef = useRef<HTMLTableRowElement | null>(null);
  const justOpenedRef = useRef(false);

  const filtered = useMemo(() => {
    const q = query.trim();
    if (!q) return products;

    if (searchMode === 'salt') {
      const tokens = q.toLowerCase().split(/\s+/).filter(Boolean);
      const saltMatches: PitchCatalogProduct[] = [];
      const seen = new Set<string>();
      for (const p of products) {
        const compHay = `${p.composition || ''} ${p.segment || ''} ${p.indicationSummary || ''} ${(p.clinicalUses || []).join(' ')} ${(p.searchKeywords || []).join(' ')}`.toLowerCase();
        if (tokens.every((t) => compHay.includes(t))) {
          saltMatches.push(p);
          seen.add(p.id);
        }
      }
      const smartFallback = searchProductsSmart(products, q, { includeManufacturer: false })
        .map((m) => m.item)
        .filter((item) => !seen.has(item.id));
      return [...saltMatches, ...smartFallback];
    }

    return searchProductsSmart(products, q, { includeManufacturer: false }).map((m) => m.item);
  }, [products, query, searchMode]);

  useEffect(() => {
    if (!isOpen) return;
    justOpenedRef.current = true;
    setQuery(initialQuery);
    setSearchMode(initialSearchMode);
    setSelectedIds(new Set());

    if (!initialQuery.trim() && initialSelectedProductId) {
      const idx = products.findIndex((p) => p.id === initialSelectedProductId);
      setActiveIndex(idx >= 0 ? idx : 0);
    } else {
      setActiveIndex(0);
    }

    const id = window.setTimeout(() => {
      inputRef.current?.focus();
      if (initialQuery) {
        inputRef.current?.setSelectionRange(initialQuery.length, initialQuery.length);
      }
      activeRowRef.current?.scrollIntoView({
        block: initialSelectedProductId ? 'center' : 'nearest',
      });
    }, 12);
    return () => window.clearTimeout(id);
  }, [isOpen, initialQuery, initialSearchMode, initialSelectedProductId, products]);

  useEffect(() => {
    if (justOpenedRef.current) {
      justOpenedRef.current = false;
      return;
    }
    setActiveIndex(0);
  }, [query, searchMode]);

  useEffect(() => {
    if (!isOpen) return;
    activeRowRef.current?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, isOpen]);

  if (!isOpen) return null;

  const activeProduct = filtered[activeIndex] || null;
  const activeCostSig =
    canShowInspectorCost && activeProduct && costSignalLookup
      ? costSignalLookup(activeProduct)
      : null;

  const getDisplayRate = (p: PitchCatalogProduct): number =>
    rateResolver
      ? rateResolver(p)
      : Number(p.ptr) > 0
        ? Number(p.ptr)
        : Number(p.pts) > 0
          ? Number(p.pts)
          : Number(p.mrp) || 0;

  const getLastDeal = (p: PitchCatalogProduct): ClientPreviousRateEntry | null => {
    if (prevDealLookup) return prevDealLookup(p);
    const r = prevRateLookup ? prevRateLookup(p) : null;
    if (r !== null && r > 0) {
      return {
        rate: r,
        discountPct: 0,
        freeQty: 0,
        qty: 0,
        date: '',
        refNo: '',
        source: 'proforma',
      };
    }
    return null;
  };

  const toggleMultiId = (productId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(productId)) next.delete(productId);
      else next.add(productId);
      return next;
    });
  };

  const commitMultiPick = () => {
    const picked = products.filter((p) => selectedIds.has(p.id));
    if (picked.length === 0) {
      if (activeProduct) onSelect(activeProduct);
      return;
    }
    if (onSelectMultiple) {
      onSelectMultiple(picked);
    } else {
      for (const item of picked) {
        onSelect(item);
      }
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key === 'F7' || e.key === 'F8') {
      e.preventDefault();
      e.stopPropagation();
      setSearchMode((m) => (m === 'brand' ? 'salt' : 'brand'));
      window.setTimeout(() => inputRef.current?.focus(), 0);
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => (filtered.length === 0 ? 0 : Math.min(filtered.length - 1, i + 1)));
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) => Math.max(0, i - 1));
      return;
    }
    if (e.key === 'PageDown') {
      e.preventDefault();
      setActiveIndex((i) => (filtered.length === 0 ? 0 : Math.min(filtered.length - 1, i + 10)));
      return;
    }
    if (e.key === 'PageUp') {
      e.preventDefault();
      setActiveIndex((i) => Math.max(0, i - 10));
      return;
    }
    // Spacebar multi-pick when search input is empty OR Ctrl+Space anytime
    if (e.key === ' ' && (query === '' || e.ctrlKey || document.activeElement !== inputRef.current)) {
      e.preventDefault();
      if (activeProduct) toggleMultiId(activeProduct.id);
      return;
    }
    if (e.key === 'Enter' && e.altKey && selectedIds.size > 0) {
      e.preventDefault();
      e.stopPropagation();
      commitMultiPick();
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      if (activeProduct) onSelect(activeProduct);
    }
  };

  const activeDeal = activeProduct ? getLastDeal(activeProduct) : null;
  const activeDisplayRate = activeProduct ? getDisplayRate(activeProduct) : 0;
  const activeCostNum =
    canShowInspectorCost && activeCostSig?.hasCostData && activeCostSig.currentCost !== null
      ? activeCostSig.currentCost
      : null;
  const activeEstMarginPct =
    activeCostNum !== null && activeDisplayRate > 0
      ? Math.round(((activeDisplayRate - activeCostNum) / activeDisplayRate) * 1000) / 10
      : null;

  return (
    <div
      className="fixed inset-0 z-[92] flex items-center justify-center bg-black/60 backdrop-blur-[1px] p-3 sm:p-5"
      onKeyDown={handleKeyDown}
      role="dialog"
      aria-modal="true"
      aria-label="Clean Marg Item Master"
    >
      <div className="w-full max-w-6xl h-[86vh] rounded-2xl border border-slate-300 dark:border-slate-700 bg-card shadow-2xl flex flex-col overflow-hidden">
        {/* Compact Single-Row Marg Header */}
        <div
          className={`px-4 py-2.5 border-b border-border flex flex-wrap items-center gap-2.5 ${
            isAcquisition
              ? 'bg-[#0A2E2E] text-white'
              : 'bg-[#0F1E3D] text-white'
          }`}
        >
          <div className="flex items-center gap-2 shrink-0">
            <span className="rounded-md bg-white/15 border border-white/20 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-sky-100">
              Item Master
            </span>
            {replaceRowLabel && (
              <span className="hidden md:inline-flex items-center rounded-md bg-amber-400/20 border border-amber-300/40 px-2 py-0.5 text-[10.5px] font-bold text-amber-100">
                Editing: {replaceRowLabel}
              </span>
            )}
          </div>

          {/* Search Input */}
          <div className="relative flex-1 min-w-[220px]">
            <Search className="size-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={
                searchMode === 'salt'
                  ? 'Salt / Composition Search (e.g., aceclofenac, rabeprazole, diastase)...'
                  : 'Brand, salt, or pharma keyword (e.g., mad, cef, zyme)...'
              }
              className="h-9 w-full rounded-xl border border-white/20 bg-white text-slate-900 dark:bg-slate-900 dark:text-white pl-9 pr-3 text-xs font-semibold placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-400"
            />
          </div>

          {/* Brand vs Salt Search Toggle (F7 / F8) */}
          <div className="inline-flex items-center rounded-xl border border-white/20 bg-white/10 p-0.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setSearchMode('brand');
                inputRef.current?.focus();
              }}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition-colors cursor-pointer ${
                searchMode === 'brand'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-200 hover:text-white'
              }`}
            >
              Brand Search
            </button>
            <button
              type="button"
              onClick={() => {
                setSearchMode('salt');
                inputRef.current?.focus();
              }}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold transition-colors cursor-pointer ${
                searchMode === 'salt'
                  ? 'bg-emerald-400 text-slate-950 shadow-xs'
                  : 'text-slate-200 hover:text-white'
              }`}
            >
              <FlaskConical className="size-3" />
              Salt / Comp (F7)
            </button>
          </div>

          {/* Multi-Pick Batch Action Badge */}
          {selectedIds.size > 0 && (
            <button
              type="button"
              onClick={commitMultiPick}
              className="inline-flex h-8 items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 px-3 text-xs font-extrabold text-slate-950 shadow-sm cursor-pointer shrink-0"
            >
              <Sparkles className="size-3.5" />
              Add {selectedIds.size} Selected (Alt+Enter)
            </button>
          )}

          <div className="flex items-center gap-2 shrink-0">
            <span className="text-[11px] font-mono text-slate-200 tabular-nums">
              {filtered.length}/{products.length}
            </span>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Item Master"
              className="rounded-lg p-1.5 text-slate-200 hover:bg-white/15 hover:text-white cursor-pointer"
            >
              <X className="size-4" />
            </button>
          </div>
        </div>

        {/* High-Density Boxed Tabular Grid */}
        <div className="flex-1 overflow-y-auto bg-card">
          <table className="w-full border-collapse text-xs">
            <thead className="sticky top-0 z-10 bg-[#EBF2FC] text-[#1E3A5F] border-b border-[#C7D9F2] dark:bg-slate-800/95 dark:text-slate-200 dark:border-slate-700 text-[10.5px] font-extrabold uppercase tracking-wider">
              <tr>
                <th className="w-9 px-2 py-2 text-center">✓</th>
                <th className="px-3 py-2 text-left">Product Name</th>
                <th className="w-24 px-2.5 py-2 text-left">Pack</th>
                <th className="px-3 py-2 text-left">Salt / Composition</th>
                <th className="w-24 px-2.5 py-2 text-right">MRP (₹)</th>
                <th className="w-24 px-2.5 py-2 text-right">Rate (₹)</th>
                <th className="w-16 px-2 py-2 text-right">GST %</th>
                <th className="w-28 px-3 py-2 text-right">Last Deal</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-sm text-muted-foreground">
                    No matching products for &ldquo;{query}&rdquo;. Press <kbd className="rounded border px-1.5 py-0.5 font-mono text-xs">F7</kbd> to switch Brand / Salt search.
                  </td>
                </tr>
              ) : (
                filtered.map((product, idx) => {
                  const isActive = idx === activeIndex;
                  const isChecked = selectedIds.has(product.id);
                  const displayRate = getDisplayRate(product);
                  const deal = getLastDeal(product);
                  const costUp =
                    canShowInspectorCost && costIncreasedLookup
                      ? costIncreasedLookup(product)
                      : false;

                  return (
                    <tr
                      key={product.id}
                      ref={isActive ? activeRowRef : null}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => onSelect(product)}
                      className={`h-[37px] cursor-pointer transition-colors border-l-4 ${
                        isActive
                          ? isAcquisition
                            ? 'border-l-[#0A2E2E] dark:border-l-emerald-400 bg-emerald-50/90 dark:bg-emerald-950/40'
                            : 'border-l-[#0F1E3D] dark:border-l-sky-400 bg-blue-50/90 dark:bg-blue-950/40'
                          : isChecked
                            ? 'border-l-emerald-500 bg-emerald-50/40 dark:bg-emerald-950/20'
                            : 'border-l-transparent hover:bg-muted/40'
                      }`}
                    >
                      <td
                        className="px-2 py-1 text-center"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleMultiId(product.id);
                        }}
                      >
                        <span className="inline-flex items-center justify-center text-slate-500 dark:text-slate-400">
                          {isChecked ? (
                            <CheckSquare className="size-4 text-emerald-600 dark:text-emerald-400" />
                          ) : (
                            <Square className="size-4 opacity-60 hover:opacity-100" />
                          )}
                        </span>
                      </td>

                      <td className="px-3 py-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="font-bold text-foreground truncate">
                            {sanitizePharmaText(product.brandName)}
                          </span>
                          {product.schemeLabel && product.schemeLabel !== '0' && product.schemeLabel !== 'Net' && (
                            <span className="shrink-0 rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0 text-[9.5px] font-bold text-slate-700 dark:text-slate-300">
                              {product.schemeLabel}
                            </span>
                          )}
                          {costUp && (
                            <span className="shrink-0 rounded bg-orange-100 dark:bg-orange-950/60 px-1.5 py-0 text-[9.5px] font-bold text-orange-800 dark:text-orange-200">
                              Cost ↑
                            </span>
                          )}
                          {isActive && (
                            <CornerDownLeft className="size-3.5 text-primary shrink-0 ml-auto" />
                          )}
                        </div>
                      </td>

                      <td className="px-2.5 py-1 text-[11px] text-foreground/80 truncate max-w-[96px]">
                        {sanitizePharmaText(product.packing) || '—'}
                      </td>

                      <td className="px-3 py-1 text-[11px] text-muted-foreground max-w-[260px] truncate">
                        {sanitizePharmaText(product.composition) || '—'}
                      </td>

                      <td className="px-2.5 py-1 text-right font-mono tabular-nums text-muted-foreground">
                        {product.mrp > 0 ? formatINR(product.mrp) : '—'}
                      </td>

                      <td className="px-2.5 py-1 text-right font-mono font-extrabold tabular-nums text-foreground">
                        {displayRate > 0 ? formatINR(displayRate) : '—'}
                      </td>

                      <td className="px-2 py-1 text-right font-mono tabular-nums text-muted-foreground">
                        {product.gstPercentage || 5}%
                      </td>

                      <td className="px-3 py-1 text-right font-mono tabular-nums">
                        {deal && deal.rate > 0 ? (
                          <span className="inline-flex rounded bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-800 px-1.5 py-0 text-[10.5px] font-bold text-blue-700 dark:text-blue-300">
                            {formatINR(deal.rate)}
                          </span>
                        ) : (
                          <span className="text-muted-foreground">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Sticky Bottom Marg SKU Inspector Bar */}
        <div className="border-t border-border bg-slate-50/95 dark:bg-slate-900/95 px-4 py-2.5 text-[11px] space-y-1.5">
          {activeProduct ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-extrabold text-foreground text-xs">
                    {sanitizePharmaText(activeProduct.brandName)}
                  </span>
                  <span className="rounded bg-muted px-1.5 py-0 text-[10px] font-semibold text-foreground/80">
                    {activeProduct.segment || 'General'}
                  </span>
                  <span className="rounded border border-emerald-500/35 bg-emerald-50 dark:bg-emerald-950/40 px-1.5 py-0 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                    Scheme:{' '}
                    {activeProduct.schemeLabel && activeProduct.schemeLabel !== '0'
                      ? activeProduct.schemeLabel
                      : 'Net Rate'}
                  </span>
                  <span
                    className={`rounded border px-1.5 py-0 text-[10px] font-bold ${getStockPill(activeProduct).className}`}
                  >
                    {getStockPill(activeProduct).label}
                  </span>
                  {activeDeal && activeDeal.rate > 0 && (
                    <span className="rounded border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/50 px-1.5 py-0 text-[10px] font-bold text-blue-700 dark:text-blue-300">
                      Last Deal: {formatINR(activeDeal.rate)}
                      {activeDeal.date ? ` (${formatShortDateIN(activeDeal.date)})` : ''}
                    </span>
                  )}
                  {canShowInspectorCost && activeCostNum !== null && (
                    <span className="rounded border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/50 px-1.5 py-0 font-mono text-[10px] font-bold text-amber-900 dark:text-amber-200">
                      Cost: {formatINR(activeCostNum)}
                      {activeEstMarginPct !== null ? ` · Est. Margin ${activeEstMarginPct.toFixed(1)}%` : ''}
                    </span>
                  )}
                </div>
                <div className="text-muted-foreground break-words">
                  <strong className="text-foreground/80">Composition:</strong>{' '}
                  {sanitizePharmaText(activeProduct.composition) || '—'}
                </div>
              </div>
              <div className="shrink-0 font-mono text-[10.5px] text-muted-foreground">
                <kbd className="rounded border border-border bg-background px-1.5 py-0.5">↑↓</kbd> Row{' '}
                <kbd className="rounded border border-border bg-background px-1.5 py-0.5">Enter</kbd> Pick{' '}
                <kbd className="rounded border border-border bg-background px-1.5 py-0.5">Space</kbd> Multi{' '}
                <kbd className="rounded border border-border bg-background px-1.5 py-0.5">F7</kbd> Salt{' '}
                <kbd className="rounded border border-border bg-background px-1.5 py-0.5">Esc</kbd> Back
              </div>
            </div>
          ) : (
            <div className="text-muted-foreground">Select a SKU from the grid above (Rate &amp; MRP only).</div>
          )}
        </div>
      </div>
    </div>
  );
};
