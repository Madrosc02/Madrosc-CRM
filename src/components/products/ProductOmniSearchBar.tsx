import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  FlaskConical,
  Info,
  PackageCheck,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import type { Product } from '../../types';
import { formatINR } from '../../lib/currencyFormat';
import { getPcdUnitEconomics, loadPcdProductOverrides } from '../../lib/pcdUnitEconomics';
import {
  filterProductsOmniSearch,
  OMNI_SEGMENT_CHIPS,
  type OmniSegmentChip,
} from '../../lib/portfolioWeaponsEngine';
import { useToast } from '../../contexts/ToastContext';

interface ProductOmniSearchBarProps {
  products: Product[];
  compact?: boolean;
  onRecordSpecialDemand?: (prefillSalt?: string) => void;
  onAddProductToPitch?: (product: Product) => void;
  placeholder?: string;
}

export const ProductOmniSearchBar: React.FC<ProductOmniSearchBarProps> = ({
  products,
  compact = false,
  onRecordSpecialDemand,
  onAddProductToPitch,
  placeholder = 'Instant SKU Check: Type brand initials (e.g. MC), brand, or salt (e.g. Cefixime, Telmi)...',
}) => {
  const { addToast } = useToast();
  const [query, setQuery] = useState('');
  const [segmentChip, setSegmentChip] = useState<OmniSegmentChip>('All');
  const [isOpen, setIsOpen] = useState(false);
  const [overridesVersion, setOverridesVersion] = useState(0);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const refresh = () => setOverridesVersion((v) => v + 1);
    window.addEventListener('pcd-product-overrides-updated', refresh);
    return () => window.removeEventListener('pcd-product-overrides-updated', refresh);
  }, []);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const results = useMemo(() => {
    const overrides = loadPcdProductOverrides();
    return filterProductsOmniSearch(products, query, segmentChip).map((product) => ({
      product,
      econ: getPcdUnitEconomics(product, 0, overrides),
    }));
  }, [products, query, segmentChip, overridesVersion]);

  const handleCopyQuoteSnippet = (item: (typeof results)[number]) => {
    const { product, econ } = item;
    const text = `${product.brandName} (${product.composition}) | Pack: ${product.packing} | PTR: ${formatINR(econ.ptr)} | Net Rate: ${formatINR(econ.netPcdRate)} | Scheme: ${econ.schemeLabel} | Stock: ${econ.availableBoxes} boxes`;
    navigator.clipboard.writeText(text);
    setCopiedId(product.id);
    addToast(`Copied rate card for ${product.brandName}`, 'success');
    setTimeout(() => setCopiedId((prev) => (prev === product.id ? null : prev)), 1800);
  };

  return (
    <div
      ref={containerRef}
      className={`relative z-30 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0e1525] shadow-sm ${
        compact ? 'p-2.5' : 'p-3'
      }`}
    >
      <div className="flex flex-col lg:flex-row lg:items-center gap-2">
        {/* Search Input + Quick Demand Trigger */}
        <div className="flex items-center gap-2 flex-1 min-w-0">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-blue-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onFocus={() => setIsOpen(true)}
              onChange={(e) => {
                setQuery(e.target.value);
                setIsOpen(true);
              }}
              placeholder={placeholder}
              className="w-full pl-9 pr-8 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-[#141e33] text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                aria-label="Clear SKU search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {onRecordSpecialDemand && (
            <button
              type="button"
              onClick={() => onRecordSpecialDemand(query.trim() || undefined)}
              className="shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-700 hover:to-indigo-700 text-white shadow-xs transition-all cursor-pointer"
              title="Partner requested a molecule not in our catalog? Log special demand straight to New Launch Radar"
            >
              <FlaskConical className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">+ Record Special Demand</span>
              <span className="sm:hidden">+ Demand</span>
            </button>
          )}
        </div>

        {/* One-Click Therapeutic Segment Chips */}
        <div className="flex items-center gap-1 overflow-x-auto pb-0.5 no-scrollbar">
          {OMNI_SEGMENT_CHIPS.map((chip) => {
            const active = segmentChip === chip;
            return (
              <button
                key={chip}
                type="button"
                onClick={() => {
                  setSegmentChip(chip);
                  setIsOpen(true);
                }}
                className={`px-2.5 py-1 rounded-full text-[11px] font-semibold whitespace-nowrap border transition-colors cursor-pointer ${
                  active
                    ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                    : 'bg-slate-50 dark:bg-[#141e33] text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-blue-400'
                }`}
              >
                {chip}
              </button>
            );
          })}
        </div>
      </div>

      {/* Autocomplete Instant Availability & Rate Dropdown */}
      {isOpen && (
        <div className="mt-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0b1120] shadow-2xl overflow-hidden">
          <div className="px-3 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#141e33] flex items-center justify-between gap-2 text-[11px]">
            <span className="font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5">
              <PackageCheck className="w-3.5 h-3.5 text-blue-500" />
              Live Warehouse Availability &amp; PCD Rate Quick-Check
              <span className="px-1.5 py-0.5 rounded bg-blue-100 dark:bg-blue-950/70 text-blue-700 dark:text-blue-300 font-mono text-[10px]">
                {results.length} matches
              </span>
            </span>
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
            >
              Close
            </button>
          </div>

          <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800/80 custom-scrollbar">
            {results.length === 0 ? (
              <div className="p-5 text-center text-xs text-slate-500 dark:text-slate-400 space-y-2">
                <p>No catalog SKU matched &ldquo;{query}&rdquo; in {segmentChip}.</p>
                {onRecordSpecialDemand && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsOpen(false);
                      onRecordSpecialDemand(query.trim());
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-700 text-white font-semibold cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    Log &ldquo;{query.trim() || 'Special Salt'}&rdquo; to New Launch Radar
                  </button>
                )}
              </div>
            ) : (
              results.map((item) => {
                const { product, econ } = item;
                const stockState =
                  econ.availableBoxes <= 0
                    ? {
                        label: 'Out of Stock',
                        cls: 'bg-rose-100 text-rose-800 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800',
                      }
                    : econ.isLowStock
                      ? {
                          label: `Low Stock (${econ.availableBoxes} bx)`,
                          cls: 'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
                        }
                      : {
                          label: `In Stock (${econ.availableBoxes} bx)`,
                          cls: 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
                        };

                return (
                  <div
                    key={product.id}
                    className="px-3.5 py-2.5 hover:bg-slate-50 dark:hover:bg-[#141e33]/90 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-2.5"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-bold text-slate-900 dark:text-white">
                          {product.brandName}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[10px] font-semibold">
                          {product.segment || 'General'}
                        </span>
                        <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                          {product.packing}
                        </span>

                        {/* Clinical Uses Tooltip */}
                        <div className="relative group/uses inline-flex items-center">
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-[10px] font-semibold cursor-help">
                            <Info className="w-2.5 h-2.5" /> Uses
                          </span>
                          <div className="hidden group-hover/uses:block absolute left-0 bottom-full mb-1.5 w-64 p-2.5 rounded-lg bg-slate-900 dark:bg-slate-950 text-white text-[11px] shadow-xl border border-slate-700 z-50 pointer-events-none">
                            <p className="font-bold text-indigo-300 mb-1">Key Clinical Indications</p>
                            <ul className="list-disc pl-3.5 space-y-0.5 text-slate-200">
                              {econ.clinicalUses.slice(0, 3).map((use, idx) => (
                                <li key={idx}>{use}</li>
                              ))}
                            </ul>
                          </div>
                        </div>
                      </div>

                      <p className="text-[11px] text-slate-600 dark:text-slate-300 truncate">
                        {product.composition}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0 text-[11px]">
                      <div className="px-2 py-1 rounded bg-slate-100 dark:bg-slate-800 font-mono">
                        <span className="text-slate-500 dark:text-slate-400">PTR </span>
                        <strong className="text-slate-900 dark:text-white">{formatINR(econ.ptr)}</strong>
                        <span className="mx-1.5 text-slate-300 dark:text-slate-600">|</span>
                        <span className="text-slate-500 dark:text-slate-400">Net </span>
                        <strong className="text-blue-600 dark:text-blue-400">{formatINR(econ.netPcdRate)}</strong>
                      </div>

                      <span className="px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 font-bold text-[10px]">
                        {econ.schemeLabel}
                      </span>

                      <span className={`px-2 py-0.5 rounded-full border font-bold text-[10px] ${stockState.cls}`}>
                        {stockState.label}
                      </span>

                      {onAddProductToPitch && (
                        <button
                          type="button"
                          onClick={() => {
                            onAddProductToPitch(product);
                            setIsOpen(false);
                          }}
                          className="px-2 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[10px] font-bold cursor-pointer"
                        >
                          Quote
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => handleCopyQuoteSnippet(item)}
                        className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        title="Copy product rate snippet"
                      >
                        {copiedId === product.id ? (
                          <Check className="w-3.5 h-3.5 text-emerald-500" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default ProductOmniSearchBar;
