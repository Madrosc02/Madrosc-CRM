import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CreditCard,
  Loader2,
  MessageSquareText,
  Sparkles,
  UploadCloud,
  X,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { useToast } from '../../contexts/ToastContext';
import { parsePaymentProofInput, uploadFinancialDocument } from '../../lib/docParser';
import { formatINR } from '../../lib/currencyFormat';
import type { Customer } from '../../types';

interface PaymentProofModalProps {
  isOpen: boolean;
  onClose: () => void;
  customer: Customer;
  onSaved?: () => void;
}

const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const MODES = ['NEFT', 'RTGS', 'IMPS', 'UPI', 'Cheque'] as const;

export const PaymentProofModal: React.FC<PaymentProofModalProps> = ({
  isOpen,
  onClose,
  customer,
  onSaved,
}) => {
  const { allPayments, isDemoMode, addFinancialPayment } = useApp();
  const { addToast } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);

  const [tab, setTab] = useState<'screenshot' | 'message'>('screenshot');
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [messageText, setMessageText] = useState('');
  const [isExtracting, setIsExtracting] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [parserSource, setParserSource] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [amount, setAmount] = useState('');
  const [paymentDate, setPaymentDate] = useState(todayIso());
  const [paymentMode, setPaymentMode] = useState<(typeof MODES)[number]>('NEFT');
  const [utrReference, setUtrReference] = useState('');
  const [bankName, setBankName] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setTab('screenshot');
    setFile(null);
    setPreviewUrl(null);
    setMessageText('');
    setIsExtracting(false);
    setIsSaving(false);
    setParserSource(null);
    setError(null);
    setAmount('');
    setPaymentDate(todayIso());
    setPaymentMode('NEFT');
    setUtrReference('');
    setBankName('');
  }, [isOpen, customer.id]);

  const duplicateUtrHit = useMemo(() => {
    const clean = utrReference.trim().toUpperCase();
    if (!clean || clean.length < 5) return undefined;
    return allPayments.find(
      (p) =>
        (p.utrReference || '').trim().toUpperCase() === clean ||
        (p.referenceNo || '').trim().toUpperCase() === clean,
    );
  }, [allPayments, utrReference]);

  if (!isOpen) return null;

  const handleFileChange = (selected: File) => {
    setFile(selected);
    setError(null);
    if (selected.type.startsWith('image/')) {
      setPreviewUrl(URL.createObjectURL(selected));
    } else {
      setPreviewUrl(null);
    }
  };

  const handleExtract = async () => {
    if (tab === 'screenshot' && !file) {
      setError('Upload a payment screenshot or PDF first.');
      return;
    }
    if (tab === 'message' && !messageText.trim()) {
      setError('Paste a WhatsApp or SMS payment message first.');
      return;
    }
    setIsExtracting(true);
    setError(null);
    try {
      const parsed = await parsePaymentProofInput({
        file: tab === 'screenshot' ? file : null,
        text: tab === 'message' ? messageText.trim() : '',
        isDemoMode,
      });
      if (parsed.amount > 0) setAmount(String(parsed.amount));
      if (parsed.payment_date) setPaymentDate(parsed.payment_date);
      if (parsed.payment_mode) setPaymentMode(parsed.payment_mode);
      if (parsed.utr_reference) setUtrReference(parsed.utr_reference);
      if (parsed.bank_name) setBankName(parsed.bank_name);
      setParserSource(parsed.parser_source);
      addToast('Payment details extracted — please verify & confirm.', 'info');
    } catch (err: any) {
      setError(err?.message || 'Could not extract details. You can enter them manually.');
    } finally {
      setIsExtracting(false);
    }
  };

  const handleSave = async () => {
    const amt = Number(amount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setError('Please enter a valid positive payment amount.');
      return;
    }
    setIsSaving(true);
    setError(null);
    try {
      let proofPath: string | undefined;
      if (tab === 'screenshot' && file) {
        proofPath = await uploadFinancialDocument({
          file,
          folder: 'payment-proofs',
          customerId: customer.id,
          isDemoMode,
        });
      }

      await addFinancialPayment({
        customerId: customer.id,
        amount: amt,
        date: paymentDate,
        paymentMode,
        utrReference: utrReference.trim() || undefined,
        bankName: bankName.trim() || undefined,
        proofFileUrl: proofPath,
        sourceMessageText: tab === 'message' ? messageText.trim() : undefined,
      });

      addToast(`Payment of ${formatINR(amt)} recorded (${paymentMode})!`, 'success');
      onSaved?.();
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to record payment.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[240] flex items-center justify-center bg-black/65 backdrop-blur-sm p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-border bg-card text-foreground shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-border bg-gradient-to-r from-emerald-600/15 via-teal-600/10 to-transparent px-5 py-4">
          <div className="flex items-center gap-3 min-w-0">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-sm">
              <CreditCard className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-foreground">Record Payment (Screenshot / Message)</h2>
              <p className="truncate text-xs text-muted-foreground">
                {customer.firmName || customer.name} · Open O/S: {formatINR(customer.outstandingBalance || 0)}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Source Tabs */}
        <div className="flex items-center justify-between gap-2 border-b border-border bg-muted/30 px-5 py-2.5">
          <div className="inline-flex rounded-lg border border-border bg-background p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setTab('screenshot')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-semibold transition-colors cursor-pointer ${
                tab === 'screenshot'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <UploadCloud className="h-3.5 w-3.5" />
              Upload Payment Screenshot
            </button>
            <button
              type="button"
              onClick={() => setTab('message')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-semibold transition-colors cursor-pointer ${
                tab === 'message'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <MessageSquareText className="h-3.5 w-3.5" />
              Paste Client WhatsApp/SMS
            </button>
          </div>
          {parserSource && (
            <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[10px] font-bold uppercase text-emerald-700 dark:text-emerald-300">
              {parserSource.replace(/_/g, ' ')}
            </span>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {tab === 'screenshot' ? (
            <div className="space-y-3">
              <div
                onClick={() => fileRef.current?.click()}
                className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-border bg-muted/20 p-5 text-center transition-colors hover:border-emerald-500/60 hover:bg-muted/40"
              >
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,application/pdf"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleFileChange(f);
                  }}
                />
                {previewUrl ? (
                  <img
                    src={previewUrl}
                    alt="Payment proof preview"
                    className="max-h-36 rounded-lg border border-border object-contain mb-2"
                  />
                ) : (
                  <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                    <UploadCloud className="h-5 w-5" />
                  </div>
                )}
                <p className="text-xs font-semibold text-foreground">
                  {file ? file.name : 'Click to upload NEFT/RTGS/UPI payment screenshot (PNG/JPG/PDF)'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleExtract()}
                disabled={!file || isExtracting}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-2 text-xs font-bold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-50 cursor-pointer"
              >
                {isExtracting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                Auto-Extract Details
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              <textarea
                rows={4}
                value={messageText}
                onChange={(e) => setMessageText(e.target.value)}
                placeholder={'Example: "Transferred 1,45,000 via NEFT UTR HDFC8601122 today"'}
                className="w-full resize-none rounded-xl border border-input bg-background p-3 text-xs leading-relaxed text-foreground placeholder:text-muted-foreground focus:border-emerald-500 focus:outline-none"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setMessageText('Transferred 1,45,000 via NEFT UTR HDFC98451203 today from HDFC Bank')
                  }
                  className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                >
                  Load sample WhatsApp message
                </button>
                <button
                  type="button"
                  onClick={() => void handleExtract()}
                  disabled={!messageText.trim() || isExtracting}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
                >
                  {isExtracting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                  Auto-Extract Details
                </button>
              </div>
            </div>
          )}

          {duplicateUtrHit && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">Duplicate UTR Reference Warning</p>
                <p>
                  UTR <strong>{utrReference}</strong> is already logged for{' '}
                  {formatINR(duplicateUtrHit.amount)} on {duplicateUtrHit.date.slice(0, 10)}. Verify before saving!
                </p>
              </div>
            </div>
          )}

          {error && (
            <div className="flex items-start gap-2.5 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-300">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Review & Edit Fields */}
          <div className="rounded-xl border border-border bg-muted/20 p-4 space-y-3">
            <h4 className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Review &amp; Confirm Payment Entry
            </h4>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-semibold uppercase text-emerald-700 dark:text-emerald-400">
                  Amount Received (₹) *
                </label>
                <input
                  type="number"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="145000"
                  className="w-full rounded-lg border border-emerald-500/40 bg-background px-3 py-2 text-sm font-mono font-bold tabular-nums text-foreground focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold uppercase text-muted-foreground">
                  Payment Date *
                </label>
                <input
                  type="date"
                  value={paymentDate}
                  onChange={(e) => setPaymentDate(e.target.value)}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs text-foreground focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold uppercase text-muted-foreground">
                  Payment Mode
                </label>
                <select
                  value={paymentMode}
                  onChange={(e) => setPaymentMode(e.target.value as (typeof MODES)[number])}
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs text-foreground focus:border-emerald-500 focus:outline-none"
                >
                  {MODES.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold uppercase text-muted-foreground">
                  UTR / Reference No
                </label>
                <input
                  type="text"
                  value={utrReference}
                  onChange={(e) => setUtrReference(e.target.value.toUpperCase())}
                  placeholder="HDFC8601122"
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs font-mono text-foreground focus:border-emerald-500 focus:outline-none"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-[11px] font-semibold uppercase text-muted-foreground">
                  Bank Name (Optional)
                </label>
                <input
                  type="text"
                  value={bankName}
                  onChange={(e) => setBankName(e.target.value)}
                  placeholder="e.g. HDFC Bank / ICICI Bank"
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs text-foreground focus:border-emerald-500 focus:outline-none"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-muted/30 px-5 py-3.5">
          <p className="text-xs text-muted-foreground">
            Posts <strong className="text-foreground">PAYMENT</strong> event &amp; reduces open balance.
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className="rounded-lg border border-border bg-background px-4 py-2 text-xs font-semibold text-foreground hover:bg-muted cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={isSaving}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
            >
              {isSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
              Save Payment Entry
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
