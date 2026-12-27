import React, { useMemo, useState } from 'react';
import { AlertTriangle, ShieldOff, X } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useApp } from '../../contexts/AppContext';
import { useLeads } from '../../contexts/LeadsContext';
import { useTeamMembers } from '../../hooks/useTeamMembers';
import { useToast } from '../../contexts/ToastContext';
import type { AdminUserRecord } from '../../lib/adminGovernance';

interface OffboardUserModalProps {
  targetUser: AdminUserRecord | null;
  isOpen: boolean;
  performedBy: string;
  onClose: () => void;
  onOffboarded: () => void;
}

export const OffboardUserModal: React.FC<OffboardUserModalProps> = ({
  targetUser,
  isOpen,
  performedBy,
  onClose,
  onOffboarded,
}) => {
  const { isDemoMode, customers } = useApp();
  const { leads, acquisitionTasks } = useLeads();
  const { members } = useTeamMembers({ isDemoMode });
  const { addToast } = useToast();

  const [replacementUserId, setReplacementUserId] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const replacementOptions = useMemo(
    () =>
      members.filter(
        (m) =>
          targetUser &&
          m.userId !== (targetUser.user_id || targetUser.id) &&
          (m.email || '').toLowerCase() !== (targetUser.email || '').toLowerCase() &&
          m.isActive,
      ),
    [members, targetUser],
  );

  const impactCounts = useMemo(() => {
    if (!targetUser) return { openLeads: 0, pendingTasks: 0, clients: 0 };
    const matchNames = new Set(
      [
        targetUser.name || '',
        targetUser.email,
        targetUser.email.split('@')[0] || '',
      ]
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean),
    );
    const openLeads = leads.filter(
      (l) =>
        l.stage !== 'Converted' &&
        l.stage !== 'Lost' &&
        matchNames.has(String(l.assignedTo || '').trim().toLowerCase()),
    ).length;
    const pendingTasks = acquisitionTasks.filter(
      (t) =>
        t.status !== 'Completed' &&
        matchNames.has(String(t.assignedTo || '').trim().toLowerCase()),
    ).length;
    const clients = customers.filter((c) =>
      (c.tags || []).some((tag) => {
        const lower = tag.toLowerCase();
        if (!lower.startsWith('owner:') && !lower.startsWith('exec:')) return false;
        const owner = lower.split(':')[1]?.trim() || '';
        return matchNames.has(owner);
      }),
    ).length;
    return { openLeads, pendingTasks, clients };
  }, [targetUser, leads, acquisitionTasks, customers]);

  if (!isOpen || !targetUser) return null;

  const chosen =
    replacementOptions.find((m) => m.userId === replacementUserId) || replacementOptions[0] || null;

  const handleConfirm = async () => {
    if (!chosen) {
      addToast('Select a replacement active executive first.', 'info');
      return;
    }
    setIsSubmitting(true);
    try {
      const { error } = await supabase.rpc('offboard_and_reassign_user', {
        p_target_user_id: targetUser.user_id || targetUser.id,
        p_reassign_to_name: chosen.displayName,
        p_reassign_to_user_id: chosen.userId,
        p_performed_by: performedBy,
      });
      if (error) throw error;
      addToast(
        `Offboarded ${targetUser.name || targetUser.email} and reassigned active records to ${chosen.displayName}.`,
        'success',
      );
      onOffboarded();
      onClose();
    } catch (err) {
      addToast(
        err instanceof Error
          ? err.message
          : 'Run phase6a_security_dlp_and_revenue_radar.sql in Supabase first.',
        'error',
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-[1px] p-4">
      <div className="w-full max-w-lg rounded-2xl border border-rose-500/40 bg-card shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-border bg-rose-50/70 dark:bg-rose-950/35 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 text-rose-700 dark:text-rose-300">
            <ShieldOff className="size-5 shrink-0" />
            <div>
              <h2 className="text-sm font-extrabold">
                Offboard / Kill Switch — {targetUser.name || targetUser.email}
              </h2>
              <p className="text-[11px] opacity-90">{targetUser.email}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 hover:bg-rose-500/15 cursor-pointer"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          <div className="rounded-xl border border-amber-500/40 bg-amber-50/75 dark:bg-amber-950/35 p-3 flex items-start gap-2 text-amber-900 dark:text-amber-200">
            <AlertTriangle className="size-4 shrink-0 mt-0.5" />
            <p>
              This immediately revokes login access (`is_active = false`), logs them out on their next check, and atomically reassigns all open leads and pending tasks in one transaction.
            </p>
          </div>

          <div className="grid grid-cols-3 gap-2.5 text-center">
            <div className="rounded-xl border border-border bg-muted/40 p-3">
              <p className="text-lg font-extrabold text-foreground tabular-nums">
                {impactCounts.openLeads}
              </p>
              <p className="text-[10px] font-semibold text-muted-foreground">Open Leads</p>
            </div>
            <div className="rounded-xl border border-border bg-muted/40 p-3">
              <p className="text-lg font-extrabold text-foreground tabular-nums">
                {impactCounts.pendingTasks}
              </p>
              <p className="text-[10px] font-semibold text-muted-foreground">Pending Tasks</p>
            </div>
            <div className="rounded-xl border border-border bg-muted/40 p-3">
              <p className="text-lg font-extrabold text-foreground tabular-nums">
                {impactCounts.clients}
              </p>
              <p className="text-[10px] font-semibold text-muted-foreground">Assigned Clients</p>
            </div>
          </div>

          <div>
            <label className="font-bold text-foreground">
              Reassign Open Leads &amp; Tasks To
            </label>
            <select
              value={chosen?.userId || ''}
              onChange={(e) => setReplacementUserId(e.target.value)}
              className="mt-1.5 w-full rounded-xl border border-input bg-background px-3 py-2 text-xs font-semibold text-foreground"
            >
              {replacementOptions.length === 0 ? (
                <option value="">No other active team member available</option>
              ) : (
                replacementOptions.map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {m.displayName} ({m.email})
                  </option>
                ))
              )}
            </select>
          </div>
        </div>

        <div className="px-5 py-3.5 border-t border-border bg-muted/20 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-border bg-background px-4 py-2 text-xs font-semibold text-foreground hover:bg-muted cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isSubmitting || !chosen}
            onClick={() => void handleConfirm()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-700 cursor-pointer disabled:opacity-50"
          >
            <ShieldOff className="size-3.5" />
            {isSubmitting ? 'Revoking & Reassigning...' : 'Revoke Access & Reassign'}
          </button>
        </div>
      </div>
    </div>
  );
};
