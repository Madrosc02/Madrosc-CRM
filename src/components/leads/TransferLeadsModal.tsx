import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRightLeft, Bell, CheckCircle2, Info, ShieldAlert, X } from 'lucide-react';
import { useLeads } from '../../contexts/LeadsContext';
import { useApp } from '../../contexts/AppContext';
import { useAuth } from '../../contexts/AuthContext';
import { useUserPermissions } from '../../hooks/useUserPermissions';
import { useToast } from '../../contexts/ToastContext';
import { useTeamMembers } from '../../hooks/useTeamMembers';
import {
  formatTransferAuditRemarkIST,
  partitionTransferSelection,
  TRANSFER_REASONS,
} from '../../lib/leadTransferEngine';
import type { Lead } from '../../types';
import Spinner from '../ui/Spinner';

interface TransferLeadsModalProps {
  leadsToTransfer: Lead[];
  isOpen: boolean;
  onClose: () => void;
  onTransferred?: (result: { transferredCount: number; toExecutive: string }) => void;
}

export const TransferLeadsModal: React.FC<TransferLeadsModalProps> = ({
  leadsToTransfer,
  isOpen,
  onClose,
  onTransferred,
}) => {
  const { transferLeadsBetweenExecutives } = useLeads();
  const { isDemoMode } = useApp();
  const { user, userDisplayName, enterpriseRole } = useAuth();
  const { isSuperAdmin, hasAuthority } = useUserPermissions();
  const { addToast } = useToast();
  const { members, loading: loadingMembers } = useTeamMembers({
    workspace: 'leads_acquisition',
    isDemoMode,
  });

  const [toExecutiveName, setToExecutiveName] = useState('');
  const [reason, setReason] = useState<string>(TRANSFER_REASONS[0]);
  const [handoverNote, setHandoverNote] = useState('');
  const [resetHandoverSla, setResetHandoverSla] = useState(true);
  const [includeDead, setIncludeDead] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const actor = useMemo(
    () => ({
      email: user?.email,
      displayName: userDisplayName,
      isSuperAdmin,
      enterpriseRole,
      canReassignOwn: hasAuthority('can_reassign_leads'),
      canTransferTeam: hasAuthority('can_transfer_team_leads'),
    }),
    [user?.email, userDisplayName, isSuperAdmin, enterpriseRole, hasAuthority],
  );

  const hasAnyDeadInSelection = useMemo(
    () => leadsToTransfer.some((l) => l.stage === 'Lost'),
    [leadsToTransfer],
  );

  useEffect(() => {
    if (!isOpen) return;
    setReason(TRANSFER_REASONS[0]);
    setHandoverNote('');
    setResetHandoverSla(true);
    setIncludeDead(false);

    const singleCurrentOwner =
      leadsToTransfer.length === 1 ? (leadsToTransfer[0]?.assignedTo || '').toLowerCase() : '';
    const firstDifferent = members.find(
      (m) => m.displayName.toLowerCase() !== singleCurrentOwner,
    );
    setToExecutiveName(firstDifferent?.displayName || members[0]?.displayName || '');
  }, [isOpen, members, leadsToTransfer]);

  const selectedMember = useMemo(
    () =>
      members.find(
        (m) => m.displayName.trim().toLowerCase() === toExecutiveName.trim().toLowerCase(),
      ) || null,
    [members, toExecutiveName],
  );

  const partition = useMemo(
    () =>
      partitionTransferSelection({
        selectedLeads: leadsToTransfer,
        toExecutiveName,
        actor,
        includeDead,
      }),
    [leadsToTransfer, toExecutiveName, actor, includeDead],
  );

  const previewRemark = useMemo(() => {
    const sampleFrom = leadsToTransfer[0]?.assignedTo || 'Previous Executive';
    return formatTransferAuditRemarkIST({
      fromExecutive: sampleFrom,
      toExecutive: toExecutiveName || 'New Executive',
      transferredBy: userDisplayName || user?.email || 'Owner',
      reason,
      handoverNote,
    });
  }, [leadsToTransfer, toExecutiveName, userDisplayName, user?.email, reason, handoverNote]);

  if (!isOpen || leadsToTransfer.length === 0) return null;

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!toExecutiveName.trim()) {
      addToast('Please select a target executive.', 'info');
      return;
    }
    if (partition.transferable.length === 0) {
      addToast('No eligible leads selected for transfer.', 'info');
      return;
    }
    setSubmitting(true);
    try {
      const res = await transferLeadsBetweenExecutives({
        leadIds: leadsToTransfer.map((l) => l.id),
        toExecutiveName: toExecutiveName.trim(),
        toUserId: selectedMember?.userId || null,
        reason: reason.trim() || TRANSFER_REASONS[0],
        handoverNote: handoverNote.trim() || undefined,
        resetHandoverSla,
        includeDead,
      });
      addToast(
        `Transferred ${res.transferredCount} lead(s) to ${res.toExecutive} with full history & IST audit log.`,
        'success',
      );
      onTransferred?.({
        transferredCount: res.transferredCount,
        toExecutive: res.toExecutive,
      });
      onClose();
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Lead transfer failed.', 'error');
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
        className="w-full max-w-xl rounded-2xl border border-border bg-card shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border bg-muted/40 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex size-9 items-center justify-center rounded-xl bg-primary text-primary-foreground">
              <ArrowRightLeft className="size-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-foreground">
                Transfer {leadsToTransfer.length === 1 ? 'Lead' : `${leadsToTransfer.length} Leads`} Between Executives
              </h2>
              <p className="text-[11px] text-muted-foreground">
                {leadsToTransfer.length === 1
                  ? `${leadsToTransfer[0].firmName} · Current Owner: ${leadsToTransfer[0].assignedTo}`
                  : `Selected ${leadsToTransfer.length} lead(s) across Acquisition Workspace`}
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

        <form onSubmit={handleConfirm} className="p-5 space-y-4 text-xs">
          {/* Selection Integrity Summary */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="size-3.5" />
              Ready to Transfer: {partition.transferable.length}
            </span>
            {partition.skippedConverted.length > 0 && (
              <span className="rounded-full bg-amber-500/15 px-2.5 py-1 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                Skipped Converted: {partition.skippedConverted.length}
              </span>
            )}
            {partition.skippedDead.length > 0 && (
              <span className="rounded-full bg-rose-500/15 px-2.5 py-1 text-[11px] font-semibold text-rose-700 dark:text-rose-300">
                Dead Vault Protected: {partition.skippedDead.length}
              </span>
            )}
            {partition.skippedAlreadyOwned.length > 0 && (
              <span className="rounded-full bg-muted px-2.5 py-1 text-[11px] font-semibold text-muted-foreground">
                Already Assigned: {partition.skippedAlreadyOwned.length}
              </span>
            )}
            {partition.skippedForbidden.length > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 px-2.5 py-1 text-[11px] font-semibold text-rose-700 dark:text-rose-300">
                <ShieldAlert className="size-3" />
                No Authority: {partition.skippedForbidden.length}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                Receiving Executive *
              </label>
              <select
                value={toExecutiveName}
                onChange={(e) => setToExecutiveName(e.target.value)}
                disabled={loadingMembers}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs font-semibold text-foreground"
                required
              >
                <option value="">{loadingMembers ? 'Loading executives...' : 'Select target executive...'}</option>
                {members.map((m) => (
                  <option key={m.userId || m.displayName} value={m.displayName}>
                    {m.displayName} ({m.enterpriseRole.replace(/_/g, ' ')})
                  </option>
                ))}
                <option value="Unassigned">Unassigned (Shared Pool)</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                Transfer Reason *
              </label>
              <select
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs font-semibold text-foreground"
              >
                {TRANSFER_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Handover Note for New Owner (Optional)
            </label>
            <textarea
              rows={2}
              value={handoverNote}
              onChange={(e) => setHandoverNote(e.target.value)}
              placeholder="e.g. Prospect asked for Pediatric + Cardiac rate sheet after 4 PM; quoted LPI-2026-0041."
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs text-foreground"
            />
          </div>

          <div className="space-y-2 rounded-xl border border-border bg-muted/25 p-3">
            <label className="flex items-center gap-2 cursor-pointer font-semibold text-foreground">
              <input
                type="checkbox"
                checked={resetHandoverSla}
                onChange={(e) => setResetHandoverSla(e.target.checked)}
                className="rounded border-input text-primary"
              />
              <span>Reset new-owner 15-minute response SLA from handover time</span>
            </label>

            {hasAnyDeadInSelection && (
              <label className="flex items-center gap-2 cursor-pointer font-semibold text-rose-700 dark:text-rose-300">
                <input
                  type="checkbox"
                  checked={includeDead}
                  onChange={(e) => setIncludeDead(e.target.checked)}
                  className="rounded border-input text-rose-600"
                />
                <span>
                  Also transfer Dead Vault record(s) (remains Dead in Vault — will NOT wake into Call Loop)
                </span>
              </label>
            )}
          </div>

          {/* Automatic Audit Remark + History Preservation Preview */}
          <div className="rounded-xl border border-sky-500/35 bg-sky-50/70 dark:bg-sky-950/25 p-3 space-y-1.5 text-sky-950 dark:text-sky-100">
            <div className="flex items-center gap-1.5 font-bold text-[11px] uppercase tracking-wider">
              <Info className="size-3.5 text-sky-600 dark:text-sky-400" />
              Automatic Audit Trail &amp; Full History Transfer
            </div>
            <p className="text-[11px] leading-relaxed">
              All previous call remarks, sample dispatches, Proformas (`LPI`), and pending follow-up tasks automatically transfer cleanly.
              {selectedMember?.userId && (
                <span className="inline-flex items-center gap-1 ml-1 font-semibold">
                  <Bell className="size-3" /> Receiving rep gets an instant notification.
                </span>
              )}
            </p>
            <p className="rounded-lg border border-sky-500/25 bg-white/80 dark:bg-slate-900/70 px-2.5 py-1.5 font-mono text-[10.5px] text-foreground break-words">
              {previewRemark}
            </p>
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
              disabled={submitting || partition.transferable.length === 0 || !toExecutiveName.trim()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-bold text-primary-foreground hover:bg-primary-hover disabled:opacity-45 cursor-pointer"
            >
              {submitting ? <Spinner className="size-3.5" /> : <ArrowRightLeft className="size-3.5" />}
              Confirm Transfer ({partition.transferable.length})
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
