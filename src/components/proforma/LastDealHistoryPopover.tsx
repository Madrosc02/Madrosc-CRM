import React, { useEffect } from 'react';
import { Clock, History, Save, Trash2, X } from 'lucide-react';
import { formatINR } from '../../lib/currencyFormat';
import { formatShortDateIN } from '../../lib/partnerProforma';
import type { SkuHistoricalDeal } from '../../lib/proformaCommandHub';

interface LastDealHistoryPopoverProps {
  brandName: string;
  deals: SkuHistoricalDeal[];
  entityLabel?: string;
  onApplyRate: (rate: number, source: SkuHistoricalDeal['source']) => void;
  onClose: () => void;
}

export const LastDealHistoryPopover: React.FC<LastDealHistoryPopoverProps> = ({
  brandName,
  deals,
  entityLabel = 'Party',
  onApplyRate,
  onClose,
}) => {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-[88] flex items-center justify-center bg-slate-950/35 p-3"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Last Deal History"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F172A] shadow-2xl overflow-hidden"
      >
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 bg-[#0F1E3D] px-4 py-2.5 text-white">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-xs font-extrabold">
              <History className="size-3.5 text-sky-300" />
              <span>Last Deal History (Alt+L)</span>
            </div>
            <div className="truncate text-[11px] text-slate-300">{brandName}</div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 hover:bg-white/15 cursor-pointer"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="p-3.5 space-y-2">
          {deals.length === 0 ? (
            <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
              <Clock className="mx-auto mb-1.5 size-6 text-slate-300 dark:text-slate-600" />
              No prior {entityLabel === 'Lead' ? 'lead quote' : 'invoice or proforma'} rates found for this SKU &amp; {entityLabel}.
            </div>
          ) : (
            deals.map((d, idx) => (
              <div
                key={`${d.source}-${d.refNo}-${idx}`}
                className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 px-3 py-2 text-xs tabular-nums"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`rounded px-1.5 py-0 text-[9.5px] font-bold ${
                        d.source === 'Invoice'
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                          : 'bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300'
                      }`}
                    >
                      {d.source}
                    </span>
                    <span className="font-mono font-bold text-slate-800 dark:text-slate-100">
                      {d.refNo}
                    </span>
                    <span className="text-[10.5px] text-slate-500 dark:text-slate-400">
                      {formatShortDateIN(d.date)}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-300">
                    Qty: <strong>{d.qty || '—'}</strong> · Rate:{' '}
                    <strong className="font-mono text-slate-900 dark:text-white">
                      {formatINR(d.rate)}
                    </strong>
                    {d.discountPct > 0 ? ` · Disc ${d.discountPct}%` : ''}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onApplyRate(d.rate, d.source)}
                  className="shrink-0 rounded-lg bg-blue-600 hover:bg-blue-700 px-2.5 py-1.5 text-[11px] font-bold text-white cursor-pointer"
                >
                  Apply Rate
                </button>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};

interface UnsavedChangesDialogProps {
  isOpen: boolean;
  isSaving: boolean;
  onSaveAndReturn: () => void;
  onDiscardChanges: () => void;
  onContinueEditing: () => void;
}

export const UnsavedChangesDialog: React.FC<UnsavedChangesDialogProps> = ({
  isOpen,
  isSaving,
  onSaveAndReturn,
  onDiscardChanges,
  onContinueEditing,
}) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[96] flex items-center justify-center bg-slate-950/55 backdrop-blur-[1px] p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Unsaved Proforma Edits"
    >
      <div className="w-full max-w-sm rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0F172A] shadow-2xl overflow-hidden">
        <div className="border-b border-slate-200 dark:border-slate-800 px-5 py-3.5">
          <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
            Unsaved Proforma Changes
          </h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Save edits before returning to the Proforma Register, or discard them.
          </p>
        </div>
        <div className="p-4 grid grid-cols-1 gap-2">
          <button
            type="button"
            disabled={isSaving}
            onClick={onSaveAndReturn}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-[#0F1E3D] hover:bg-[#1B3A6B] disabled:opacity-50 px-4 text-xs font-extrabold text-white cursor-pointer"
          >
            <Save className="size-3.5" />
            {isSaving ? 'Saving...' : 'Save & Return'}
          </button>
          <button
            type="button"
            onClick={onDiscardChanges}
            className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 px-4 text-xs font-bold text-rose-700 dark:text-rose-300 cursor-pointer"
          >
            <Trash2 className="size-3.5" />
            Discard Changes
          </button>
          <button
            type="button"
            onClick={onContinueEditing}
            className="inline-flex h-9 items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 px-4 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer"
          >
            Continue Editing
          </button>
        </div>
      </div>
    </div>
  );
};
