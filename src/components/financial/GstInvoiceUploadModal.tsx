import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FilePlus2,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { useToast } from '../../contexts/ToastContext';
import {
  computeLineTotal,
  matchBrandToProduct,
  parseGstInvoiceDocument,
  uploadFinancialDocument,
  type ExtractedGstLineItem,
} from '../../lib/docParser';
import { isDuplicateInvoiceNo, addDaysToIsoDate } from '../../lib/billingMetaStore';
import { formatINR } from '../../lib/currencyFormat';
import type { Customer, InvoiceLineItem } from '../../types';

interface GstInvoiceUploadModalProps {
  isOpen: boolean;
  onClose: () => void;
  customer: Customer;
  onSaved?: () => void;
}

const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export const GstInvoiceUploadModal: React.FC<GstInvoiceUploadModalProps> = ({
  isOpen,
  onClose,
  customer,
  onSaved,
}) => {
  const { products, invoices, isDemoMode, addFinancialInvoice } = useApp();
  const { addToast } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);

  const [mode, setMode] = useState<'upload' | 'manual'>('upload');
  const [file, setFile] = useState<File | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isScanning, setIsScanning] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [parserSource, setParserSource] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [invoiceNo, setInvoiceNo] = useState('');
  const [invoiceDate, setInvoiceDate] = useState(todayIso());
  const [creditDays, setCreditDays] = useState(30);
  const [division, setDivision] = useState('Cardio-Diabetic');
  const [taxableAmount, setTaxableAmount] = useState('');
  const [gstAmount, setGstAmount] = useState('');
  const [grandTotal, setGrandTotal] = useState('');
  const [lineItems, setLineItems] = useState<ExtractedGstLineItem[]>([]);

  useEffect(() => {
    if (!isOpen) return;
    setMode('upload');
    setFile(null);
    setIsScanning(false);
    setIsSaving(false);
    setParserSource(null);
    setError(null);
    setInvoiceNo('');
    setInvoiceDate(todayIso());
    setCreditDays(30);
    setDivision('Cardio-Diabetic');
    setTaxableAmount('');
    setGstAmount('');
    setGrandTotal('');
    setLineItems([]);
  }, [isOpen, customer.id]);

  const duplicateHit = useMemo(() => {
    if (!invoiceNo.trim()) return undefined;
    return isDuplicateInvoiceNo(invoices, customer.id, invoiceNo);
  }, [invoices, customer.id, invoiceNo]);

  if (!isOpen) return null;

  const recalculateTotalsFromLines = (items: ExtractedGstLineItem[]) => {
    if (items.length === 0) return;
    const taxable = items.reduce(
      (s, li) => s + li.qty * li.rate * (1 - (li.discount_pct || 0) / 100),
      0,
    );
    const grand = items.reduce((s, li) => s + (li.line_total || 0), 0);
    setTaxableAmount(String(Math.round(taxable * 100) / 100));
    setGstAmount(String(Math.round((grand - taxable) * 100) / 100));
    setGrandTotal(String(Math.round(grand * 100) / 100));
  };

  const handleFile = async (selected: File) => {
    const valid =
      selected.type === 'application/pdf' ||
      selected.type.startsWith('image/') ||
      /\.(pdf|png|jpe?g|webp)$/i.test(selected.name);
    if (!valid) {
      setError('Please upload a PDF, PNG, or JPG GST invoice.');
      return;
    }
    setFile(selected);
    setError(null);
    setIsScanning(true);

    try {
      const extracted = await parseGstInvoiceDocument({
        file: selected,
        products,
        isDemoMode,
      });
      setInvoiceNo(extracted.invoice_number || '');
      setInvoiceDate(extracted.invoice_date || todayIso());
      setTaxableAmount(extracted.taxable_amount ? String(extracted.taxable_amount) : '');
      setGstAmount(extracted.gst_amount ? String(extracted.gst_amount) : '');
      setGrandTotal(extracted.grand_total ? String(extracted.grand_total) : '');
      setLineItems(extracted.line_items || []);
      setParserSource(extracted.parser_source);
      if (extracted.line_items.length > 0 && !extracted.grand_total) {
        recalculateTotalsFromLines(extracted.line_items);
      }
      addToast('Invoice scanned — please review & confirm values.', 'info');
    } catch (err: any) {
      setError(err?.message || 'Could not auto-read invoice. You can fill fields manually below.');
    } finally {
      setIsScanning(false);
    }
  };

  const updateLine = (idx: number, patch: Partial<ExtractedGstLineItem>) => {
    setLineItems((prev) => {
      const next = [...prev];
      const merged = { ...next[idx], ...patch };
      if (patch.brand_name !== undefined) {
        const matched = matchBrandToProduct(patch.brand_name, products);
        merged.product_id = matched?.id ?? null;
        if (matched) {
          merged.unit_landing_cost_snapshot = Math.round((matched.purchaseRate || 0) * 0.58 * 100) / 100;
          if (!patch.rate && merged.rate === 0) merged.rate = matched.purchaseRate || 0;
          if (!patch.gst_pct) merged.gst_pct = matched.gstPercentage ?? 12;
        }
      }
      merged.line_total = computeLineTotal(merged);
      next[idx] = merged;
      recalculateTotalsFromLines(next);
      return next;
    });
  };

  const addBlankLine = () => {
    const p = products[0];
    const row: ExtractedGstLineItem = {
      brand_name: p?.brandName || '',
      batch_no: '',
      expiry_date: '',
      qty: 100,
      free_qty: 10,
      rate: p?.purchaseRate || 0,
      discount_pct: 0,
      gst_pct: p?.gstPercentage ?? 12,
      line_total: computeLineTotal({
        qty: 100,
        rate: p?.purchaseRate || 0,
        discount_pct: 0,
        gst_pct: p?.gstPercentage ?? 12,
      }),
      product_id: p?.id ?? null,
      unit_landing_cost_snapshot: p ? Math.round((p.purchaseRate || 0) * 0.58 * 100) / 100 : null,
    };
    const next = [...lineItems, row];
    setLineItems(next);
    recalculateTotalsFromLines(next);
  };

  const removeLine = (idx: number) => {
    const next = lineItems.filter((_, i) => i !== idx);
    setLineItems(next);
    recalculateTotalsFromLines(next);
  };

  const handleSave = async () => {
    const cleanInvNo = invoiceNo.trim();
    const total = Number(grandTotal);
    if (!cleanInvNo) {
      setError('Invoice number is required.');
      return;
    }
    if (duplicateHit) {
      setError(`Duplicate Invoice # "${cleanInvNo}" already exists for ${customer.firmName}.`);
      return;
    }
    if (!Number.isFinite(total) || total <= 0) {
      setError('Please enter a valid positive Grand Total.');
      return;
    }

    setIsSaving(true);
    setError(null);
    try {
      let uploadedPath: string | undefined;
      if (file) {
        uploadedPath = await uploadFinancialDocument({
          file,
          folder: 'gst-invoices',
          customerId: customer.id,
          isDemoMode,
        });
      }

      const mappedLines: Omit<InvoiceLineItem, 'id' | 'invoiceId' | 'customerId' | 'createdAt'>[] =
        lineItems
          .filter((li) => li.brand_name.trim() && li.qty > 0)
          .map((li) => ({
            productId: li.product_id || null,
            brandName: li.brand_name.trim(),
            batchNo: li.batch_no.trim() || undefined,
            expiryDate: li.expiry_date.trim() || undefined,
            qty: Number(li.qty) || 0,
            freeQty: Number(li.free_qty) || 0,
            rate: Number(li.rate) || 0,
            discountPct: Number(li.discount_pct) || 0,
            gstPct: Number(li.gst_pct ?? 12),
            lineTotal: Number(li.line_total) || computeLineTotal(li),
            unitLandingCostSnapshot: li.unit_landing_cost_snapshot ?? null,
          }));

      await addFinancialInvoice({
        customerId: customer.id,
        invoiceNo: cleanInvNo,
        date: invoiceDate,
        totalAmount: total,
        taxableAmount: Number(taxableAmount) || undefined,
        gstAmount: Number(gstAmount) || undefined,
        division,
        creditDays,
        dueDate: addDaysToIsoDate(invoiceDate, creditDays) || undefined,
        gstInvoiceFileUrl: uploadedPath,
        sourceTag: file ? 'PDF Scan' : 'Manual CRM Entry',
        lineItems: mappedLines,
      });

      addToast(`GST Invoice ${cleanInvNo} (${formatINR(total)}) saved & logged!`, 'success');
      onSaved?.();
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to save GST invoice.');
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
        className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-border bg-card text-foreground shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-border bg-gradient-to-r from-blue-600/15 via-indigo-600/10 to-transparent px-5 py-4">
          <div className="flex items-center gap-3 min-w-0">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white shadow-sm">
              <FilePlus2 className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h2 className="text-base font-bold text-foreground">Upload GST Invoice / Add Sale</h2>
              <p className="truncate text-xs text-muted-foreground">
                {customer.firmName || customer.name} · Auto-extracts batch-wise line items &amp; updates open balance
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

        {/* Mode Switcher */}
        <div className="flex items-center justify-between gap-3 border-b border-border bg-muted/30 px-5 py-2.5">
          <div className="inline-flex rounded-lg border border-border bg-background p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setMode('upload')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-semibold transition-colors cursor-pointer ${
                mode === 'upload'
                  ? 'bg-primary text-primary-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" />
              AI Invoice Scan (PDF/Image)
            </button>
            <button
              type="button"
              onClick={() => setMode('manual')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-semibold transition-colors cursor-pointer ${
                mode === 'manual'
                  ? 'bg-primary text-primary-foreground shadow-xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              <Plus className="h-3.5 w-3.5" />
              Manual Sale Entry
            </button>
          </div>
          {parserSource && (
            <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
              {parserSource.replace(/_/g, ' ')}
            </span>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {mode === 'upload' && (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                const dropped = e.dataTransfer.files?.[0];
                if (dropped) void handleFile(dropped);
              }}
              onClick={() => fileRef.current?.click()}
              className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed p-6 text-center transition-all ${
                isDragging
                  ? 'border-primary bg-primary/10'
                  : 'border-border bg-muted/20 hover:border-primary/60 hover:bg-muted/40'
              }`}
            >
              <input
                ref={fileRef}
                type="file"
                accept="application/pdf,image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(e) => {
                  const chosen = e.target.files?.[0];
                  if (chosen) void handleFile(chosen);
                }}
              />
              {isScanning ? (
                <div className="flex flex-col items-center gap-2 py-2">
                  <Loader2 className="h-7 w-7 animate-spin text-primary" />
                  <p className="text-sm font-semibold text-foreground">
                    Extracting GST invoice header &amp; batch line items…
                  </p>
                  <p className="text-xs text-muted-foreground">Matching brands against catalog SKUs</p>
                </div>
              ) : (
                <>
                  <div className="mb-2 flex h-11 w-11 items-center justify-center rounded-full bg-blue-500/15 text-blue-600 dark:text-blue-400">
                    <UploadCloud className="h-5 w-5" />
                  </div>
                  <p className="text-sm font-semibold text-foreground">
                    {file ? file.name : 'Drag & drop GST Invoice (PDF / PNG / JPG) or click to browse'}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {file
                      ? 'Click to replace file · Review & edit extracted fields below'
                      : 'AI reads Invoice No, Date, Taxable, GST, Grand Total & Batch-wise SKUs'}
                  </p>
                </>
              )}
            </div>
          )}

          {duplicateHit && (
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold">Duplicate Invoice Number Detected</p>
                <p>
                  Invoice <strong>{duplicateHit.invoiceNo}</strong> already exists for {customer.firmName}. Please verify before saving.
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

          {/* Editable Header Grid */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="mb-1 block text-[11px] font-semibold uppercase text-muted-foreground">
                Invoice Number *
              </label>
              <input
                type="text"
                value={invoiceNo}
                onChange={(e) => setInvoiceNo(e.target.value)}
                placeholder="e.g. INV-2026-0499"
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs font-mono text-foreground focus:border-primary focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold uppercase text-muted-foreground">
                Invoice Date *
              </label>
              <input
                type="date"
                value={invoiceDate}
                onChange={(e) => setInvoiceDate(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs text-foreground focus:border-primary focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold uppercase text-muted-foreground">
                Division
              </label>
              <select
                value={division}
                onChange={(e) => setDivision(e.target.value)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs text-foreground focus:border-primary focus:outline-none"
              >
                <option value="Cardio-Diabetic">Cardio-Diabetic</option>
                <option value="Antibiotics">Antibiotics</option>
                <option value="Gastroenterology">Gastroenterology</option>
                <option value="Ortho-Neuro">Ortho-Neuro</option>
                <option value="Pediatrics">Pediatrics</option>
                <option value="Derma">Derma</option>
                <option value="General">General</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold uppercase text-muted-foreground">
                Credit Terms (Days)
              </label>
              <input
                type="number"
                value={creditDays}
                onChange={(e) => setCreditDays(Number(e.target.value) || 0)}
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs tabular-nums text-foreground focus:border-primary focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-[11px] font-semibold uppercase text-muted-foreground">
                Taxable Amount (₹)
              </label>
              <input
                type="number"
                value={taxableAmount}
                onChange={(e) => setTaxableAmount(e.target.value)}
                placeholder="0.00"
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs font-mono tabular-nums text-foreground focus:border-primary focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold uppercase text-muted-foreground">
                GST Amount (₹)
              </label>
              <input
                type="number"
                value={gstAmount}
                onChange={(e) => setGstAmount(e.target.value)}
                placeholder="0.00"
                className="w-full rounded-lg border border-input bg-background px-3 py-2 text-xs font-mono tabular-nums text-foreground focus:border-primary focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold uppercase text-blue-600 dark:text-blue-400">
                Grand Total (₹) *
              </label>
              <input
                type="number"
                value={grandTotal}
                onChange={(e) => setGrandTotal(e.target.value)}
                placeholder="0.00"
                className="w-full rounded-lg border border-blue-500/50 bg-blue-500/5 px-3 py-2 text-sm font-mono font-bold tabular-nums text-foreground focus:border-blue-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Editable Line Items Table */}
          <div className="rounded-xl border border-border overflow-hidden">
            <div className="flex items-center justify-between gap-2 border-b border-border bg-muted/40 px-3.5 py-2.5">
              <div>
                <h4 className="text-xs font-bold text-foreground">
                  Batch-Wise Line Items ({lineItems.length})
                </h4>
                <p className="text-[11px] text-muted-foreground">
                  Auto-links to product catalog &amp; captures landing cost snapshot for historical margin %
                </p>
              </div>
              <button
                type="button"
                onClick={addBlankLine}
                className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2.5 py-1 text-[11px] font-semibold text-foreground hover:bg-muted cursor-pointer"
              >
                <Plus className="h-3 w-3" /> Add Line
              </button>
            </div>

            {lineItems.length === 0 ? (
              <div className="p-5 text-center text-xs text-muted-foreground">
                No line items yet. Upload a GST invoice PDF/image or click <strong>Add Line</strong> to record product-wise billing.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] text-left text-xs">
                  <thead className="border-b border-border bg-muted/25 text-[10px] font-bold uppercase text-muted-foreground">
                    <tr>
                      <th className="px-2.5 py-2">Brand / SKU</th>
                      <th className="px-2 py-2">Batch No</th>
                      <th className="px-2 py-2">Expiry</th>
                      <th className="px-2 py-2 text-right">Qty</th>
                      <th className="px-2 py-2 text-right">Free</th>
                      <th className="px-2 py-2 text-right">Rate (₹)</th>
                      <th className="px-2 py-2 text-right">GST %</th>
                      <th className="px-2 py-2 text-right">Total (₹)</th>
                      <th className="px-2 py-2 w-8"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/70">
                    {lineItems.map((li, idx) => (
                      <tr key={idx} className="hover:bg-muted/20">
                        <td className="px-2.5 py-1.5">
                          <input
                            type="text"
                            list="madrosc-sku-datalist"
                            value={li.brand_name}
                            onChange={(e) => updateLine(idx, { brand_name: e.target.value })}
                            className="w-40 rounded border border-input bg-background px-2 py-1 text-xs text-foreground"
                          />
                          {li.product_id && (
                            <span className="ml-1 inline-flex rounded bg-emerald-500/15 px-1 py-0.5 text-[9px] font-bold text-emerald-700 dark:text-emerald-300">
                              Linked
                            </span>
                          )}
                        </td>
                        <td className="px-2 py-1.5">
                          <input
                            type="text"
                            value={li.batch_no}
                            onChange={(e) => updateLine(idx, { batch_no: e.target.value })}
                            placeholder="MCF2612A"
                            className="w-24 rounded border border-input bg-background px-2 py-1 font-mono text-xs text-foreground"
                          />
                        </td>
                        <td className="px-2 py-1.5">
                          <input
                            type="text"
                            value={li.expiry_date}
                            onChange={(e) => updateLine(idx, { expiry_date: e.target.value })}
                            placeholder="10/2028"
                            className="w-20 rounded border border-input bg-background px-2 py-1 font-mono text-xs text-foreground"
                          />
                        </td>
                        <td className="px-2 py-1.5 text-right">
                          <input
                            type="number"
                            value={li.qty}
                            onChange={(e) => updateLine(idx, { qty: Number(e.target.value) || 0 })}
                            className="w-16 rounded border border-input bg-background px-2 py-1 text-right font-mono text-xs tabular-nums text-foreground"
                          />
                        </td>
                        <td className="px-2 py-1.5 text-right">
                          <input
                            type="number"
                            value={li.free_qty}
                            onChange={(e) => updateLine(idx, { free_qty: Number(e.target.value) || 0 })}
                            className="w-14 rounded border border-input bg-background px-2 py-1 text-right font-mono text-xs tabular-nums text-foreground"
                          />
                        </td>
                        <td className="px-2 py-1.5 text-right">
                          <input
                            type="number"
                            value={li.rate}
                            onChange={(e) => updateLine(idx, { rate: Number(e.target.value) || 0 })}
                            className="w-20 rounded border border-input bg-background px-2 py-1 text-right font-mono text-xs tabular-nums text-foreground"
                          />
                        </td>
                        <td className="px-2 py-1.5 text-right">
                          <input
                            type="number"
                            value={li.gst_pct}
                            onChange={(e) => updateLine(idx, { gst_pct: Number(e.target.value) || 0 })}
                            className="w-14 rounded border border-input bg-background px-2 py-1 text-right font-mono text-xs tabular-nums text-foreground"
                          />
                        </td>
                        <td className="px-2 py-1.5 text-right font-mono font-semibold tabular-nums text-foreground">
                          ₹{Math.round(li.line_total).toLocaleString('en-IN')}
                        </td>
                        <td className="px-2 py-1.5 text-center">
                          <button
                            type="button"
                            onClick={() => removeLine(idx)}
                            className="text-muted-foreground hover:text-rose-500 cursor-pointer"
                            aria-label="Remove line item"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <datalist id="madrosc-sku-datalist">
                  {products.map((p) => (
                    <option key={p.id} value={p.brandName} />
                  ))}
                </datalist>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-muted/30 px-5 py-3.5">
          <p className="text-xs text-muted-foreground">
            Saving posts a <strong className="text-foreground">SALE</strong> event &amp; adds{' '}
            <strong className="font-mono text-foreground">
              {Number(grandTotal) > 0 ? formatINR(Number(grandTotal)) : '₹0'}
            </strong>{' '}
            to open balance.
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
              disabled={isSaving || Boolean(duplicateHit)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
            >
              {isSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
              Confirm &amp; Save GST Invoice
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
