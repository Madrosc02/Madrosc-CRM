import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CornerDownLeft, Search, X } from 'lucide-react';
import { formatINR } from '../../lib/currencyFormat';
import { searchProductsSmart } from '../../lib/smartProductSearch';
import { sanitizePharmaText } from '../../lib/textSanitizer';
import type { PitchCatalogProduct } from '../../types';

interface MargProductSelectModalProps {
  isOpen: boolean;
  initialQuery?: string;
  products: PitchCatalogProduct[];
  rateBasis?: 'PTS' | 'PTR';
  rateResolver?: (product: PitchCatalogProduct) => number;
  prevRateLookup?: (product: PitchCatalogProduct) => number | null;
  costIncreasedLookup?: (product: PitchCatalogProduct) => boolean;
  onSelect: (product: PitchCatalogProduct) => void;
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

const NEAR_EXPIRY_PILL = (product: PitchCatalogProduct) => {
  const nearest = (product as any).nearestExpiryDate as string | undefined;
  const nearQty = Number((product as any).nearExpiryQty) || 0;
  if (!nearest || nearQty <= 0) return null;
  const days = Math.floor((new Date(nearest).getTime() - Date.now()) / 86_400_000);
  if (days > 180) return null;
  const dt = new Date(nearest);
  const mmYy = Number.isNaN(dt.getTime())
    ? ''
    : `${String(dt.getMonth() + 1).padStart(2, '0')}/${String(dt.getFullYear()).slice(-2)}`;
  const isPriority = days <= 120;
  return (
    <span
      className={`inline-flex rounded border px-1.5 py-0.5 text-[10px] font-bold ${
        isPriority
          ? 'border-rose-500/40 bg-rose-500/15 text-rose-700 dark:text-rose-300'
          : 'border-amber-500/40 bg-amber-500/15 text-amber-800 dark:text-amber-300'
      }`}
    >
      {isPriority ? 'Priority Push' : 'Near Expiry'} · {mmYy} · {Math.round(nearQty)}u
    </span>
  );
};

/**
 * PHASE 5A: Marg ERP-style Keyboard-First Product Master Selection Overlay.
 * Strictly cost/manufacturer-masked for Leads & Acquisition.
 */
export const MargProductSelectModal: React.FC<MargProductSelectModalProps> = ({
  isOpen,
  initialQuery = '',
  products,
  rateResolver,
  prevRateLookup,
  costIncreasedLookup,
  onSelect,
  onClose,
}) => {
  const [query, setQuery] = useState(initialQuery);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const activeRowRef = useRef<HTMLTableRowElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setQuery(initialQuery);
    setActiveIndex(0);
    const id = window.setTimeout(() => {
      inputRef.current?.focus();
      if (initialQuery) {
        inputRef.current?.setSelectionRange(initialQuery.length, initialQuery.length);
      }
    }, 10);
    return () => window.clearTimeout(id);
  }, [isOpen, initialQuery]);

  const filtered = useMemo(() => {
    const q = query.trim();
    if (!q) return products;
    return searchProductsSmart(products, q, { includeManufacturer: false }).map((m) => m.item);
  }, [products, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    activeRowRef.current?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

  if (!isOpen) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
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
    if (e.key === 'Enter') {
      e.preventDefault();
      const chosen = filtered[activeIndex];
      if (chosen) onSelect(chosen);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/60 backdrop-blur-[1px] p-3 sm:p-6"
      onKeyDown={handleKeyDown}
    >
      <div className="w-full max-w-5xl h-[86vh] rounded-2xl border border-border bg-card shadow-2xl flex flex-col overflow-hidden">
        {/* Header & Search */}
        <div className="px-4 py-3 border-b border-border bg-muted/40 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="rounded-md bg-primary px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-primary-foreground">
                Item Master
              </span>
              <h2 className="text-sm font-bold text-foreground">
                Product Master Selection ({filtered.length} / {products.length} SKUs)
              </h2>
            </div>
            <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
              <span className="hidden sm:inline font-mono">
                ↑↓ Navigate · Enter Select · Esc Close
              </span>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg p-1 hover:bg-muted hover:text-foreground cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </div>
          </div>

          <div className="relative">
            <Search className="size-4 text-primary absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Type brand, salt/composition, indication, or colloquial keyword (e.g. 'acec', 'rab', 'cef', 'pain', 'zyme')..."
              className="w-full rounded-xl border-2 border-primary/50 bg-background pl-9 pr-4 py-2.5 text-sm font-semibold text-foreground focus:outline-none focus:border-primary"
            />
          </div>
        </div>

        {/* Full-Height Results Table */}
        <div className="flex-1 overflow-y-auto">
          <table className="w-full text-xs">
            <thead className="sticky top-0 z-10 bg-muted text-muted-foreground border-b border-border">
              <tr>
                <th className="px-4 py-2.5 text-left font-bold">Brand Name &amp; Packing</th>
                <th className="px-3 py-2.5 text-left font-bold">Salt / Composition</th>
                <th className="px-3 py-2.5 text-center font-bold">Stock</th>
                <th className="px-3 py-2.5 text-right font-bold">Rate (₹)</th>
                <th className="px-3 py-2.5 text-right font-bold">MRP (₹)</th>
                <th className="px-4 py-2.5 text-left font-bold">Scheme</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-12 text-center text-sm text-muted-foreground">
                    No live products matched &ldquo;{query}&rdquo;.
                  </td>
                </tr>
              ) : (
                filtered.map((product, idx) => {
                  const isActive = idx === activeIndex;
                  const stock = getStockPill(product);
                  const displayRate = rateResolver
                    ? rateResolver(product)
                    : Number(product.ptr) > 0
                      ? Number(product.ptr)
                      : Number(product.pts) > 0
                        ? Number(product.pts)
                        : Number(product.mrp) || 0;
                  const prevRate = prevRateLookup ? prevRateLookup(product) : null;
                  const costUp = costIncreasedLookup ? costIncreasedLookup(product) : false;
                  return (
                    <tr
                      key={product.id}
                      ref={isActive ? activeRowRef : null}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => onSelect(product)}
                      className={`cursor-pointer transition-colors ${
                        isActive
                          ? 'bg-primary/15 dark:bg-primary/25 ring-1 ring-inset ring-primary/40'
                          : 'hover:bg-muted/40'
                      }`}
                    >
                      <td className="px-4 py-2.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-extrabold text-foreground">{sanitizePharmaText(product.brandName)}</span>
                          <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground">
                            {sanitizePharmaText(product.packing)}
                          </span>
                          {prevRate !== null && prevRate > 0 && (
                            <span className="rounded border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/60 px-1.5 py-0.5 text-[10px] font-bold text-blue-700 dark:text-blue-300">
                              Prev {formatINR(prevRate)}
                            </span>
                          )}
                          {costUp && (
                            <span className="rounded bg-orange-100 dark:bg-orange-950/60 px-1.5 py-0.5 text-[10px] font-bold text-orange-800 dark:text-orange-200">
                              Cost ↑
                            </span>
                          )}
                          {NEAR_EXPIRY_PILL(product)}
                          {isActive && (
                            <CornerDownLeft className="size-3.5 text-primary shrink-0" />
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-muted-foreground max-w-xs truncate">
                        {product.composition || '—'}
                      </td>
                      <td className="px-3 py-2.5 text-center whitespace-nowrap">
                        <span
                          className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${stock.className}`}
                        >
                          {stock.label}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono font-extrabold text-primary">
                        {formatINR(displayRate)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono font-semibold text-foreground">
                        {formatINR(product.mrp)}
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        <span className="rounded border border-emerald-500/35 bg-emerald-50/80 dark:bg-emerald-950/35 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                          {product.schemeLabel && product.schemeLabel !== '0' ? product.schemeLabel : 'Net Rate'}
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Footer Shortcut Legend */}
        <div className="px-4 py-2 border-t border-border bg-muted/40 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
          <span>
            Pricing: <strong className="text-foreground">Rate &amp; MRP only</strong> (Exact live values from Products master)
          </span>
          <span className="font-mono">
            <kbd className="rounded border border-border bg-background px-1.5 py-0.5">↑↓</kbd> Move{' '}
            <kbd className="rounded border border-border bg-background px-1.5 py-0.5">Enter</kbd> Select{' '}
            <kbd className="rounded border border-border bg-background px-1.5 py-0.5">Esc</kbd> Cancel
          </span>
        </div>
      </div>
    </div>
  );
};
