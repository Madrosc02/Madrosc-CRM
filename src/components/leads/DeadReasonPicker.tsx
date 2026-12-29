import React from 'react';
import { AlertTriangle, CheckCircle2, PhoneOff, X } from 'lucide-react';
import {
  DEAD_REASON_BUCKETS,
  DEAD_REASON_OPTIONS,
  getDeadReasonMeta,
} from '../../lib/superAdminIntelligenceEngine';
import type { DeadReasonCategory, DeadReasonCode, LeadLostReason } from '../../types';

export interface ControlledDeadSelection {
  code: DeadReasonCode;
  category: DeadReasonCategory;
  legacyLostReason: LeadLostReason;
  note: string;
}

interface ControlledDeadReasonPickerProps {
  selectedCode: DeadReasonCode;
  note?: string;
  onChangeCode: (code: DeadReasonCode, category: DeadReasonCategory, legacyLostReason: LeadLostReason) => void;
  onChangeNote?: (note: string) => void;
  compact?: boolean;
  label?: string;
}

export const ControlledDeadReasonPicker: React.FC<ControlledDeadReasonPickerProps> = ({
  selectedCode,
  note = '',
  onChangeCode,
  onChangeNote,
  compact = false,
  label = 'Controlled Dead / Disqualification Reason *',
}) => {
  const activeMeta = getDeadReasonMeta(selectedCode);

  return (
    <div className="space-y-2">
      <label className="text-[10px] font-bold uppercase tracking-wider text-rose-700 dark:text-rose-300 block">
        {label}
      </label>

      <select
        value={selectedCode === 'legacy_uncategorized' ? 'price_rate_high' : selectedCode}
        onChange={(e) => {
          const spec = getDeadReasonMeta(e.target.value as DeadReasonCode);
          onChangeCode(
            spec.code,
            spec.category,
            spec.legacyLostReason as LeadLostReason,
          );
        }}
        className="w-full rounded-lg border border-rose-300 dark:border-rose-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs font-semibold text-foreground focus:outline-none focus:ring-2 focus:ring-rose-500/30"
      >
        {DEAD_REASON_BUCKETS.filter((b) => b.category !== 'legacy_uncategorized').map((bucket) => (
          <optgroup key={bucket.category} label={`— ${bucket.label} —`}>
            {DEAD_REASON_OPTIONS.filter((opt) => opt.category === bucket.category).map((opt) => (
              <option key={opt.code} value={opt.code}>
                {opt.label}
              </option>
            ))}
          </optgroup>
        ))}
      </select>

      {!compact && (
        <div className="flex flex-wrap items-center gap-1.5 text-[10.5px]">
          <span className="inline-flex items-center rounded-md border border-rose-200 dark:border-rose-800/60 bg-white dark:bg-slate-900 px-2 py-0.5 font-semibold text-rose-800 dark:text-rose-200">
            Bucket: {activeMeta.categoryLabel}
          </span>
          <span className="text-rose-700/80 dark:text-rose-300/80">{activeMeta.description}</span>
        </div>
      )}

      {onChangeNote && (
        <input
          type="text"
          value={note}
          onChange={(e) => onChangeNote(e.target.value)}
          placeholder="Optional short note (max 140 chars)..."
          maxLength={140}
          className="w-full rounded-lg border border-rose-200 dark:border-rose-800 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-rose-400"
        />
      )}
    </div>
  );
};

interface InvalidNumberConfirmModalProps {
  open: boolean;
  leadName: string;
  phoneNormalized: string;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const InvalidNumberConfirmModal: React.FC<InvalidNumberConfirmModalProps> = ({
  open,
  leadName,
  phoneNormalized,
  busy = false,
  onConfirm,
  onCancel,
}) => {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 bg-rose-50/70 dark:bg-rose-950/30 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex size-8 items-center justify-center rounded-lg bg-rose-600 text-white">
              <PhoneOff className="size-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Mark Dead · Contact Issue
              </h3>
              <p className="text-[11px] text-rose-700 dark:text-rose-300 font-medium">
                Invalid / Wrong Number Auto-Routing
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="rounded-lg p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="p-5 space-y-3 text-xs text-slate-700 dark:text-slate-300">
          <p className="text-sm font-semibold text-slate-900 dark:text-white leading-snug">
            Mark <span className="text-rose-700 dark:text-rose-300">{leadName}</span> ({phoneNormalized}) as{' '}
            <span className="font-bold">Dead → Contact Issue (Invalid / Wrong Number)</span>?
          </p>
          <div className="rounded-xl border border-amber-200 dark:border-amber-800/60 bg-amber-50/60 dark:bg-amber-950/25 p-3 space-y-1 text-[11px] text-amber-900 dark:text-amber-200">
            <p className="font-semibold flex items-center gap-1.5">
              <AlertTriangle className="size-3.5 shrink-0" />
              What happens immediately:
            </p>
            <ul className="list-disc pl-4 space-y-0.5">
              <li>Sets stage to Dead / Lost (`invalid_wrong_number`) so reps never re-dial bad data.</li>
              <li>Clears any scheduled callback / alarm from calling queues.</li>
              <li>Excluded from 7× unanswered call streaks so source junk % stays 100% accurate.</li>
            </ul>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 px-5 py-3">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 px-4 py-1.5 text-xs font-bold text-white shadow-xs disabled:opacity-50 cursor-pointer"
          >
            <CheckCircle2 className="size-3.5" />
            {busy ? 'Marking Dead...' : 'Confirm Invalid / Mark Dead'}
          </button>
        </div>
      </div>
    </div>
  );
};
