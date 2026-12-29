import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  GitMerge,
  Plus,
  Sparkles,
  X,
} from 'lucide-react';
import { useLeads } from '../../contexts/LeadsContext';
import { useToast } from '../../contexts/ToastContext';
import { formatINR } from '../../lib/currencyFormat';
import type { Lead } from '../../types';
import Spinner from '../ui/Spinner';

export interface DuplicateInquiryPayload {
  firmName: string;
  contactPerson: string;
  phone: string;
  source: string;
  district?: string;
  state?: string;
  segments?: string[];
  newMolecules?: string[];
  notes?: string;
}

interface DuplicateMergeModalProps {
  isOpen: boolean;
  onClose: () => void;
  existingLead: Lead | null;
  newInquiry: DuplicateInquiryPayload;
  onMerged?: (updatedLead: Lead) => void;
}

export const DuplicateMergeModal: React.FC<DuplicateMergeModalProps> = ({
  isOpen,
  onClose,
  existingLead,
  newInquiry,
  onMerged,
}) => {
  const { mergeDuplicateLead } = useLeads();
  const { addToast } = useToast();

  const [moleculeInput, setMoleculeInput] = useState(
    (newInquiry.newMolecules || newInquiry.segments || []).join(', '),
  );
  const [mergeNotes, setMergeNotes] = useState(
    newInquiry.notes ||
      `Re-inquiry via ${newInquiry.source}${
        newInquiry.firmName ? ` (${newInquiry.firmName})` : ''
      }`,
  );
  const [isMerging, setIsMerging] = useState(false);
  const [reactivateDead, setReactivateDead] = useState(false);

  const isDeadExistingLead = existingLead?.stage === 'Lost';

  const parsedNewMolecules = useMemo(
    () =>
      moleculeInput
        .split(/[,;\n]/)
        .map((m) => m.trim())
        .filter(Boolean),
    [moleculeInput],
  );

  if (!isOpen || !existingLead) return null;

  const projectedScore = Math.min(100, (existingLead.readinessScore || 50) + 10);

  const handleMerge = async () => {
    setIsMerging(true);
    try {
      const updated = await mergeDuplicateLead({
        existingLeadId: existingLead.id,
        newMolecules: parsedNewMolecules,
        newSource: newInquiry.source,
        newNotes: mergeNotes.trim() || undefined,
        reactivateDead: isDeadExistingLead ? reactivateDead : undefined,
      });
      addToast(
        isDeadExistingLead && !reactivateDead
          ? `Logged re-inquiry on Dead lead ${updated.leadCode} — kept safely in Dead Vault (pending review).`
          : `Merged new demand into ${updated.leadCode} (${updated.firmName}) & reset 15-min SLA!`,
        isDeadExistingLead && !reactivateDead ? 'info' : 'success',
      );
      onMerged?.(updated);
      onClose();
    } catch (err: any) {
      addToast(err?.message || 'Failed to merge duplicate lead', 'error');
    } finally {
      setIsMerging(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl overflow-hidden rounded-2xl border border-border bg-card shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border bg-amber-50/75 dark:bg-amber-950/35 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <GitMerge className="size-5 text-amber-700 dark:text-amber-300" />
            <div>
              <h2 className="text-base font-bold text-foreground">
                Smart Duplicate Merge · Existing Pipeline Lead Detected
              </h2>
              <p className="text-xs text-muted-foreground">
                Merge demanded molecules, preserve call history, boost Readiness +10 &amp; reset 15-minute SLA
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted cursor-pointer"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="p-6 space-y-5 text-xs">
          {/* Side-by-Side Comparison */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Existing Lead Card */}
            <div className="rounded-xl border border-border bg-background p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="rounded bg-muted px-2 py-0.5 font-mono text-[11px] font-bold text-foreground">
                  Existing Lead · {existingLead.leadCode}
                </span>
                <span className="rounded-full border border-border bg-muted/50 px-2 py-0.5 text-[10px] font-semibold text-foreground">
                  {existingLead.stage}
                </span>
              </div>
              <div>
                <p className="text-sm font-bold text-foreground">{existingLead.firmName}</p>
                <p className="text-muted-foreground">
                  {existingLead.contactPerson} · <span className="font-mono">{existingLead.phoneNormalized}</span>
                </p>
                <p className="text-muted-foreground">
                  {existingLead.district}, {existingLead.state} · Owner: <strong>{existingLead.assignedTo}</strong>
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5 pt-1">
                <span className="rounded-md bg-muted/70 px-2 py-0.5 font-semibold text-foreground">
                  Score: {existingLead.readinessScore}/100
                </span>
                <span className="rounded-md bg-muted/70 px-2 py-0.5 font-mono font-semibold text-foreground">
                  {formatINR(existingLead.expectedFirstOrderValue)}
                </span>
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-1">
                  Existing Demanded Molecules ({existingLead.demandedMolecules.length})
                </p>
                {existingLead.demandedMolecules.length === 0 ? (
                  <p className="text-muted-foreground italic">None recorded yet</p>
                ) : (
                  <div className="flex flex-wrap gap-1">
                    {existingLead.demandedMolecules.map((mol) => (
                      <span
                        key={mol}
                        className="rounded-full border border-primary/30 bg-info-soft px-2 py-0.5 text-[10px] font-semibold text-primary"
                      >
                        {mol}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* New Inquiry Card */}
            <div className="rounded-xl border border-amber-500/35 bg-amber-50/50 dark:bg-amber-950/20 p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1 rounded bg-amber-500/20 px-2 py-0.5 text-[11px] font-bold text-amber-900 dark:text-amber-200">
                  <AlertTriangle className="size-3" /> Incoming Re-Inquiry
                </span>
                <span className="rounded-full border border-amber-500/35 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-300">
                  {newInquiry.source}
                </span>
              </div>
              <div>
                <p className="text-sm font-bold text-foreground">{newInquiry.firmName || existingLead.firmName}</p>
                <p className="text-muted-foreground">
                  {newInquiry.contactPerson || existingLead.contactPerson} ·{' '}
                  <span className="font-mono">{newInquiry.phone || existingLead.phoneNormalized}</span>
                </p>
                {(newInquiry.district || newInquiry.state) && (
                  <p className="text-muted-foreground">
                    {newInquiry.district || existingLead.district}, {newInquiry.state || existingLead.state}
                  </p>
                )}
              </div>
              <div>
                <label className="mb-1 flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  <Plus className="size-3" /> Molecules / Segments to Merge (comma separated)
                </label>
                <input
                  type="text"
                  value={moleculeInput}
                  onChange={(e) => setMoleculeInput(e.target.value)}
                  placeholder="e.g. Cefixime 200mg, Rabeprazole + Domperidone SR"
                  className="w-full rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs text-foreground"
                />
              </div>
              <div>
                <label className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  Re-Inquiry Merge Note
                </label>
                <textarea
                  rows={2}
                  value={mergeNotes}
                  onChange={(e) => setMergeNotes(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs text-foreground"
                />
              </div>
            </div>
          </div>

          {/* Dead Lead Re-Inquiry Guard OR Standard Merge Outcome Preview */}
          {isDeadExistingLead ? (
            <div className="rounded-xl border border-rose-500/40 bg-rose-50/75 dark:bg-rose-950/35 p-3.5 space-y-2.5 text-rose-900 dark:text-rose-200">
              <div className="flex items-start gap-2">
                <AlertTriangle className="size-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
                <div>
                  <p className="font-bold">Dead Lead Re-Inquiry Guard Active</p>
                  <p className="text-[11px] opacity-90">
                    This prospect is currently inside the Dead Leads Vault. Merging by default records the new demand &amp; raises a Pending Re-Inquiry alert without automatically putting them back into active calling loops.
                  </p>
                </div>
              </div>
              <label className="flex items-center gap-2 rounded-lg border border-rose-400/50 bg-white/80 dark:bg-slate-900/70 px-3 py-2 font-semibold text-foreground cursor-pointer">
                <input
                  type="checkbox"
                  checked={reactivateDead}
                  onChange={(e) => setReactivateDead(e.target.checked)}
                  className="rounded border-input text-emerald-600"
                />
                <span>Explicitly Reactivate this Dead Lead into Qualified Call Loop (15m SLA)</span>
              </label>
            </div>
          ) : (
            <div className="rounded-xl border border-emerald-500/35 bg-emerald-50/75 dark:bg-emerald-950/35 p-3.5 flex flex-wrap items-center justify-between gap-3 text-emerald-900 dark:text-emerald-200">
              <div className="flex flex-wrap items-center gap-4">
                <span className="inline-flex items-center gap-1.5 font-semibold">
                  <Sparkles className="size-4 text-emerald-600 dark:text-emerald-400" />
                  Readiness Score: {existingLead.readinessScore} <ArrowRight className="size-3" />{' '}
                  <strong>{projectedScore}/100</strong>
                </span>
                <span className="inline-flex items-center gap-1.5 font-semibold">
                  <Clock className="size-4 text-emerald-600 dark:text-emerald-400" />
                  Next Follow-Up SLA: <strong>Reset to 15 min from now</strong>
                </span>
                <span className="inline-flex items-center gap-1.5 font-semibold">
                  <CheckCircle2 className="size-4 text-emerald-600 dark:text-emerald-400" />
                  Activity Log: <strong>Re-Inquiry Merged</strong>
                </span>
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2.5 border-t border-border bg-muted/40 px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-border bg-background px-4 py-2 text-xs font-semibold text-foreground hover:bg-muted cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isMerging}
            onClick={() => void handleMerge()}
            className="inline-flex items-center gap-2 rounded-lg bg-amber-600 px-4 py-2 text-xs font-bold text-white hover:bg-amber-700 disabled:opacity-50 cursor-pointer"
          >
            {isMerging ? <Spinner className="size-3.5" /> : <GitMerge className="size-3.5" />}
            Merge Demand &amp; Reset 15m SLA
          </button>
        </div>
      </div>
    </div>
  );
};
