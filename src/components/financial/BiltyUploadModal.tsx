import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Sparkles,
  Truck,
  UploadCloud,
  X,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { useToast } from '../../contexts/ToastContext';
import { parseBiltyDocument, uploadFinancialDocument } from '../../lib/docParser';
import { formatINR } from '../../lib/currencyFormat';
import type { Customer } from '../../types';

interface BiltyUploadModalProps {
  isOpen: boolean;
  onClose: () => void;
  customer: Customer;
  onSaved?: () => void;
}

const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const BiltyUploadModal: React.FC<BiltyUploadModalProps> = ({
  isOpen,
  onClose,
  customer,
  onSaved,
}) => {
  const { invoices, isDemoMode, attachBiltyToInvoice } = useApp();
  const { addToast } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);

  const clientInvoices = useMemo(
    () =>
      invoices
        .filter((i) => i.customerId === customer.id && i.reconciliationSource !== 'SUPERSEDED_BY_MARG')
        .sort((a, b) => b.date.localeCompare(a.date)),
    [invoices, customer.id],
  );

  const [selectedInvoiceId, setSelectedInvoiceId] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [lrNumber, setLrNumber] = useState('');
  const [transporterName, setTransporterName] = useState('');
  const [dispatchDate, setDispatchDate] = useState(todayIso());
  const [casesCount, setCasesCount] = useState('6');
  const [destinationCity, setDestinationCity] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setSelectedInvoiceId(clientInvoices[0]?.id || '');
    setFile(null);
    setIsScanning(false);
    setIsSaving(false);
    setError(null);
    setLrNumber('');
    setTransporterName('');
    setDispatchDate(todayIso());
    setCasesCount('6');
    setDestinationCity(customer.district || customer.city || '');
  }, [isOpen, customer.id]);

  if (!isOpen) return null;

  const handleFile = async (chosen: File) => {
    setFile(chosen);
    setError(null);
    setIsScanning(true);
    try {
      const parsed = await parseBiltyDocument({ file: chosen, isDemoMode });
      if (parsed.lr_number) setLrNumber(parsed.lr_number);
      if (parsed.transporter_name) setTransporterName(parsed.transporter_name);
      if (parsed.dispatch_date) setDispatchDate(parsed.dispatch_date);
      if (parsed.cases_count > 0) setCasesCount(String(parsed.cases_count));
      if (parsed.destination_city) setDestinationCity(parsed.destination_city);
      addToast('Bilty / LR details extracted — please verify.', 'info');
    } catch (err: any) {
      setError(err?.message || 'Could not auto-read Bilty. Please enter LR details manually.');
    } finally {
      setIsScanning(false);
    }
  };

  const handleSave = async () => {
    const targetInv = clientInvoices.find((i) => i.id === selectedInvoiceId);
    if (!targetInv) {
      setError('Please select an invoice to attach this Bilty / LR copy to.');
      return;
    }
    if (!lrNumber.trim()) {
      setError('LR / Bilty Number is required.');
      return;
    }
    setIsSaving(true);
    setError(null);
    try {
      let uploadedPath: string | undefined;
      if (file) {
        uploadedPath = await uploadFinancialDocument({
          file,
          folder: 'bilty',
          customerId: customer.id,
          isDemoMode,
        });
      }

      await attachBiltyToInvoice({
        invoiceId: targetInv.id,
        customerId: customer.id,
        invoiceNo: targetInv.invoiceNo,
        biltyFileUrl: uploadedPath,
        lrNumber: lrNumber.trim(),
        transporterName: transporterName.trim() || 'Transport Dispatch',
        dispatchDate,
        casesCount: Number(casesCount) || 0,
      });

      addToast(`Bilty LR ${lrNumber.trim()} attached to ${targetInv.invoiceNo}!`, 'success');
      onSaved?.();
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to attach Bilty.');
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
        className="flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-border bg-card text-foreground shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-border bg-gradient-to-r from-amber-500/15 via-orange-500/10 to-transparent px-5 py-4">
          <div className="flex items-center gap-3 min-w-0">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-600 text-white shadow-sm">
              <Truck className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-foreground">Upload Bilty (LR / Transport Copy)</h2>
              <p className="truncate text-xs text-muted-foreground">
                {customer.firmName || customer.name} · Links transport proof directly to client invoice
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

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          <div>
            <label className="mb-1 block text-[11px] font-semibold uppercase text-muted-foreground">
              Select Client Invoice *
            </label>
            <select
              value={selectedInvoiceId}
              onChange={(e) => setSelectedInvoiceId(e.target.value)}
              className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs text-foreground focus:border-amber-500 focus:outline-none"
            >
              {clientInvoices.length === 0 && <option value="">No invoices found for this partner</option>}
              {clientInvoices.map((inv) => (
                <option key={inv.id} value={inv.id}>
                  {inv.invoiceNo} · {inv.date.slice(0, 10)} · {formatINR(inv.totalAmount)}
                  {inv.biltyLrNumber ? ` (LR: ${inv.biltyLrNumber})` : ''}
                </option>
              ))}
            </select>
          </div>

          <div
            onClick={() => fileRef.current?.click()}
            className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-border bg-muted/20 p-5 text-center transition-colors hover:border-amber-500/60 hover:bg-muted/40"
          >
            <input
              ref={fileRef}
              type="file"
              accept="application/pdf,image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleFile(f);
              }}
            />
            {isScanning ? (
              <div className="flex flex-col items-center gap-2 py-2">
                <Loader2 className="h-6 w-6 animate-spin text-amber-600" />
                <p className="text-xs font-semibold text-foreground">Scanning Bilty / LR copy…</p>
              </div>
            ) : (
              <>
                <div className="mb-2 flex h-10 w-10 items-center justify-center rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400">
                  <UploadCloud className="h-5 w-5" />
                </div>
                <p className="text-xs font-semibold text-foreground">
                  {file ? file.name : 'Upload Bilty / LR Copy (PDF / PNG / JPG)'}
                </p>
                <p className="mt-0.5 text-[11px] text-muted-foreground inline-flex items-center gap-1">
                  <Sparkles className="h-3 w-3 text-amber-500" /> Auto-extracts LR #, Transporter, Cases &amp; Date
                </p>
              </>
            )}
          </div>

          {error && (
            <div className="flex items-start gap-2.5 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-300">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[11px] font-semibold uppercase text-muted-foreground">
                LR / Bilty Number *
              </label>
              <input
                type="text"
                value={lrNumber}
                onChange={(e) => setLrNumber(e.target.value)}
                placeholder="VRL-2612041"
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs font-mono text-foreground focus:border-amber-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold uppercase text-muted-foreground">
                Transporter Name
              </label>
              <input
                type="text"
                value={transporterName}
                onChange={(e) => setTransporterName(e.target.value)}
                placeholder="VRL Logistics / TCI Express"
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs text-foreground focus:border-amber-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold uppercase text-muted-foreground">
                Dispatch Date
              </label>
              <input
                type="date"
                value={dispatchDate}
                onChange={(e) => setDispatchDate(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs text-foreground focus:border-amber-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold uppercase text-muted-foreground">
                No. of Cases / Boxes
              </label>
              <input
                type="number"
                value={casesCount}
                onChange={(e) => setCasesCount(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs font-mono tabular-nums text-foreground focus:border-amber-500 focus:outline-none"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-[11px] font-semibold uppercase text-muted-foreground">
                Destination City (Optional)
              </label>
              <input
                type="text"
                value={destinationCity}
                onChange={(e) => setDestinationCity(e.target.value)}
                placeholder="e.g. Hyderabad / Lucknow"
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs text-foreground focus:border-amber-500 focus:outline-none"
              />
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-muted/30 px-5 py-3.5">
          <p className="text-xs text-muted-foreground">
            Logs <strong className="text-foreground">BILTY DISPATCHED</strong> event with 1-click preview.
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
              disabled={isSaving || clientInvoices.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-700 disabled:opacity-50 cursor-pointer"
            >
              {isSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
              Attach Bilty &amp; Log Dispatch
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
