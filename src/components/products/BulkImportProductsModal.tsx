import React, { useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  AlertCircle,
  Bot,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Upload,
  X,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { useAuth } from '../../contexts/AuthContext';
import type { ProductSheetImportRow } from '../../services/api';
import { determineProductSegment } from '../../utils/productAI';
import { savePcdProductOverride } from '../../lib/pcdUnitEconomics';
import { parseCsvRows } from '../../utils';

type ColumnFieldKey =
  | 'brandName'
  | 'composition'
  | 'packing'
  | 'sellingRate'
  | 'mrp'
  | 'purchaseCost'
  | 'schemeText'
  | 'hsnCode'
  | 'gstPercentage'
  | 'segment';

const HEADER_HINTS: Record<ColumnFieldKey, string[]> = {
  brandName: ['brand name', 'brand', 'product name', 'product', 'item name', 'item', 'particulars', 'sku', 'medicine'],
  composition: ['composition', 'salt', 'generic', 'formula', 'molecule', 'ingredients'],
  packing: ['packing', 'pack', 'pack size', 'unit', 'presentation'],
  sellingRate: ['rate', 'selling rate', 'franchise rate', 'net rate', 'pcd rate', 'sale rate', 'pts', 'ptr', 'billing rate', 'price'],
  mrp: ['mrp', 'm.r.p', 'max retail price', 'printed mrp'],
  purchaseCost: ['purchase cost', 'cost', 'landing cost', 'cogs', 'buying cost', 'buying rate', 'mfg cost'],
  schemeText: ['scheme', 'trade scheme', 'free scheme', 'offer'],
  hsnCode: ['hsn', 'hsn code', 'sac'],
  gstPercentage: ['gst', 'gst %', 'gst%', 'tax', 'tax %'],
  segment: ['segment', 'category', 'division', 'therapeutic segment'],
};

function parseCleanNumber(raw: unknown): number | undefined {
  if (raw === null || raw === undefined || raw === '') return undefined;
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : undefined;
  const cleaned = String(raw).replace(/[₹,\s]/g, '').replace(/%$/g, '').trim();
  if (!cleaned) return undefined;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : undefined;
}

function autoMapHeaders(headers: string[], isSuperAdmin: boolean): Record<ColumnFieldKey, string> {
  const mapped: Record<ColumnFieldKey, string> = {
    brandName: '',
    composition: '',
    packing: '',
    sellingRate: '',
    mrp: '',
    purchaseCost: '',
    schemeText: '',
    hsnCode: '',
    gstPercentage: '',
    segment: '',
  };
  const used = new Set<string>();

  const pick = (key: ColumnFieldKey, hints: string[]) => {
    for (const h of headers) {
      if (used.has(h)) continue;
      const lower = h.trim().toLowerCase();
      if (hints.includes(lower)) {
        mapped[key] = h;
        used.add(h);
        return;
      }
    }
    for (const h of headers) {
      if (used.has(h)) continue;
      const lower = h.trim().toLowerCase();
      if (hints.some((hint) => lower.includes(hint))) {
        mapped[key] = h;
        used.add(h);
        return;
      }
    }
  };

  pick('brandName', HEADER_HINTS.brandName);
  pick('mrp', HEADER_HINTS.mrp);
  pick('sellingRate', HEADER_HINTS.sellingRate);
  if (isSuperAdmin) {
    pick('purchaseCost', HEADER_HINTS.purchaseCost);
    if (!mapped.sellingRate) {
      const legacyPr = headers.find((h) => !used.has(h) && h.trim().toLowerCase() === 'purchase rate');
      if (legacyPr) {
        mapped.sellingRate = legacyPr;
        used.add(legacyPr);
      }
    }
  } else if (!mapped.sellingRate) {
    const legacyPr = headers.find((h) => !used.has(h) && h.trim().toLowerCase() === 'purchase rate');
    if (legacyPr) {
      mapped.sellingRate = legacyPr;
      used.add(legacyPr);
    }
  }
  pick('composition', HEADER_HINTS.composition);
  pick('packing', HEADER_HINTS.packing);
  pick('schemeText', HEADER_HINTS.schemeText);
  pick('hsnCode', HEADER_HINTS.hsnCode);
  pick('gstPercentage', HEADER_HINTS.gstPercentage);
  pick('segment', HEADER_HINTS.segment);

  return mapped;
}

const BulkImportProductsModal: React.FC = () => {
  const {
    isBulkImportProductsModalOpen,
    closeBulkImportProductsModal,
    products,
    bulkUpsertProductSheet,
  } = useApp();
  const { user, enterpriseRole } = useAuth();
  const isSuperAdmin =
    user?.email?.toLowerCase() === 'mirmehrajahmad31@gmail.com' ||
    enterpriseRole === 'super_admin';

  const [dragActive, setDragActive] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [headers, setHeaders] = useState<string[]>([]);
  const [rawRecords, setRawRecords] = useState<Record<string, unknown>[]>([]);
  const [colMap, setColMap] = useState<Record<ColumnFieldKey, string>>({
    brandName: '',
    composition: '',
    packing: '',
    sellingRate: '',
    mrp: '',
    purchaseCost: '',
    schemeText: '',
    hsnCode: '',
    gstPercentage: '',
    segment: '',
  });
  const [importMode, setImportMode] = useState<'upsert' | 'insert_only'>('upsert');
  const [isUploading, setIsUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const existingBrandSet = useMemo(() => {
    const s = new Set<string>();
    for (const p of products) {
      const k = String(p.brandName || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
      if (k) s.add(k);
    }
    return s;
  }, [products]);

  const parsedPreview = useMemo(() => {
    if (!colMap.brandName || rawRecords.length === 0) {
      return { rows: [] as ProductSheetImportRow[], matchCount: 0, newCount: 0 };
    }
    const rows: ProductSheetImportRow[] = [];
    let matchCount = 0;
    let newCount = 0;

    for (const rec of rawRecords) {
      const brandName = String(rec[colMap.brandName] ?? '').trim();
      if (!brandName) continue;
      const key = brandName.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (importMode === 'upsert' && existingBrandSet.has(key)) matchCount += 1;
      else newCount += 1;

      const composition = colMap.composition ? String(rec[colMap.composition] ?? '').trim() : undefined;
      const rawSegment = colMap.segment ? String(rec[colMap.segment] ?? '').trim() : '';
      const segment = rawSegment || (composition ? determineProductSegment(composition) : undefined);

      rows.push({
        brandName,
        composition: composition || undefined,
        packing: colMap.packing ? String(rec[colMap.packing] ?? '').trim() || undefined : undefined,
        sellingRate: colMap.sellingRate ? parseCleanNumber(rec[colMap.sellingRate]) : undefined,
        mrp: colMap.mrp ? parseCleanNumber(rec[colMap.mrp]) : undefined,
        purchaseCost:
          isSuperAdmin && colMap.purchaseCost ? parseCleanNumber(rec[colMap.purchaseCost]) : undefined,
        schemeText: colMap.schemeText ? String(rec[colMap.schemeText] ?? '').trim() || undefined : undefined,
        hsnCode: colMap.hsnCode ? String(rec[colMap.hsnCode] ?? '').trim() || undefined : undefined,
        gstPercentage: colMap.gstPercentage ? parseCleanNumber(rec[colMap.gstPercentage]) : undefined,
        segment,
      });
    }
    return { rows, matchCount, newCount };
  }, [rawRecords, colMap, importMode, existingBrandSet, isSuperAdmin]);

  if (!isBulkImportProductsModalOpen) return null;

  const parseFile = async (selectedFile: File) => {
    setError(null);
    setSuccess(null);
    const lower = selectedFile.name.toLowerCase();
    const isExcel = lower.endsWith('.xlsx') || lower.endsWith('.xls');
    const isCsv = selectedFile.type === 'text/csv' || lower.endsWith('.csv');
    if (!isExcel && !isCsv) {
      setError('Please upload an Excel (.xlsx / .xls) or CSV (.csv) Product Sheet.');
      return;
    }

    try {
      let hdrs: string[] = [];
      let records: Record<string, unknown>[] = [];

      if (isExcel) {
        const buf = await selectedFile.arrayBuffer();
        const wb = XLSX.read(buf, { type: 'array' });
        const sheetName = wb.SheetNames[0];
        if (!sheetName) throw new Error('No worksheet found in file.');
        const sheet = wb.Sheets[sheetName];
        const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' });
        if (matrix.length <= 1) throw new Error('Worksheet is empty or has headers only.');
        hdrs = (matrix[0] || []).map((h, i) => String(h ?? '').trim() || `Column ${i + 1}`);
        records = matrix.slice(1).map((row) => {
          const obj: Record<string, unknown> = {};
          hdrs.forEach((h, i) => {
            obj[h] = row[i] ?? '';
          });
          return obj;
        });
      } else {
        const text = await selectedFile.text();
        const rows = parseCsvRows(text);
        if (rows.length <= 1) throw new Error('CSV file is empty or has headers only.');
        hdrs = rows[0].map((h, i) => String(h ?? '').trim() || `Column ${i + 1}`);
        records = rows.slice(1).map((row) => {
          const obj: Record<string, unknown> = {};
          hdrs.forEach((h, i) => {
            obj[h] = row[i] ?? '';
          });
          return obj;
        });
      }

      setFile(selectedFile);
      setHeaders(hdrs);
      setRawRecords(records);
      setColMap(autoMapHeaders(hdrs, isSuperAdmin));
    } catch (err: any) {
      setError(err?.message || 'Unable to parse the uploaded Product Sheet.');
    }
  };

  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'dragenter' || e.type === 'dragover') setDragActive(true);
    else if (e.type === 'dragleave') setDragActive(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      void parseFile(e.dataTransfer.files[0]);
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    e.preventDefault();
    if (e.target.files && e.target.files[0]) {
      void parseFile(e.target.files[0]);
    }
  };

  const handleUpload = async () => {
    if (parsedPreview.rows.length === 0) {
      setError('Select at least the Brand Name column so products can be matched.');
      return;
    }
    setIsUploading(true);
    setError(null);
    try {
      const includeCost = isSuperAdmin && Boolean(colMap.purchaseCost);
      const res = await bulkUpsertProductSheet(parsedPreview.rows, {
        mode: importMode,
        includeCost,
      });

      for (const prod of [...res.updated, ...res.inserted]) {
        const patch: Record<string, any> = {};
        if (prod.sellingRate && prod.sellingRate > 0) {
          patch.netPcdRate = prod.sellingRate;
          patch.pts = prod.sellingRate;
          patch.ptr = prod.sellingRate;
        }
        if (prod.schemeText) patch.schemeLabel = prod.schemeText;
        if (prod.gstPercentage !== undefined) patch.gstPercentage = prod.gstPercentage;
        if (includeCost && prod.purchaseCost && prod.purchaseCost > 0) {
          patch.landingCost = prod.purchaseCost;
        }
        if (Object.keys(patch).length > 0) {
          savePcdProductOverride(prod.id, patch);
        }
      }
      window.dispatchEvent(new Event('pcd-product-overrides-updated'));

      setSuccess(
        `Product Sheet synced: ${res.updated.length} existing SKU(s) updated and ${res.inserted.length} new SKU(s) added.`,
      );
      window.setTimeout(() => {
        closeBulkImportProductsModal();
        setFile(null);
        setHeaders([]);
        setRawRecords([]);
        setSuccess(null);
      }, 1800);
    } catch (err: any) {
      setError(err?.message || 'An error occurred while saving the Product Sheet.');
    } finally {
      setIsUploading(false);
    }
  };

  const downloadTemplate = () => {
    const templateHeaders = isSuperAdmin
      ? ['Brand Name', 'Composition', 'Packing', 'Rate', 'MRP', 'Purchase Cost', 'Scheme', 'HSN Code', 'GST %']
      : ['Brand Name', 'Composition', 'Packing', 'Rate', 'MRP', 'Scheme', 'HSN Code', 'GST %'];
    const sampleRow = isSuperAdmin
      ? ['MadroCef-200', 'Cefixime 200mg', '10x10 Alu-Alu', '82.00', '185.00', '44.50', '10+1', '30049099', '5']
      : ['MadroCef-200', 'Cefixime 200mg', '10x10 Alu-Alu', '82.00', '185.00', '10+1', '30049099', '5'];
    const ws = XLSX.utils.aoa_to_sheet([templateHeaders, sampleRow]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Product Sheet');
    XLSX.writeFile(wb, 'madrosc_product_sheet_template.xlsx');
  };

  const fieldDefs: Array<{ key: ColumnFieldKey; label: string; required?: boolean }> = [
    { key: 'brandName', label: 'Brand Name *', required: true },
    { key: 'sellingRate', label: 'Selling Rate (₹)' },
    { key: 'mrp', label: 'MRP (₹)' },
    ...(isSuperAdmin ? [{ key: 'purchaseCost' as const, label: 'Purchase Cost (Admin)' }] : []),
    { key: 'composition', label: 'Composition / Salt' },
    { key: 'packing', label: 'Packing' },
    { key: 'schemeText', label: 'Trade Scheme' },
    { key: 'hsnCode', label: 'HSN Code' },
    { key: 'gstPercentage', label: 'GST %' },
  ];

  return (
    <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
      <div className="bg-white dark:bg-[#0e1525] border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="p-5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              Import / Update Product Sheet (Excel or CSV)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Upload your existing Rate &amp; MRP Product Sheet (separate from Purchase Orders) to update existing SKUs or add new ones.
            </p>
          </div>
          <button
            type="button"
            onClick={closeBulkImportProductsModal}
            className="p-2 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-5 h-5 text-slate-500 dark:text-slate-400" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-blue-50 dark:bg-blue-950/35 p-3.5 rounded-xl border border-blue-100 dark:border-blue-800/60">
            <div className="flex items-center gap-3">
              <FileSpreadsheet className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0" />
              <div>
                <h3 className="text-sm font-semibold text-blue-900 dark:text-blue-200">
                  Supports any Excel (.xlsx / .xls) or CSV Product Sheet
                </h3>
                <p className="text-xs text-blue-700 dark:text-blue-300">
                  Matches existing products by Brand Name to fill Rate, MRP, and optional Purchase Cost cleanly.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={downloadTemplate}
              className="inline-flex items-center gap-1.5 rounded-lg border border-blue-300 dark:border-blue-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-bold text-blue-700 dark:text-blue-300 hover:bg-blue-50 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Sample Excel Template
            </button>
          </div>

          <div
            onDragEnter={handleDrag}
            onDragLeave={handleDrag}
            onDragOver={handleDrag}
            onDrop={handleDrop}
            className={`relative border-2 border-dashed rounded-xl p-6 text-center transition-colors ${
              dragActive
                ? 'border-blue-500 bg-blue-50 dark:bg-blue-950/30'
                : 'border-slate-300 dark:border-slate-700 hover:border-blue-400 hover:bg-slate-50 dark:hover:bg-slate-800/40'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv,.xlsx,.xls"
              onChange={handleChange}
              className="hidden"
              id="product-file-upload"
            />
            <Upload
              className={`w-8 h-8 mx-auto mb-2.5 ${
                dragActive ? 'text-blue-500' : 'text-slate-400 dark:text-slate-500'
              }`}
            />
            <label htmlFor="product-file-upload" className="cursor-pointer text-sm">
              <span className="font-bold text-blue-600 dark:text-blue-400 underline">Click to upload</span>
              <span className="text-slate-600 dark:text-slate-300"> or drag and drop your `.xlsx`, `.xls`, or `.csv` sheet</span>
            </label>

            {file && (
              <div className="mt-3 p-2.5 bg-slate-100 dark:bg-slate-800 rounded-lg inline-flex items-center gap-2">
                <FileSpreadsheet className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200">{file.name}</span>
                <span className="text-[11px] text-slate-500">({rawRecords.length} rows)</span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    setFile(null);
                    setHeaders([]);
                    setRawRecords([]);
                    if (fileInputRef.current) fileInputRef.current.value = '';
                  }}
                  className="p-0.5 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-full cursor-pointer"
                >
                  <X className="w-3.5 h-3.5 text-slate-500" />
                </button>
              </div>
            )}
          </div>

          {headers.length > 0 && (
            <div className="space-y-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-white">
                  <Bot className="w-4 h-4 text-indigo-600" />
                  <span>Column Mapping</span>
                </div>
                <div className="flex items-center gap-2 text-xs">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer font-semibold text-slate-700 dark:text-slate-200">
                    <input
                      type="radio"
                      name="product-import-mode"
                      checked={importMode === 'upsert'}
                      onChange={() => setImportMode('upsert')}
                      className="accent-blue-600"
                    />
                    Update Existing + Add New
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer font-semibold text-slate-700 dark:text-slate-200">
                    <input
                      type="radio"
                      name="product-import-mode"
                      checked={importMode === 'insert_only'}
                      onChange={() => setImportMode('insert_only')}
                      className="accent-blue-600"
                    />
                    Add All as New
                  </label>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                {fieldDefs.map((f) => (
                  <div key={f.key}>
                    <label className="block text-[10.5px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1">
                      {f.label}
                    </label>
                    <select
                      value={colMap[f.key]}
                      onChange={(e) => setColMap((prev) => ({ ...prev, [f.key]: e.target.value }))}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0e1525] px-2.5 py-1.5 text-xs font-medium text-slate-900 dark:text-white"
                    >
                      <option value="">— Skip / Not in sheet —</option>
                      {headers.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>

              {parsedPreview.rows.length > 0 && (
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0e1525] overflow-hidden">
                  <div className="px-3 py-1.5 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold text-slate-600 dark:text-slate-300 flex items-center justify-between">
                    <span>
                      Preview ({parsedPreview.rows.length} valid SKU{parsedPreview.rows.length === 1 ? '' : 's'})
                    </span>
                    <span className="font-mono">
                      {parsedPreview.matchCount} match existing · {parsedPreview.newCount} new
                    </span>
                  </div>
                  <div className="max-h-36 overflow-y-auto">
                    <table className="w-full text-left text-[11px]">
                      <thead className="bg-slate-50 dark:bg-slate-800/70 text-[10px] uppercase text-slate-500">
                        <tr>
                          <th className="px-2.5 py-1">Brand</th>
                          <th className="px-2.5 py-1">Pack</th>
                          <th className="px-2.5 py-1 text-right">Rate (₹)</th>
                          <th className="px-2.5 py-1 text-right">MRP (₹)</th>
                          {isSuperAdmin && colMap.purchaseCost && (
                            <th className="px-2.5 py-1 text-right text-amber-700 dark:text-amber-300">Cost (₹)</th>
                          )}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {parsedPreview.rows.slice(0, 8).map((r, i) => (
                          <tr key={`${r.brandName}-${i}`}>
                            <td className="px-2.5 py-1 font-semibold text-slate-900 dark:text-white">{r.brandName}</td>
                            <td className="px-2.5 py-1 text-slate-500">{r.packing || '—'}</td>
                            <td className="px-2.5 py-1 text-right font-mono">{r.sellingRate ?? '—'}</td>
                            <td className="px-2.5 py-1 text-right font-mono">{r.mrp ?? '—'}</td>
                            {isSuperAdmin && colMap.purchaseCost && (
                              <td className="px-2.5 py-1 text-right font-mono text-amber-700 dark:text-amber-300">
                                {r.purchaseCost ?? '—'}
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {error && (
            <div className="p-3.5 bg-red-50 dark:bg-red-950/35 text-red-700 dark:text-red-300 rounded-lg flex items-start gap-2.5 text-xs">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <p>{error}</p>
            </div>
          )}
          {success && (
            <div className="p-3.5 bg-emerald-50 dark:bg-emerald-950/35 text-emerald-700 dark:text-emerald-300 rounded-lg flex items-start gap-2.5 text-xs font-semibold">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <p>{success}</p>
            </div>
          )}
        </div>

        <div className="p-4 border-t border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-[#141e33] flex justify-end gap-2.5">
          <button
            type="button"
            onClick={closeBulkImportProductsModal}
            className="px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-800 rounded-lg transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void handleUpload()}
            disabled={parsedPreview.rows.length === 0 || isUploading}
            className="px-5 py-2 text-xs font-bold bg-slate-900 dark:bg-blue-600 text-white rounded-lg hover:bg-slate-800 dark:hover:bg-blue-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2 cursor-pointer"
          >
            {isUploading ? 'Syncing Sheet...' : `Sync ${parsedPreview.rows.length || ''} Product(s)`}
          </button>
        </div>
      </div>
    </div>
  );
};

export default BulkImportProductsModal;
