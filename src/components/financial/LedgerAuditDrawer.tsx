import React, { useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  History,
  Lock,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { useToast } from '../../contexts/ToastContext';
import { formatINR } from '../../lib/currencyFormat';
import type {
  Customer,
  LedgerEntryAuditLog,
  MargLedgerReconciliation,
} from '../../types';

interface LedgerAuditPanelProps {
  customer: Customer;
  auditLogs: LedgerEntryAuditLog[];
  reconciliations: MargLedgerReconciliation[];
  isAdmin: boolean;
  onRefresh: () => void;
}

function summarizeDiffAmount(obj?: Record<string, any> | null): string | null {
  if (!obj) return null;
  const val = obj.total_amount ?? obj.amount ?? obj.opening_balance_bf ?? obj.outstanding_balance;
  if (val === undefined || val === null) return null;
  const num = Number(val);
  return Number.isFinite(num) ? formatINR(num) : null;
}

function formatIstDateTime(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso.slice(0, 16);
  return dt.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZone: 'Asia/Kolkata',
  });
}

export const LedgerAuditPanel: React.FC<LedgerAuditPanelProps> = ({
  customer,
  auditLogs,
  reconciliations,
  isAdmin,
  onRefresh,
}) => {
  const { setCustomerOpeningBalance, restoreLedgerEntry } = useApp();
  const { addToast } = useToast();

  const [opAmount, setOpAmount] = useState(String(customer.openingBalanceBf || 0));
  const [opDate, setOpDate] = useState(
    customer.openingBalanceDate?.slice(0, 10) ||
      `${new Date().getMonth() >= 3 ? new Date().getFullYear() : new Date().getFullYear() - 1}-04-01`,
  );
  const [opReason, setOpReason] = useState('');
  const [savingOp, setSavingOp] = useState(false);

  const handleSaveOpeningBalance = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    setSavingOp(true);
    try {
      await setCustomerOpeningBalance({
        customerId: customer.id,
        amount: Number(opAmount) || 0,
        date: opDate,
        reason: opReason.trim() || 'Opening balance b/f configured by Admin',
      });
      setOpReason('');
      addToast('Opening Balance b/f saved & logged.', 'success');
      onRefresh();
    } catch (err: any) {
      addToast(err?.message || 'Unable to update Opening Balance b/f.', 'error');
    } finally {
      setSavingOp(false);
    }
  };

  const handleRestore = async (log: LedgerEntryAuditLog) => {
    if (!isAdmin || !log.entityId) return;
    if (log.entityType !== 'invoice' && log.entityType !== 'payment' && log.entityType !== 'sale') return;
    try {
      await restoreLedgerEntry({
        entityType: log.entityType,
        entityId: log.entityId,
        customerId: customer.id,
        reason: `Restored voided ${log.voucherNo || log.entityType} from audit log`,
        isAdmin,
      });
      addToast(`Restored ${log.voucherNo || log.entityType}.`, 'success');
      onRefresh();
    } catch (err: any) {
      addToast(err?.message || 'Failed to restore entry.', 'error');
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 p-4">
      {/* Left: Admin Opening Balance b/f + Marg Sync Lock History */}
      <div className="lg:col-span-5 space-y-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3.5 space-y-3 text-xs">
          <div className="flex items-center justify-between">
            <h4 className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
              <Lock className="size-3.5 text-indigo-600 dark:text-indigo-400" />
              Opening Balance b/f (Pre-CRM)
            </h4>
            {!isAdmin && (
              <span className="rounded bg-slate-200 dark:bg-slate-800 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:text-slate-400">
                Admin Only
              </span>
            )}
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
            Carry forward unpaid balance from prior FY or offline Marg books so the statement &amp; aging stay exact.
          </p>
          <form onSubmit={(e) => void handleSaveOpeningBalance(e)} className="space-y-2">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">Amount (₹ Dr)</label>
                <input
                  type="number"
                  step="0.01"
                  disabled={!isAdmin}
                  value={opAmount}
                  onChange={(e) => setOpAmount(e.target.value)}
                  className="h-8 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 font-mono text-xs tabular-nums disabled:opacity-60"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-0.5">As-Of Date</label>
                <input
                  type="date"
                  disabled={!isAdmin}
                  value={opDate}
                  onChange={(e) => setOpDate(e.target.value)}
                  className="h-8 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 font-mono text-xs disabled:opacity-60"
                />
              </div>
            </div>
            {isAdmin && (
              <>
                <input
                  type="text"
                  value={opReason}
                  onChange={(e) => setOpReason(e.target.value)}
                  placeholder="Reason / FY closing reference..."
                  className="h-8 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs"
                />
                <button
                  type="submit"
                  disabled={savingOp}
                  className="w-full h-8 rounded-lg bg-[#0F1E3D] hover:bg-[#1E3A8A] dark:bg-blue-600 dark:hover:bg-blue-500 text-xs font-bold text-white cursor-pointer disabled:opacity-60"
                >
                  {savingOp ? 'Saving...' : 'Save Opening Balance b/f'}
                </button>
              </>
            )}
          </form>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 px-3.5 py-2.5">
            <h4 className="text-xs font-bold text-slate-800 dark:text-slate-100">
              Marg ERP Reconciliation Locks ({reconciliations.length})
            </h4>
          </div>
          {reconciliations.length === 0 ? (
            <p className="p-4 text-[11px] text-slate-400 text-center">
              No Marg ERP CSV reconciliations logged for this party yet.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-56 overflow-y-auto text-[11px]">
              {reconciliations.map((rec) => (
                <div key={rec.id} className="px-3.5 py-2.5 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-foreground truncate">{rec.fileName}</span>
                    <span className="font-mono font-bold text-indigo-700 dark:text-indigo-300 tabular-nums shrink-0">
                      {formatINR(rec.margClosingBalance)}
                    </span>
                  </div>
                  <p className="text-[10.5px] text-slate-500 dark:text-slate-400 tabular-nums">
                    {rec.periodFrom} → {rec.periodTo} · {rec.matchedCount} matched, {rec.correctedCount} corrected, {rec.importedFromMargCount} imported
                  </p>
                  <p className="text-[10px] text-slate-400">
                    By {rec.reconciledBy} · {formatIstDateTime(rec.createdAt)} IST
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Right: Immutable Edit / Void / Restore Audit Log */}
      <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] overflow-hidden flex flex-col">
        <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 px-4 py-2.5">
          <div className="flex items-center gap-2">
            <History className="size-4 text-blue-600 dark:text-blue-400" />
            <h4 className="text-xs font-bold text-slate-900 dark:text-white">
              Immutable Edit &amp; Override Audit Trail ({auditLogs.length})
            </h4>
          </div>
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 py-1 text-[10.5px] font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-100 cursor-pointer"
          >
            <RefreshCw className="size-3" /> Refresh
          </button>
        </div>

        {auditLogs.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-400 space-y-1">
            <CheckCircle2 className="size-6 mx-auto text-emerald-500/70" />
            <p className="font-semibold text-slate-600 dark:text-slate-300">Clean Ledger — Zero Manual Alterations</p>
            <p className="text-[11px]">Every edit, void, party transfer, Admin Marg override, or balance sync appears here permanently.</p>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[380px] overflow-y-auto">
            {auditLogs.map((log) => {
              const beforeAmt = summarizeDiffAmount(log.beforeJson);
              const afterAmt = summarizeDiffAmount(log.afterJson);
              const actionColor =
                log.action === 'void'
                  ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/60'
                  : log.action === 'restore'
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/60'
                    : log.isMargEntry
                      ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/60'
                      : 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800/60';
              return (
                <div key={log.id} className="px-4 py-3 text-xs space-y-1.5 hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-bold uppercase ${actionColor}`}>
                        {log.isMargEntry && <ShieldAlert className="size-2.5" />}
                        {log.action.replace('_', ' ')}
                      </span>
                      <span className="font-mono font-bold text-slate-900 dark:text-white">
                        {log.voucherNo || log.entityType}
                      </span>
                      <span className="text-[10.5px] text-slate-500">
                        by <strong className="text-slate-700 dark:text-slate-200">{log.changedByName}</strong> ({log.changedByRole})
                      </span>
                    </div>
                    <span className="text-[10px] font-mono text-slate-400">
                      {formatIstDateTime(log.createdAt)} IST
                    </span>
                  </div>
                  <p className="text-[11.5px] text-slate-700 dark:text-slate-300">{log.reason}</p>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    {beforeAmt || afterAmt ? (
                      <span className="inline-flex items-center gap-1.5 font-mono text-[10.5px] font-semibold tabular-nums text-slate-500 dark:text-slate-400">
                        <span>{beforeAmt || '—'}</span>
                        <ArrowRight className="size-3" />
                        <span className="text-slate-900 dark:text-white">{afterAmt || '—'}</span>
                      </span>
                    ) : (
                      <span />
                    )}
                    {isAdmin && log.action === 'void' && log.entityId && (
                      <button
                        type="button"
                        onClick={() => void handleRestore(log)}
                        className="inline-flex items-center gap-1 rounded-md border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-0.5 text-[10.5px] font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 cursor-pointer"
                      >
                        <RotateCcw className="size-3" /> Restore
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
