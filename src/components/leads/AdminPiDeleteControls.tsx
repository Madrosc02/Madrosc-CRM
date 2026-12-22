import React, { useState } from 'react';
import { RotateCcw, Trash2 } from 'lucide-react';
import {
  purgeLeadProformaForeverInDb,
  restoreLeadProformaInDb,
  softDeleteLeadProformaInDb,
} from '../../services/leadsApi';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { formatINR } from '../../lib/currencyFormat';
import type { LeadProforma } from '../../types';

interface AdminPiDeleteButtonProps {
  proforma: LeadProforma;
  onChanged: () => void;
}

export const AdminPiDeleteButton: React.FC<AdminPiDeleteButtonProps> = ({
  proforma,
  onChanged,
}) => {
  const { user, enterpriseRole } = useAuth();
  const { addToast } = useToast();
  const isSuperAdmin =
    enterpriseRole === 'super_admin' ||
    String(user?.email || '').toLowerCase() === 'mirmehrajahmad31@gmail.com';

  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  if (!isSuperAdmin) return null;

  const handleSoftDelete = async () => {
    setBusy(true);
    try {
      await softDeleteLeadProformaInDb(proforma.id, reason);
      addToast(`Moved ${proforma.proformaNumber} to Deleted PIs.`, 'success');
      setOpen(false);
      setReason('');
      onChanged();
    } catch (err: any) {
      addToast(err?.message || 'Failed to delete Proforma Invoice.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title="Delete PI (Super Admin)"
        className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-2 py-1 text-xs font-semibold text-rose-600 hover:bg-rose-500/20 dark:text-rose-400 cursor-pointer"
      >
        Delete
      </button>

      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 text-left">
          <div className="w-full max-w-md rounded-xl border border-border bg-card p-5 shadow-2xl space-y-3 text-xs">
            <h3 className="text-sm font-bold text-foreground">Delete Proforma Invoice?</h3>
            <div className="rounded-lg border border-border bg-muted/40 p-3 space-y-1">
              <div><strong>PI #:</strong> {proforma.proformaNumber}</div>
              <div><strong>Party / Lead:</strong> {proforma.billToFirm}</div>
              <div><strong>Grand Total:</strong> {formatINR(proforma.grandTotal)}</div>
            </div>
            <div>
              <label className="font-semibold text-muted-foreground">Reason (optional)</label>
              <input
                type="text"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. Test PI / Duplicate entry"
                className="mt-1 w-full rounded-lg border border-input bg-background px-3 py-2 text-foreground"
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-lg border border-border px-3 py-1.5 font-semibold hover:bg-muted cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSoftDelete()}
                className="rounded-lg bg-rose-600 px-3.5 py-1.5 font-bold text-white hover:bg-rose-700 cursor-pointer disabled:opacity-50"
              >
                {busy ? 'Deleting...' : 'Delete PI'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

interface AdminDeletedPiActionsProps {
  proforma: LeadProforma;
  onChanged: () => void;
}

export const AdminDeletedPiActions: React.FC<AdminDeletedPiActionsProps> = ({
  proforma,
  onChanged,
}) => {
  const { addToast } = useToast();
  const [confirmPurge, setConfirmPurge] = useState(false);
  const [busy, setBusy] = useState(false);

  const handleRestore = async () => {
    setBusy(true);
    try {
      await restoreLeadProformaInDb(proforma.id);
      addToast(`Restored ${proforma.proformaNumber}.`, 'success');
      onChanged();
    } catch (err: any) {
      addToast(err?.message || 'Failed to restore PI.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handlePurge = async () => {
    setBusy(true);
    try {
      await purgeLeadProformaForeverInDb(proforma.id);
      addToast(`Permanently deleted ${proforma.proformaNumber}.`, 'success');
      setConfirmPurge(false);
      onChanged();
    } catch (err: any) {
      addToast(err?.message || 'Failed to permanently delete PI.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="inline-flex items-center gap-1.5">
      <button
        type="button"
        disabled={busy}
        onClick={() => void handleRestore()}
        className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-1 text-[10px] font-bold text-emerald-700 hover:bg-emerald-500/20 cursor-pointer"
      >
        <RotateCcw className="size-3" /> Restore
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={() => setConfirmPurge(true)}
        className="inline-flex items-center gap-1 rounded border border-rose-500/40 bg-rose-500/10 px-2 py-1 text-[10px] font-bold text-rose-700 hover:bg-rose-500/20 cursor-pointer"
      >
        <Trash2 className="size-3" /> Delete Forever
      </button>
      {confirmPurge && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 text-left">
          <div className="w-full max-w-md rounded-xl border border-rose-500/50 bg-card p-5 shadow-2xl space-y-3 text-xs">
            <h3 className="text-sm font-bold text-rose-600">Permanently Delete PI Forever?</h3>
            <p className="text-muted-foreground">
              This will permanently remove <strong>{proforma.proformaNumber}</strong> from Supabase. This cannot be undone.
            </p>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setConfirmPurge(false)}
                className="rounded-lg border border-border px-3 py-1.5 font-semibold hover:bg-muted cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handlePurge()}
                className="rounded-lg bg-rose-700 px-3.5 py-1.5 font-bold text-white hover:bg-rose-800 cursor-pointer"
              >
                {busy ? 'Purging...' : 'Delete Forever'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
