import type {
  Invoice,
  MargBatchReplaceScope,
  MargBatchSyncType,
  MargSyncBatch,
  Payment,
  Sale,
} from '../types';

export interface ParsedMargSaleRowInput {
  customerId: string;
  partyName: string;
  invoiceNo: string;
  date: string; // YYYY-MM-DD
  amount: number;
  productName?: string;
  productId?: string | null;
  packing?: string;
  qty?: number;
  freeQty?: number;
  rate?: number;
  gstPct?: number;
  batchNo?: string;
  expiryDate?: string;
}

export interface ParsedMargPaymentRowInput {
  customerId: string;
  partyName: string;
  voucherNo: string;
  date: string; // YYYY-MM-DD
  amount: number;
  mode?: string;
  utr?: string;
}

export interface MargPreflightImpact {
  syncType: MargBatchSyncType;
  replaceScope: MargBatchReplaceScope;
  dateFrom: string | null;
  dateTo: string | null;
  validSalesCount: number;
  validPaymentsCount: number;
  validSkuLineCount: number;
  invalidDateSkippedCount: number;
  unmatchedPartySkippedCount: number;
  hasLineItems: boolean;
  priorSalesToOverwriteCount: number;
  priorPaymentsToOverwriteCount: number;
  provisionalPiSalesToReplaceCount: number;
  preservedFutureProvisionalCount: number;
  preservedHistoricalSalesCount: number;
}

/**
 * Strictly parses Marg dates (`DD/MM/YYYY`, `DD-MM-YYYY`, `MM/YY`, ISO `YYYY-MM-DD`, or Excel serial)
 * with calendar-bounds verification so invalid dates like `32/13/2026` return null.
 */
export function parseMargAuthorityDate(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;

  // Excel serial number support (days since 1899-12-30)
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 25000 && raw < 75000) {
    const utcMs = Date.UTC(1899, 11, 30) + Math.floor(raw) * 86_400_000;
    const d = new Date(utcMs);
    if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10);
  }

  const s = String(raw).trim();
  if (!s) return null;

  // ISO YYYY-MM-DD
  const isoMatch = s.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})(?:$|T|\s)/);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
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

  // DD/MM/YYYY or DD-MM-YY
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

  // MM/YY or MM-YYYY (typically batch expiry)
  const mmYy = s.match(/^(\d{1,2})[\/\-](\d{2}|\d{4})$/);
  if (mmYy) {
    const month = Number(mmYy[1]);
    let year = Number(mmYy[2]);
    if (month < 1 || month > 12) return null;
    if (year < 100) year += 2000;
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    return `${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
  }

  // Numeric Excel serial passed as string
  if (/^\d{5}$/.test(s)) {
    const serial = Number(s);
    if (serial > 25000 && serial < 75000) {
      const utcMs = Date.UTC(1899, 11, 30) + serial * 86_400_000;
      return new Date(utcMs).toISOString().slice(0, 10);
    }
  }

  return null;
}

export function isRowProvisional(row: {
  isProvisional?: boolean;
  isProvisionalCrmSale?: boolean;
  dataSource?: string | null;
}): boolean {
  return Boolean(
    row.isProvisional ||
      row.isProvisionalCrmSale ||
      row.dataSource === 'proforma_conversion',
  );
}

export function isRowSuperseded(row: {
  isSuperseded?: boolean;
  reconciliationSource?: string | null;
}): boolean {
  return Boolean(row.isSuperseded || row.reconciliationSource === 'SUPERSEDED_BY_MARG');
}

export function computeDateWindowBounds(dates: string[]): {
  dateFrom: string | null;
  dateTo: string | null;
} {
  const valid = dates.map((d) => d.slice(0, 10)).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
  if (valid.length === 0) return { dateFrom: null, dateTo: null };
  return { dateFrom: valid[0], dateTo: valid[valid.length - 1] };
}

/**
 * Pure simulation & pre-flight impact analyzer matching `public.supersede_before_marg_upload`
 * byte-for-byte so Demo Mode, Pre-Flight UI preview, and unit tests stay 100% consistent with SQL.
 */
export function computeMargPreflightImpact(params: {
  syncType: MargBatchSyncType;
  replaceScope: MargBatchReplaceScope;
  validSalesRows: ParsedMargSaleRowInput[];
  validPaymentRows: ParsedMargPaymentRowInput[];
  invalidDateSkippedCount: number;
  unmatchedPartySkippedCount: number;
  hasLineItems: boolean;
  existingInvoices: Invoice[];
  existingSales: Sale[];
  existingPayments: Payment[];
}): MargPreflightImpact {
  const {
    syncType,
    replaceScope,
    validSalesRows,
    validPaymentRows,
    invalidDateSkippedCount,
    unmatchedPartySkippedCount,
    hasLineItems,
    existingInvoices,
    existingSales,
    existingPayments,
  } = params;

  const dates = [
    ...validSalesRows.map((r) => r.date),
    ...validPaymentRows.map((r) => r.date),
  ];
  const { dateFrom, dateTo } = computeDateWindowBounds(dates);

  const distinctInvoiceKeys = new Set(
    validSalesRows.map((r) => `${r.customerId}|${r.invoiceNo.trim().toUpperCase()}|${r.date}`),
  );

  const activeInvoices = existingInvoices.filter((i) => !isRowSuperseded(i) && !i.isDemo);
  const activeSales = existingSales.filter((s) => !isRowSuperseded(s));
  const activePayments = existingPayments.filter((p) => !isRowSuperseded(p) && !p.isDemo);

  const inSalesScope = (dateIso: string, prov: boolean): boolean => {
    if (syncType !== 'sales' && syncType !== 'item_sales' && syncType !== 'combined') return false;
    if (replaceScope === 'all_history') return true;
    if (!dateFrom || !dateTo) return false;
    const d = dateIso.slice(0, 10);
    return (d >= dateFrom && d <= dateTo) || (prov && d <= dateTo);
  };

  const inPaymentsScope = (dateIso: string, prov: boolean): boolean => {
    if (syncType !== 'payments' && syncType !== 'combined') return false;
    if (replaceScope === 'all_history') return true;
    if (!dateFrom || !dateTo) return false;
    const d = dateIso.slice(0, 10);
    return (d >= dateFrom && d <= dateTo) || (prov && d <= dateTo);
  };

  let priorInvoicesToOverwrite = 0;
  let provisionalInvToReplace = 0;
  let preservedFutureProvisional = 0;
  let preservedHistorical = 0;

  for (const inv of activeInvoices) {
    const prov = isRowProvisional(inv);
    if (inSalesScope(inv.date, prov)) {
      priorInvoicesToOverwrite += 1;
      if (prov) provisionalInvToReplace += 1;
    } else if (syncType === 'sales' || syncType === 'item_sales' || syncType === 'combined') {
      if (prov && dateTo && inv.date.slice(0, 10) > dateTo) {
        preservedFutureProvisional += 1;
      } else {
        preservedHistorical += 1;
      }
    }
  }

  let priorSalesToOverwrite = 0;
  let provisionalSalesToReplace = 0;
  for (const s of activeSales) {
    const prov = isRowProvisional(s);
    if (inSalesScope(s.date, prov)) {
      priorSalesToOverwrite += 1;
      if (prov) provisionalSalesToReplace += 1;
    }
  }

  let priorPaymentsToOverwrite = 0;
  for (const p of activePayments) {
    const prov = isRowProvisional(p);
    if (inPaymentsScope(p.date, prov)) {
      priorPaymentsToOverwrite += 1;
    }
  }

  return {
    syncType,
    replaceScope,
    dateFrom,
    dateTo,
    validSalesCount: distinctInvoiceKeys.size,
    validPaymentsCount: validPaymentRows.length,
    validSkuLineCount: hasLineItems ? validSalesRows.length : 0,
    invalidDateSkippedCount,
    unmatchedPartySkippedCount,
    hasLineItems,
    priorSalesToOverwriteCount: Math.max(priorInvoicesToOverwrite, priorSalesToOverwrite),
    priorPaymentsToOverwriteCount: priorPaymentsToOverwrite,
    provisionalPiSalesToReplaceCount: Math.max(provisionalInvToReplace, provisionalSalesToReplace),
    preservedFutureProvisionalCount: preservedFutureProvisional,
    preservedHistoricalSalesCount: preservedHistorical,
  };
}

/**
 * Pure simulation of soft-supersede + Marg insert + batch rollback for offline verification & Demo Mode.
 */
export function applyMargBatchTransitionLocal(params: {
  batch: MargSyncBatch;
  newInvoices: Invoice[];
  newPayments: Payment[];
  existingInvoices: Invoice[];
  existingSales: Sale[];
  existingPayments: Payment[];
  hasLineItems: boolean;
}): {
  invoices: Invoice[];
  sales: Sale[];
  payments: Payment[];
  batch: MargSyncBatch;
} {
  const {
    batch,
    newInvoices,
    newPayments,
    existingInvoices,
    existingSales,
    existingPayments,
    hasLineItems,
  } = params;
  const nowIso = new Date().toISOString();
  const includeSales = batch.syncType === 'sales' || batch.syncType === 'item_sales' || batch.syncType === 'combined';
  const includePayments = batch.syncType === 'payments' || batch.syncType === 'combined';

  const shouldSupersedeRow = (dateStr: string, prov: boolean): boolean => {
    if (batch.replaceScope === 'all_history') return true;
    if (!batch.dateFrom || !batch.dateTo) return false;
    const d = dateStr.slice(0, 10);
    return (d >= batch.dateFrom && d <= batch.dateTo) || (prov && d <= batch.dateTo);
  };

  let supInv = 0;
  let supSales = 0;
  let supPay = 0;
  let supProv = 0;

  const updatedInvoices: Invoice[] = existingInvoices.map((inv) => {
    if (!includeSales || isRowSuperseded(inv)) return inv;
    const prov = isRowProvisional(inv);
    if (!shouldSupersedeRow(inv.date, prov)) return inv;
    supInv += 1;
    if (prov) supProv += 1;
    return {
      ...inv,
      isSuperseded: true,
      supersededByBatchId: batch.id,
      supersededAt: nowIso,
      reconciliationSource: 'SUPERSEDED_BY_MARG',
      lineItems: (inv.lineItems || []).map((li) =>
        hasLineItems || li.dataSource !== 'proforma_conversion'
          ? { ...li, isSuperseded: true, supersededByBatchId: batch.id, supersededAt: nowIso }
          : { ...li, skuSource: 'proforma_reference' },
      ),
    };
  });

  const updatedSales: Sale[] = existingSales.map((s) => {
    if (!includeSales || isRowSuperseded(s)) return s;
    const prov = isRowProvisional(s);
    if (!shouldSupersedeRow(s.date, prov)) return s;
    supSales += 1;
    return {
      ...s,
      isSuperseded: true,
      supersededByBatchId: batch.id,
      supersededAt: nowIso,
    };
  });

  const updatedPayments: Payment[] = existingPayments.map((p) => {
    if (!includePayments || isRowSuperseded(p)) return p;
    const prov = isRowProvisional(p);
    if (!shouldSupersedeRow(p.date, prov)) return p;
    supPay += 1;
    return {
      ...p,
      isSuperseded: true,
      supersededByBatchId: batch.id,
      supersededAt: nowIso,
      reconciliationSource: 'SUPERSEDED_BY_MARG',
    };
  });

  const addedSales: Sale[] = newInvoices.map((inv) => ({
    id: `sale-${inv.id}`,
    customerId: inv.customerId,
    amount: inv.totalAmount,
    date: inv.date,
    dataSource: 'marg_erp',
    isProvisional: false,
    isSuperseded: false,
    syncBatchId: batch.id,
  }));

  return {
    invoices: [...newInvoices, ...updatedInvoices],
    sales: [...addedSales, ...updatedSales],
    payments: [...newPayments, ...updatedPayments],
    batch: {
      ...batch,
      insertedCount: newInvoices.length + newPayments.length,
      supersededSalesCount: Math.max(supInv, supSales),
      supersededPaymentsCount: supPay,
      supersededProvisionalCount: supProv,
      status: 'completed',
    },
  };
}

export function rollbackMargBatchLocal(params: {
  batchId: string;
  invoices: Invoice[];
  sales: Sale[];
  payments: Payment[];
}): {
  invoices: Invoice[];
  sales: Sale[];
  payments: Payment[];
} {
  const { batchId, invoices, sales, payments } = params;
  const nowIso = new Date().toISOString();

  return {
    invoices: invoices.map((inv) => {
      if (inv.syncBatchId === batchId) {
        return {
          ...inv,
          isSuperseded: true,
          supersededByBatchId: batchId,
          supersededAt: nowIso,
          reconciliationSource: 'SUPERSEDED_BY_MARG',
        };
      }
      if (inv.supersededByBatchId === batchId) {
        return {
          ...inv,
          isSuperseded: false,
          supersededByBatchId: null,
          supersededAt: null,
          reconciliationSource:
            inv.dataSource === 'marg_erp'
              ? inv.margVoucherRef
                ? 'MARG_RECONCILED'
                : 'MARG_IMPORTED'
              : 'CRM',
          lineItems: (inv.lineItems || []).map((li) =>
            li.supersededByBatchId === batchId
              ? { ...li, isSuperseded: false, supersededByBatchId: null, supersededAt: null }
              : li,
          ),
        };
      }
      return inv;
    }),
    sales: sales.map((s) => {
      if (s.syncBatchId === batchId) {
        return { ...s, isSuperseded: true, supersededByBatchId: batchId, supersededAt: nowIso };
      }
      if (s.supersededByBatchId === batchId) {
        return { ...s, isSuperseded: false, supersededByBatchId: null, supersededAt: null };
      }
      return s;
    }),
    payments: payments.map((p) => {
      if (p.syncBatchId === batchId) {
        return {
          ...p,
          isSuperseded: true,
          supersededByBatchId: batchId,
          supersededAt: nowIso,
          reconciliationSource: 'SUPERSEDED_BY_MARG',
        };
      }
      if (p.supersededByBatchId === batchId) {
        return {
          ...p,
          isSuperseded: false,
          supersededByBatchId: null,
          supersededAt: null,
          reconciliationSource:
            p.dataSource === 'marg_erp'
              ? p.margVoucherRef
                ? 'MARG_RECONCILED'
                : 'MARG_IMPORTED'
              : 'CRM',
        };
      }
      return p;
    }),
  };
}
