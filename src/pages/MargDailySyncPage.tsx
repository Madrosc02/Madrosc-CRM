import React, { useCallback, useEffect, useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  AlertTriangle,
  CalendarRange,
  CheckCircle2,
  Clock,
  FileSpreadsheet,
  History,
  Layers,
  Package,
  Receipt,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useApp } from '../contexts/AppContext';
import { useAuth } from '../contexts/AuthContext';
import { useLeads } from '../contexts/LeadsContext';
import { useToast } from '../contexts/ToastContext';
import { useUserPermissions } from '../hooks/useUserPermissions';
import { formatINR } from '../lib/currencyFormat';
import {
  computeMargPreflightImpact,
  parseMargAuthorityDate,
  type ParsedMargPaymentRowInput,
  type ParsedMargSaleRowInput,
} from '../lib/margAuthorityEngine';
import type {
  MargBatchReplaceScope,
  MargBatchSyncType,
  MargSyncBatch,
} from '../types';

type SyncTabId = 'SALE_REGISTER' | 'ITEM_SALES' | 'RECEIPT_REGISTER' | 'STOCK_AND_BATCH';

interface SyncRunRow {
  id: string;
  sync_type: SyncTabId;
  sync_date: string;
  file_name: string;
  total_rows: number;
  matched_rows: number;
  inserted_rows: number;
  updated_rows: number;
  unmatched_rows: number;
  unmatched_details_json: Array<Record<string, any>>;
  status: 'Completed' | 'Completed with Unmatched' | 'Failed';
  uploaded_by: string;
  created_at: string;
}

const SYNC_TABS: { id: SyncTabId; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'SALE_REGISTER', label: 'Daily Sale Register', icon: FileSpreadsheet },
  { id: 'ITEM_SALES', label: 'Item-Wise Sales (SKUs)', icon: Layers },
  { id: 'RECEIPT_REGISTER', label: 'Daily Receipts / Payments', icon: Receipt },
  { id: 'STOCK_AND_BATCH', label: 'Closing Stock & Expiry', icon: Package },
];

function parseDelimitedText(text: string): { headers: string[]; rows: Record<string, any>[] } {
  const lines = text
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return { headers: [], rows: [] };
  const delimiter = lines[0].includes('\t') ? '\t' : ',';
  const splitRow = (line: string): string[] => {
    const out: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i += 1) {
      const ch = line[i];
      if (ch === '"') {
        inQuotes = !inQuotes;
      } else if (ch === delimiter && !inQuotes) {
        out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };
  const headers = splitRow(lines[0]).map((h) => h.replace(/^"|"$/g, '').trim()).filter(Boolean);
  const rows = lines.slice(1).map((line) => {
    const vals = splitRow(line);
    const obj: Record<string, any> = {};
    headers.forEach((h, idx) => {
      obj[h] = (vals[idx] ?? '').replace(/^"|"$/g, '').trim();
    });
    return obj;
  });
  return { headers, rows };
}

function parseNumberSafe(raw: unknown): number {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
  const cleaned = String(raw ?? '')
    .replace(/[₹,\s]/g, '')
    .replace(/(dr|cr)\.?$/i, '')
    .trim();
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function normalizeNameKey(raw: unknown): string {
  return String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function formatDateShortIN(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(`${iso.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function daysUntilDate(isoDate: string): number {
  const dt = new Date(isoDate);
  if (Number.isNaN(dt.getTime())) return 9999;
  return Math.floor((dt.getTime() - Date.now()) / 86_400_000);
}

const DEFAULT_FIELDS: Record<SyncTabId, { key: string; label: string; hints: string[]; optional?: boolean }[]> = {
  SALE_REGISTER: [
    { key: 'invoice_no', label: 'Invoice / Bill No *', hints: ['invoice', 'bill', 'inv', 'vch'] },
    { key: 'date', label: 'Bill Date *', hints: ['date', 'bill date'] },
    { key: 'party', label: 'Party / Partner Name *', hints: ['party', 'customer', 'firm', 'ledger'] },
    { key: 'amount', label: 'Bill / Line Amount *', hints: ['amount', 'total', 'net', 'value'] },
    { key: 'item', label: 'SKU / Product Name (Optional)', hints: ['item', 'product', 'brand'], optional: true },
    { key: 'qty', label: 'Qty (Optional)', hints: ['qty', 'quantity'], optional: true },
    { key: 'free_qty', label: 'Free Qty (Optional)', hints: ['free', 'bonus'], optional: true },
    { key: 'rate', label: 'Rate (Optional)', hints: ['rate'], optional: true },
  ],
  ITEM_SALES: [
    { key: 'invoice_no', label: 'Invoice / Bill No *', hints: ['invoice', 'bill', 'inv', 'vch'] },
    { key: 'date', label: 'Bill Date *', hints: ['date', 'bill date'] },
    { key: 'party', label: 'Party / Partner Name *', hints: ['party', 'customer', 'firm', 'ledger'] },
    { key: 'item', label: 'SKU / Product Name *', hints: ['item', 'product', 'brand'] },
    { key: 'qty', label: 'Qty *', hints: ['qty', 'quantity'] },
    { key: 'free_qty', label: 'Free Qty (Optional)', hints: ['free', 'bonus'], optional: true },
    { key: 'rate', label: 'Rate *', hints: ['rate'] },
    { key: 'amount', label: 'Line Amount *', hints: ['amount', 'total', 'net', 'value'] },
    { key: 'packing', label: 'Packing (Optional)', hints: ['pack', 'packing'], optional: true },
    { key: 'batch_no', label: 'Batch No (Optional)', hints: ['batch', 'lot'], optional: true },
    { key: 'expiry', label: 'Expiry (Optional)', hints: ['exp', 'expiry'], optional: true },
    { key: 'gst_pct', label: 'GST % (Optional)', hints: ['gst', 'tax'], optional: true },
  ],
  RECEIPT_REGISTER: [
    { key: 'date', label: 'Receipt Date *', hints: ['date'] },
    { key: 'voucher_no', label: 'Voucher No', hints: ['voucher', 'vch', 'ref', 'no'] },
    { key: 'party', label: 'Party / Partner Name *', hints: ['party', 'customer', 'firm', 'ledger'] },
    { key: 'amount', label: 'Amount (₹) *', hints: ['amount', 'credit', 'rcpt', 'total'] },
    { key: 'mode', label: 'Mode (Optional)', hints: ['mode', 'type', 'bank'], optional: true },
    { key: 'utr', label: 'UTR / Cheque Ref', hints: ['utr', 'chq', 'cheque', 'narration'], optional: true },
  ],
  STOCK_AND_BATCH: [
    { key: 'item', label: 'Item / Product Name *', hints: ['item', 'product', 'brand', 'name'] },
    { key: 'batch_no', label: 'Batch No *', hints: ['batch', 'lot'] },
    { key: 'expiry', label: 'Expiry Date (MM/YY) *', hints: ['exp', 'expiry'] },
    { key: 'qty', label: 'Closing Qty *', hints: ['qty', 'stock', 'closing', 'bal'] },
    { key: 'mrp', label: 'MRP (Optional)', hints: ['mrp'], optional: true },
    { key: 'rate', label: 'Rate (Optional)', hints: ['rate'], optional: true },
  ],
};

function mapBatchRow(r: any): MargSyncBatch {
  return {
    id: String(r.id),
    uploadedBy: r.uploaded_by ?? null,
    uploadedByName: r.uploaded_by_name ?? null,
    fileName: r.file_name ?? null,
    syncType: (r.sync_type || 'sales') as MargBatchSyncType,
    replaceScope: (r.replace_scope || 'date_window') as MargBatchReplaceScope,
    dateFrom: r.date_from ?? null,
    dateTo: r.date_to ?? null,
    insertedCount: Number(r.inserted_count) || 0,
    supersededSalesCount: Number(r.superseded_sales_count) || 0,
    supersededPaymentsCount: Number(r.superseded_payments_count) || 0,
    supersededProvisionalCount: Number(r.superseded_provisional_count) || 0,
    status: r.status === 'rolled_back' ? 'rolled_back' : 'completed',
    createdAt: r.created_at,
    rolledBackAt: r.rolled_back_at ?? null,
  };
}

export const MargDailySyncPage: React.FC = () => {
  const { customers, products, sales, invoices, allPayments, isDemoMode, retryLoadData } = useApp();
  const { user, userDisplayName, userRole, enterpriseRole } = useAuth();
  const { refreshLeads } = useLeads();
  const { isSuperAdmin, hasAuthority } = useUserPermissions();
  const { addToast } = useToast();

  const isAdmin = userRole === 'admin' || enterpriseRole === 'super_admin';
  const canAccess = isSuperAdmin || isAdmin || hasAuthority('can_upload_marg_ledger');
  const actor = userDisplayName || user?.email || 'Admin';

  const [activeTab, setActiveTab] = useState<SyncTabId>('SALE_REGISTER');
  const [replaceScope, setReplaceScope] = useState<MargBatchReplaceScope>('date_window');
  const [confirmAllHistory, setConfirmAllHistory] = useState(false);

  const [syncBatches, setSyncBatches] = useState<MargSyncBatch[]>([]);
  const [loadingBatches, setLoadingBatches] = useState(true);
  const [confirmUndoBatchId, setConfirmUndoBatchId] = useState<string | null>(null);
  const [rollingBackId, setRollingBackId] = useState<string | null>(null);

  const [syncRuns, setSyncRuns] = useState<SyncRunRow[]>([]);
  const [loadingRuns, setLoadingRuns] = useState(true);
  const [unmatchedDrawerRun, setUnmatchedDrawerRun] = useState<SyncRunRow | null>(null);

  // Upload & Dry-Run State
  const [fileName, setFileName] = useState('');
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<Record<string, any>[]>([]);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [saveMapping, setSaveMapping] = useState(true);
  const [manualPartyMap, setManualPartyMap] = useState<Record<string, string>>({});
  const [manualProductMap, setManualProductMap] = useState<Record<string, string>>({});
  const [isCommitting, setIsCommitting] = useState(false);
  const [lastSyncSummary, setLastSyncSummary] = useState<string | null>(null);

  const loadBatches = useCallback(async () => {
    if (isDemoMode) {
      setSyncBatches([]);
      setLoadingBatches(false);
      return;
    }
    setLoadingBatches(true);
    try {
      const { data, error } = await supabase
        .from('marg_sync_batches')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(30);
      if (!error && Array.isArray(data)) {
        setSyncBatches(data.map(mapBatchRow));
      }
    } finally {
      setLoadingBatches(false);
    }
  }, [isDemoMode]);

  const loadRuns = useCallback(async () => {
    if (isDemoMode) {
      setSyncRuns([]);
      setLoadingRuns(false);
      return;
    }
    setLoadingRuns(true);
    try {
      const { data, error } = await supabase
        .from('marg_daily_sync_runs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(30);
      if (!error && Array.isArray(data)) {
        setSyncRuns(data as SyncRunRow[]);
      }
    } finally {
      setLoadingRuns(false);
    }
  }, [isDemoMode]);

  useEffect(() => {
    void loadBatches();
    void loadRuns();
  }, [loadBatches, loadRuns]);

  const loadSavedMapping = useCallback(async (tab: SyncTabId, fileHeaders: string[]) => {
    const guess: Record<string, string> = {};
    for (const f of DEFAULT_FIELDS[tab]) {
      const found = fileHeaders.find((h) =>
        f.hints.some((hint) => h.toLowerCase().includes(hint)),
      );
      if (found) guess[f.key] = found;
    }
    try {
      const { data } = await supabase
        .from('marg_column_mappings')
        .select('mapping_json')
        .eq('sync_type', tab)
        .maybeSingle();
      if (data?.mapping_json && typeof data.mapping_json === 'object') {
        const merged: Record<string, string> = { ...guess };
        for (const [k, v] of Object.entries(data.mapping_json as Record<string, string>)) {
          if (v && fileHeaders.includes(v)) merged[k] = v;
        }
        setMapping(merged);
        return;
      }
    } catch {
      // ignore if table not migrated yet
    }
    setMapping(guess);
  }, []);

  const resetUpload = (tab: SyncTabId) => {
    setActiveTab(tab);
    setFileName('');
    setHeaders([]);
    setRows([]);
    setMapping({});
    setManualPartyMap({});
    setManualProductMap({});
    setConfirmAllHistory(false);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      let parsedHeaders: string[] = [];
      let parsedRows: Record<string, any>[] = [];

      if (/\.(xlsx|xls)$/i.test(file.name)) {
        const buf = await file.arrayBuffer();
        const wb = XLSX.read(buf, { type: 'array', cellDates: false });
        const firstSheet = wb.SheetNames[0];
        if (!firstSheet) {
          addToast('No worksheet found inside Excel file.', 'error');
          e.target.value = '';
          return;
        }
        const ws = wb.Sheets[firstSheet];
        const rawMatrix = XLSX.utils.sheet_to_json<any[]>(ws, { header: 1, defval: '' });
        const headerRowIdx = rawMatrix.findIndex(
          (r) => Array.isArray(r) && r.filter((c) => String(c ?? '').trim() !== '').length >= 2,
        );
        if (headerRowIdx < 0) {
          addToast('Could not detect header row in Excel sheet.', 'error');
          e.target.value = '';
          return;
        }
        parsedHeaders = rawMatrix[headerRowIdx]
          .map((c) => String(c ?? '').trim())
          .filter(Boolean);
        parsedRows = XLSX.utils.sheet_to_json<Record<string, any>>(ws, {
          range: headerRowIdx,
          defval: '',
          raw: true,
        });
      } else {
        const text = await file.text();
        const parsed = parseDelimitedText(text);
        parsedHeaders = parsed.headers;
        parsedRows = parsed.rows;
      }

      if (parsedHeaders.length === 0 || parsedRows.length === 0) {
        addToast('File contains no data rows.', 'error');
        e.target.value = '';
        return;
      }

      setFileName(file.name);
      setHeaders(parsedHeaders);
      setRows(parsedRows);
      setManualPartyMap({});
      setManualProductMap({});
      await loadSavedMapping(activeTab, parsedHeaders);
    } catch (err: any) {
      addToast(err?.message || 'Could not read Marg file.', 'error');
    } finally {
      e.target.value = '';
    }
  };

  const customerByName = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of customers) {
      const firmKey = normalizeNameKey(c.firmName || c.name);
      const nameKey = normalizeNameKey(c.name);
      if (firmKey) map.set(firmKey, c.id);
      if (nameKey) map.set(nameKey, c.id);
    }
    return map;
  }, [customers]);

  const productByName = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of products) {
      const k = normalizeNameKey(p.brandName);
      if (k) map.set(k, p.id);
    }
    return map;
  }, [products]);

  const isLedgerTab = activeTab !== 'STOCK_AND_BATCH';

  const parsedAnalysis = useMemo(() => {
    const validSalesRows: ParsedMargSaleRowInput[] = [];
    const validPaymentRows: ParsedMargPaymentRowInput[] = [];
    const unmatchedNames = new Set<string>();
    const skippedDetails: Array<Record<string, any>> = [];
    let invalidDateSkippedCount = 0;
    let unmatchedPartySkippedCount = 0;
    let nearExpiryCount = 0;
    let stockMatched = 0;

    if (activeTab === 'STOCK_AND_BATCH') {
      for (const row of rows) {
        const rawItem = String(row[mapping.item] ?? '').trim();
        const k = normalizeNameKey(rawItem);
        const prodId = manualProductMap[k] || productByName.get(k);
        if (prodId) stockMatched += 1;
        else if (rawItem) unmatchedNames.add(rawItem);
        const expIso = parseMargAuthorityDate(row[mapping.expiry]);
        if (expIso && daysUntilDate(expIso) <= 180) nearExpiryCount += 1;
      }
      return {
        validSalesRows,
        validPaymentRows,
        unmatchedNames: Array.from(unmatchedNames),
        skippedDetails,
        invalidDateSkippedCount: 0,
        unmatchedPartySkippedCount: Math.max(0, rows.length - stockMatched),
        stockMatched,
        nearExpiryCount,
        hasLineItems: false,
        preflight: null,
      };
    }

    const hasSkuColumnMapped = Boolean(
      (activeTab === 'ITEM_SALES' || activeTab === 'SALE_REGISTER') &&
        mapping.item &&
        headers.includes(mapping.item),
    );

    if (activeTab === 'SALE_REGISTER' || activeTab === 'ITEM_SALES') {
      for (const row of rows) {
        const rawParty = String(row[mapping.party] ?? '').trim();
        const partyKey = normalizeNameKey(rawParty);
        const custId = manualPartyMap[partyKey] || customerByName.get(partyKey);
        const invNo = String(row[mapping.invoice_no] ?? '').trim();
        const dateVal = parseMargAuthorityDate(row[mapping.date]);
        const amount = Math.abs(parseNumberSafe(row[mapping.amount]));

        if (!dateVal) {
          invalidDateSkippedCount += 1;
          skippedDetails.push({
            party: rawParty,
            invoice_no: invNo,
            raw_date: row[mapping.date] ?? '',
            reason: 'Invalid or missing date (DD/MM/YYYY expected)',
          });
          continue;
        }
        if (!custId) {
          unmatchedPartySkippedCount += 1;
          if (rawParty) unmatchedNames.add(rawParty);
          skippedDetails.push({
            party: rawParty,
            invoice_no: invNo,
            date: dateVal,
            amount,
            reason: 'Unmatched party — map to CRM Partner below',
          });
          continue;
        }
        if (!invNo) {
          skippedDetails.push({
            party: rawParty,
            date: dateVal,
            amount,
            reason: 'Missing Invoice / Bill No',
          });
          continue;
        }

        const rawProductName = hasSkuColumnMapped
          ? String(row[mapping.item] ?? '').trim()
          : '';
        const prodKey = normalizeNameKey(rawProductName);
        const prodId = rawProductName
          ? manualProductMap[prodKey] || productByName.get(prodKey) || null
          : null;
        const qty = Math.max(0, parseNumberSafe(row[mapping.qty]));
        const freeQty = Math.max(0, parseNumberSafe(row[mapping.free_qty]));
        const rate = Math.max(0, parseNumberSafe(row[mapping.rate]));
        const gstPct = mapping.gst_pct ? Math.max(0, parseNumberSafe(row[mapping.gst_pct])) : 5;
        const packing = mapping.packing ? String(row[mapping.packing] ?? '').trim() : '10x10';
        const batchNo = mapping.batch_no ? String(row[mapping.batch_no] ?? '').trim() : undefined;
        const expiryDate = mapping.expiry
          ? parseMargAuthorityDate(row[mapping.expiry]) || String(row[mapping.expiry] ?? '').trim()
          : undefined;

        const computedAmount =
          amount > 0 ? amount : Math.round(qty * rate * (1 + gstPct / 100) * 100) / 100;

        validSalesRows.push({
          customerId: custId,
          partyName: rawParty,
          invoiceNo: invNo,
          date: dateVal,
          amount: computedAmount,
          productName: rawProductName || undefined,
          productId: prodId,
          packing: packing || '10x10',
          qty: qty > 0 ? qty : 1,
          freeQty,
          rate: rate > 0 ? rate : computedAmount,
          gstPct,
          batchNo,
          expiryDate,
        });
      }
    } else if (activeTab === 'RECEIPT_REGISTER') {
      for (const row of rows) {
        const rawParty = String(row[mapping.party] ?? '').trim();
        const partyKey = normalizeNameKey(rawParty);
        const custId = manualPartyMap[partyKey] || customerByName.get(partyKey);
        const dateVal = parseMargAuthorityDate(row[mapping.date]);
        const amount = Math.abs(parseNumberSafe(row[mapping.amount]));
        const vchNo = String(row[mapping.voucher_no] ?? '').trim();
        const mode = mapping.mode ? String(row[mapping.mode] ?? '').trim() : 'NEFT';
        const utr = mapping.utr ? String(row[mapping.utr] ?? '').trim() : vchNo;

        if (!dateVal) {
          invalidDateSkippedCount += 1;
          skippedDetails.push({
            party: rawParty,
            voucher_no: vchNo,
            raw_date: row[mapping.date] ?? '',
            reason: 'Invalid or missing receipt date',
          });
          continue;
        }
        if (!custId) {
          unmatchedPartySkippedCount += 1;
          if (rawParty) unmatchedNames.add(rawParty);
          skippedDetails.push({
            party: rawParty,
            voucher_no: vchNo,
            date: dateVal,
            amount,
            reason: 'Unmatched party — map to CRM Partner below',
          });
          continue;
        }
        if (amount <= 0) {
          skippedDetails.push({
            party: rawParty,
            voucher_no: vchNo,
            date: dateVal,
            reason: 'Receipt amount <= 0',
          });
          continue;
        }

        validPaymentRows.push({
          customerId: custId,
          partyName: rawParty,
          voucherNo: vchNo || utr || `MARG-RCPT-${validPaymentRows.length + 1}`,
          date: dateVal,
          amount,
          mode: mode || 'NEFT',
          utr: utr || vchNo || undefined,
        });
      }
    }

    const dbSyncType: MargBatchSyncType =
      activeTab === 'RECEIPT_REGISTER'
        ? 'payments'
        : activeTab === 'ITEM_SALES' || hasSkuColumnMapped
          ? 'item_sales'
          : 'sales';

    const hasLineItems =
      (activeTab === 'ITEM_SALES' || hasSkuColumnMapped) &&
      validSalesRows.some((r) => Boolean(r.productName));

    const preflight = computeMargPreflightImpact({
      syncType: dbSyncType,
      replaceScope,
      validSalesRows,
      validPaymentRows,
      invalidDateSkippedCount,
      unmatchedPartySkippedCount,
      hasLineItems,
      existingInvoices: invoices || [],
      existingSales: sales || [],
      existingPayments: allPayments || [],
    });

    return {
      validSalesRows,
      validPaymentRows,
      unmatchedNames: Array.from(unmatchedNames),
      skippedDetails,
      invalidDateSkippedCount,
      unmatchedPartySkippedCount,
      stockMatched: 0,
      nearExpiryCount: 0,
      hasLineItems,
      preflight,
    };
  }, [
    activeTab,
    rows,
    headers,
    mapping,
    replaceScope,
    customerByName,
    productByName,
    manualPartyMap,
    manualProductMap,
    invoices,
    sales,
    allPayments,
  ]);

  const handleCommitStockSync = async () => {
    setIsCommitting(true);
    let inserted = 0;
    let updated = 0;
    let failed = 0;
    const unmatchedDetails: Array<Record<string, any>> = [];
    const nearByProduct = new Map<string, { minDate: string | null; nearQty: number }>();

    try {
      for (const row of rows) {
        const rawItem = String(row[mapping.item] ?? '').trim();
        const k = normalizeNameKey(rawItem);
        const prodId = manualProductMap[k] || productByName.get(k);
        const batchNo = String(row[mapping.batch_no] ?? '').trim();
        const expiryDate = parseMargAuthorityDate(row[mapping.expiry]);
        const qty = parseNumberSafe(row[mapping.qty]);

        if (!prodId || !batchNo || !expiryDate) {
          unmatchedDetails.push({
            item: rawItem,
            batch: batchNo,
            expiry: row[mapping.expiry] ?? '',
            reason: !expiryDate ? 'Invalid expiry date' : 'Unmatched product or batch',
          });
          continue;
        }
        const mrp = mapping.mrp ? parseNumberSafe(row[mapping.mrp]) || null : null;
        const rate = mapping.rate ? parseNumberSafe(row[mapping.rate]) || null : null;
        const dLeft = daysUntilDate(expiryDate);
        const clearanceScheme =
          dLeft <= 120 ? '10+3 Clearance' : dLeft <= 180 ? '10+2 Near Expiry' : null;

        const { error } = await supabase.from('product_batches').upsert(
          {
            product_id: prodId,
            batch_no: batchNo,
            expiry_date: expiryDate,
            qty_available: qty,
            mrp,
            pts: rate,
            clearance_scheme: clearanceScheme,
            last_synced_at: new Date().toISOString(),
          },
          { onConflict: 'product_id,batch_no' },
        );
        if (!error) {
          updated += 1;
          const prev = nearByProduct.get(prodId) || { minDate: null, nearQty: 0 };
          if (!prev.minDate || expiryDate < prev.minDate) prev.minDate = expiryDate;
          if (dLeft <= 180 && qty > 0) prev.nearQty += qty;
          nearByProduct.set(prodId, prev);
        } else {
          failed += 1;
          unmatchedDetails.push({ item: rawItem, batch: batchNo, error: error.message });
        }
      }

      for (const [productId, agg] of nearByProduct.entries()) {
        await supabase
          .from('products')
          .update({
            nearest_expiry_date: agg.minDate,
            near_expiry_qty: agg.nearQty,
          })
          .eq('id', productId);
      }

      await supabase.from('marg_daily_sync_runs').insert([
        {
          sync_type: 'STOCK_AND_BATCH',
          file_name: fileName || 'stock-batch.csv',
          total_rows: rows.length,
          matched_rows: updated,
          inserted_rows: inserted,
          updated_rows: updated,
          unmatched_rows: unmatchedDetails.length,
          unmatched_details_json: unmatchedDetails,
          status:
            failed > 0 && updated === 0
              ? 'Failed'
              : unmatchedDetails.length > 0 || failed > 0
                ? 'Completed with Unmatched'
                : 'Completed',
          uploaded_by: actor,
        },
      ]);

      addToast(
        `Stock & Expiry synced: ${updated} batches updated, ${unmatchedDetails.length} skipped.`,
        'success',
      );
      resetUpload('STOCK_AND_BATCH');
      await loadRuns();
    } catch (err: any) {
      addToast(err?.message || 'Stock sync failed.', 'error');
    } finally {
      setIsCommitting(false);
    }
  };

  const handleCommitSync = async () => {
    if (rows.length === 0) return;

    if (saveMapping) {
      void supabase.from('marg_column_mappings').upsert(
        {
          sync_type: activeTab,
          mapping_json: mapping,
          updated_by: actor,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'sync_type' },
      );
    }

    if (activeTab === 'STOCK_AND_BATCH') {
      await handleCommitStockSync();
      return;
    }

    const preflight = parsedAnalysis.preflight;
    if (!preflight) return;

    if (isDemoMode) {
      addToast(
        'Marg Final Authority overwrite commits directly to Supabase in Live Production Mode.',
        'info',
      );
      return;
    }

    const hasRowsToLoad =
      preflight.validSalesCount > 0 || preflight.validPaymentsCount > 0;
    if (!hasRowsToLoad || !preflight.dateFrom || !preflight.dateTo) {
      addToast(
        'No valid dated Marg records to apply. Check date and party column mappings.',
        'error',
      );
      return;
    }

    if (replaceScope === 'all_history' && !confirmAllHistory) {
      addToast(
        'Check the Full-History confirmation box before overwriting entire history.',
        'error',
      );
      return;
    }

    setIsCommitting(true);
    let batchId: string | null = null;

    try {
      // Step 1: Create authoritative batch audit record
      const { data: batchRow, error: batchErr } = await supabase
        .from('marg_sync_batches')
        .insert([
          {
            uploaded_by: user?.id || null,
            uploaded_by_name: actor,
            file_name: fileName || 'marg-upload.csv',
            sync_type: preflight.syncType,
            replace_scope: replaceScope,
            date_from: preflight.dateFrom,
            date_to: preflight.dateTo,
            inserted_count: 0,
            superseded_sales_count: 0,
            superseded_payments_count: 0,
            superseded_provisional_count: 0,
            status: 'completed',
          },
        ])
        .select('*')
        .single();

      if (batchErr) {
        if (/does not exist|schema cache|42P01|PGRST205/i.test(batchErr.message || '')) {
          throw new Error(
            'Run supabase/migrations/migration_phase11e_marg_final_supersede.sql once in Supabase SQL Editor first.',
          );
        }
        throw batchErr;
      }
      batchId = String(batchRow.id);

      // Step 2: Atomic soft-supersede of prior entries + temporary PI bookings inside scope
      const { data: supRes, error: supErr } = await supabase.rpc(
        'supersede_before_marg_upload',
        {
          p_batch_id: batchId,
          p_sync_type: preflight.syncType,
          p_replace_scope: replaceScope,
          p_date_from: preflight.dateFrom,
          p_date_to: preflight.dateTo,
          p_include_line_items: preflight.hasLineItems,
        },
      );
      if (supErr) throw supErr;

      let insertedCount = 0;

      // Step 3A: Insert final authoritative Marg Sales + Invoices (+ SKU items if mapped)
      if (parsedAnalysis.validSalesRows.length > 0) {
        interface GroupedBill {
          customerId: string;
          invoiceNo: string;
          date: string;
          totalAmount: number;
          lines: ParsedMargSaleRowInput[];
        }
        const grouped = new Map<string, GroupedBill>();
        for (const r of parsedAnalysis.validSalesRows) {
          const gKey = `${r.customerId}|${r.invoiceNo.trim().toUpperCase()}|${r.date}`;
          const existing = grouped.get(gKey);
          if (existing) {
            existing.totalAmount = Math.round((existing.totalAmount + r.amount) * 100) / 100;
            existing.lines.push(r);
          } else {
            grouped.set(gKey, {
              customerId: r.customerId,
              invoiceNo: r.invoiceNo.trim(),
              date: r.date,
              totalAmount: Math.round(r.amount * 100) / 100,
              lines: [r],
            });
          }
        }

        const groups = Array.from(grouped.values());
        for (let i = 0; i < groups.length; i += 200) {
          const chunk = groups.slice(i, i + 200);
          const invPayload = chunk.map((g) => ({
            customer_id: g.customerId,
            invoice_no: g.invoiceNo,
            marg_voucher_ref: g.invoiceNo,
            date: g.date,
            total_amount: g.totalAmount,
            source_tag: 'Marg ERP Import',
            reconciliation_source: 'MARG_IMPORTED',
            is_provisional_crm_sale: false,
            data_source: 'marg_erp',
            is_provisional: false,
            is_superseded: false,
            sync_batch_id: batchId,
            is_demo: false,
          }));

          const { data: insInvs, error: invErr } = await supabase
            .from('invoices')
            .insert(invPayload)
            .select('id, customer_id, invoice_no, date');
          if (invErr) throw invErr;

          const salesPayload = chunk.map((g) => ({
            customer_id: g.customerId,
            amount: g.totalAmount,
            date: g.date,
            is_provisional_crm_sale: false,
            data_source: 'marg_erp',
            is_provisional: false,
            is_superseded: false,
            sync_batch_id: batchId,
          }));
          const { error: salesErr } = await supabase.from('sales').insert(salesPayload);
          if (salesErr) throw salesErr;

          insertedCount += chunk.length;

          if (preflight.hasLineItems && Array.isArray(insInvs) && insInvs.length > 0) {
            const invIdByKey = new Map<string, string>();
            for (const invRow of insInvs as any[]) {
              invIdByKey.set(
                `${invRow.customer_id}|${String(invRow.invoice_no).trim().toUpperCase()}|${String(invRow.date).slice(0, 10)}`,
                String(invRow.id),
              );
            }

            const legacyItemsPayload: Array<Record<string, any>> = [];
            const lineItemsPayload: Array<Record<string, any>> = [];

            for (const g of chunk) {
              const gKey = `${g.customerId}|${g.invoiceNo.toUpperCase()}|${g.date}`;
              const invoiceId = invIdByKey.get(gKey);
              if (!invoiceId) continue;

              for (const line of g.lines) {
                if (!line.productName) continue;
                const qty = Math.max(0, Number(line.qty) || 0);
                const freeQty = Math.max(0, Number(line.freeQty) || 0);
                const rate = Math.max(0, Number(line.rate) || 0);
                const amt = Math.round((Number(line.amount) || qty * rate) * 100) / 100;

                legacyItemsPayload.push({
                  invoice_id: invoiceId,
                  product_name: line.productName,
                  pack: line.packing || '10x10',
                  quantity: qty,
                  rate,
                  amount: amt,
                });

                lineItemsPayload.push({
                  invoice_id: invoiceId,
                  customer_id: g.customerId,
                  product_id: line.productId || null,
                  brand_name: line.productName,
                  batch_no: line.batchNo || null,
                  expiry_date: line.expiryDate || null,
                  qty,
                  free_qty: freeQty,
                  rate,
                  discount_pct: 0,
                  gst_pct: Number(line.gstPct) || 5,
                  line_total: amt,
                  data_source: 'marg_erp',
                  is_provisional: false,
                  is_superseded: false,
                  sku_source: 'marg_erp',
                  sync_batch_id: batchId,
                  is_demo: false,
                });
              }
            }

            for (let k = 0; k < legacyItemsPayload.length; k += 300) {
              const { error: iiErr } = await supabase
                .from('invoice_items')
                .insert(legacyItemsPayload.slice(k, k + 300));
              if (iiErr) throw iiErr;
            }
            for (let k = 0; k < lineItemsPayload.length; k += 300) {
              const { error: iliErr } = await supabase
                .from('invoice_line_items')
                .insert(lineItemsPayload.slice(k, k + 300));
              if (iliErr) throw iliErr;
            }
          }
        }
      }

      // Step 3B: Insert final authoritative Marg Payments / Receipts
      if (parsedAnalysis.validPaymentRows.length > 0) {
        for (let i = 0; i < parsedAnalysis.validPaymentRows.length; i += 200) {
          const chunk = parsedAnalysis.validPaymentRows.slice(i, i + 200).map((p) => ({
            customer_id: p.customerId,
            amount: p.amount,
            date: p.date,
            payment_mode: p.mode || 'NEFT',
            reference_no: p.voucherNo,
            utr_reference: p.utr || p.voucherNo || null,
            marg_voucher_ref: p.voucherNo,
            reconciliation_source: 'MARG_IMPORTED',
            is_provisional_crm_sale: false,
            data_source: 'marg_erp',
            is_provisional: false,
            is_superseded: false,
            sync_batch_id: batchId,
            is_demo: false,
          }));
          const { error: payErr } = await supabase.from('payments').insert(chunk);
          if (payErr) throw payErr;
          insertedCount += chunk.length;
        }
      }

      // Step 4: Finalize batch record + audit run + refresh caches
      await supabase.rpc('finalize_marg_sync_batch', {
        p_batch_id: batchId,
        p_inserted_count: insertedCount,
      });

      const legacyRunType: SyncTabId =
        activeTab === 'ITEM_SALES' ? 'SALE_REGISTER' : activeTab;
      void supabase.from('marg_daily_sync_runs').insert([
        {
          sync_type: legacyRunType,
          file_name: fileName || 'marg-upload.csv',
          total_rows: rows.length,
          matched_rows: insertedCount,
          inserted_rows: insertedCount,
          updated_rows: Number(supRes?.superseded_sales || 0) + Number(supRes?.superseded_payments || 0),
          unmatched_rows: parsedAnalysis.skippedDetails.length,
          unmatched_details_json: parsedAnalysis.skippedDetails.slice(0, 200),
          status:
            parsedAnalysis.skippedDetails.length > 0
              ? 'Completed with Unmatched'
              : 'Completed',
          uploaded_by: actor,
        },
      ]);

      const supSales = Number(supRes?.superseded_sales || 0);
      const supPay = Number(supRes?.superseded_payments || 0);
      const supProv = Number(supRes?.superseded_provisional || 0);
      const summaryMsg = `Marg Final Authority applied: loaded ${insertedCount} authoritative row(s); superseded ${supSales} prior sale(s), ${supPay} payment(s), and ${supProv} temporary PI entry(s).`;
      setLastSyncSummary(summaryMsg);
      addToast(summaryMsg, 'success');

      resetUpload(activeTab);
      await Promise.all([loadBatches(), loadRuns(), retryLoadData(), refreshLeads()]);
    } catch (err: any) {
      // Auto-rollback if partial upload failed mid-flight so live ledger is NEVER half-wiped
      if (batchId) {
        await supabase.rpc('rollback_marg_sync_batch', { p_batch_id: batchId }).catch(() => {});
      }
      addToast(
        err?.message
          ? `Marg upload failed (auto-rolled back safely): ${err.message}`
          : 'Marg upload failed — prior ledger preserved safely.',
        'error',
      );
      await loadBatches();
    } finally {
      setIsCommitting(false);
    }
  };

  const handleRollbackBatch = async (batchId: string) => {
    setRollingBackId(batchId);
    try {
      const { data, error } = await supabase.rpc('rollback_marg_sync_batch', {
        p_batch_id: batchId,
      });
      if (error) throw error;
      setConfirmUndoBatchId(null);
      const restored =
        (Number(data?.restored_invoices) || 0) +
        (Number(data?.restored_payments) || 0);
      const msg = `Undo complete: removed ${data?.removed_invoices || 0} invoice(s) & ${data?.removed_payments || 0} payment(s); restored ${restored} prior entry(s).`;
      setLastSyncSummary(msg);
      addToast(msg, 'success');
      await Promise.all([loadBatches(), retryLoadData(), refreshLeads()]);
    } catch (err: any) {
      addToast(err?.message || 'Rollback failed.', 'error');
    } finally {
      setRollingBackId(null);
    }
  };

  if (!canAccess) {
    return (
      <div className="card-base p-10 text-center space-y-2">
        <AlertTriangle className="size-8 text-amber-500 mx-auto" />
        <h2 className="text-base font-bold text-foreground">Restricted Partner CRM Module</h2>
        <p className="text-xs text-muted-foreground">
          Marg Daily Sync is available only to Super Admin and users with `can_upload_marg_ledger` authority.
        </p>
      </div>
    );
  }

  const latestActiveBatchId = syncBatches.find((b) => b.status === 'completed')?.id || null;
  const preflight = parsedAnalysis.preflight;

  return (
    <div className="space-y-5 pb-12">
      {/* Executive Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-extrabold text-foreground tracking-tight">
              Marg ERP Final Authority Hub
            </h1>
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800 dark:text-emerald-200">
              <ShieldCheck className="size-3.5" /> Soft-Supersede Overwrite Engine
            </span>
          </div>
          <p className="text-xs text-muted-foreground mt-0.5">
            Marg ERP uploads replace prior sales/payments and finalize temporary PI conversions cleanly with pre-flight preview and 1-click Undo rollback.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            void loadBatches();
            void loadRuns();
          }}
          className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-semibold hover:bg-muted cursor-pointer"
        >
          <RefreshCw className={`size-3.5 ${loadingBatches || loadingRuns ? 'animate-spin' : ''}`} />
          Refresh Audit Log
        </button>
      </div>

      {lastSyncSummary && (
        <div className="rounded-xl border border-emerald-300 dark:border-emerald-700 bg-emerald-50/75 dark:bg-emerald-950/35 px-4 py-2.5 text-xs font-bold text-emerald-900 dark:text-emerald-100 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="size-4 text-emerald-600 shrink-0" />
            <span>{lastSyncSummary}</span>
          </div>
          <button
            type="button"
            onClick={() => setLastSyncSummary(null)}
            className="text-[11px] underline hover:opacity-80 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Upload & Pre-Flight Engine */}
      <div className="card-base overflow-hidden">
        <div className="border-b border-border bg-muted/40 px-4 pt-3 flex flex-wrap gap-2">
          {SYNC_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => resetUpload(tab.id)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold border-b-2 transition-colors cursor-pointer ${
                  active
                    ? 'border-primary text-primary bg-card rounded-t-lg'
                    : 'border-transparent text-muted-foreground hover:text-foreground'
                }`}
              >
                <Icon className="size-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="p-5 space-y-5">
          {/* File Dropzone */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-border bg-muted/20 p-4">
            <div className="space-y-0.5">
              <p className="text-sm font-bold text-foreground">
                {fileName ? `Loaded: ${fileName}` : `Upload ${SYNC_TABS.find((t) => t.id === activeTab)?.label}`}
              </p>
              <p className="text-xs text-muted-foreground">
                Supports Excel (<span className="font-mono">.xlsx / .xls</span>) and CSV / TSV exported from Marg ERP with strict <span className="font-mono">DD/MM/YYYY</span> validation.
              </p>
            </div>
            <label className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-xs font-bold text-primary-foreground hover:bg-primary-hover cursor-pointer">
              <Upload className="size-4" />
              Choose Excel / CSV
              <input
                type="file"
                accept=".csv,.tsv,.txt,.xlsx,.xls"
                onChange={(e) => void handleFileChange(e)}
                className="hidden"
              />
            </label>
          </div>

          {headers.length > 0 && (
            <div className="space-y-4">
              {/* Column Mapping Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                {DEFAULT_FIELDS[activeTab].map((f) => (
                  <div key={f.key}>
                    <label className="font-semibold text-muted-foreground">{f.label}</label>
                    <select
                      value={mapping[f.key] || ''}
                      onChange={(e) =>
                        setMapping((prev) => ({ ...prev, [f.key]: e.target.value }))
                      }
                      className="mt-1 w-full rounded-lg border border-input bg-background px-2.5 py-1.5 text-foreground"
                    >
                      <option value="">— Skip / Unmapped —</option>
                      {headers.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>

              {/* Unmatched Parties / Products Inline Mapper */}
              {parsedAnalysis.unmatchedNames.length > 0 && (
                <div className="rounded-xl border border-amber-500/35 bg-amber-50/50 dark:bg-amber-950/20 p-3.5 space-y-2 text-xs">
                  <p className="font-bold text-amber-800 dark:text-amber-200">
                    Map Unmatched {activeTab === 'STOCK_AND_BATCH' ? 'Products' : 'Franchise Partners'} ({parsedAnalysis.unmatchedNames.length})
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-48 overflow-y-auto">
                    {parsedAnalysis.unmatchedNames.map((nm) => (
                      <div key={nm} className="flex items-center gap-2">
                        <span className="truncate font-semibold w-1/2">{nm}</span>
                        {activeTab === 'STOCK_AND_BATCH' ? (
                          <select
                            value={manualProductMap[normalizeNameKey(nm)] || ''}
                            onChange={(e) =>
                              setManualProductMap((prev) => ({
                                ...prev,
                                [normalizeNameKey(nm)]: e.target.value,
                              }))
                            }
                            className="flex-1 rounded border border-input bg-background px-2 py-1 text-[11px]"
                          >
                            <option value="">Select Product...</option>
                            {products.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.brandName}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <select
                            value={manualPartyMap[normalizeNameKey(nm)] || ''}
                            onChange={(e) =>
                              setManualPartyMap((prev) => ({
                                ...prev,
                                [normalizeNameKey(nm)]: e.target.value,
                              }))
                            }
                            className="flex-1 rounded border border-input bg-background px-2 py-1 text-[11px]"
                          >
                            <option value="">Select CRM Partner...</option>
                            {customers.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.firmName || c.name}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Authority Replace Scope + Mandatory Pre-Flight Impact Card */}
              {isLedgerTab && preflight ? (
                <div className="space-y-4 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/50 p-4">
                  {/* Replace Scope Selector */}
                  <div className="space-y-2">
                    <div className="text-xs font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                      1. Replace Scope
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          setReplaceScope('date_window');
                          setConfirmAllHistory(false);
                        }}
                        className={`rounded-xl border p-3 text-left transition-all cursor-pointer ${
                          replaceScope === 'date_window'
                            ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/30 ring-2 ring-emerald-500/20'
                            : 'border-border bg-card hover:bg-muted/40'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-extrabold text-foreground">
                            Replace Uploaded Date Window Only
                          </span>
                          <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-bold text-white">
                            Recommended · Safe
                          </span>
                        </div>
                        <p className="mt-1 text-[11px] text-muted-foreground">
                          Overwrites sales/payments strictly within{' '}
                          <span className="font-mono font-semibold text-foreground">
                            {formatDateShortIN(preflight.dateFrom)} → {formatDateShortIN(preflight.dateTo)}
                          </span>{' '}
                          and clears temporary PI entries dated ≤ Max Date. Earlier history stays untouched.
                        </p>
                      </button>

                      <button
                        type="button"
                        onClick={() => setReplaceScope('all_history')}
                        className={`rounded-xl border p-3 text-left transition-all cursor-pointer ${
                          replaceScope === 'all_history'
                            ? 'border-amber-500 bg-amber-50/75 dark:bg-amber-950/35 ring-2 ring-amber-500/20'
                            : 'border-border bg-card hover:bg-muted/40'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-extrabold text-foreground">
                            Overwrite Entire History (Full Marg Ledger Replace)
                          </span>
                          <span className="rounded-full bg-amber-600 px-2 py-0.5 text-[10px] font-bold text-white">
                            Full Reset
                          </span>
                        </div>
                        <p className="mt-1 text-[11px] text-muted-foreground">
                          Supersedes ALL prior active sales/payments and temporary PIs across every date so this file becomes the entire clean ledger.
                        </p>
                      </button>
                    </div>

                    {replaceScope === 'all_history' && (
                      <label className="flex items-center gap-2 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 px-3.5 py-2 text-xs font-bold text-amber-900 dark:text-amber-200 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={confirmAllHistory}
                          onChange={(e) => setConfirmAllHistory(e.target.checked)}
                        />
                        Use ONLY when uploading a full Financial Year / All-Time Marg export — I confirm overwriting entire history.
                      </label>
                    )}
                  </div>

                  {/* Pre-Flight Impact Card */}
                  <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                        <CalendarRange className="size-4 text-blue-600" />
                        2. Pre-Flight Impact Preview
                      </div>
                      <span className="rounded-md bg-slate-100 dark:bg-slate-800 px-2.5 py-0.5 font-mono text-[11px] font-bold text-slate-800 dark:text-slate-200">
                        Detected Range: {formatDateShortIN(preflight.dateFrom)} → {formatDateShortIN(preflight.dateTo)}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                      <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/60 dark:bg-emerald-950/30 p-3">
                        <div className="text-[10.5px] font-bold uppercase text-emerald-700 dark:text-emerald-300">
                          New Final Marg Rows
                        </div>
                        <div className="mt-0.5 font-mono text-base font-black text-emerald-900 dark:text-emerald-100 tabular-nums">
                          {preflight.validSalesCount} Sales · {preflight.validPaymentsCount} Pay
                        </div>
                        <div className="text-[10.5px] text-emerald-700/80 dark:text-emerald-300 tabular-nums">
                          {preflight.validSkuLineCount} SKU Line(s)
                        </div>
                      </div>

                      <div className="rounded-xl border border-amber-200 dark:border-amber-800 bg-amber-50/60 dark:bg-amber-950/30 p-3">
                        <div className="text-[10.5px] font-bold uppercase text-amber-800 dark:text-amber-300">
                          Temp PI Entries to Replace
                        </div>
                        <div className="mt-0.5 font-mono text-base font-black text-amber-900 dark:text-amber-100 tabular-nums">
                          {preflight.provisionalPiSalesToReplaceCount}
                        </div>
                        <div className="text-[10.5px] text-amber-700/90 dark:text-amber-300">
                          Provisional dated ≤ Max Date
                        </div>
                      </div>

                      <div className="rounded-xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50/60 dark:bg-indigo-950/30 p-3">
                        <div className="text-[10.5px] font-bold uppercase text-indigo-800 dark:text-indigo-300">
                          Prior Entries to Overwrite
                        </div>
                        <div className="mt-0.5 font-mono text-base font-black text-indigo-900 dark:text-indigo-100 tabular-nums">
                          {preflight.priorSalesToOverwriteCount} Sales · {preflight.priorPaymentsToOverwriteCount} Pay
                        </div>
                        <div className="text-[10.5px] text-indigo-700/85 dark:text-indigo-300">
                          Soft-superseded (Undo ready)
                        </div>
                      </div>

                      <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 p-3">
                        <div className="text-[10.5px] font-bold uppercase text-slate-600 dark:text-slate-300">
                          Rows Skipped / Preserved
                        </div>
                        <div className="mt-0.5 font-mono text-base font-black text-slate-800 dark:text-slate-100 tabular-nums">
                          {preflight.invalidDateSkippedCount} Bad Date · {preflight.unmatchedPartySkippedCount} Unmatched
                        </div>
                        <div className="text-[10.5px] text-slate-500 dark:text-slate-400">
                          {preflight.preservedHistoricalSalesCount} historical preserved
                          {preflight.preservedFutureProvisionalCount > 0
                            ? ` · ${preflight.preservedFutureProvisionalCount} newer PI kept`
                            : ''}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-[11px] text-muted-foreground">
                      <div className="flex items-center gap-1.5">
                        <ShieldAlert className="size-3.5 text-blue-600 shrink-0" />
                        <span>
                          {preflight.hasLineItems
                            ? 'SKU Velocity Notice: Item-wise SKUs mapped — will replace prior and provisional SKU lines cleanly.'
                            : 'SKU Velocity Notice: Voucher/Summary-only file — provisional PI SKU lines stay flagged as reference until an Item-Wise Marg file is uploaded.'}
                        </span>
                      </div>
                      <label className="inline-flex items-center gap-1.5 font-semibold text-foreground cursor-pointer">
                        <input
                          type="checkbox"
                          checked={saveMapping}
                          onChange={(e) => setSaveMapping(e.target.checked)}
                        />
                        Save Column Mapping
                      </label>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2.5">
                    <button
                      type="button"
                      disabled={isCommitting}
                      onClick={() => resetUpload(activeTab)}
                      className="h-9 rounded-xl border border-border px-4 text-xs font-bold hover:bg-muted cursor-pointer"
                    >
                      Clear File
                    </button>
                    <button
                      type="button"
                      disabled={
                        isCommitting ||
                        (preflight.validSalesCount === 0 && preflight.validPaymentsCount === 0) ||
                        !preflight.dateFrom ||
                        (replaceScope === 'all_history' && !confirmAllHistory)
                      }
                      onClick={() => void handleCommitSync()}
                      className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 px-5 text-xs font-extrabold text-white shadow-sm cursor-pointer"
                    >
                      <CheckCircle2 className="size-3.5" />
                      {isCommitting ? 'Applying Marg Authority...' : 'Confirm & Apply Marg Sync'}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-muted/30 p-3.5 text-xs">
                  <div className="flex flex-wrap items-center gap-3 font-bold">
                    <span className="text-foreground">Total: {rows.length}</span>
                    <span className="text-emerald-700 dark:text-emerald-300">
                      Matched: {parsedAnalysis.stockMatched}
                    </span>
                    <span className="text-amber-700 dark:text-amber-300">
                      Unmatched: {parsedAnalysis.unmatchedPartySkippedCount}
                    </span>
                    {parsedAnalysis.nearExpiryCount > 0 && (
                      <span className="rounded-full bg-rose-500/15 px-2.5 py-0.5 text-rose-700 dark:text-rose-300">
                        Near-Expiry (&lt;180d): {parsedAnalysis.nearExpiryCount}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={isCommitting || parsedAnalysis.stockMatched === 0}
                    onClick={() => void handleCommitSync()}
                    className="rounded-xl bg-emerald-600 px-4 py-2 font-bold text-white hover:bg-emerald-700 cursor-pointer disabled:opacity-50"
                  >
                    {isCommitting ? 'Syncing Stock...' : 'Commit Stock Sync'}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Authoritative Marg Sync Batches & 1-Click Undo Rollback */}
      <div className="card-base overflow-hidden">
        <div className="px-4 py-3 border-b border-border flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <RotateCcw className="size-4 text-primary" />
            <h2 className="text-sm font-bold text-foreground">
              Marg Authoritative Sync Batches &amp; 1-Click Undo Rollback
            </h2>
          </div>
          <span className="text-[11px] text-muted-foreground">
            Latest completed batch can be safely undone with full row restoration
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-muted/50 text-muted-foreground border-b border-border">
              <tr>
                <th className="px-4 py-2.5 text-left font-bold">Date &amp; Time</th>
                <th className="px-3 py-2.5 text-left font-bold">File Name</th>
                <th className="px-3 py-2.5 text-left font-bold">Date Window</th>
                <th className="px-3 py-2.5 text-left font-bold">Scope</th>
                <th className="px-3 py-2.5 text-left font-bold">Loaded / Replaced</th>
                <th className="px-3 py-2.5 text-left font-bold">Status</th>
                <th className="px-4 py-2.5 text-right font-bold">Rollback Safety</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {syncBatches.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-muted-foreground">
                    No Marg Authority batches applied yet. Run <span className="font-mono">migration_phase11e_marg_final_supersede.sql</span> and upload a Marg Excel/CSV above.
                  </td>
                </tr>
              ) : (
                syncBatches.map((b) => {
                  const isLatestActive = b.id === latestActiveBatchId && b.status === 'completed';
                  const confirming = confirmUndoBatchId === b.id;
                  return (
                    <tr key={b.id} className="hover:bg-muted/25">
                      <td className="px-4 py-2.5 whitespace-nowrap text-muted-foreground">
                        <div>
                          {new Date(b.createdAt).toLocaleString('en-IN', {
                            day: '2-digit',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </div>
                        <div className="text-[10px]">{b.uploadedByName || 'Admin'}</div>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-mono text-[11px] font-bold text-foreground">
                          {b.fileName || 'marg-sync'}
                        </div>
                        <div className="text-[10px] uppercase text-muted-foreground">
                          {b.syncType}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap font-mono text-[11px] tabular-nums">
                        {formatDateShortIN(b.dateFrom)} → {formatDateShortIN(b.dateTo)}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <span
                          className={`inline-flex rounded border px-2 py-0.5 text-[10px] font-bold ${
                            b.replaceScope === 'all_history'
                              ? 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-300'
                              : 'border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                          }`}
                        >
                          {b.replaceScope === 'all_history' ? 'All History' : 'Date Window'}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 tabular-nums text-[11px]">
                        <span className="font-bold text-emerald-700 dark:text-emerald-300">
                          +{b.insertedCount} loaded
                        </span>
                        <span className="text-muted-foreground"> · </span>
                        <span className="text-slate-700 dark:text-slate-200 font-semibold">
                          {b.supersededSalesCount}S / {b.supersededPaymentsCount}P /{' '}
                          <span className="text-amber-700 dark:text-amber-300">
                            {b.supersededProvisionalCount} PI
                          </span>{' '}
                          replaced
                        </span>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        {b.status === 'completed' ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10.5px] font-bold text-emerald-700 dark:text-emerald-300">
                            <CheckCircle2 className="size-3" /> Active
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 px-2.5 py-0.5 text-[10.5px] font-bold text-rose-700 dark:text-rose-300">
                            <Clock className="size-3" /> Rolled Back
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        {isLatestActive ? (
                          confirming ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={rollingBackId === b.id}
                                onClick={() => void handleRollbackBatch(b.id)}
                                className="rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-50 px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
                              >
                                {rollingBackId === b.id ? 'Undoing...' : 'Confirm Undo'}
                              </button>
                              <button
                                type="button"
                                disabled={rollingBackId === b.id}
                                onClick={() => setConfirmUndoBatchId(null)}
                                className="rounded-lg border border-border px-2 py-1 text-[11px] font-semibold cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmUndoBatchId(b.id)}
                              className="inline-flex items-center gap-1 rounded-lg border border-rose-300 dark:border-rose-700 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 px-2.5 py-1 text-[11px] font-bold text-rose-700 dark:text-rose-300 cursor-pointer"
                            >
                              <RotateCcw className="size-3" />
                              Undo Sync
                            </button>
                          )
                        ) : (
                          <span className="text-[11px] text-muted-foreground">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Legacy Audit Log & Unmatched Row Inspector */}
      <div className="card-base overflow-hidden">
        <div className="px-4 py-3 border-b border-border flex items-center gap-2">
          <History className="size-4 text-primary" />
          <h2 className="text-sm font-bold text-foreground">
            Daily Upload &amp; Skipped Row Audit Log
          </h2>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-muted/50 text-muted-foreground border-b border-border">
              <tr>
                <th className="px-4 py-2.5 text-left font-bold">Date &amp; Time</th>
                <th className="px-3 py-2.5 text-left font-bold">Sync Type</th>
                <th className="px-3 py-2.5 text-left font-bold">File Name</th>
                <th className="px-3 py-2.5 text-left font-bold">Inserted / Replaced / Skipped</th>
                <th className="px-3 py-2.5 text-left font-bold">Uploaded By</th>
                <th className="px-4 py-2.5 text-right font-bold">Audit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {syncRuns.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-muted-foreground">
                    No Marg Daily Sync runs logged yet.
                  </td>
                </tr>
              ) : (
                syncRuns.map((run) => (
                  <tr key={run.id} className="hover:bg-muted/25">
                    <td className="px-4 py-2.5 whitespace-nowrap text-muted-foreground">
                      {new Date(run.created_at).toLocaleString('en-IN', {
                        day: '2-digit',
                        month: 'short',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </td>
                    <td className="px-3 py-2.5 font-bold">{run.sync_type}</td>
                    <td className="px-3 py-2.5 font-mono text-[11px]">{run.file_name}</td>
                    <td className="px-3 py-2.5 tabular-nums">
                      <span className="text-emerald-700 dark:text-emerald-300 font-bold">
                        +{run.inserted_rows}
                      </span>{' '}
                      /{' '}
                      <span className="text-sky-700 dark:text-sky-300 font-bold">
                        {run.updated_rows} repl
                      </span>{' '}
                      /{' '}
                      <span className="text-amber-700 dark:text-amber-300 font-bold">
                        {run.unmatched_rows} skipped
                      </span>
                    </td>
                    <td className="px-3 py-2.5">{run.uploaded_by}</td>
                    <td className="px-4 py-2.5 text-right">
                      {run.unmatched_rows > 0 && (
                        <button
                          type="button"
                          onClick={() => setUnmatchedDrawerRun(run)}
                          className="rounded-lg border border-amber-500/40 bg-amber-50/75 dark:bg-amber-950/35 px-2.5 py-1 text-[11px] font-bold text-amber-800 dark:text-amber-200 cursor-pointer"
                        >
                          View Skipped Rows
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Unmatched / Skipped Rows Drawer */}
      {unmatchedDrawerRun && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/55">
          <div className="w-full max-w-md h-full bg-card border-l border-border shadow-2xl flex flex-col">
            <div className="px-4 py-3 border-b border-border flex items-center justify-between">
              <h3 className="text-sm font-bold text-foreground">
                Skipped Rows — {unmatchedDrawerRun.file_name}
              </h3>
              <button
                type="button"
                onClick={() => setUnmatchedDrawerRun(null)}
                className="rounded p-1 hover:bg-muted cursor-pointer"
              >
                <X className="size-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-4 space-y-2 text-xs">
              {(unmatchedDrawerRun.unmatched_details_json || []).map((row, idx) => (
                <div key={idx} className="rounded-lg border border-border bg-muted/30 p-2.5 font-mono text-[11px]">
                  {Object.entries(row).map(([k, v]) => (
                    <div key={k} className="flex justify-between gap-2">
                      <span className="text-muted-foreground">{k}</span>
                      <span className="font-semibold text-foreground">
                        {k === 'amount' ? formatINR(Number(v) || 0) : String(v ?? '—')}
                      </span>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default MargDailySyncPage;
