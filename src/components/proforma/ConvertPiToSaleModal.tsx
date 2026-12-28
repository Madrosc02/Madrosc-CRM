import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileCheck2,
  PackageCheck,
  Receipt,
  TrendingUp,
  X,
} from 'lucide-react';
import type { ConvertPartnerPiResult, LeadProforma } from '../../types';
import { formatINR } from '../../lib/currencyFormat';
import { formatPartnerDisplayName } from '../../lib/partnerDisplay';
import { getProformaTerritoryFromRecord } from '../../lib/proformaCommandHub';
import { canConvertProformaRecord, getIstTodayYmd } from '../../lib/proformaConversion';

interface ConvertPiToSaleModalProps {
  isOpen: boolean;
  proforma: LeadProforma | null;
  onClose: () => void;
  onConfirm: (params: {
    proformaId: string;
    saleDate: string;
    margBillNo?: string | null;
    notes?: string | null;
  }) => Promise<ConvertPartnerPiResult>;
  onOpenPartyLedger?: (customerId: string) => void;
}

export const ConvertPiToSaleModal: React.FC<ConvertPiToSaleModalProps> = ({
  isOpen,
  proforma,
  onClose,
  onConfirm,
  onOpenPartyLedger,
}) => {
  const [saleDate, setSaleDate] = useState<string>(getIstTodayYmd());
  const [margBillNo, setMargBillNo] = useState<string>('');
  const [notes, setNotes] = useState<string>('');
  const [showSkus, setShowSkus] = useState<boolean>(true);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string>('');
  const [result, setResult] = useState<ConvertPartnerPiResult | null>(null);

  useEffect(() => {
    if (!isOpen || !proforma) return;
    setSaleDate(getIstTodayYmd());
    setMargBillNo(proforma.margBillNo || '');
    setNotes('');
    setShowSkus(true);
    setSubmitting(false);
    setError('');
    setResult(null);
  }, [isOpen, proforma]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (!submitting) onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isOpen, submitting, onClose]);

  if (!isOpen || !proforma) return null;

  const validItems = (proforma.items || []).filter((it) => (Number(it.qty) || 0) > 0);
  const totalQty = validItems.reduce(
    (sum, it) => sum + (Number(it.qty) || 0) + (Number(it.freeQty) || 0),
    0,
  );
  const partnerName = formatPartnerDisplayName(proforma.billToFirm || 'Franchise Partner');
  const territory = getProformaTerritoryFromRecord(proforma);
  const eligible = canConvertProformaRecord(proforma);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!eligible) {
      setError('This Proforma is already converted, cancelled, or has no billed SKUs.');
      return;
    }
    if (!saleDate) {
      setError('Please select a Sale / Invoice Date.');
      return;
    }
    setError('');
    setSubmitting(true);
    try {
      const res = await onConfirm({
        proformaId: proforma.id,
        saleDate,
        margBillNo: margBillNo.trim() || null,
        notes: notes.trim() || null,
      });
      setResult(res);
    } catch (err: any) {
      setError(err?.message || 'Failed to convert Proforma into live sale.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-[2px]"
      onClick={() => !submitting && onClose()}
    >
      <div
        className="w-full max-w-xl rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 bg-gradient-to-r from-[#0F1E3D] to-[#134E4A] px-5 py-4 text-white">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/25 border border-emerald-300/40">
              <FileCheck2 className="size-5 text-emerald-200" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-sm sm:text-base font-extrabold tracking-tight">
                  Convert PI to Live Sale
                </h2>
                <span className="rounded-md bg-white/15 px-2 py-0.5 font-mono text-[11px] font-bold text-emerald-200 tabular-nums">
                  {proforma.proformaNumber}
                </span>
              </div>
              <p className="text-[11px] text-slate-200 truncate">
                Books Party Ledger debit, Client Rate Memory &amp; SKU Velocity automatically
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-200 hover:bg-white/15 hover:text-white cursor-pointer"
            aria-label="Close modal"
          >
            <X className="size-4" />
          </button>
        </div>

        {/* Body */}
        {result ? (
          <div className="p-6 space-y-4">
            <div className="rounded-2xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 p-4 flex items-start gap-3">
              <CheckCircle2 className="size-6 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <div className="text-sm font-extrabold text-emerald-900 dark:text-emerald-100">
                  {result.proformaNo} Converted to Live Sale ✓
                </div>
                <p className="text-xs text-emerald-800 dark:text-emerald-200 leading-relaxed">
                  Booked <strong>{formatINR(result.grandTotal)}</strong> across{' '}
                  <strong>{result.skuCount} SKU(s)</strong> into <strong>{partnerName}</strong>&apos;s
                  Party Ledger &amp; Increasing/Decreasing SKU Velocity engine under invoice{' '}
                  <span className="font-mono font-bold">{result.invoiceNo}</span>.
                </p>
                {result.isProvisional && (
                  <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                    Tagged as Provisional CRM Sale — when Marg ERP bill is synced within ±7 days &amp; ±₹5, it will auto-upgrade cleanly without double-counting.
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="h-9 rounded-xl border border-slate-300 dark:border-slate-700 px-4 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Stay in Proforma Register
              </button>
              {onOpenPartyLedger && result.customerId && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenPartyLedger(result.customerId);
                  }}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-4 text-xs font-bold text-white shadow-sm cursor-pointer"
                >
                  Open Party Ledger
                  <ArrowRight className="size-3.5" />
                </button>
              )}
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="flex flex-col overflow-y-auto p-5 space-y-4">
            {/* Summary Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 p-3.5">
              <div className="sm:col-span-2 min-w-0">
                <div className="flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <Building2 className="size-3.5 text-blue-600" /> Franchise Partner
                </div>
                <div className="mt-0.5 truncate text-sm font-extrabold text-slate-900 dark:text-white">
                  {partnerName}
                </div>
                {territory && (
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {territory}
                  </div>
                )}
              </div>
              <div className="sm:text-right">
                <div className="text-[10.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Grand Total
                </div>
                <div className="mt-0.5 font-mono text-base font-black tabular-nums text-emerald-700 dark:text-emerald-400">
                  {formatINR(proforma.grandTotal)}
                </div>
                <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 tabular-nums">
                  {validItems.length} SKUs · {totalQty} Units
                </div>
              </div>
            </div>

            {!eligible && (
              <div className="rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 px-3.5 py-2.5 text-xs font-semibold text-amber-800 dark:text-amber-200 flex items-center gap-2">
                <AlertTriangle className="size-4 shrink-0" />
                This Proforma is already converted, cancelled, or empty and cannot be converted again.
              </div>
            )}

            {/* SKU Velocity Preview Accordion (Rate & MRP Only) */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-700 overflow-hidden">
              <button
                type="button"
                onClick={() => setShowSkus((v) => !v)}
                className="flex w-full items-center justify-between bg-slate-50 dark:bg-slate-800/70 px-3.5 py-2 text-left text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                <span className="inline-flex items-center gap-1.5">
                  <TrendingUp className="size-3.5 text-emerald-600" />
                  SKUs Feeding Partner Velocity &amp; Rate Memory ({validItems.length})
                </span>
                {showSkus ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
              </button>
              {showSkus && (
                <div className="max-h-40 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                  {validItems.map((it, idx) => (
                    <div
                      key={`${it.productId || it.brandName}-${idx}`}
                      className="flex items-center justify-between gap-2 px-3.5 py-1.5"
                    >
                      <div className="min-w-0">
                        <span className="font-semibold text-slate-800 dark:text-slate-100 truncate block">
                          {it.brandName}
                        </span>
                        <span className="text-[10.5px] text-slate-500 dark:text-slate-400">
                          {it.packing || 'Standard'} · MRP ₹{Number(it.mrp || 0).toFixed(2)}
                        </span>
                      </div>
                      <div className="flex items-center gap-3 shrink-0 font-mono tabular-nums text-[11px]">
                        <span className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 font-semibold text-slate-700 dark:text-slate-200">
                          {it.qty}
                          {Number(it.freeQty) > 0 ? ` + ${it.freeQty} Free` : ''}
                        </span>
                        <span className="text-slate-600 dark:text-slate-300">
                          @ ₹{Number(it.appliedRate || it.standardRate || 0).toFixed(2)}
                        </span>
                        <span className="font-bold text-slate-900 dark:text-white w-20 text-right">
                          {formatINR(it.lineTotal)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Sale Date & Marg Bill Inputs */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="mb-1 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                  <Calendar className="size-3.5 text-blue-600" />
                  Sale / Invoice Date *
                </label>
                <input
                  type="date"
                  required
                  value={saleDate}
                  onChange={(e) => setSaleDate(e.target.value)}
                  className="h-10 w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-xs font-semibold text-slate-900 dark:text-white focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                />
              </div>
              <div>
                <label className="mb-1 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                  <Receipt className="size-3.5 text-emerald-600" />
                  Marg ERP Bill / Invoice No.
                </label>
                <input
                  type="text"
                  value={margBillNo}
                  onChange={(e) => setMargBillNo(e.target.value)}
                  placeholder="Optional (leave blank if Provisional)"
                  className="h-10 w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 font-mono text-xs font-bold text-slate-900 dark:text-white focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                />
              </div>
            </div>

            <div className="rounded-xl border border-sky-200 dark:border-sky-800/70 bg-sky-50/70 dark:bg-sky-950/30 px-3.5 py-2.5 text-[11px] text-sky-900 dark:text-sky-200 flex items-start gap-2">
              <PackageCheck className="size-4 shrink-0 text-sky-600 dark:text-sky-400 mt-0.5" />
              <span>
                Enter your GST Invoice No. if already billed in Marg ERP. Leave blank to book now as a{' '}
                <strong>Provisional CRM Sale</strong> — Marg Daily Sync will auto-link &amp; prevent duplicates when the Marg Excel is uploaded within ±7 days &amp; ±₹5.
              </span>
            </div>

            <div>
              <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                Conversion Note (Optional)
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. Dispatched via Safe Express · Confirm LR on delivery"
                className="h-9 w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-xs text-slate-900 dark:text-white focus:border-emerald-500 focus:outline-none"
              />
            </div>

            {error && (
              <div className="rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2 text-xs font-semibold text-rose-700 dark:text-rose-300">
                {error}
              </div>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                disabled={submitting}
                onClick={onClose}
                className="h-9 rounded-xl border border-slate-300 dark:border-slate-700 px-4 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                Cancel (Esc)
              </button>
              <button
                type="submit"
                disabled={submitting || !eligible}
                className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 px-5 text-xs font-extrabold text-white shadow-sm cursor-pointer"
              >
                <FileCheck2 className="size-3.5" />
                {submitting ? 'Booking Live Sale...' : 'Confirm & Book Sale'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
