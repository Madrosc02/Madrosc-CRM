import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  FileSpreadsheet,
  GitCompareArrows,
  Loader2,
  Lock,
  Sparkles,
  UploadCloud,
  X,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { useToast } from '../../contexts/ToastContext';
import {
  applyMargColumnMapping,
  buildMargReconciliationDiff,
  generateSampleMargCsv,
  parseMargUploadedFile,
  type MargColumnMapping,
  type ParsedMargFile,
} from '../../lib/margReconciliation';
import { formatINR } from '../../lib/currencyFormat';
import type { Customer, Invoice, Payment } from '../../types';

interface MargReconciliationWizardModalProps {
  isOpen: boolean;
  onClose: () => void;
  customer: Customer;
  customerInvoices: Invoice[];
  customerPayments: Payment[];
}

export const MargReconciliationWizardModal: React.FC<MargReconciliationWizardModalProps> = ({
  isOpen,
  onClose,
  customer,
  customerInvoices,
  customerPayments,
}) => {
  const { commitMargReconciliation } = useApp();
  const { addToast } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [parsedFile, setParsedFile] = useState<ParsedMargFile | null>(null);
  const [mapping, setMapping] = useState<MargColumnMapping>({
    dateCol: 0,
    particularsCol: 1,
    vchNoCol: 2,
    debitCol: 3,
    creditCol: 4,
    balanceCol: 5,
  });
  const [isParsing, setIsParsing] = useState(false);
  const [isCommitting, setIsCommitting] = useState(false);
  const [diffFilter, setDiffFilter] = useState<'all' | 'matched' | 'mismatch' | 'missing_in_crm' | 'extra_in_crm'>('all');
  const [error, setError] = useState<string | null>(null);

  const mappedRows = useMemo(
    () => (parsedFile ? applyMargColumnMapping(parsedFile.rawRows, mapping) : []),
    [parsedFile, mapping],
  );

  const diff = useMemo(() => {
    if (!parsedFile || mappedRows.length === 0) return null;
    return buildMargReconciliationDiff({
      margRows: mappedRows,
      crmInvoices: customerInvoices,
      crmPayments: customerPayments,
      crmCurrentBalance: Number(customer.outstandingBalance) || 0,
    });
  }, [parsedFile, mappedRows, customerInvoices, customerPayments, customer.outstandingBalance]);

  const visibleDiffRows = useMemo(() => {
    if (!diff) return [];
    if (diffFilter === 'all') return diff.diffRows;
    return diff.diffRows.filter((r) => r.status === diffFilter);
  }, [diff, diffFilter]);

  if (!isOpen) return null;

  const resetAndClose = () => {
    setStep(1);
    setParsedFile(null);
    setError(null);
    setDiffFilter('all');
    onClose();
  };

  const handleFileSelected = async (file: File) => {
    setIsParsing(true);
    setError(null);
    try {
      const parsed = await parseMargUploadedFile(file);
      if (parsed.rawRows.length === 0) {
        setError('No ledger rows detected in this file. Please upload a valid Marg ERP CSV, Excel-CSV, or digital PDF.');
        return;
      }
      setParsedFile(parsed);
      setMapping(parsed.detectedMapping);
      addToast(`Loaded ${parsed.rawRows.length} rows from ${file.name}`, 'info');
    } catch (err: any) {
      setError(err?.message || 'Failed to parse Marg ledger file.');
    } finally {
      setIsParsing(false);
    }
  };

  const handleLoadSampleCsv = async () => {
    const csv = generateSampleMargCsv(customer, customerInvoices, customerPayments);
    const sampleFile = new File(
      [csv],
      `Marg_Ledger_${(customer.firmName || 'Party').replace(/[^a-z0-9]+/gi, '_')}.csv`,
      { type: 'text/csv' },
    );
    await handleFileSelected(sampleFile);
  };

  const handleConfirmCommit = async () => {
    if (!diff || !parsedFile) return;
    setIsCommitting(true);
    setError(null);
    try {
      await commitMargReconciliation({
        customer,
        fileName: parsedFile.fileName,
        diff,
      });
      addToast(
        `Marg ERP Ledger locked as final! Closing balance set to ${formatINR(diff.closingBalance)}.`,
        'success',
      );
      resetAndClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to commit Marg reconciliation.');
    } finally {
      setIsCommitting(false);
    }
  };

  const mappingFields: Array<{ key: keyof MargColumnMapping; label: string; optional?: boolean }> = [
    { key: 'dateCol', label: 'Date' },
    { key: 'particularsCol', label: 'Particulars / Type' },
    { key: 'vchNoCol', label: 'Vch / Ref No' },
    { key: 'debitCol', label: 'Debit (₹)' },
    { key: 'creditCol', label: 'Credit (₹)' },
    { key: 'balanceCol', label: 'Balance (Opt.)', optional: true },
  ];

  return (
    <div
      className="fixed inset-0 z-[250] flex items-center justify-center bg-black/70 backdrop-blur-sm p-3 sm:p-5"
      onClick={resetAndClose}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-border bg-card text-foreground shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-border bg-gradient-to-r from-indigo-600/15 via-blue-600/10 to-transparent px-5 py-4">
          <div className="flex items-center gap-3 min-w-0">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm">
              <FileSpreadsheet className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-foreground">
                Upload Marg ERP Ledger (Set as Final)
              </h2>
              <p className="truncate text-xs text-muted-foreground">
                {customer.firmName || customer.name} · Authoritative reconciliation preserving historical Bilty &amp; call logs
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={resetAndClose}
            className="rounded-lg p-2 text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Stepper */}
        <div className="flex items-center justify-between gap-2 border-b border-border bg-muted/30 px-5 py-2.5 text-xs">
          <div className="flex items-center gap-2 sm:gap-4">
            {[
              { id: 1 as const, label: '1. Parse & Map Columns' },
              { id: 2 as const, label: '2. Side-by-Side Diff Review' },
              { id: 3 as const, label: '3. Confirm & Lock Marg Final' },
            ].map((s) => (
              <div
                key={s.id}
                className={`inline-flex items-center gap-1.5 font-semibold ${
                  step === s.id
                    ? 'text-indigo-600 dark:text-indigo-400'
                    : step > s.id
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-muted-foreground'
                }`}
              >
                {step > s.id ? <CheckCircle2 className="h-3.5 w-3.5" /> : <span className="inline-block h-1.5 w-1.5 rounded-full bg-current" />}
                <span className="hidden sm:inline">{s.label}</span>
                <span className="sm:hidden">Step {s.id}</span>
              </div>
            ))}
          </div>
          {parsedFile && (
            <span className="truncate max-w-[200px] rounded-full border border-border bg-background px-2.5 py-0.5 font-mono text-[10px] text-muted-foreground">
              {parsedFile.fileName}
            </span>
          )}
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {error && (
            <div className="flex items-start gap-2.5 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-300">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {step === 1 && (
            <div className="space-y-4">
              <div
                onClick={() => fileRef.current?.click()}
                className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-border bg-muted/20 p-7 text-center transition-colors hover:border-indigo-500/60 hover:bg-muted/40"
              >
                <input
                  ref={fileRef}
                  type="file"
                  accept=".csv,.tsv,.txt,.xlsx,.xls,application/pdf"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleFileSelected(f);
                  }}
                />
                {isParsing ? (
                  <div className="flex flex-col items-center gap-2 py-2">
                    <Loader2 className="h-7 w-7 animate-spin text-indigo-600" />
                    <p className="text-xs font-semibold text-foreground">Parsing Marg ERP ledger export…</p>
                  </div>
                ) : (
                  <>
                    <div className="mb-2 flex h-12 w-12 items-center justify-center rounded-full bg-indigo-500/15 text-indigo-600 dark:text-indigo-400">
                      <UploadCloud className="h-6 w-6" />
                    </div>
                    <p className="text-sm font-semibold text-foreground">
                      {parsedFile
                        ? `Loaded: ${parsedFile.fileName} (${parsedFile.rawRows.length} rows)`
                        : 'Drop Marg ERP Party Ledger export (.csv, .xlsx, .pdf) or click to browse'}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Auto-detects Date, Particulars, Vch No, Debit, Credit &amp; Balance columns
                    </p>
                  </>
                )}
              </div>

              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={() => void handleLoadSampleCsv()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-500/35 bg-indigo-500/10 px-3.5 py-2 text-xs font-semibold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-500/20 cursor-pointer"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Load Sample Marg ERP CSV (Demo Test)
                </button>
              </div>

              {parsedFile && (
                <div className="rounded-xl border border-border bg-muted/20 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                      Column Mapping Verification ({mappedRows.length} valid ledger entries)
                    </h4>
                  </div>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                    {mappingFields.map((f) => (
                      <div key={f.key}>
                        <label className="mb-1 block text-[10px] font-bold uppercase text-muted-foreground">
                          {f.label}
                        </label>
                        <select
                          value={mapping[f.key]}
                          onChange={(e) =>
                            setMapping((prev) => ({ ...prev, [f.key]: Number(e.target.value) }))
                          }
                          className="w-full rounded-md border border-input bg-background px-2 py-1.5 text-xs text-foreground"
                        >
                          {f.optional && <option value={-1}>— None —</option>}
                          {parsedFile.headers.map((h, idx) => (
                            <option key={idx} value={idx}>
                              {h}
                            </option>
                          ))}
                        </select>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {step === 2 && diff && (
            <div className="space-y-4">
              {/* Diff Summary Pills */}
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <button
                  type="button"
                  onClick={() => setDiffFilter(diffFilter === 'matched' ? 'all' : 'matched')}
                  className={`rounded-xl border p-3 text-left transition-all cursor-pointer ${
                    diffFilter === 'matched'
                      ? 'border-emerald-500 ring-2 ring-emerald-500/30 bg-emerald-500/15'
                      : 'border-emerald-500/30 bg-emerald-500/10'
                  }`}
                >
                  <p className="text-[10px] font-bold uppercase text-emerald-700 dark:text-emerald-300">Matched</p>
                  <p className="text-xl font-bold font-mono text-emerald-700 dark:text-emerald-300 tabular-nums">
                    {diff.matchedCount}
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => setDiffFilter(diffFilter === 'mismatch' ? 'all' : 'mismatch')}
                  className={`rounded-xl border p-3 text-left transition-all cursor-pointer ${
                    diffFilter === 'mismatch'
                      ? 'border-amber-500 ring-2 ring-amber-500/30 bg-amber-500/15'
                      : 'border-amber-500/30 bg-amber-500/10'
                  }`}
                >
                  <p className="text-[10px] font-bold uppercase text-amber-800 dark:text-amber-300">
                    Amount / Date Mismatch
                  </p>
                  <p className="text-xl font-bold font-mono text-amber-800 dark:text-amber-300 tabular-nums">
                    {diff.mismatchCount}
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => setDiffFilter(diffFilter === 'missing_in_crm' ? 'all' : 'missing_in_crm')}
                  className={`rounded-xl border p-3 text-left transition-all cursor-pointer ${
                    diffFilter === 'missing_in_crm'
                      ? 'border-blue-500 ring-2 ring-blue-500/30 bg-blue-500/15'
                      : 'border-blue-500/30 bg-blue-500/10'
                  }`}
                >
                  <p className="text-[10px] font-bold uppercase text-blue-700 dark:text-blue-300">Missing in CRM</p>
                  <p className="text-xl font-bold font-mono text-blue-700 dark:text-blue-300 tabular-nums">
                    {diff.missingInCrmCount}
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => setDiffFilter(diffFilter === 'extra_in_crm' ? 'all' : 'extra_in_crm')}
                  className={`rounded-xl border p-3 text-left transition-all cursor-pointer ${
                    diffFilter === 'extra_in_crm'
                      ? 'border-rose-500 ring-2 ring-rose-500/30 bg-rose-500/15'
                      : 'border-rose-500/30 bg-rose-500/10'
                  }`}
                >
                  <p className="text-[10px] font-bold uppercase text-rose-700 dark:text-rose-300">Extra in CRM</p>
                  <p className="text-xl font-bold font-mono text-rose-700 dark:text-rose-300 tabular-nums">
                    {diff.extraInCrmCount}
                  </p>
                </button>
              </div>

              {/* Side-by-Side Diff Table */}
              <div className="overflow-x-auto rounded-xl border border-border">
                <table className="w-full min-w-[760px] text-left text-xs">
                  <thead className="border-b border-border bg-muted/40 text-[10px] font-bold uppercase text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2.5">Status</th>
                      <th className="px-3 py-2.5">Date</th>
                      <th className="px-3 py-2.5">Voucher / Ref</th>
                      <th className="px-3 py-2.5">Type</th>
                      <th className="px-3 py-2.5 text-right">CRM Value</th>
                      <th className="px-3 py-2.5 text-right">Marg Final</th>
                      <th className="px-3 py-2.5">Action / Detail</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/70">
                    {visibleDiffRows.map((row) => {
                      const badgeClass =
                        row.status === 'matched'
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                          : row.status === 'mismatch'
                            ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/30'
                            : row.status === 'missing_in_crm'
                              ? 'bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/30'
                              : 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30';
                      const statusLabel =
                        row.status === 'matched'
                          ? 'Matched'
                          : row.status === 'mismatch'
                            ? 'Mismatch'
                            : row.status === 'missing_in_crm'
                              ? 'Missing in CRM'
                              : 'Extra in CRM';
                      return (
                        <tr key={row.key} className="hover:bg-muted/20">
                          <td className="px-3 py-2">
                            <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${badgeClass}`}>
                              {statusLabel}
                            </span>
                          </td>
                          <td className="px-3 py-2 font-mono text-muted-foreground">{row.date}</td>
                          <td className="px-3 py-2 font-mono font-semibold text-foreground">{row.voucherNo}</td>
                          <td className="px-3 py-2 capitalize text-muted-foreground">{row.kind}</td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums text-muted-foreground">
                            {row.crmAmount !== undefined ? formatINR(row.crmAmount) : '—'}
                          </td>
                          <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums text-foreground">
                            {row.margAmount !== undefined ? formatINR(row.margAmount) : '—'}
                          </td>
                          <td className="px-3 py-2 text-[11px] text-muted-foreground">{row.note}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {step === 3 && diff && (
            <div className="space-y-4">
              <div className="rounded-xl border border-indigo-500/35 bg-indigo-500/10 p-5">
                <div className="flex items-start gap-3">
                  <Lock className="h-5 w-5 shrink-0 text-indigo-600 dark:text-indigo-400 mt-0.5" />
                  <div className="space-y-2">
                    <h3 className="text-sm font-bold text-foreground">
                      Ready to Lock Marg ERP as Authoritative Source of Truth
                    </h3>
                    <p className="text-xs text-muted-foreground leading-relaxed">
                      Confirming will update mismatched vouchers to Marg&apos;s exact values, import missing Marg entries, mark extra CRM entries as <strong className="text-foreground">Superseded by Marg</strong> (without deleting any Bilty LR copies, GST PDFs, or call history), and log this reconciliation in the immutable audit trail.
                    </p>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="rounded-xl border border-border bg-muted/20 p-4">
                  <p className="text-[10px] font-bold uppercase text-muted-foreground">CRM Previous Balance</p>
                  <p className="mt-1 text-xl font-bold font-mono tabular-nums text-foreground">
                    {formatINR(diff.crmCurrentBalance)}
                  </p>
                </div>
                <div className="rounded-xl border border-indigo-500/40 bg-indigo-500/10 p-4">
                  <p className="text-[10px] font-bold uppercase text-indigo-700 dark:text-indigo-300">
                    Marg Final Closing Balance
                  </p>
                  <p className="mt-1 text-xl font-bold font-mono tabular-nums text-indigo-700 dark:text-indigo-300">
                    {formatINR(diff.closingBalance)}
                  </p>
                </div>
                <div className="rounded-xl border border-border bg-muted/20 p-4">
                  <p className="text-[10px] font-bold uppercase text-muted-foreground">Net Reconciliation Delta</p>
                  <p className="mt-1 text-xl font-bold font-mono tabular-nums text-foreground">
                    {formatINR(Math.abs(diff.closingBalance - diff.crmCurrentBalance))}
                  </p>
                </div>
              </div>

              <div className="rounded-xl border border-border bg-muted/20 p-4 text-xs text-muted-foreground grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div><strong className="text-emerald-600 dark:text-emerald-400">{diff.matchedCount}</strong> matched</div>
                <div><strong className="text-amber-600 dark:text-amber-400">{diff.mismatchCount}</strong> corrected to Marg</div>
                <div><strong className="text-blue-600 dark:text-blue-400">{diff.missingInCrmCount}</strong> imported from Marg</div>
                <div><strong className="text-rose-600 dark:text-rose-400">{diff.extraInCrmCount}</strong> marked superseded</div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-muted/30 px-5 py-3.5">
          <div>
            {step > 1 && (
              <button
                type="button"
                onClick={() => setStep((s) => (s === 3 ? 2 : 1))}
                disabled={isCommitting}
                className="rounded-lg border border-border bg-background px-4 py-2 text-xs font-semibold text-foreground hover:bg-muted cursor-pointer"
              >
                ← Back
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={resetAndClose}
              disabled={isCommitting}
              className="rounded-lg border border-border bg-background px-4 py-2 text-xs font-semibold text-foreground hover:bg-muted cursor-pointer"
            >
              Cancel
            </button>
            {step === 1 && (
              <button
                type="button"
                disabled={!diff || mappedRows.length === 0}
                onClick={() => setStep(2)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
              >
                <GitCompareArrows className="h-3.5 w-3.5" />
                Review Diff
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
            {step === 2 && (
              <button
                type="button"
                onClick={() => setStep(3)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 cursor-pointer"
              >
                Continue to Lock
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
            {step === 3 && (
              <button
                type="button"
                onClick={() => void handleConfirmCommit()}
                disabled={isCommitting}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer"
              >
                {isCommitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Lock className="h-3.5 w-3.5" />}
                Confirm &amp; Lock Marg as Final
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
