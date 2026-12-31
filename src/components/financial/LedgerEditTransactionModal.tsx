import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  History,
  Loader2,
  Lock,
  Pencil,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { useToast } from '../../contexts/ToastContext';
import { formatINR } from '../../lib/currencyFormat';
import {
  addDaysIso,
  type UnifiedLedgerEntry,
} from '../../lib/ledgerEngine';
import type { Customer, LedgerEntryAuditLog } from '../../types';

interface LedgerEditTransactionModalProps {
  isOpen: boolean;
  onClose: () => void;
  entry: UnifiedLedgerEntry | null;
  customer: Customer;
  allCustomers: Customer[];
  isAdmin: boolean;
  auditLogs?: LedgerEntryAuditLog[];
  onSaved?: () => void;
}

const DIVISIONS = [
  'Cardio-Diabetic',
  'Antibiotics',
  'Gastroenterology',
  'Ortho-Neuro',
  'Pediatrics',
  'Derma',
  'Critical Care',
  'General',
] as const;

const PAYMENT_MODES = [
  'NEFT',
  'RTGS',
  'IMPS',
  'UPI',
  'Cheque',
  'Cash',
  'Credit Note',
] as const;

const QUICK_REASONS = [
  'Wrong amount entered',
  'Wrong date entered',
  'Wrong voucher / ref no.',
  'Duplicate entry correction',
  'Party corrected (transfer)',
  'GST / freight adjustment',
] as const;

export const LedgerEditTransactionModal: React.FC<LedgerEditTransactionModalProps> = ({
  isOpen,
  onClose,
  entry,
  customer,
  allCustomers,
  isAdmin,
  auditLogs = [],
  onSaved,
}) => {
  const { editLedgerEntry, voidLedgerEntry } = useApp();
  const { addToast } = useToast();

  const [date, setDate] = useState('');
  const [voucherNo, setVoucherNo] = useState('');
  const [amount, setAmount] = useState('');
  const [taxableAmount, setTaxableAmount] = useState('');
  const [gstAmount, setGstAmount] = useState('');
  const [division, setDivision] = useState('Cardio-Diabetic');
  const [creditDays, setCreditDays] = useState('30');
  const [transportLr, setTransportLr] = useState('');
  const [paymentMode, setPaymentMode] = useState('NEFT');
  const [bankName, setBankName] = useState('');
  const [notes, setNotes] = useState('');
  const [targetCustomerId, setTargetCustomerId] = useState(customer.id);
  const [reason, setReason] = useState('');

  const [isSaving, setIsSaving] = useState(false);
  const [showVoidConfirm, setShowVoidConfirm] = useState(false);
  const [voidReason, setVoidReason] = useState('');
  const [isVoiding, setIsVoiding] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen || !entry) return;
    setDate(entry.date || new Date().toISOString().slice(0, 10));
    setVoucherNo(entry.voucherNo || '');
    setAmount(String(entry.debit > 0 ? entry.debit : entry.credit || ''));
    setTaxableAmount(entry.taxableAmount !== undefined ? String(entry.taxableAmount) : '');
    setGstAmount(entry.gstAmount !== undefined ? String(entry.gstAmount) : '');
    setDivision(entry.division || 'Cardio-Diabetic');
    setCreditDays(String(entry.creditDays ?? 30));
    setTransportLr(entry.biltyLr || '');
    setPaymentMode(entry.paymentMode || 'NEFT');
    setBankName(entry.bankName || '');
    setNotes(entry.notes || '');
    setTargetCustomerId(customer.id);
    setReason('');
    setVoidReason('');
    setShowVoidConfirm(false);
    setError(null);
  }, [isOpen, entry, customer.id]);

  const entryHistory = useMemo(
    () =>
      entry
        ? auditLogs.filter((l) => l.entityId === entry.entityId && l.entityType === entry.entityType)
        : [],
    [auditLogs, entry],
  );

  if (!isOpen || !entry) return null;

  const isInvoice = entry.entityType === 'invoice';
  const isPayment = entry.entityType === 'payment';
  const isSaleSync = entry.entityType === 'sale';

  const oldAmount = entry.debit > 0 ? entry.debit : entry.credit;
  const newAmount = Number(amount) || 0;
  const amountDelta = Math.round((newAmount - oldAmount) * 100) / 100;
  const oldBalance = Math.max(0, Math.round(Number(customer.outstandingBalance) || 0));
  const isTransferringParty = targetCustomerId !== customer.id;
  const projectedBalance = isTransferringParty
    ? isPayment
      ? oldBalance + oldAmount
      : Math.max(0, oldBalance - oldAmount)
    : isPayment
      ? Math.max(0, oldBalance + (oldAmount - newAmount))
      : isInvoice
        ? Math.max(0, oldBalance + (newAmount - oldAmount))
        : oldBalance;

  const computedDueDate =
    isInvoice && date ? addDaysIso(date, Number(creditDays) || 30) : undefined;

  const canSave = !isSaving && newAmount > 0 && reason.trim().length >= 3 && (!entry.isMargEntry || isAdmin);

  const handleAutoCalcGrandTotal = () => {
    const t = Number(taxableAmount) || 0;
    const g = Number(gstAmount) || 0;
    if (t + g > 0) {
      setAmount(String(Math.round((t + g) * 100) / 100));
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (entry.isMargEntry && !isAdmin) {
      setError('Forbidden: Only Admin can edit Marg-uploaded entries.');
      return;
    }
    if (newAmount <= 0) {
      setError('Amount must be greater than zero.');
      return;
    }
    if (!date) {
      setError('Transaction date is required.');
      return;
    }
    if (reason.trim().length < 3) {
      setError('Please enter a short edit reason (min 3 characters) for the audit log.');
      return;
    }

    setIsSaving(true);
    try {
      const patch: Record<string, any> = {
        date,
        notes: notes.trim() || null,
      };
      if (isInvoice) {
        patch.invoiceNo = voucherNo.trim() || entry.voucherNo;
        patch.totalAmount = newAmount;
        if (taxableAmount !== '') patch.taxableAmount = Number(taxableAmount) || null;
        if (gstAmount !== '') patch.gstAmount = Number(gstAmount) || null;
        patch.division = division;
        patch.creditDays = Number(creditDays) || 30;
        patch.dueDate = computedDueDate;
        patch.transportLr = transportLr.trim() || null;
      } else if (isPayment) {
        patch.amount = newAmount;
        patch.paymentMode = paymentMode;
        patch.utrReference = voucherNo.trim() || entry.voucherNo;
        patch.referenceNo = voucherNo.trim() || entry.voucherNo;
        patch.bankName = bankName.trim() || null;
      } else {
        patch.amount = newAmount;
      }

      await editLedgerEntry({
        entityType: entry.entityType,
        entityId: entry.entityId,
        oldCustomerId: customer.id,
        newCustomerId: isTransferringParty ? targetCustomerId : null,
        patch,
        reason: reason.trim(),
        isAdmin,
        isMargEntry: entry.isMargEntry,
      });

      addToast(
        isTransferringParty
          ? `Entry transferred & balances updated.`
          : `${entry.type} ${voucherNo || entry.voucherNo} updated successfully.`,
        'success',
      );
      onSaved?.();
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Unable to save ledger edit.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleVoid = async () => {
    setError(null);
    const cleanVoidReason = (voidReason || reason).trim();
    if (cleanVoidReason.length < 3) {
      setError('Please enter a reason (min 3 characters) to void this entry.');
      return;
    }
    setIsVoiding(true);
    try {
      await voidLedgerEntry({
        entityType: entry.entityType,
        entityId: entry.entityId,
        customerId: customer.id,
        reason: cleanVoidReason,
        isAdmin,
        isMargEntry: entry.isMargEntry,
      });
      addToast(`${entry.type} ${entry.voucherNo} voided safely (archived in audit trail).`, 'success');
      onSaved?.();
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Unable to void entry.');
    } finally {
      setIsVoiding(false);
    }
  };

  const headerTone = entry.isMargEntry
    ? 'from-amber-600 via-amber-700 to-slate-900'
    : isPayment
      ? 'from-emerald-700 via-teal-700 to-slate-900'
      : 'from-[#0F1E3D] via-[#162C56] to-[#1B3A6B]';

  return (
    <div
      className="fixed inset-0 z-[260] flex items-center justify-center bg-slate-950/70 backdrop-blur-xs p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0E1525] text-foreground shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className={`flex items-center justify-between gap-3 bg-gradient-to-r ${headerTone} px-5 py-4 text-white`}>
          <div className="flex items-center gap-3 min-w-0">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-white/15 backdrop-blur-xs">
              {entry.isMargEntry ? <ShieldAlert className="size-5 text-amber-200" /> : <Pencil className="size-5" />}
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold truncate">
                  Edit {entry.type} · <span className="font-mono">{entry.voucherNo}</span>
                </h2>
                {entry.isMargEntry && (
                  <span className="rounded-full bg-amber-400/25 border border-amber-300/40 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-100">
                    Marg Override · Admin Only
                  </span>
                )}
              </div>
              <p className="text-xs text-white/80 truncate">
                {customer.firmName || customer.name} · Every change is saved to the immutable audit trail
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1.5 text-white/75 hover:bg-white/15 hover:text-white cursor-pointer"
          >
            <X className="size-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSave(e)} className="flex flex-1 flex-col overflow-hidden">
          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            {/* Marg Admin Override Notice */}
            {entry.isMargEntry && (
              <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 dark:border-amber-700/70 bg-amber-50 dark:bg-amber-950/30 p-3 text-xs text-amber-950 dark:text-amber-200">
                <Lock className="size-4 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
                <p className="leading-snug">
                  <strong>Authoritative Marg ERP Entry:</strong> Standard staff cannot modify Marg-synced entries. As Admin, your override will be logged permanently with your name, timestamp, reason, and before/after snapshot.
                </p>
              </div>
            )}

            {error && (
              <div className="flex items-start gap-2 rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/35 p-3 text-xs text-rose-800 dark:text-rose-200">
                <AlertTriangle className="size-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {/* Live Impact Preview */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900/60 p-3 text-xs">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Transaction Amount Change
                </p>
                <div className="mt-1 flex items-center gap-2 font-mono font-bold tabular-nums">
                  <span className="text-slate-500 dark:text-slate-400">{formatINR(oldAmount)}</span>
                  <ArrowRight className="size-3 text-slate-400" />
                  <span className="text-slate-900 dark:text-white">{formatINR(newAmount)}</span>
                  {Math.abs(amountDelta) > 0 && (
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                        amountDelta > 0
                          ? 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300'
                          : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                      }`}
                    >
                      {amountDelta > 0 ? `+${formatINR(amountDelta)}` : `-${formatINR(Math.abs(amountDelta))}`}
                    </span>
                  )}
                </div>
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  {isSaleSync ? 'Statement Balance Impact' : 'Cached Balance Impact'}
                </p>
                <div className="mt-1 flex items-center gap-2 font-mono font-bold tabular-nums">
                  {isSaleSync ? (
                    <span className="text-slate-600 dark:text-slate-300">
                      Statement recalculates automatically ({amountDelta >= 0 ? '+' : ''}{formatINR(amountDelta)})
                    </span>
                  ) : (
                    <>
                      <span className="text-slate-500 dark:text-slate-400">{formatINR(oldBalance)}</span>
                      <ArrowRight className="size-3 text-slate-400" />
                      <span className="text-slate-900 dark:text-white">{formatINR(projectedBalance)}</span>
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Editable Fields */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="mb-1 block text-[10.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Date *
                </label>
                <input
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="h-9 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs font-mono text-foreground focus:border-blue-500 focus:outline-none"
                />
              </div>

              {!isSaleSync && (
                <div>
                  <label className="mb-1 block text-[10.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    {isInvoice ? 'Invoice / Voucher No *' : 'UTR / Reference No'}
                  </label>
                  <input
                    type="text"
                    value={voucherNo}
                    onChange={(e) => setVoucherNo(e.target.value)}
                    className="h-9 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs font-mono text-foreground focus:border-blue-500 focus:outline-none"
                  />
                </div>
              )}

              <div>
                <label className="mb-1 block text-[10.5px] font-bold uppercase tracking-wider text-blue-700 dark:text-blue-400">
                  {isInvoice ? 'Grand Total (₹) *' : 'Amount (₹) *'}
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="1"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className="h-9 w-full rounded-lg border border-blue-300 dark:border-blue-700 bg-blue-50/40 dark:bg-blue-950/25 px-3 text-sm font-mono font-bold tabular-nums text-foreground focus:border-blue-500 focus:outline-none"
                />
              </div>

              {isPayment && (
                <>
                  <div>
                    <label className="mb-1 block text-[10.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Payment Mode
                    </label>
                    <select
                      value={paymentMode}
                      onChange={(e) => setPaymentMode(e.target.value)}
                      className="h-9 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs text-foreground"
                    >
                      {PAYMENT_MODES.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-[10.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Bank Name
                    </label>
                    <input
                      type="text"
                      value={bankName}
                      onChange={(e) => setBankName(e.target.value)}
                      placeholder="HDFC / ICICI / SBI"
                      className="h-9 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs text-foreground"
                    />
                  </div>
                </>
              )}

              {isInvoice && (
                <>
                  <div>
                    <label className="mb-1 block text-[10.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Division
                    </label>
                    <select
                      value={division}
                      onChange={(e) => setDivision(e.target.value)}
                      className="h-9 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs text-foreground"
                    >
                      {DIVISIONS.map((d) => (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <div className="mb-1 flex items-center justify-between">
                      <label className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Taxable (₹)
                      </label>
                      <button
                        type="button"
                        onClick={handleAutoCalcGrandTotal}
                        className="text-[10px] font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                      >
                        Sum → Total
                      </button>
                    </div>
                    <input
                      type="number"
                      step="0.01"
                      value={taxableAmount}
                      onChange={(e) => setTaxableAmount(e.target.value)}
                      placeholder="Optional"
                      className="h-9 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs font-mono tabular-nums text-foreground"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[10.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      GST Amount (₹)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      value={gstAmount}
                      onChange={(e) => setGstAmount(e.target.value)}
                      placeholder="Optional"
                      className="h-9 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs font-mono tabular-nums text-foreground"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[10.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Credit Days {computedDueDate ? `(Due ${computedDueDate})` : ''}
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={creditDays}
                      onChange={(e) => setCreditDays(e.target.value)}
                      className="h-9 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs font-mono tabular-nums text-foreground"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[10.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Transport / Bilty LR #
                    </label>
                    <input
                      type="text"
                      value={transportLr}
                      onChange={(e) => setTransportLr(e.target.value)}
                      placeholder="e.g. VRL-89241"
                      className="h-9 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs font-mono text-foreground"
                    />
                  </div>
                </>
              )}

              {/* Optional Party Transfer (fix mis-posted entries!) */}
              <div className="sm:col-span-2">
                <label className="mb-1 block text-[10.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Party Account (Change only if posted to wrong party)
                </label>
                <select
                  value={targetCustomerId}
                  onChange={(e) => setTargetCustomerId(e.target.value)}
                  className="h-9 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs text-foreground"
                >
                  {allCustomers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.firmName || c.name} — {c.district || c.city || c.state || 'India'}
                      {c.id === customer.id ? ' (Current)' : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="mb-1 block text-[10.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Narration / Notes (Optional)
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional internal narration shown in statement..."
                  className="h-9 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs text-foreground"
                />
              </div>
            </div>

            {/* Mandatory Edit Reason */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50 p-3.5 space-y-2">
              <label className="block text-[10.5px] font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                Audit Reason for Edit * (Mandatory)
              </label>
              <div className="flex flex-wrap gap-1.5">
                {QUICK_REASONS.map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setReason(r)}
                    className={`rounded-md border px-2 py-0.5 text-[10.5px] font-medium cursor-pointer transition-colors ${
                      reason === r
                        ? 'border-blue-600 bg-blue-600 text-white'
                        : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
                    }`}
                  >
                    {r}
                  </button>
                ))}
              </div>
              <input
                type="text"
                required
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Explain why this entry is being corrected..."
                className="h-9 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs text-foreground focus:border-blue-500 focus:outline-none"
              />
            </div>

            {/* Soft-Void Section (Zero Hard Deletes) */}
            <div className="rounded-xl border border-rose-200/80 dark:border-rose-900/60 bg-rose-50/40 dark:bg-rose-950/20 p-3.5">
              {!showVoidConfirm ? (
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div>
                    <p className="font-bold text-rose-800 dark:text-rose-300">Entered by mistake / duplicate?</p>
                    <p className="text-[11px] text-rose-700/80 dark:text-rose-300/80">
                      Void archives this entry safely (reversible by Admin) and reverses its balance impact.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowVoidConfirm(true)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-rose-300 dark:border-rose-800 bg-white dark:bg-slate-900 px-3 text-xs font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-100 cursor-pointer"
                  >
                    <Trash2 className="size-3.5" /> Void Entry
                  </button>
                </div>
              ) : (
                <div className="space-y-2 text-xs">
                  <p className="font-bold text-rose-800 dark:text-rose-200">
                    Confirm Voiding {entry.voucherNo} ({formatINR(oldAmount)})
                  </p>
                  <input
                    type="text"
                    value={voidReason}
                    onChange={(e) => setVoidReason(e.target.value)}
                    placeholder={reason || 'Reason for voiding (min 3 characters)...'}
                    className="h-8 w-full rounded-lg border border-rose-300 dark:border-rose-700 bg-white dark:bg-slate-900 px-2.5 text-xs"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={isVoiding}
                      onClick={() => void handleVoid()}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 px-3 text-xs font-bold text-white cursor-pointer disabled:opacity-60"
                    >
                      {isVoiding ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
                      Yes, Void &amp; Reverse Balance
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowVoidConfirm(false)}
                      className="h-8 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs font-semibold cursor-pointer"
                    >
                      Keep Entry
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Prior Edit History for this entry */}
            {entryHistory.length > 0 && (
              <div className="space-y-1.5 text-[11px]">
                <p className="flex items-center gap-1.5 font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <History className="size-3.5" /> Prior Changes ({entryHistory.length})
                </p>
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 max-h-28 overflow-y-auto">
                  {entryHistory.map((h) => (
                    <div key={h.id} className="px-3 py-1.5 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <span className="font-semibold text-foreground">{h.changedByName}</span>{' '}
                        <span className="text-slate-500">({h.action})</span> —{' '}
                        <span className="text-slate-700 dark:text-slate-300">{h.reason}</span>
                      </div>
                      <span className="text-[10px] font-mono text-slate-400 shrink-0">
                        {h.createdAt.slice(0, 10)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 px-5 py-3.5">
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              {entry.editCount ? `Previously edited ${entry.editCount}×` : 'First modification — logged immutably'}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="h-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-4 text-xs font-semibold text-foreground hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={!canSave}
                className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-4 text-xs font-bold text-white cursor-pointer disabled:opacity-50 ${
                  entry.isMargEntry
                    ? 'bg-amber-600 hover:bg-amber-700'
                    : 'bg-[#0F1E3D] hover:bg-[#1E3A8A] dark:bg-blue-600 dark:hover:bg-blue-500'
                }`}
              >
                {isSaving ? <Loader2 className="size-3.5 animate-spin" /> : <CheckCircle2 className="size-3.5" />}
                {entry.isMargEntry ? 'Save Admin Override' : 'Save Correction'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
