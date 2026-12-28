import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Calculator,
  Copy,
  Download,
  Gift,
  Keyboard,
  MessageCircle,
  Percent,
  Printer,
  Receipt,
  Search,
  Share2,
  X,
} from 'lucide-react';
import { formatINR } from '../../lib/currencyFormat';
import {
  PHARMA_SCHEME_PRESETS,
  computePharmaSchemeFreeQty,
  computeReverseBaseRate,
  type BillDiscountSpec,
} from '../../lib/margProformaEngine';
import {
  formatShortDateIN,
  type PartnerProformaTotals,
  type ProformaWorkspaceMode,
} from '../../lib/partnerProforma';
import { getProformaTerritoryFromRecord } from '../../lib/proformaCommandHub';
import type { LeadProforma } from '../../types';

// 1. Reverse Net-Rate Calculator (F5 or * inside Rate cell)
interface ReverseNetRateModalProps {
  isOpen: boolean;
  brandName: string;
  currentRate: number;
  gstPct: number;
  onApply: (baseRate: number) => void;
  onClose: () => void;
}

export const ReverseNetRateModal: React.FC<ReverseNetRateModalProps> = ({
  isOpen,
  brandName,
  currentRate,
  gstPct,
  onApply,
  onClose,
}) => {
  const defaultIncl = Math.round(currentRate * (1 + (gstPct || 0) / 100) * 100) / 100;
  const [targetVal, setTargetVal] = useState(defaultIncl > 0 ? String(defaultIncl) : '');
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const init = Math.round(currentRate * (1 + (gstPct || 0) / 100) * 100) / 100;
    setTargetVal(init > 0 ? String(init) : '');
    const id = window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 10);
    return () => window.clearTimeout(id);
  }, [isOpen, currentRate, gstPct]);

  if (!isOpen) return null;

  const computedBase = computeReverseBaseRate(Number(targetVal) || 0, gstPct);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      if (computedBase > 0) onApply(computedBase);
      else onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-[94] flex items-center justify-center bg-black/50 backdrop-blur-[1px] p-4"
      onKeyDown={handleKeyDown}
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-sm rounded-2xl border border-border bg-card shadow-2xl overflow-hidden">
        <div className="border-b border-border bg-muted/50 px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-2 min-w-0">
            <Calculator className="size-4 text-blue-600 shrink-0" />
            <div className="min-w-0">
              <h3 className="text-xs font-extrabold text-foreground">Reverse Net-Rate Calculator</h3>
              <p className="text-[10.5px] text-muted-foreground truncate">{brandName} · GST {gstPct}%</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-muted-foreground hover:bg-muted cursor-pointer"
          >
            <X className="size-4" />
          </button>
        </div>
        <div className="p-4 space-y-3">
          <div>
            <label className="mb-1 block text-[11px] font-bold text-foreground">
              Target Net Rate (Incl. {gstPct}% GST ₹)
            </label>
            <input
              ref={inputRef}
              type="number"
              min={0}
              step="0.01"
              value={targetVal}
              onChange={(e) => setTargetVal(e.target.value)}
              placeholder="e.g., 250"
              className="h-10 w-full rounded-xl border border-blue-400 bg-background px-3 text-right font-mono text-base font-bold text-foreground focus:outline-none focus:ring-2 focus:ring-blue-500/30"
            />
          </div>
          <div className="rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/30 px-3 py-2.5 flex items-center justify-between text-xs">
            <span className="font-semibold text-blue-900 dark:text-blue-200">Base Rate (Excl. GST)</span>
            <span className="font-mono text-base font-black text-blue-700 dark:text-blue-300 tabular-nums">
              {formatINR(computedBase)}
            </span>
          </div>
          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="h-9 rounded-xl border border-border px-3 text-xs font-semibold hover:bg-muted cursor-pointer"
            >
              Cancel (Esc)
            </button>
            <button
              type="button"
              onClick={() => (computedBase > 0 ? onApply(computedBase) : onClose())}
              className="h-9 rounded-xl bg-blue-600 hover:bg-blue-700 px-4 text-xs font-bold text-white cursor-pointer"
            >
              Apply Rate (Enter)
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

// 2. Quick Pharma Scheme Picker (F3 or F6 on Qty / Free)
interface PharmaSchemePickerModalProps {
  isOpen: boolean;
  brandName: string;
  currentQty: number;
  currentScheme: string;
  onApply: (schemeLabel: string, freeQty: number) => void;
  onClose: () => void;
}

export const PharmaSchemePickerModal: React.FC<PharmaSchemePickerModalProps> = ({
  isOpen,
  brandName,
  currentQty,
  currentScheme,
  onApply,
  onClose,
}) => {
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [customScheme, setCustomScheme] = useState('');
  const [customFocused, setCustomFocused] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const customInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const matchIdx = PHARMA_SCHEME_PRESETS.findIndex((p) => p.label === currentScheme);
    setSelectedIdx(matchIdx >= 0 ? matchIdx : 0);
    setCustomScheme('');
    setCustomFocused(false);
    const id = window.setTimeout(() => containerRef.current?.focus(), 10);
    return () => window.clearTimeout(id);
  }, [isOpen, currentScheme]);

  if (!isOpen) return null;

  const totalOptions = PHARMA_SCHEME_PRESETS.length + 1; // + Custom

  const applyChoice = (idx: number) => {
    if (idx < PHARMA_SCHEME_PRESETS.length) {
      const preset = PHARMA_SCHEME_PRESETS[idx];
      const res = computePharmaSchemeFreeQty(currentQty, preset.label);
      onApply(res.label, res.freeQty);
      return;
    }
    const res = computePharmaSchemeFreeQty(currentQty, customScheme || '10+1');
    onApply(res.label, res.freeQty);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setCustomFocused(false);
      setSelectedIdx((i) => Math.min(totalOptions - 1, i + 1));
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setCustomFocused(false);
      setSelectedIdx((i) => Math.max(0, i - 1));
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      if (selectedIdx === totalOptions - 1 && !customFocused && !customScheme.trim()) {
        setCustomFocused(true);
        customInputRef.current?.focus();
        return;
      }
      applyChoice(selectedIdx);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[94] flex items-center justify-center bg-black/50 backdrop-blur-[1px] p-4"
      onKeyDown={handleKeyDown}
      role="dialog"
      aria-modal="true"
    >
      <div
        ref={containerRef}
        tabIndex={-1}
        className="w-full max-w-md rounded-2xl border border-border bg-card shadow-2xl overflow-hidden focus:outline-none"
      >
        <div className="border-b border-border bg-muted/50 px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-2 min-w-0">
            <Gift className="size-4 text-emerald-600 shrink-0" />
            <div className="min-w-0">
              <h3 className="text-xs font-extrabold text-foreground">Quick Pharma Scheme Picker</h3>
              <p className="text-[10.5px] text-muted-foreground truncate">
                {brandName} · Paid Qty: <strong className="font-mono text-foreground">{currentQty || 0}</strong>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-muted-foreground hover:bg-muted cursor-pointer"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="p-2.5 space-y-1">
          {PHARMA_SCHEME_PRESETS.map((opt, idx) => {
            const calc = computePharmaSchemeFreeQty(currentQty, opt.label);
            const active = selectedIdx === idx;
            return (
              <button
                key={opt.id}
                type="button"
                onMouseEnter={() => setSelectedIdx(idx)}
                onClick={() => applyChoice(idx)}
                className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs transition-colors cursor-pointer ${
                  active
                    ? 'bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-300 dark:border-emerald-700'
                    : 'border border-transparent hover:bg-muted/50'
                }`}
              >
                <div>
                  <span className="font-extrabold text-foreground font-mono">{opt.label}</span>
                  <span className="ml-2 text-[11px] text-muted-foreground">{opt.hint}</span>
                </div>
                <span className="rounded bg-emerald-100 dark:bg-emerald-900/60 px-2 py-0.5 font-mono text-[11px] font-bold text-emerald-800 dark:text-emerald-200 tabular-nums">
                  +{calc.freeQty} Free
                </span>
              </button>
            );
          })}

          <div
            onMouseEnter={() => setSelectedIdx(totalOptions - 1)}
            className={`rounded-xl border px-3 py-2 text-xs space-y-1.5 ${
              selectedIdx === totalOptions - 1
                ? 'bg-blue-50/70 dark:bg-blue-950/30 border-blue-300 dark:border-blue-700'
                : 'border-border/70'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-foreground">Custom Scheme (e.g. 15+2)</span>
              <span className="font-mono text-[11px] font-bold text-blue-700 dark:text-blue-300">
                +{computePharmaSchemeFreeQty(currentQty, customScheme || '10+1').freeQty} Free
              </span>
            </div>
            <div className="flex items-center gap-2">
              <input
                ref={customInputRef}
                type="text"
                value={customScheme}
                onFocus={() => {
                  setSelectedIdx(totalOptions - 1);
                  setCustomFocused(true);
                }}
                onChange={(e) => setCustomScheme(e.target.value)}
                placeholder="Type ratio like 15+2..."
                className="h-8 flex-1 rounded-lg border border-border bg-background px-2.5 font-mono text-xs"
              />
              <button
                type="button"
                onClick={() => applyChoice(totalOptions - 1)}
                className="h-8 rounded-lg bg-blue-600 hover:bg-blue-700 px-3 text-xs font-bold text-white cursor-pointer"
              >
                Apply
              </button>
            </div>
          </div>
        </div>

        <div className="border-t border-border bg-muted/40 px-4 py-2 text-[10.5px] font-mono text-muted-foreground flex justify-between">
          <span>↑↓ Choose Scheme</span>
          <span>Enter Apply · Esc Cancel</span>
        </div>
      </div>
    </div>
  );
};

// 3. Bill-Level Cash Discount Modal (F4)
interface BillDiscountModalProps {
  isOpen: boolean;
  spec: BillDiscountSpec;
  taxableBeforeBillDisc: number;
  onApply: (next: BillDiscountSpec) => void;
  onClose: () => void;
}

export const BillDiscountModal: React.FC<BillDiscountModalProps> = ({
  isOpen,
  spec,
  taxableBeforeBillDisc,
  onApply,
  onClose,
}) => {
  const [mode, setMode] = useState<'pct' | 'flat'>(spec.mode);
  const [valStr, setValStr] = useState(spec.value > 0 ? String(spec.value) : '');
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setMode(spec.mode);
    setValStr(spec.value > 0 ? String(spec.value) : '');
    const id = window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 10);
    return () => window.clearTimeout(id);
  }, [isOpen, spec]);

  if (!isOpen) return null;

  const numVal = Math.max(0, Number(valStr) || 0);
  const previewDisc =
    mode === 'pct'
      ? Math.round(Math.min(taxableBeforeBillDisc, (taxableBeforeBillDisc * Math.min(99, numVal)) / 100) * 100) / 100
      : Math.round(Math.min(taxableBeforeBillDisc, numVal) * 100) / 100;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      onApply({ mode, value: numVal });
    }
  };

  return (
    <div
      className="fixed inset-0 z-[94] flex items-center justify-center bg-black/50 backdrop-blur-[1px] p-4"
      onKeyDown={handleKeyDown}
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-sm rounded-2xl border border-border bg-card shadow-2xl overflow-hidden">
        <div className="border-b border-border bg-muted/50 px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Percent className="size-4 text-amber-600" />
            <h3 className="text-xs font-extrabold text-foreground">Bill-Level Cash Discount (F4)</h3>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1 hover:bg-muted cursor-pointer">
            <X className="size-4" />
          </button>
        </div>
        <div className="p-4 space-y-3">
          <div className="flex gap-1.5 rounded-xl border border-border bg-muted/40 p-1">
            <button
              type="button"
              onClick={() => setMode('pct')}
              className={`flex-1 rounded-lg py-1.5 text-xs font-bold cursor-pointer ${
                mode === 'pct' ? 'bg-blue-600 text-white' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Percentage (%)
            </button>
            <button
              type="button"
              onClick={() => setMode('flat')}
              className={`flex-1 rounded-lg py-1.5 text-xs font-bold cursor-pointer ${
                mode === 'flat' ? 'bg-blue-600 text-white' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Flat Cash (₹)
            </button>
          </div>
          <input
            ref={inputRef}
            type="number"
            min={0}
            max={mode === 'pct' ? 99 : undefined}
            step={mode === 'pct' ? '0.5' : '1'}
            value={valStr}
            onChange={(e) => setValStr(e.target.value)}
            placeholder={mode === 'pct' ? 'e.g., 2.5' : 'e.g., 500'}
            className="h-10 w-full rounded-xl border border-border bg-background px-3 text-right font-mono text-base font-bold"
          />
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>Cash Discount Impact:</span>
            <strong className="font-mono text-amber-700 dark:text-amber-300 tabular-nums">
              − {formatINR(previewDisc)}
            </strong>
          </div>
          <div className="flex items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={() => onApply({ mode, value: 0 })}
              className="h-9 rounded-xl border border-rose-200 dark:border-rose-800 px-3 text-xs font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
            >
              Clear (0)
            </button>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={onClose}
                className="h-9 rounded-xl border border-border px-3 text-xs font-semibold hover:bg-muted cursor-pointer"
              >
                Esc
              </button>
              <button
                type="button"
                onClick={() => onApply({ mode, value: numVal })}
                className="h-9 rounded-xl bg-blue-600 hover:bg-blue-700 px-4 text-xs font-bold text-white cursor-pointer"
              >
                Apply (Enter)
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

// 4. Strictly Workspace-Isolated Copy / Load Previous Proforma Modal (Alt+C)
interface CopyPreviousProformaModalProps {
  isOpen: boolean;
  workspaceMode: ProformaWorkspaceMode;
  proformas: LeadProforma[];
  onCloneItems: (source: LeadProforma) => void;
  onClose: () => void;
}

export const CopyPreviousProformaModal: React.FC<CopyPreviousProformaModalProps> = ({
  isOpen,
  workspaceMode,
  proformas,
  onCloneItems,
  onClose,
}) => {
  const isAcquisition = workspaceMode === 'acquisition';
  const [query, setQuery] = useState('');
  const [idx, setIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setQuery('');
    setIdx(0);
    const id = window.setTimeout(() => inputRef.current?.focus(), 10);
    return () => window.clearTimeout(id);
  }, [isOpen]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (proformas || [])
      .filter((p) => !p.deletedAt && (p.items || []).length > 0)
      .filter((p) => {
        if (!q) return true;
        return (
          p.proformaNumber.toLowerCase().includes(q) ||
          (p.billToFirm || '').toLowerCase().includes(q) ||
          getProformaTerritoryFromRecord(p).toLowerCase().includes(q)
        );
      })
      .slice(0, 40);
  }, [proformas, query]);

  useEffect(() => {
    setIdx(0);
  }, [query]);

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
      setIdx((p) => (filtered.length === 0 ? 0 : Math.min(filtered.length - 1, p + 1)));
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setIdx((p) => Math.max(0, p - 1));
      return;
    }
    if (e.key === 'Enter' && filtered[idx]) {
      e.preventDefault();
      e.stopPropagation();
      onCloneItems(filtered[idx]);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[94] flex items-center justify-center bg-black/55 backdrop-blur-[1px] p-4"
      onKeyDown={handleKeyDown}
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-2xl max-h-[78vh] rounded-2xl border border-border bg-card shadow-2xl flex flex-col overflow-hidden">
        <div
          className={`px-4 py-3 text-white flex items-center justify-between ${
            isAcquisition ? 'bg-[#0A2E2E]' : 'bg-[#0F1E3D]'
          }`}
        >
          <div className="flex items-center gap-2">
            <Copy className="size-4 text-emerald-300" />
            <div>
              <h3 className="text-xs font-extrabold">
                {isAcquisition
                  ? 'Copy Items from Previous Lead Quote (LPI)'
                  : 'Copy Items from Previous Partner Proforma (PI)'}
              </h3>
              <p className="text-[10.5px] text-slate-300">
                Clones SKU lines into current sheet · Strictly workspace-isolated
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1 hover:bg-white/15 cursor-pointer">
            <X className="size-4" />
          </button>
        </div>

        <div className="p-3 border-b border-border">
          <div className="relative">
            <Search className="size-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={isAcquisition ? 'Search LPI no., lead firm, territory...' : 'Search PI no., partner firm, territory...'}
              className="h-9 w-full rounded-xl border border-border bg-background pl-9 pr-3 text-xs"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-border">
          {filtered.length === 0 ? (
            <div className="py-10 text-center text-xs text-muted-foreground">
              {isAcquisition
                ? 'No previous Acquisition LPI quotes available to copy.'
                : 'No previous Partner PI proformas available to copy.'}
            </div>
          ) : (
            filtered.map((pf, i) => (
              <button
                key={pf.id}
                type="button"
                onMouseEnter={() => setIdx(i)}
                onClick={() => onCloneItems(pf)}
                className={`w-full px-4 py-2.5 text-left flex items-center justify-between gap-3 text-xs cursor-pointer ${
                  i === idx ? 'bg-blue-50 dark:bg-blue-950/40' : 'hover:bg-muted/40'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-extrabold text-foreground">{pf.proformaNumber}</span>
                    <span className="font-semibold text-foreground/90 truncate">{pf.billToFirm}</span>
                  </div>
                  <div className="text-[10.5px] text-muted-foreground">
                    {formatShortDateIN(pf.createdAt)} · {getProformaTerritoryFromRecord(pf)} · {pf.items.length} SKUs
                  </div>
                </div>
                <div className="shrink-0 text-right font-mono font-extrabold text-foreground tabular-nums">
                  {formatINR(pf.grandTotal)}
                </div>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

// 5. GST Slab Summary Popup (F10)
interface GstSummaryModalProps {
  isOpen: boolean;
  totals: PartnerProformaTotals;
  taxType: 'CGST_SGST' | 'IGST';
  onClose: () => void;
}

export const GstSlabSummaryModal: React.FC<GstSummaryModalProps> = ({
  isOpen,
  totals,
  taxType,
  onClose,
}) => {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const id = window.setTimeout(() => ref.current?.focus(), 10);
    return () => window.clearTimeout(id);
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[94] flex items-center justify-center bg-black/50 backdrop-blur-[1px] p-4"
      onKeyDown={(e) => {
        if (e.key === 'Escape' || e.key === 'Enter' || e.key === 'F10') {
          e.preventDefault();
          e.stopPropagation();
          onClose();
        }
      }}
      role="dialog"
      aria-modal="true"
    >
      <div
        ref={ref}
        tabIndex={-1}
        className="w-full max-w-md rounded-2xl border border-border bg-card shadow-2xl overflow-hidden focus:outline-none"
      >
        <div className="border-b border-border bg-muted/50 px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Receipt className="size-4 text-blue-600" />
            <h3 className="text-xs font-extrabold text-foreground">GST Slab Breakdown (F10)</h3>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1 hover:bg-muted cursor-pointer">
            <X className="size-4" />
          </button>
        </div>
        <div className="p-4 space-y-3 text-xs">
          {totals.gstSlabs.length === 0 ? (
            <div className="py-6 text-center text-muted-foreground">No billed rows with quantity yet.</div>
          ) : (
            <table className="w-full tabular-nums">
              <thead>
                <tr className="border-b border-border text-left text-[10px] uppercase text-muted-foreground">
                  <th className="py-1.5">GST Slab</th>
                  <th className="py-1.5 text-right">Taxable</th>
                  <th className="py-1.5 text-right">{taxType === 'CGST_SGST' ? 'CGST + SGST' : 'IGST'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {totals.gstSlabs.map((s) => (
                  <tr key={s.gstPct}>
                    <td className="py-2 font-bold">{s.gstPct}%</td>
                    <td className="py-2 text-right font-mono">{formatINR(s.taxableAmount)}</td>
                    <td className="py-2 text-right font-mono font-bold">{formatINR(s.totalTax)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <div className="border-t border-border pt-2.5 flex items-center justify-between font-bold">
            <span>Grand Total ({totals.billedLineCount} SKUs)</span>
            <span className="font-mono text-base tabular-nums">{formatINR(totals.grandTotal)}</span>
          </div>
        </div>
      </div>
    </div>
  );
};

// 6. Share & Export Keyboard Hub (F11)
interface ShareExportHubModalProps {
  isOpen: boolean;
  onDownloadPdf: () => void;
  onExportExcel: () => void;
  onCopyWhatsApp: () => void;
  onClose: () => void;
}

export const ShareExportHubModal: React.FC<ShareExportHubModalProps> = ({
  isOpen,
  onDownloadPdf,
  onExportExcel,
  onCopyWhatsApp,
  onClose,
}) => {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const id = window.setTimeout(() => ref.current?.focus(), 10);
    return () => window.clearTimeout(id);
  }, [isOpen]);

  if (!isOpen) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape' || e.key === 'F11') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key === '1') {
      e.preventDefault();
      onClose();
      onDownloadPdf();
    } else if (e.key === '2') {
      e.preventDefault();
      onClose();
      onExportExcel();
    } else if (e.key === '3') {
      e.preventDefault();
      onClose();
      onCopyWhatsApp();
    }
  };

  return (
    <div
      className="fixed inset-0 z-[94] flex items-center justify-center bg-black/50 backdrop-blur-[1px] p-4"
      onKeyDown={handleKeyDown}
      role="dialog"
      aria-modal="true"
    >
      <div
        ref={ref}
        tabIndex={-1}
        className="w-full max-w-sm rounded-2xl border border-border bg-card shadow-2xl overflow-hidden focus:outline-none"
      >
        <div className="border-b border-border bg-muted/50 px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Share2 className="size-4 text-blue-600" />
            <h3 className="text-xs font-extrabold text-foreground">Share &amp; Export Hub (F11)</h3>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1 hover:bg-muted cursor-pointer">
            <X className="size-4" />
          </button>
        </div>
        <div className="p-3.5 grid grid-cols-1 gap-2">
          <button
            type="button"
            onClick={() => {
              onClose();
              onDownloadPdf();
            }}
            className="flex h-10 items-center justify-between rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/40 px-3.5 text-xs font-bold text-blue-800 dark:text-blue-200 cursor-pointer"
          >
            <span className="inline-flex items-center gap-2">
              <Printer className="size-4" /> Download A4 PDF / Print
            </span>
            <kbd className="rounded bg-white dark:bg-slate-800 px-2 py-0.5 font-mono text-[10.5px]">1</kbd>
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              onExportExcel();
            }}
            className="flex h-10 items-center justify-between rounded-xl border border-border bg-background hover:bg-muted px-3.5 text-xs font-bold text-foreground cursor-pointer"
          >
            <span className="inline-flex items-center gap-2">
              <Download className="size-4 text-emerald-600" /> Export Excel (.xlsx)
            </span>
            <kbd className="rounded border border-border px-2 py-0.5 font-mono text-[10.5px]">2</kbd>
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              onCopyWhatsApp();
            }}
            className="flex h-10 items-center justify-between rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/40 px-3.5 text-xs font-bold text-emerald-800 dark:text-emerald-200 cursor-pointer"
          >
            <span className="inline-flex items-center gap-2">
              <MessageCircle className="size-4" /> Share on WhatsApp (Rate &amp; MRP)
            </span>
            <kbd className="rounded bg-white dark:bg-slate-800 px-2 py-0.5 font-mono text-[10.5px]">3</kbd>
          </button>
        </div>
      </div>
    </div>
  );
};

// 7. Interactive Keyboard Cheat-Sheet Modal (F1 or ?)
export const KeyboardCheatSheetModal: React.FC<{ isOpen: boolean; onClose: () => void }> = ({
  isOpen,
  onClose,
}) => {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const id = window.setTimeout(() => ref.current?.focus(), 10);
    return () => window.clearTimeout(id);
  }, [isOpen]);

  if (!isOpen) return null;

  const groups = [
    {
      title: 'Mode 1 — Instant Item Master',
      items: [
        ['A-Z / 0-9', 'Auto-open Item Master with typed letters on blank row'],
        ['Enter / F2', 'Open Clean Item Master overlay'],
        ['F7 / F8', 'Toggle Brand Search vs. Salt / Composition Search'],
        ['Space / Alt+Enter', 'Multi-pick batch check & insert selected SKUs'],
      ],
    },
    {
      title: 'Mode 2 — Rapid Row Entry',
      items: [
        ['Enter', 'Qty → Free → Rate → Disc% → GST% → Blank Row'],
        ['Esc (mid-row)', 'Step backward one cell cleanly'],
        ['Esc (on Qty)', 'Remove row + 5s Undo (Ctrl+Z)'],
        ['End (in row)', 'Commit cell & land on bottom blank row'],
      ],
    },
    {
      title: 'Mode 3 — Row Inspection & Closing',
      items: [
        ['↑ / ↓ (on blank row)', 'Walk entered rows cleanly'],
        ['Enter (highlighted row)', 'Open Item Master parked on that row SKU'],
        ['Esc / Delete (row)', 'Delete highlighted row + Undo (Ctrl+Z)'],
        ['End / Tab (blank row)', 'Jump to Freight → GST% → Note → Save Prompt'],
      ],
    },
    {
      title: 'Power Pharma Shortcuts',
      items: [
        ['F3 / F6', 'Quick Scheme Picker (10+1, 10+2, 20+3, Custom)'],
        ['F5 / * (Rate cell)', 'Reverse Net-Rate Calc (Incl. GST → Base Rate)'],
        ['F4', 'Bill-Level Cash Discount (% or ₹)'],
        ['Alt+L', 'Workspace-isolated Last 3 Deal History'],
        ['Alt+C', 'Clone items from previous PI / LPI'],
        ['F10 / F11', 'GST Slab Breakdown / Share & Export Hub'],
        ['Ctrl+S / Alt+S', 'Save Proforma Prompt · Ctrl+P Download PDF'],
      ],
    },
  ];

  return (
    <div
      className="fixed inset-0 z-[95] flex items-center justify-center bg-black/55 backdrop-blur-[1px] p-4"
      onKeyDown={(e) => {
        if (e.key === 'Escape' || e.key === 'Enter' || e.key === 'F1') {
          e.preventDefault();
          e.stopPropagation();
          onClose();
        }
      }}
      role="dialog"
      aria-modal="true"
    >
      <div
        ref={ref}
        tabIndex={-1}
        className="w-full max-w-3xl max-h-[84vh] rounded-2xl border border-border bg-card shadow-2xl flex flex-col overflow-hidden focus:outline-none"
      >
        <div className="bg-[#0F1E3D] px-5 py-3 text-white flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Keyboard className="size-4 text-sky-300" />
            <h3 className="text-sm font-extrabold">Marg ERP Keyboard Cheat-Sheet (Both Workspaces)</h3>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-1 hover:bg-white/15 cursor-pointer">
            <X className="size-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-4 grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          {groups.map((grp) => (
            <div key={grp.title} className="rounded-xl border border-border bg-background/60 p-3 space-y-2">
              <h4 className="font-extrabold text-foreground text-[11px] uppercase tracking-wider">
                {grp.title}
              </h4>
              <div className="space-y-1.5">
                {grp.items.map(([k, desc]) => (
                  <div key={k} className="flex items-start justify-between gap-2">
                    <kbd className="shrink-0 rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10.5px] font-bold text-foreground">
                      {k}
                    </kbd>
                    <span className="text-right text-muted-foreground">{desc}</span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
        <div className="border-t border-border bg-muted/40 px-4 py-2 text-[11px] text-muted-foreground text-right font-mono">
          Press Esc or Enter to close
        </div>
      </div>
    </div>
  );
};
