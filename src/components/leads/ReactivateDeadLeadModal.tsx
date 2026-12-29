import React, { useEffect, useState } from 'react';
import { RotateCcw, ShieldCheck, X } from 'lucide-react';
import { useLeads } from '../../contexts/LeadsContext';
import { useApp } from '../../contexts/AppContext';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { useTeamMembers } from '../../hooks/useTeamMembers';
import type { Lead, LeadStage } from '../../types';
import Spinner from '../ui/Spinner';

interface ReactivateDeadLeadModalProps {
  lead: Lead | null;
  isOpen: boolean;
  onClose: () => void;
  onReactivated?: (updatedLead: Lead) => void;
}

const REACTIVATION_STAGE_OPTIONS: Array<{ value: LeadStage; label: string }> = [
  { value: 'Qualified', label: 'Qualified (Active Discovery)' },
  { value: 'Price List / Sample Kit Sent', label: 'Price List / Sample Kit Sent' },
  { value: 'Pitching & Negotiation', label: 'Pitching & Negotiation' },
  { value: 'New', label: 'New / Fresh Queue' },
];

const QUICK_REACTIVATION_REASONS = [
  'Lead Called Back / Replied on WhatsApp',
  'Drug License Obtained Now',
  'Pricing / Scheme Approved by Admin',
  'Re-Inquiry Verified in Dead Vault',
  'Managerial Second-Opinion Retry',
] as const;

function toLocalDateTimeInputValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export const ReactivateDeadLeadModal: React.FC<ReactivateDeadLeadModalProps> = ({
  lead,
  isOpen,
  onClose,
  onReactivated,
}) => {
  const { reactivateDeadLead } = useLeads();
  const { isDemoMode } = useApp();
  const { userDisplayName } = useAuth();
  const { addToast } = useToast();
  const { memberNames } = useTeamMembers({ workspace: 'leads_acquisition', isDemoMode });

  const [targetStage, setTargetStage] = useState<LeadStage>('Qualified');
  const [assignTo, setAssignTo] = useState('');
  const [reason, setReason] = useState('');
  const [followupLocal, setFollowupLocal] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen || !lead) return;
    setTargetStage('Qualified');
    setAssignTo(lead.assignedTo && lead.assignedTo !== 'Unassigned' ? lead.assignedTo : userDisplayName || 'Unassigned');
    setReason(
      lead.pendingReinquiryAlert
        ? 'Re-Inquiry Verified in Dead Vault'
        : 'Lead Called Back / Replied on WhatsApp',
    );
    setFollowupLocal(toLocalDateTimeInputValue(new Date(Date.now() + 2 * 3600_000)));
  }, [isOpen, lead, userDisplayName]);

  if (!isOpen || !lead) return null;

  const execChoices = Array.from(
    new Set([lead.assignedTo, userDisplayName, ...memberNames, 'Unassigned'].filter(Boolean) as string[]),
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reason.trim()) {
      addToast('Please enter a reason to reactivate this dead lead.', 'info');
      return;
    }
    setSubmitting(true);
    try {
      const nextFollowupIso = followupLocal ? new Date(followupLocal).toISOString() : null;
      const updated = await reactivateDeadLead({
        leadId: lead.id,
        targetStage,
        reason: reason.trim(),
        assignTo: assignTo || lead.assignedTo,
        nextFollowupAt: nextFollowupIso,
      });
      addToast(`${lead.firmName} reactivated into ${targetStage} pipeline.`, 'success');
      onReactivated?.(updated);
      onClose();
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Failed to reactivate lead.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-border bg-card shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border bg-emerald-50/70 dark:bg-emerald-950/30 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex size-9 items-center justify-center rounded-xl bg-emerald-600 text-white">
              <RotateCcw className="size-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-foreground">Reactivate Lead from Dead Vault</h2>
              <p className="text-[11px] text-muted-foreground">
                {lead.firmName} · {lead.leadCode}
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

        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-xs">
          <div className="rounded-xl border border-emerald-500/35 bg-emerald-50/60 dark:bg-emerald-950/25 p-3 text-emerald-900 dark:text-emerald-200 flex items-start gap-2">
            <ShieldCheck className="size-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
            <span>
              Reactivating clears the Dead status, restores the lead back into Calling Loops &amp; Kanban, schedules a fresh follow-up, and appends an immutable IST reactivation log.
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                Target Active Stage
              </label>
              <select
                value={targetStage}
                onChange={(e) => setTargetStage(e.target.value as LeadStage)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs font-semibold text-foreground"
              >
                {REACTIVATION_STAGE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                Assign Executive
              </label>
              <select
                value={assignTo}
                onChange={(e) => setAssignTo(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs font-semibold text-foreground"
              >
                {execChoices.map((ex) => (
                  <option key={ex} value={ex}>
                    {ex}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Next Follow-Up Call Time
            </label>
            <input
              type="datetime-local"
              value={followupLocal}
              onChange={(e) => setFollowupLocal(e.target.value)}
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs font-mono text-foreground"
            />
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Reactivation Reason *
            </label>
            <div className="flex flex-wrap gap-1.5 mb-2">
              {QUICK_REACTIVATION_REASONS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setReason(preset)}
                  className={`rounded-full border px-2.5 py-0.5 text-[10.5px] font-semibold cursor-pointer ${
                    reason === preset
                      ? 'border-emerald-600 bg-emerald-600 text-white'
                      : 'border-border bg-muted/40 text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Explain why this lead is being returned to active calling..."
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs text-foreground"
              required
            />
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-border pt-3">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-border px-3.5 py-2 text-xs font-semibold text-foreground hover:bg-muted cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
            >
              {submitting ? <Spinner className="size-3.5" /> : <RotateCcw className="size-3.5" />}
              Reactivate into Active Loop
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
