import React, { useEffect, useMemo, useState } from 'react';
import { Check, PackageCheck, Plus, Search, X } from 'lucide-react';
import { formatINR } from '../../lib/currencyFormat';
import { searchPitchProductsLiveFromDb } from '../../services/leadsApi';
import type { PitchCatalogProduct } from '../../types';

interface SaltProductQuickSearchProps {
  products: PitchCatalogProduct[];
  cartIds: Set<string>;
  onToggleProforma: (product: PitchCatalogProduct) => void;
}

function highlightMatch(text: string, query: string): React.ReactNode {
  const clean = query.trim();
  if (!clean || clean.length < 2) return text;
  const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`(${escaped})`, 'ig');
  const parts = text.split(regex);
  return parts.map((part, idx) =>
    part.toLowerCase() === clean.toLowerCase() ? (
      <mark
        key={`${part}-${idx}`}
        className="rounded bg-amber-300/60 dark:bg-amber-500/35 px-0.5 text-foreground font-semibold"
      >
        {part}
      </mark>
    ) : (
      <React.Fragment key={`${part}-${idx}`}>{part}</React.Fragment>
    ),
  );
}

function getStockBadgeMeta(product: PitchCatalogProduct): {
  label: string;
  className: string;
} {
  const status = product.stockStatus || (
    product.stockQty === null || product.stockQty === undefined
      ? 'In Stock'
      : product.stockQty <= 0
      ? 'Out of Stock'
      : product.stockQty <= 50
      ? 'Low Stock'
      : 'In Stock'
  );
  const qtySuffix =
    product.stockQty !== null && product.stockQty !== undefined
      ? ` · ${Math.round(product.stockQty)} units`
      : '';

  if (status === 'Out of Stock') {
    return {
      label: `Out of Stock${qtySuffix}`,
      className:
        'border-rose-500/40 bg-rose-50/85 text-rose-700 dark:bg-rose-950/40 dark:text-rose-300',
    };
  }
  if (status === 'Low Stock') {
    return {
      label: `Low Stock${qtySuffix}`,
      className:
        'border-amber-500/40 bg-amber-50/85 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300',
    };
  }
  return {
    label: `In Stock${qtySuffix}`,
    className:
      'border-emerald-500/40 bg-emerald-50/85 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300',
  };
}

/**
 * PHASE 4A: Fast Salt & Product Initials Quick-Search inside Call Mode Activity & Call Log.
 * Strictly cost-masked: NEVER displays landing_cost, purchase_rate, vendor_name, or manufacturer_name.
 */
export const SaltProductQuickSearch: React.FC<SaltProductQuickSearchProps> = ({
  products,
  cartIds,
  onToggleProforma,
}) => {
  const [query, setQuery] = useState('');
  const [remoteResults, setRemoteResults] = useState<PitchCatalogProduct[] | null>(null);
  const [isSearching, setIsSearching] = useState(false);

  const trimmed = query.trim();
  const isActive = trimmed.length >= 2;

  useEffect(() => {
    if (!isActive) {
      setRemoteResults(null);
      setIsSearching(false);
      return undefined;
    }
    let cancelled = false;
    setIsSearching(true);
    const timer = window.setTimeout(() => {
      searchPitchProductsLiveFromDb(trimmed)
        .then((rows) => {
          if (!cancelled) {
            setRemoteResults(rows.length > 0 ? rows : null);
          }
        })
        .catch(() => {
          if (!cancelled) setRemoteResults(null);
        })
        .finally(() => {
          if (!cancelled) setIsSearching(false);
        });
    }, 180);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [trimmed, isActive]);

  const localResults = useMemo(() => {
    if (!isActive) return [];
    const q = trimmed.toLowerCase();
    return products
      .filter((p) => {
        const keywords = (p.searchKeywords || []).join(' ');
        const hay = `${p.brandName} ${p.composition} ${p.segment} ${p.indicationSummary || ''} ${keywords}`.toLowerCase();
        return hay.includes(q);
      })
      .sort((a, b) => {
        const aStarts =
          a.composition.toLowerCase().startsWith(q) || a.brandName.toLowerCase().startsWith(q)
            ? 0
            : 1;
        const bStarts =
          b.composition.toLowerCase().startsWith(q) || b.brandName.toLowerCase().startsWith(q)
            ? 0
            : 1;
        return aStarts - bStarts || a.brandName.localeCompare(b.brandName);
      })
      .slice(0, 20);
  }, [products, trimmed, isActive]);

  const results = remoteResults && remoteResults.length > 0 ? remoteResults : localResults;

  return (
    <div className="rounded-xl border border-[#E5E7EB] dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <PackageCheck className="size-4 text-[#0F6B54] dark:text-emerald-400 shrink-0" />
          <h3 className="text-[13px] font-semibold text-slate-900 dark:text-slate-100">
            Salt &amp; product rate check
          </h3>
          <span className="rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-1.5 py-0.5 text-[10px] font-mono font-semibold text-slate-500 dark:text-slate-400">
            Masked
          </span>
        </div>
        {isActive && (
          <span className="rounded-full bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 px-2 py-0.5 text-[10px] font-mono font-bold text-[#0F6B54] dark:text-emerald-300 tabular-nums">
            {isSearching ? 'Searching...' : `${results.length} match${results.length === 1 ? '' : 'es'}`}
          </span>
        )}
      </div>

      {/* Quick-try salt chips */}
      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
        <span className="text-slate-400 dark:text-slate-500 font-medium mr-0.5">Quick:</span>
        {['acec', 'cef', 'rab', 'pan', 'cardio', 'zyme'].map((chip) => (
          <button
            key={chip}
            type="button"
            onClick={() => setQuery(chip)}
            className={`rounded-md border px-2 py-0.5 font-mono text-[10.5px] font-semibold transition-colors cursor-pointer ${
              query.trim().toLowerCase() === chip
                ? 'border-[#0F6B54] bg-[#0F6B54] text-white'
                : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 hover:border-emerald-400 hover:text-[#0F6B54]'
            }`}
          >
            {chip}
          </button>
        ))}
      </div>

      <div className="relative">
        <Search className="size-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Quick-check salt or product initials (e.g. 'acec', 'cef', 'rab', 'pan', 'cardio', 'zyme')..."
          className="w-full rounded-xl border border-input bg-background pl-9 pr-9 py-2.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery('')}
            title="Clear search"
            className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
          >
            <X className="size-3.5" />
          </button>
        )}
      </div>

      {isActive && (
        <div className="rounded-xl border border-border overflow-hidden bg-background">
          {results.length === 0 ? (
            <div className="px-4 py-4 text-center text-xs text-muted-foreground">
              No active products matched &ldquo;{trimmed}&rdquo;. Try shorter salt initials (e.g. &lsquo;rab&rsquo;, &lsquo;cef&rsquo;, &lsquo;ace&rsquo;).
            </div>
          ) : (
            <div className="max-h-72 overflow-y-auto divide-y divide-border">
              {results.map((product) => {
                const inCart = cartIds.has(product.id);
                const stock = getStockBadgeMeta(product);
                return (
                  <div
                    key={product.id}
                    className="px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 hover:bg-muted/30 transition-colors"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-extrabold text-foreground">
                          {highlightMatch(product.brandName, trimmed)}
                        </span>
                        <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground">
                          {product.packing}
                        </span>
                        <span
                          className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-bold ${stock.className}`}
                        >
                          {stock.label}
                        </span>
                      </div>
                      <p className="text-[11px] text-muted-foreground leading-snug">
                        {highlightMatch(product.composition || 'Standard composition', trimmed)}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0 text-[11px]">
                      <div className="text-right leading-tight">
                        <p className="text-[10px] text-muted-foreground">MRP</p>
                        <p className="font-mono font-semibold text-foreground">
                          {formatINR(product.mrp)}
                        </p>
                      </div>
                      <div className="text-right leading-tight border-l border-border pl-2">
                        <p className="text-[10px] text-muted-foreground">PTS / PTR</p>
                        <p className="font-mono font-bold text-primary">
                          {formatINR(product.pts)} / {formatINR(product.ptr)}
                        </p>
                      </div>
                      <span className="rounded border border-emerald-500/35 bg-emerald-50/80 dark:bg-emerald-950/35 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300 whitespace-nowrap">
                        {product.schemeLabel || 'Net'}
                      </span>
                      <button
                        type="button"
                        onClick={() => onToggleProforma(product)}
                        className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-bold cursor-pointer whitespace-nowrap ${
                          inCart
                            ? 'border border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : 'border border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300 hover:bg-sky-500/20'
                        }`}
                      >
                        {inCart ? (
                          <>
                            <Check className="size-3" />
                            Queued
                          </>
                        ) : (
                          <>
                            <Plus className="size-3" />
                            Proforma
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
