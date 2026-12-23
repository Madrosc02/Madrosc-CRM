import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  FileText,
  FileUp,
  Loader2,
  PackagePlus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import { useToast } from '../../contexts/ToastContext';
import { formatINR } from '../../lib/currencyFormat';
import type { PurchaseOrder } from '../../types/purchase';
import {
  buildInitialRowsFromPo,
  executeGrnReceiveAndProductSync,
  fetchLiveProductsForSync,
  type GrnSyncRow,
  type LiveProductRecord,
  parsePurchaseInvoiceForPo,
  resolveFinancialDocumentUrl,
  uploadPurchaseInvoicePdf,
} from '../../lib/purchaseInvoiceSync';
import { GST_SLABS } from '../../utils/purchaseNormalization';

interface GrnProductSyncModalProps {
  po: PurchaseOrder | null;
  onClose: () => void;
  onSynced: () => void;
}

export const GrnProductSyncModal: React.FC<GrnProductSyncModalProps> = ({
  po,
  onClose,
  onSynced,
}) => {
  const { user } = useAuth();
  const { addToast } = useToast();
  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [step, setStep] = useState<'upload' | 'review'>('upload');
  const [loadingProducts, setLoadingProducts] = useState(false);
  const [existingProducts, setExistingProducts] = useState<LiveProductRecord[]>([]);

  // Step A: PDF state
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [pdfStoragePath, setPdfStoragePath] = useState<string | null>(null);
  const [uploadingPdf, setUploadingPdf] = useState(false);
  const [isScannedPdf, setIsScannedPdf] = useState(false);
  const [dragActive, setDragActive] = useState(false);

  // Header metadata
  const [vendorInvoiceNo, setVendorInvoiceNo] = useState('');
  const [vendorInvoiceDate, setVendorInvoiceDate] = useState(() =>
    new Date().toISOString().slice(0, 10),
  );
  const [coaReceived, setCoaReceived] = useState(false);
  const [biltyNumber, setBiltyNumber] = useState('');
  const [transporterName, setTransporterName] = useState('');

  // Step B: Review rows
  const [rows, setRows] = useState<GrnSyncRow[]>([]);
  const [saving, setSaving] = useState(false);
  const [doneSummary, setDoneSummary] = useState<{
    created: number;
    updated: number;
    skipped: number;
  } | null>(null);

  useEffect(() => {
    if (!po) return;
    setStep('upload');
    setPdfFile(null);
    setPdfStoragePath(po.purchase_invoice_pdf_url || null);
    setIsScannedPdf(false);
    setVendorInvoiceNo(po.vendor_invoice_no || '');
    setVendorInvoiceDate(po.vendor_invoice_date || new Date().toISOString().slice(0, 10));
    setCoaReceived(Boolean(po.coa_received));
    setBiltyNumber(po.bilty_number || '');
    setTransporterName(po.transporter_name || '');
    setDoneSummary(null);

    let cancelled = false;
    setLoadingProducts(true);
    fetchLiveProductsForSync()
      .then((prods) => {
        if (cancelled) return;
        setExistingProducts(prods);
        setRows(buildInitialRowsFromPo(po, prods));
      })
      .catch((err) => {
        if (!cancelled) {
          addToast(err instanceof Error ? err.message : 'Unable to load Products catalog.', 'error');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingProducts(false);
      });

    return () => {
      cancelled = true;
    };
  }, [po, addToast]);

  const counts = useMemo(() => {
    const included = rows.filter((r) => r.includeInSync);
    const toCreate = included.filter((r) => !r.matchedProductId).length;
    const toUpdate = included.filter((r) => Boolean(r.matchedProductId)).length;
    return { total: rows.length, included: included.length, toCreate, toUpdate };
  }, [rows]);

  if (!po) return null;

  const handleProcessPdfFile = async (file: File) => {
    if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
      addToast('Please upload a valid .pdf Purchase Tax Invoice file.', 'error');
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      addToast('PDF file size must be 15 MB or less.', 'error');
      return;
    }

    setUploadingPdf(true);
    setPdfFile(file);
    try {
      const [uploadedPath, parsed] = await Promise.all([
        uploadPurchaseInvoicePdf(file, po.id),
        parsePurchaseInvoiceForPo(file, po, existingProducts),
      ]);

      setPdfStoragePath(uploadedPath);
      setIsScannedPdf(parsed.isScanned);
      if (parsed.vendorInvoiceNo) setVendorInvoiceNo(parsed.vendorInvoiceNo);
      if (parsed.vendorInvoiceDate) setVendorInvoiceDate(parsed.vendorInvoiceDate);
      setRows(parsed.rows);

      addToast(
        parsed.isScanned
          ? 'Scanned PDF attached safely — please review and confirm items below.'
          : `Purchase Invoice PDF parsed (${parsed.rows.length} line(s) ready for review).`,
        parsed.isScanned ? 'info' : 'success',
      );
      setStep('review');
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Could not upload or read PDF. You can continue manually.',
        'error',
      );
    } finally {
      setUploadingPdf(false);
    }
  };

  const handleViewExistingPdf = async () => {
    if (!pdfStoragePath) return;
    try {
      const url = await resolveFinancialDocumentUrl(pdfStoragePath);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Unable to open PDF.', 'error');
    }
  };

  const updateRow = <K extends keyof GrnSyncRow>(
    rowId: string,
    field: K,
    value: GrnSyncRow[K],
  ) => {
    setRows((prev) => prev.map((r) => (r.rowId === rowId ? { ...r, [field]: value } : r)));
  };

  const handleConfirmSync = async () => {
    setSaving(true);
    try {
      const summary = await executeGrnReceiveAndProductSync({
        po,
        rows,
        vendorInvoiceNo,
        vendorInvoiceDate,
        pdfStoragePath,
        coaReceived,
        biltyNumber,
        transporterName,
        userId: user?.id ?? null,
        userEmail: user?.email || 'Admin',
        existingProducts,
      });

      const created = summary.created_count || 0;
      const updated = summary.updated_count || 0;
      const skipped = summary.skipped_count || 0;
      setDoneSummary({ created, updated, skipped });
      addToast(
        `GRN Received! ${created} new & ${updated} existing product(s) synced to Products.`,
        'success',
      );
      onSynced();
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'Failed to complete GRN sync.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/65 backdrop-blur-sm p-3 md:p-6 overflow-y-auto"
      role="dialog"
      aria-modal="true"
    >
      <div className="relative w-full max-w-[1280px] rounded-2xl border border-slate-200 dark:border-border bg-white dark:bg-card shadow-2xl overflow-hidden my-auto">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 dark:border-border bg-slate-50 dark:bg-muted/40 px-5 py-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <PackagePlus className="size-5 text-emerald-600" />
              <h2 className="text-base font-extrabold text-slate-900 dark:text-foreground">
                GRN Receipt &amp; Purchase Invoice PDF → Auto-Sync Products
              </h2>
              <span className="rounded-full bg-[#0F172A] px-2.5 py-0.5 text-[10px] font-bold text-white tabular-nums">
                {po.po_number}
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-600 dark:text-muted-foreground">
              {po.manufacturer_snapshot?.manufacturer_name || 'Manufacturer'} · Order Value:{' '}
              <span className="font-bold tabular-nums">{formatINR(po.grand_total)}</span> ·{' '}
              {(po.items || []).length} PO item(s)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200/70 dark:hover:bg-muted cursor-pointer"
          >
            <X className="size-5" />
          </button>
        </div>

        {/* Success Screen */}
        {doneSummary ? (
          <div className="px-6 py-10 text-center space-y-4">
            <div className="mx-auto flex size-14 items-center justify-center rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
              <CheckCircle2 className="size-8" />
            </div>
            <div>
              <h3 className="text-lg font-extrabold text-slate-900 dark:text-foreground">
                GRN Received &amp; Products Catalog Updated
              </h3>
              <p className="mt-1 text-xs text-slate-600 dark:text-muted-foreground">
                PO <span className="font-bold">{po.po_number}</span> is now marked{' '}
                <span className="font-bold text-emerald-700 dark:text-emerald-400">
                  GRN Received in Marg
                </span>
                .
              </p>
            </div>
            <div className="mx-auto grid max-w-md grid-cols-3 gap-3 text-center">
              <div className="rounded-xl border border-blue-200 bg-blue-50/70 dark:border-blue-500/30 dark:bg-blue-950/30 p-3">
                <div className="text-2xl font-extrabold text-blue-700 dark:text-blue-300 tabular-nums">
                  {doneSummary.created}
                </div>
                <div className="text-[11px] font-semibold text-blue-800 dark:text-blue-200">
                  New Added
                </div>
              </div>
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 dark:border-emerald-500/30 dark:bg-emerald-950/30 p-3">
                <div className="text-2xl font-extrabold text-emerald-700 dark:text-emerald-300 tabular-nums">
                  {doneSummary.updated}
                </div>
                <div className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-200">
                  Updated
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 dark:border-border dark:bg-muted p-3">
                <div className="text-2xl font-extrabold text-slate-700 dark:text-foreground tabular-nums">
                  {doneSummary.skipped}
                </div>
                <div className="text-[11px] font-semibold text-slate-600 dark:text-muted-foreground">
                  Skipped
                </div>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  navigate('/products');
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F172A] px-4 py-2.5 text-xs font-bold text-white hover:bg-slate-800 cursor-pointer"
              >
                View in Products Page
                <ArrowRight className="size-3.5" />
              </button>
              <button
                type="button"
                onClick={onClose}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-border px-4 py-2.5 text-xs font-semibold text-slate-700 dark:text-foreground hover:bg-slate-100 dark:hover:bg-muted cursor-pointer"
              >
                Back to Control Tower
              </button>
            </div>
          </div>
        ) : step === 'upload' ? (
          /* Step A: Upload Manufacturer Purchase Tax Invoice PDF */
          <div className="p-6 space-y-5">
            {loadingProducts && (
              <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
                <Loader2 className="size-3.5 animate-spin" />
                Loading live Products catalog for smart duplicate matching...
              </div>
            )}

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragActive(false);
                const dropped = e.dataTransfer.files?.[0];
                if (dropped) void handleProcessPdfFile(dropped);
              }}
              onClick={() => fileInputRef.current?.click()}
              className={`rounded-2xl border-2 border-dashed p-10 text-center transition-all cursor-pointer ${
                dragActive
                  ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-950/30'
                  : 'border-slate-300 dark:border-border bg-slate-50/60 dark:bg-muted/30 hover:border-blue-400 hover:bg-blue-50/30'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="application/pdf,.pdf"
                className="hidden"
                onChange={(e) => {
                  const picked = e.target.files?.[0];
                  if (picked) void handleProcessPdfFile(picked);
                }}
              />
              {uploadingPdf ? (
                <div className="flex flex-col items-center gap-2">
                  <Loader2 className="size-10 animate-spin text-blue-600" />
                  <p className="text-sm font-bold text-slate-800 dark:text-foreground">
                    Uploading to secure vault &amp; reading Purchase Invoice PDF...
                  </p>
                  <p className="text-xs text-slate-500">
                    Matching Vendor Invoice, Batch, Expiry &amp; MRP against {po.po_number}
                  </p>
                </div>
              ) : (
                <div className="flex flex-col items-center gap-3">
                  <div className="flex size-14 items-center justify-center rounded-2xl bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300">
                    <FileUp className="size-7" />
                  </div>
                  <div>
                    <p className="text-sm font-extrabold text-slate-900 dark:text-foreground">
                      Upload Manufacturer Purchase Tax Invoice PDF
                    </p>
                    <p className="mt-1 text-xs text-slate-500 dark:text-muted-foreground">
                      Drag &amp; drop a <span className="font-semibold">.pdf</span> up to 15 MB, or
                      click to browse. Stored strictly inside the private Purchase Vault.
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F172A] px-4 py-2 text-xs font-bold text-white shadow-sm">
                    <Sparkles className="size-3.5" /> Select PDF &amp; Auto-Extract
                  </span>
                </div>
              )}
            </div>

            {pdfStoragePath && !uploadingPdf && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 dark:border-emerald-500/30 dark:bg-emerald-950/30 px-4 py-2.5 text-xs">
                <span className="flex items-center gap-2 font-semibold text-emerald-800 dark:text-emerald-200">
                  <FileText className="size-4" />
                  Purchase Invoice PDF already attached to this PO.
                </span>
                <button
                  type="button"
                  onClick={() => void handleViewExistingPdf()}
                  className="inline-flex items-center gap-1 font-bold text-emerald-700 hover:underline cursor-pointer"
                >
                  Open PDF <ExternalLink className="size-3" />
                </button>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 dark:border-border pt-4">
              <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                <ShieldCheck className="size-3.5 text-emerald-600" />
                Confidential factory purchase rates are NEVER copied into sales-visible product rates.
              </div>
              <button
                type="button"
                disabled={loadingProducts || uploadingPdf}
                onClick={() => setStep('review')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-border bg-white dark:bg-card px-4 py-2 text-xs font-bold text-slate-700 dark:text-foreground hover:bg-slate-50 dark:hover:bg-muted cursor-pointer disabled:opacity-50"
              >
                Skip PDF — Enter Manually from PO
                <ArrowRight className="size-3.5" />
              </button>
            </div>
          </div>
        ) : (
          /* Step B: Interactive Product Catalog Review & Sync Table */
          <div className="max-h-[78vh] overflow-y-auto p-5 space-y-4">
            {isScannedPdf && (
              <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50/90 dark:border-amber-500/40 dark:bg-amber-950/35 px-4 py-3 text-xs text-amber-900 dark:text-amber-200">
                <AlertTriangle className="size-4 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold">
                    Scanned image PDF attached safely — please confirm Batch, Expiry &amp; MRP below from your PO items.
                  </p>
                  <p className="mt-0.5 opacity-90">
                    This PDF appears to be an image-only scan with no selectable text layer, so all rows were pre-filled cleanly from your PO.
                  </p>
                </div>
              </div>
            )}

            {/* Header Metadata Strip */}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3 rounded-xl border border-slate-200 dark:border-border bg-slate-50/80 dark:bg-muted/30 p-3.5">
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Vendor Invoice No.
                </label>
                <input
                  type="text"
                  value={vendorInvoiceNo}
                  onChange={(e) => setVendorInvoiceNo(e.target.value)}
                  placeholder="e.g. INV/26-27/0142"
                  className="w-full rounded-lg border border-slate-300 dark:border-border bg-white dark:bg-card px-2.5 py-1.5 text-xs font-semibold"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Vendor Invoice Date
                </label>
                <input
                  type="date"
                  value={vendorInvoiceDate}
                  onChange={(e) => setVendorInvoiceDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-border bg-white dark:bg-card px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Bilty / LR No.
                </label>
                <input
                  type="text"
                  value={biltyNumber}
                  onChange={(e) => setBiltyNumber(e.target.value)}
                  placeholder="LR / Bilty No."
                  className="w-full rounded-lg border border-slate-300 dark:border-border bg-white dark:bg-card px-2.5 py-1.5 text-xs"
                />
              </div>
              <div className="flex flex-col justify-between">
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                  Attached PDF
                </label>
                <div className="flex items-center gap-2">
                  {pdfStoragePath ? (
                    <button
                      type="button"
                      onClick={() => void handleViewExistingPdf()}
                      className="inline-flex items-center gap-1 rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-bold text-emerald-700 hover:bg-emerald-100 cursor-pointer truncate max-w-[160px]"
                    >
                      <FileText className="size-3.5 shrink-0" />
                      {pdfFile?.name || 'View PDF'}
                    </button>
                  ) : (
                    <span className="text-[11px] text-slate-500">No PDF attached</span>
                  )}
                  <button
                    type="button"
                    onClick={() => setStep('upload')}
                    className="text-[11px] font-bold text-blue-700 hover:underline cursor-pointer whitespace-nowrap"
                  >
                    {pdfStoragePath ? 'Replace' : 'Upload PDF'}
                  </button>
                </div>
              </div>
            </div>

            {/* Summary Badges */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="rounded-full bg-blue-100 px-2.5 py-1 font-bold text-blue-800 dark:bg-blue-900/40 dark:text-blue-300 tabular-nums">
                  {counts.toCreate} New Product(s)
                </span>
                <span className="rounded-full bg-emerald-100 px-2.5 py-1 font-bold text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300 tabular-nums">
                  {counts.toUpdate} Existing to Update
                </span>
                <span className="text-[11px] text-slate-500">
                  Uncheck any non-catalog item (e.g., cylinder/freight charges) before syncing.
                </span>
              </div>
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-full px-2.5 py-0.5 dark:bg-amber-900/30 dark:text-amber-300 dark:border-amber-500/30">
                <ShieldCheck className="size-3" /> Selling Rate is never auto-filled with factory cost
              </span>
            </div>

            {/* Editable Catalog Review Table */}
            <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-border">
              <table className="w-full min-w-[1100px] text-left text-[11px]">
                <thead className="bg-slate-100 dark:bg-muted text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:text-muted-foreground">
                  <tr>
                    <th className="px-2.5 py-2.5 w-8">Sync</th>
                    <th className="px-2.5 py-2.5 w-36">Action</th>
                    <th className="px-2.5 py-2.5 w-44">Brand Name *</th>
                    <th className="px-2.5 py-2.5 w-48">Composition / Salt *</th>
                    <th className="px-2.5 py-2.5 w-28">Segment</th>
                    <th className="px-2.5 py-2.5 w-24">Packing</th>
                    <th className="px-2.5 py-2.5 w-20">HSN / GST%</th>
                    <th className="px-2.5 py-2.5 w-24">Batch No.</th>
                    <th className="px-2.5 py-2.5 w-28">Mfg / Exp</th>
                    <th className="px-2.5 py-2.5 w-20 text-right">MRP (₹)</th>
                    <th className="px-2.5 py-2.5 w-20 text-right">Recd Qty</th>
                    <th className="px-2.5 py-2.5 w-28 text-right">Franchise Rate (₹)</th>
                    <th className="px-2.5 py-2.5 w-20 text-center">Stock?</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-border bg-white dark:bg-card">
                  {rows.map((row) => {
                    const isExisting = Boolean(row.matchedProductId);
                    return (
                      <tr
                        key={row.rowId}
                        className={!row.includeInSync ? 'opacity-45 bg-slate-50 dark:bg-muted/20' : ''}
                      >
                        <td className="px-2.5 py-2 align-top">
                          <input
                            type="checkbox"
                            checked={row.includeInSync}
                            onChange={(e) => updateRow(row.rowId, 'includeInSync', e.target.checked)}
                            className="mt-1 size-4 accent-[#0F172A] cursor-pointer"
                          />
                        </td>
                        <td className="px-2.5 py-2 align-top">
                          {isExisting ? (
                            <div className="space-y-0.5">
                              <span className="inline-flex items-center gap-1 rounded-md bg-emerald-100 px-1.5 py-0.5 text-[9.5px] font-bold text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300">
                                <RefreshCw className="size-2.5" /> EXISTING → Update
                              </span>
                              <div className="text-[9.5px] text-slate-500 truncate max-w-[130px]">
                                {row.matchedProductName}
                              </div>
                            </div>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-md bg-blue-100 px-1.5 py-0.5 text-[9.5px] font-bold text-blue-800 dark:bg-blue-900/40 dark:text-blue-300">
                              <PackagePlus className="size-2.5" /> NEW → Add to Catalog
                            </span>
                          )}
                          {row.source === 'pdf_extra' && (
                            <div className="mt-0.5 text-[9px] font-bold text-amber-700">
                              Extra from PDF
                            </div>
                          )}
                        </td>
                        <td className="px-2 py-2 align-top">
                          <input
                            type="text"
                            value={row.brandName}
                            onChange={(e) => updateRow(row.rowId, 'brandName', e.target.value)}
                            className="w-full rounded border border-slate-300 dark:border-border bg-white dark:bg-background px-1.5 py-1 text-[11px] font-semibold"
                          />
                        </td>
                        <td className="px-2 py-2 align-top">
                          <input
                            type="text"
                            value={row.composition}
                            onChange={(e) => updateRow(row.rowId, 'composition', e.target.value)}
                            className="w-full rounded border border-slate-300 dark:border-border bg-white dark:bg-background px-1.5 py-1 text-[11px]"
                          />
                        </td>
                        <td className="px-2 py-2 align-top">
                          <input
                            type="text"
                            value={row.segment}
                            onChange={(e) => updateRow(row.rowId, 'segment', e.target.value)}
                            className="w-full rounded border border-slate-300 dark:border-border bg-white dark:bg-background px-1.5 py-1 text-[11px]"
                          />
                        </td>
                        <td className="px-2 py-2 align-top">
                          <input
                            type="text"
                            value={row.packing}
                            onChange={(e) => updateRow(row.rowId, 'packing', e.target.value)}
                            className="w-full rounded border border-slate-300 dark:border-border bg-white dark:bg-background px-1.5 py-1 text-[11px]"
                          />
                        </td>
                        <td className="px-2 py-2 align-top space-y-1">
                          <input
                            type="text"
                            value={row.hsnCode}
                            onChange={(e) => updateRow(row.rowId, 'hsnCode', e.target.value)}
                            placeholder="HSN"
                            className="w-full rounded border border-slate-300 dark:border-border bg-white dark:bg-background px-1.5 py-0.5 text-[10px] font-mono"
                          />
                          <select
                            value={row.gstPercentage}
                            onChange={(e) =>
                              updateRow(row.rowId, 'gstPercentage', Number(e.target.value))
                            }
                            className="w-full rounded border border-slate-300 dark:border-border bg-white dark:bg-background px-1 py-0.5 text-[10px]"
                          >
                            {GST_SLABS.map((g) => (
                              <option key={g} value={g}>
                                GST {g}%
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-2 py-2 align-top">
                          <input
                            type="text"
                            value={row.batchNo}
                            onChange={(e) => updateRow(row.rowId, 'batchNo', e.target.value)}
                            placeholder="B2601"
                            className="w-full rounded border border-slate-300 dark:border-border bg-white dark:bg-background px-1.5 py-1 text-[11px] font-mono uppercase"
                          />
                        </td>
                        <td className="px-2 py-2 align-top space-y-1">
                          <input
                            type="date"
                            value={row.mfgDate}
                            title="Mfg Date"
                            onChange={(e) => updateRow(row.rowId, 'mfgDate', e.target.value)}
                            className="w-full rounded border border-slate-300 dark:border-border bg-white dark:bg-background px-1 py-0.5 text-[10px]"
                          />
                          <input
                            type="date"
                            value={row.expiryDate}
                            title="Expiry Date"
                            onChange={(e) => updateRow(row.rowId, 'expiryDate', e.target.value)}
                            className="w-full rounded border border-slate-300 dark:border-border bg-white dark:bg-background px-1 py-0.5 text-[10px]"
                          />
                        </td>
                        <td className="px-2 py-2 align-top">
                          <input
                            type="number"
                            min={0}
                            step="0.01"
                            value={row.mrp}
                            onChange={(e) => updateRow(row.rowId, 'mrp', Number(e.target.value))}
                            className="w-full rounded border border-slate-300 dark:border-border bg-white dark:bg-background px-1.5 py-1 text-right text-[11px] tabular-nums"
                          />
                        </td>
                        <td className="px-2 py-2 align-top">
                          <input
                            type="number"
                            min={0}
                            value={row.receivedQty}
                            onChange={(e) =>
                              updateRow(row.rowId, 'receivedQty', Number(e.target.value))
                            }
                            className="w-full rounded border border-slate-300 dark:border-border bg-white dark:bg-background px-1.5 py-1 text-right text-[11px] tabular-nums"
                          />
                          {(() => {
                            const poItem = (po.items || []).find((it) => it.id === row.poItemId);
                            const ordered = poItem ? Number(poItem.batch_qty) || 0 : 0;
                            if (!ordered || ordered <= 0) return null;
                            const diff = Number(row.receivedQty || 0) - ordered;
                            if (Math.abs(diff) < 0.01) {
                              return (
                                <div className="mt-0.5 text-right text-[9px] font-semibold text-emerald-600 tabular-nums">
                                  Exact ({ordered})
                                </div>
                              );
                            }
                            return (
                              <div
                                className={`mt-0.5 text-right text-[9px] font-bold tabular-nums ${
                                  diff < 0 ? 'text-rose-600' : 'text-blue-600'
                                }`}
                              >
                                {diff > 0 ? `+${diff} excess` : `${diff} short`}
                              </div>
                            );
                          })()}
                        </td>
                        <td className="px-2 py-2 align-top">
                          <input
                            type="number"
                            min={0}
                            step="0.01"
                            placeholder="Set rate"
                            value={row.sellingRate}
                            onChange={(e) => updateRow(row.rowId, 'sellingRate', e.target.value)}
                            className="w-full rounded border border-amber-300 dark:border-amber-500/40 bg-amber-50/40 dark:bg-amber-950/20 px-1.5 py-1 text-right text-[11px] font-semibold tabular-nums"
                          />
                          {row.poUnitRate > 0 && (
                            <div
                              className="mt-0.5 text-right text-[9px] text-slate-400 tabular-nums"
                              title="Confidential PO factory rate (never auto-copied to Products)"
                            >
                              PO cost: ₹{row.poUnitRate.toFixed(2)}
                            </div>
                          )}
                        </td>
                        <td className="px-2 py-2 align-top text-center">
                          <label className="inline-flex flex-col items-center gap-0.5 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={row.updateStockQty}
                              onChange={(e) =>
                                updateRow(row.rowId, 'updateStockQty', e.target.checked)
                              }
                              className="size-3.5 accent-emerald-600 cursor-pointer"
                            />
                            <span className="text-[9px] text-slate-500 leading-tight">
                              {isExisting ? 'Marg syncs' : 'Add qty'}
                            </span>
                          </label>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Footer Confirm Controls */}
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 dark:border-border bg-slate-50 dark:bg-muted/30 px-4 py-3">
              <div className="flex flex-wrap items-center gap-4 text-xs">
                <label className="inline-flex items-center gap-2 font-semibold text-slate-800 dark:text-foreground cursor-pointer">
                  <input
                    type="checkbox"
                    checked={coaReceived}
                    onChange={(e) => setCoaReceived(e.target.checked)}
                    className="size-4 accent-emerald-600"
                  />
                  COA Verified &amp; Received
                </label>
                <div className="flex items-center gap-2">
                  <span className="text-slate-500 font-medium">Transporter:</span>
                  <input
                    type="text"
                    value={transporterName}
                    onChange={(e) => setTransporterName(e.target.value)}
                    placeholder="e.g. VRL Logistics"
                    className="w-40 rounded-lg border border-slate-300 dark:border-border bg-white dark:bg-card px-2 py-1 text-xs"
                  />
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg border border-slate-300 dark:border-border bg-white dark:bg-card px-4 py-2 text-xs font-semibold text-slate-700 dark:text-foreground hover:bg-slate-100 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleConfirmSync()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 px-4 py-2 text-xs font-bold text-white shadow-sm cursor-pointer disabled:opacity-60"
                >
                  {saving ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <CheckCircle2 className="size-3.5" />
                  )}
                  Mark Received &amp; Sync to Products ({counts.included})
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
