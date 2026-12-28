import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileSpreadsheet,
  History,
  Package,
  Receipt,
  RefreshCw,
  Upload,
  X,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useApp } from '../contexts/AppContext';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import { useUserPermissions } from '../hooks/useUserPermissions';
import { formatINR } from '../lib/currencyFormat';
import { matchProvisionalCrmSaleForMargSync } from '../lib/proformaConversion';
import type { Invoice } from '../types';

type SyncTabId = 'SALE_REGISTER' | 'STOCK_AND_BATCH' | 'RECEIPT_REGISTER';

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
  { id: 'SALE_REGISTER', label: 'Daily Sale Register Upload', icon: FileSpreadsheet },
  { id: 'STOCK_AND_BATCH', label: 'Daily Stock, Batch & Expiry', icon: Package },
  { id: 'RECEIPT_REGISTER', label: 'Daily Receipt / Payment Register', icon: Receipt },
];

function parseDelimitedText(text: string): { headers: string[]; rows: Record<string, string>[] } {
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
  const headers = splitRow(lines[0]).map((h) => h.replace(/^"|"$/g, '').trim());
  const rows = lines.slice(1).map((line) => {
    const vals = splitRow(line);
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      obj[h] = (vals[idx] ?? '').replace(/^"|"$/g, '').trim();
    });
    return obj;
  });
  return { headers, rows };
}

function parseMargExpiryDate(raw: string): string | null {
  const s = (raw || '').trim();
  if (!s) return null;
  // MM/YY or MM-YYYY
  const mmYy = s.match(/^(\d{1,2})[\/\-](\d{2}|\d{4})$/);
  if (mmYy) {
    const month = Math.min(12, Math.max(1, Number(mmYy[1])));
    let year = Number(mmYy[2]);
    if (year < 100) year += 2000;
    const lastDay = new Date(year, month, 0).getDate();
    return `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
  }
  // DD/MM/YYYY with calendar bounds validation
  const ddMm = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
  if (ddMm) {
    const day = Number(ddMm[1]);
    const month = Number(ddMm[2]);
    let year = Number(ddMm[3]);
    if (year < 100) year += 2000;
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    const candidate = new Date(Date.UTC(year, month - 1, day));
    if (
      candidate.getUTCFullYear() !== year ||
      candidate.getUTCMonth() !== month - 1 ||
      candidate.getUTCDate() !== day
    ) {
      return null;
    }
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }
  const dt = new Date(s);
  if (!Number.isNaN(dt.getTime())) return dt.toISOString().slice(0, 10);
  return null;
}

function daysUntilDate(isoDate: string): number {
  const dt = new Date(isoDate);
  if (Number.isNaN(dt.getTime())) return 9999;
  return Math.floor((dt.getTime() - Date.now()) / 86_400_000);
}

const DEFAULT_FIELDS: Record<SyncTabId, { key: string; label: string; hints: string[] }[]> = {
  SALE_REGISTER: [
    { key: 'invoice_no', label: 'Invoice No', hints: ['invoice', 'bill', 'inv', 'vch'] },
    { key: 'date', label: 'Bill Date', hints: ['date', 'bill date'] },
    { key: 'party', label: 'Party Name', hints: ['party', 'customer', 'firm', 'ledger'] },
    { key: 'amount', label: 'Bill Amount', hints: ['amount', 'total', 'net', 'value'] },
  ],
  STOCK_AND_BATCH: [
    { key: 'item', label: 'Item / Product Name', hints: ['item', 'product', 'brand', 'name'] },
    { key: 'batch_no', label: 'Batch No', hints: ['batch', 'lot'] },
    { key: 'expiry', label: 'Expiry Date (MM/YY)', hints: ['exp', 'expiry'] },
    { key: 'qty', label: 'Closing Qty', hints: ['qty', 'stock', 'closing', 'bal'] },
    { key: 'mrp', label: 'MRP (Optional)', hints: ['mrp'] },
    { key: 'ptr', label: 'PTR (Optional)', hints: ['ptr'] },
    { key: 'pts', label: 'PTS (Optional)', hints: ['pts', 'rate'] },
  ],
  RECEIPT_REGISTER: [
    { key: 'date', label: 'Receipt Date', hints: ['date'] },
    { key: 'voucher_no', label: 'Voucher No', hints: ['voucher', 'vch', 'ref', 'no'] },
    { key: 'party', label: 'Party Name', hints: ['party', 'customer', 'firm', 'ledger'] },
    { key: 'amount', label: 'Amount (₹)', hints: ['amount', 'credit', 'rcpt', 'total'] },
    { key: 'mode', label: 'Mode (Optional)', hints: ['mode', 'type', 'bank'] },
    { key: 'utr', label: 'UTR / Cheque Ref', hints: ['utr', 'chq', 'cheque', 'narration'] },
  ],
};

export const MargDailySyncPage: React.FC = () => {
  const { customers, products, invoices, retryLoadData } = useApp();
  const { user, userDisplayName } = useAuth();
  const { isSuperAdmin, hasAuthority } = useUserPermissions();
  const { addToast } = useToast();

  const canAccess = isSuperAdmin || hasAuthority('can_upload_marg_ledger');
  const actor = userDisplayName || user?.email || 'Admin';

  const [activeTab, setActiveTab] = useState<SyncTabId>('SALE_REGISTER');
  const [lastReconciledCount, setLastReconciledCount] = useState<number>(0);
  const [syncRuns, setSyncRuns] = useState<SyncRunRow[]>([]);
  const [loadingRuns, setLoadingRuns] = useState(true);
  const [unmatchedDrawerRun, setUnmatchedDrawerRun] = useState<SyncRunRow | null>(null);

  // Upload & Dry-Run State
  const [fileName, setFileName] = useState('');
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<Record<string, string>[]>([]);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [saveMapping, setSaveMapping] = useState(true);
  const [manualPartyMap, setManualPartyMap] = useState<Record<string, string>>({});
  const [manualProductMap, setManualProductMap] = useState<Record<string, string>>({});
  const [isCommitting, setIsCommitting] = useState(false);

  const loadRuns = useCallback(async () => {
    setLoadingRuns(true);
    try {
      const { data, error } = await supabase
        .from('marg_daily_sync_runs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(40);
      if (!error && Array.isArray(data)) {
        setSyncRuns(data as SyncRunRow[]);
      }
    } finally {
      setLoadingRuns(false);
    }
  }, []);

  useEffect(() => {
    void loadRuns();
  }, [loadRuns]);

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
        .single();
      if (data?.mapping_json && typeof data.mapping_json === 'object') {
        setMapping({ ...guess, ...(data.mapping_json as Record<string, string>) });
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
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (/\.(xlsx|xls)$/i.test(file.name)) {
      addToast(
        'Export your Marg Excel file as CSV (UTF-8) for instant zero-error parsing in browser.',
        'info',
      );
      e.target.value = '';
      return;
    }
    const text = await file.text();
    const parsed = parseDelimitedText(text);
    setFileName(file.name);
    setHeaders(parsed.headers);
    setRows(parsed.rows);
    await loadSavedMapping(activeTab, parsed.headers);
    e.target.value = '';
  };

  const customerByName = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of customers) {
      map.set((c.firmName || c.name || '').trim().toLowerCase(), c.id);
      map.set((c.name || '').trim().toLowerCase(), c.id);
    }
    return map;
  }, [customers]);

  const productByName = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of products) {
      map.set((p.brandName || '').trim().toLowerCase(), p.id);
    }
    return map;
  }, [products]);

  const previewStats = useMemo(() => {
    let matched = 0;
    let unmatched = 0;
    let nearExpiryCount = 0;
    let provisionalReconcileCount = 0;
    const unmatchedNames = new Set<string>();
    const simulatedMatchedIds = new Set<string>();

    for (const row of rows) {
      if (activeTab === 'STOCK_AND_BATCH') {
        const rawItem = (row[mapping.item] || '').trim();
        const key = rawItem.toLowerCase();
        const prodId = manualProductMap[key] || productByName.get(key);
        if (prodId) matched += 1;
        else {
          unmatched += 1;
          if (rawItem) unmatchedNames.add(rawItem);
        }
        const expIso = parseMargExpiryDate(row[mapping.expiry] || '');
        if (expIso && daysUntilDate(expIso) <= 180) {
          nearExpiryCount += 1;
        }
      } else {
        const rawParty = (row[mapping.party] || '').trim();
        const key = rawParty.toLowerCase();
        const custId = manualPartyMap[key] || customerByName.get(key);
        if (custId) {
          matched += 1;
          if (activeTab === 'SALE_REGISTER') {
            const invNo = (row[mapping.invoice_no] || '').trim();
            const amount = Number(String(row[mapping.amount] || '0').replace(/,/g, '')) || 0;
            const dateVal = parseMargExpiryDate(row[mapping.date] || '');
            if (invNo && dateVal) {
              const m = matchProvisionalCrmSaleForMargSync({
                customerId: custId,
                margInvoiceNo: invNo,
                margDateIso: dateVal,
                margAmount: amount,
                customerInvoices: (invoices || []).filter((i) => !simulatedMatchedIds.has(i.id)),
              });
              if (m.action === 'reconcile_provisional' && m.invoice) {
                simulatedMatchedIds.add(m.invoice.id);
                provisionalReconcileCount += 1;
              }
            }
          }
        } else {
          unmatched += 1;
          if (rawParty) unmatchedNames.add(rawParty);
        }
      }
    }
    return {
      total: rows.length,
      matched,
      unmatched,
      nearExpiryCount,
      provisionalReconcileCount,
      unmatchedNames: Array.from(unmatchedNames),
    };
  }, [rows, mapping, activeTab, customerByName, productByName, manualPartyMap, manualProductMap, invoices]);

  const handleCommitSync = async () => {
    if (rows.length === 0) return;
    setIsCommitting(true);
    try {
      if (saveMapping) {
        const { error: mapErr } = await supabase.from('marg_column_mappings').upsert(
          {
            sync_type: activeTab,
            mapping_json: mapping,
            updated_by: actor,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'sync_type' },
        );
        if (mapErr) {
          console.warn('marg_column_mappings upsert failed:', mapErr.message);
        }
      }

      let inserted = 0;
      let updated = 0;
      let reconciledProvisional = 0;
      let failed = 0;
      const unmatchedDetails: Array<Record<string, any>> = [];

      if (activeTab === 'STOCK_AND_BATCH') {
        const nearByProduct = new Map<string, { minDate: string | null; nearQty: number }>();

        for (const row of rows) {
          const rawItem = (row[mapping.item] || '').trim();
          const prodId =
            manualProductMap[rawItem.toLowerCase()] || productByName.get(rawItem.toLowerCase());
          const batchNo = (row[mapping.batch_no] || '').trim();
          const expiryDate = parseMargExpiryDate(row[mapping.expiry] || '');
          const qty = Number(String(row[mapping.qty] || '0').replace(/,/g, '')) || 0;
          if (!prodId || !batchNo || !expiryDate) {
            unmatchedDetails.push({ item: rawItem, batch: batchNo, expiry: row[mapping.expiry] });
            continue;
          }
          const mrp = mapping.mrp ? Number(String(row[mapping.mrp] || '').replace(/,/g, '')) || null : null;
          const ptr = mapping.ptr ? Number(String(row[mapping.ptr] || '').replace(/,/g, '')) || null : null;
          const pts = mapping.pts ? Number(String(row[mapping.pts] || '').replace(/,/g, '')) || null : null;
          const dLeft = daysUntilDate(expiryDate);
          const clearanceScheme = dLeft <= 120 ? '10+3 Clearance' : dLeft <= 180 ? '10+2 Near Expiry' : null;

          const { error } = await supabase.from('product_batches').upsert(
            {
              product_id: prodId,
              batch_no: batchNo,
              expiry_date: expiryDate,
              qty_available: qty,
              mrp,
              ptr,
              pts,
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
          const { error: prodErr } = await supabase
            .from('products')
            .update({
              nearest_expiry_date: agg.minDate,
              near_expiry_qty: agg.nearQty,
            })
            .eq('id', productId);
          if (prodErr) {
            console.warn('products near-expiry update failed:', prodErr.message);
          }
        }
      } else if (activeTab === 'SALE_REGISTER') {
        const reconciledProvisionalIds = new Set<string>();
        const provisionalCache = new Map<string, Invoice[]>();

        for (const row of rows) {
          const rawParty = (row[mapping.party] || '').trim();
          const custId =
            manualPartyMap[rawParty.toLowerCase()] || customerByName.get(rawParty.toLowerCase());
          const invNo = (row[mapping.invoice_no] || '').trim();
          const amount = Number(String(row[mapping.amount] || '0').replace(/,/g, '')) || 0;
          const dateVal = parseMargExpiryDate(row[mapping.date] || '');
          if (!custId || !invNo || !dateVal) {
            unmatchedDetails.push({
              party: rawParty,
              invoice_no: invNo,
              amount,
              reason: !dateVal ? 'Invalid or missing bill date' : 'Unmatched party or missing invoice no',
            });
            continue;
          }

          // 1. Check exact official invoice_no match for this customer first
          const { data: existing, error: lookupErr } = await supabase
            .from('invoices')
            .select('id, source_proforma_id, is_provisional_crm_sale')
            .eq('customer_id', custId)
            .eq('invoice_no', invNo)
            .maybeSingle();
          if (lookupErr) {
            failed += 1;
            unmatchedDetails.push({ party: rawParty, invoice_no: invNo, amount, error: lookupErr.message });
            continue;
          }
          if (existing?.id) {
            const { error: updErr } = await supabase
              .from('invoices')
              .update({
                customer_id: custId,
                date: dateVal,
                total_amount: amount,
                marg_voucher_ref: invNo,
                is_provisional_crm_sale: false,
                reconciliation_source: 'MARG_RECONCILED',
              })
              .eq('id', existing.id);
            if (updErr) {
              failed += 1;
              unmatchedDetails.push({ party: rawParty, invoice_no: invNo, amount, error: updErr.message });
            } else {
              updated += 1;
              if (existing.is_provisional_crm_sale) reconciledProvisional += 1;
            }
            continue;
          }

          // 2. Provisional CRM Proforma Sale Auto-Reconciliation (+-7 days & +-Rs.5)
          let provList = provisionalCache.get(custId);
          if (!provList) {
            const { data: provRows } = await supabase
              .from('invoices')
              .select('id, customer_id, invoice_no, date, total_amount, marg_voucher_ref, source_proforma_id, is_provisional_crm_sale, reconciliation_source')
              .eq('customer_id', custId)
              .eq('is_provisional_crm_sale', true);
            const fromDb: Invoice[] = Array.isArray(provRows)
              ? provRows.map((r: any) => ({
                  id: String(r.id),
                  customerId: String(r.customer_id),
                  invoiceNo: String(r.invoice_no || ''),
                  date: String(r.date || ''),
                  totalAmount: Number(r.total_amount) || 0,
                  margVoucherRef: r.marg_voucher_ref || undefined,
                  sourceProformaId: r.source_proforma_id || null,
                  isProvisionalCrmSale: Boolean(r.is_provisional_crm_sale),
                  reconciliationSource: r.reconciliation_source || 'CRM',
                  items: [],
                }))
              : [];
            const memFallback = (invoices || []).filter(
              (i) => i.customerId === custId && Boolean(i.isProvisionalCrmSale) && !fromDb.some((d) => d.id === i.id),
            );
            provList = [...fromDb, ...memFallback];
            provisionalCache.set(custId, provList);
          }

          const provMatch = matchProvisionalCrmSaleForMargSync({
            customerId: custId,
            margInvoiceNo: invNo,
            margDateIso: dateVal,
            margAmount: amount,
            customerInvoices: provList.filter((inv) => !reconciledProvisionalIds.has(inv.id)),
          });

          if (provMatch.action === 'reconcile_provisional' && provMatch.invoice) {
            reconciledProvisionalIds.add(provMatch.invoice.id);
            const { error: recErr } = await supabase
              .from('invoices')
              .update({
                invoice_no: invNo,
                marg_voucher_ref: invNo,
                date: dateVal,
                total_amount: amount,
                is_provisional_crm_sale: false,
                source_tag: 'Marg ERP Import',
                reconciliation_source: 'MARG_RECONCILED',
              })
              .eq('id', provMatch.invoice.id);
            if (recErr) {
              failed += 1;
              unmatchedDetails.push({ party: rawParty, invoice_no: invNo, amount, error: recErr.message });
            } else {
              updated += 1;
              reconciledProvisional += 1;
              const pfId = provMatch.invoice.sourceProformaId;
              if (pfId) {
                await supabase
                  .from('sales')
                  .update({ is_provisional_crm_sale: false })
                  .eq('source_proforma_id', pfId);
                await supabase
                  .from('lead_proformas')
                  .update({ marg_bill_no: invNo })
                  .eq('id', pfId);
              }
            }
            continue;
          }

          // 3. New invoice from Marg ERP
          const { error: insErr } = await supabase.from('invoices').insert([
            {
              customer_id: custId,
              invoice_no: invNo,
              marg_voucher_ref: invNo,
              date: dateVal,
              total_amount: amount,
              source_tag: 'Marg ERP Import',
              reconciliation_source: 'MARG_IMPORTED',
              is_provisional_crm_sale: false,
              is_demo: false,
            },
          ]);
          if (insErr) {
            failed += 1;
            unmatchedDetails.push({ party: rawParty, invoice_no: invNo, amount, error: insErr.message });
          } else {
            inserted += 1;
          }
        }
      } else {
        for (const row of rows) {
          const rawParty = (row[mapping.party] || '').trim();
          const custId =
            manualPartyMap[rawParty.toLowerCase()] || customerByName.get(rawParty.toLowerCase());
          const amount = Number(String(row[mapping.amount] || '0').replace(/,/g, '')) || 0;
          const vchNo = (row[mapping.voucher_no] || '').trim();
          const dateVal = parseMargExpiryDate(row[mapping.date] || '');
          if (!custId || amount <= 0 || !dateVal) {
            unmatchedDetails.push({
              party: rawParty,
              voucher_no: vchNo,
              amount,
              reason: !dateVal ? 'Invalid or missing receipt date' : 'Unmatched party or invalid amount',
            });
            continue;
          }
          const { error: payErr } = await supabase.from('payments').insert([
            {
              customer_id: custId,
              amount,
              date: dateVal,
              payment_mode: row[mapping.mode] || 'NEFT',
              utr_reference: row[mapping.utr] || vchNo || null,
              reconciliation_source: 'MARG_IMPORTED',
            },
          ]);
          if (payErr) {
            failed += 1;
            unmatchedDetails.push({ party: rawParty, voucher_no: vchNo, amount, error: payErr.message });
          } else {
            inserted += 1;
          }
        }
      }

      const { error: runErr } = await supabase.from('marg_daily_sync_runs').insert([
        {
          sync_type: activeTab,
          file_name: fileName || 'daily-upload.csv',
          total_rows: rows.length,
          matched_rows: inserted + updated,
          inserted_rows: inserted,
          updated_rows: updated,
          unmatched_rows: unmatchedDetails.length,
          unmatched_details_json: unmatchedDetails,
          status:
            failed > 0 && inserted + updated === 0
              ? 'Failed'
              : unmatchedDetails.length > 0 || failed > 0
                ? 'Completed with Unmatched'
                : 'Completed',
          uploaded_by: actor,
        },
      ]);
      if (runErr) {
        console.warn('marg_daily_sync_runs insert failed:', runErr.message);
      }

      setLastReconciledCount(reconciledProvisional);
      if (failed > 0 && inserted + updated === 0) {
        addToast(`Sync failed: ${failed} row(s) could not be saved.`, 'error');
      } else {
        addToast(
          `Sync complete: ${inserted} inserted, ${updated} updated${
            reconciledProvisional > 0
              ? ` (${reconciledProvisional} reconciled from CRM Proforma)`
              : ''
          }, ${unmatchedDetails.length} unmatched/skipped${failed > 0 ? ` (${failed} errors)` : ''}.`,
          failed > 0 ? 'info' : 'success',
        );
      }
      if (inserted + updated > 0) {
        void retryLoadData();
      }
      resetUpload(activeTab);
      await loadRuns();
    } catch (err) {
      addToast(
        err instanceof Error
          ? err.message
          : 'Run phase6b_marg_daily_sync_and_expiry.sql in Supabase first.',
        'error',
      );
    } finally {
      setIsCommitting(false);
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

  const todayIso = new Date().toISOString().slice(0, 10);
  const latestRunFor = (type: SyncTabId) => syncRuns.find((r) => r.sync_type === type);

  return (
    <div className="space-y-5 pb-12">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-foreground tracking-tight">
            Marg Daily Sync Hub
          </h1>
          <p className="text-xs text-muted-foreground">
            Upload daily Sale Register, Closing Stock &amp; Batch/Expiry, and Receipt sheets with saved column templates &amp; duplicate protection.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadRuns()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-semibold hover:bg-muted cursor-pointer"
        >
          <RefreshCw className={`size-3.5 ${loadingRuns ? 'animate-spin' : ''}`} />
          Refresh History
        </button>
      </div>

      {/* Top Daily Sync Status Strip */}
      {lastReconciledCount > 0 && (
        <div className="rounded-xl border border-indigo-300 dark:border-indigo-700 bg-indigo-50/70 dark:bg-indigo-950/35 px-4 py-2.5 text-xs font-bold text-indigo-900 dark:text-indigo-200 flex items-center justify-between gap-3">
          <span>
            Anti-Double-Count Guard Active: Reconciled from CRM Proforma ({lastReconciledCount} provisional CRM sale{lastReconciledCount === 1 ? '' : 's'} upgraded with official Marg GST Bill No.)
          </span>
          <button
            type="button"
            onClick={() => setLastReconciledCount(0)}
            className="text-[11px] underline hover:opacity-80 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
        {SYNC_TABS.map((tab) => {
          const latest = latestRunFor(tab.id);
          const doneToday = latest && latest.sync_date === todayIso;
          const Icon = tab.icon;
          return (
            <div
              key={tab.id}
              onClick={() => resetUpload(tab.id)}
              className={`card-base p-4 cursor-pointer transition-colors ${
                activeTab === tab.id ? 'border-primary ring-1 ring-primary/30' : 'hover:bg-muted/30'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-2 text-xs font-bold text-foreground">
                  <Icon className="size-4 text-primary" />
                  {tab.label.replace(' Upload', '')}
                </span>
                {doneToday ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                    <CheckCircle2 className="size-3" /> Synced Today
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-300">
                    <Clock className="size-3" /> Pending Today
                  </span>
                )}
              </div>
              <p className="mt-2 text-[11px] text-muted-foreground">
                {latest
                  ? `Last: ${new Date(latest.created_at).toLocaleString('en-IN', {
                      day: '2-digit',
                      month: 'short',
                      hour: '2-digit',
                      minute: '2-digit',
                    })} · ${latest.inserted_rows + latest.updated_rows} synced`
                  : 'No daily upload recorded yet'}
              </p>
            </div>
          );
        })}
      </div>

      {/* Upload & Mapping Card */}
      <div className="card-base overflow-hidden">
        <div className="border-b border-border flex flex-wrap items-center gap-1 px-3 pt-2 bg-muted/25">
          {SYNC_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => resetUpload(t.id)}
              className={`px-3.5 py-2.5 text-xs font-bold border-b-2 transition-colors cursor-pointer ${
                activeTab === t.id
                  ? 'border-primary text-primary'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border-2 border-dashed border-border bg-muted/20 p-5">
            <div className="space-y-1">
              <p className="text-sm font-bold text-foreground">
                {fileName ? `Loaded: ${fileName} (${rows.length} rows)` : `Upload Marg ${SYNC_TABS.find((t) => t.id === activeTab)?.label}`}
              </p>
              <p className="text-xs text-muted-foreground">
                Accepts CSV / TSV exported from Marg ERP. Saved column templates auto-map headers for repeat daily uploads.
              </p>
            </div>
            <label className="inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-xs font-bold text-primary-foreground hover:bg-primary-hover cursor-pointer">
              <Upload className="size-4" />
              Choose File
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

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-muted/30 p-3.5 text-xs">
                <div className="flex flex-wrap items-center gap-3 font-bold">
                  <span className="text-foreground">Total: {previewStats.total}</span>
                  <span className="text-emerald-700 dark:text-emerald-300">
                    Matched: {previewStats.matched}
                  </span>
                  <span className="text-amber-700 dark:text-amber-300">
                    Unmatched: {previewStats.unmatched}
                  </span>
                  {activeTab === 'SALE_REGISTER' && previewStats.provisionalReconcileCount > 0 && (
                    <span className="rounded-full bg-indigo-500/15 border border-indigo-400/40 px-2.5 py-0.5 text-indigo-700 dark:text-indigo-300">
                      Reconciled from CRM Proforma: {previewStats.provisionalReconcileCount}
                    </span>
                  )}
                  {activeTab === 'STOCK_AND_BATCH' && previewStats.nearExpiryCount > 0 && (
                    <span className="rounded-full bg-rose-500/15 px-2.5 py-0.5 text-rose-700 dark:text-rose-300">
                      Near-Expiry (&lt;180d): {previewStats.nearExpiryCount}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-3">
                  <label className="inline-flex items-center gap-1.5 font-semibold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={saveMapping}
                      onChange={(e) => setSaveMapping(e.target.checked)}
                    />
                    Save Mapping for Future Uploads
                  </label>
                  <button
                    type="button"
                    disabled={isCommitting || previewStats.matched === 0}
                    onClick={() => void handleCommitSync()}
                    className="rounded-xl bg-emerald-600 px-4 py-2 font-bold text-white hover:bg-emerald-700 cursor-pointer disabled:opacity-50"
                  >
                    {isCommitting ? 'Syncing...' : 'Commit Sync'}
                  </button>
                </div>
              </div>

              {previewStats.unmatchedNames.length > 0 && (
                <div className="rounded-xl border border-amber-500/35 bg-amber-50/50 dark:bg-amber-950/20 p-3.5 space-y-2 text-xs">
                  <p className="font-bold text-amber-800 dark:text-amber-200">
                    Map Unmatched {activeTab === 'STOCK_AND_BATCH' ? 'Products' : 'Parties'} ({previewStats.unmatchedNames.length})
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-48 overflow-y-auto">
                    {previewStats.unmatchedNames.map((nm) => (
                      <div key={nm} className="flex items-center gap-2">
                        <span className="truncate font-semibold w-1/2">{nm}</span>
                        {activeTab === 'STOCK_AND_BATCH' ? (
                          <select
                            value={manualProductMap[nm.toLowerCase()] || ''}
                            onChange={(e) =>
                              setManualProductMap((prev) => ({
                                ...prev,
                                [nm.toLowerCase()]: e.target.value,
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
                            value={manualPartyMap[nm.toLowerCase()] || ''}
                            onChange={(e) =>
                              setManualPartyMap((prev) => ({
                                ...prev,
                                [nm.toLowerCase()]: e.target.value,
                              }))
                            }
                            className="flex-1 rounded border border-input bg-background px-2 py-1 text-[11px]"
                          >
                            <option value="">Select CRM Client...</option>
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
            </div>
          )}
        </div>
      </div>

      {/* Bottom Panel: Daily Sync History & Unmatched Audit Log */}
      <div className="card-base overflow-hidden">
        <div className="px-4 py-3 border-b border-border flex items-center gap-2">
          <History className="size-4 text-primary" />
          <h2 className="text-sm font-bold text-foreground">
            Daily Sync History &amp; Unmatched Audit Log
          </h2>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-muted/50 text-muted-foreground border-b border-border">
              <tr>
                <th className="px-4 py-2.5 text-left font-bold">Date &amp; Time</th>
                <th className="px-3 py-2.5 text-left font-bold">Sync Type</th>
                <th className="px-3 py-2.5 text-left font-bold">File Name</th>
                <th className="px-3 py-2.5 text-left font-bold">Inserted / Updated / Unmatched</th>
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
                        {run.updated_rows} upd
                      </span>{' '}
                      /{' '}
                      <span className="text-amber-700 dark:text-amber-300 font-bold">
                        {run.unmatched_rows} unmatched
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
                          View Unmatched Rows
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

      {/* Unmatched Rows Drawer */}
      {unmatchedDrawerRun && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/55">
          <div className="w-full max-w-md h-full bg-card border-l border-border shadow-2xl flex flex-col">
            <div className="px-4 py-3 border-b border-border flex items-center justify-between">
              <h3 className="text-sm font-bold text-foreground">
                Unmatched Rows — {unmatchedDrawerRun.file_name}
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
