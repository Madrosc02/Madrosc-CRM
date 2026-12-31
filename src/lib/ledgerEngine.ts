import type {
  Customer,
  DataAuthoritySource,
  Invoice,
  Payment,
  Sale,
} from '../types';

export type LedgerOriginKind = 'invoice' | 'sale-sync' | 'payment' | 'cn';
export type LedgerEntityType = 'invoice' | 'payment' | 'sale';

export interface UnifiedLedgerEntry {
  id: string;
  entityType: LedgerEntityType;
  entityId: string;
  date: string;
  voucherNo: string;
  type: 'Sale' | 'Payment' | 'Credit Note';
  particulars: string;
  debit: number;
  credit: number;
  runningBalance: number;
  source: string;
  sourceTag?: string;
  dataSource?: DataAuthoritySource;
  margVoucherRef?: string;
  syncBatchId?: string | null;
  originKind: LedgerOriginKind;
  isMargEntry: boolean;
  isSuperseded: boolean;
  isVoided: boolean;
  voidReason?: string | null;
  isProvisional?: boolean;
  sourceProformaId?: string | null;
  invoiceId?: string;
  invoiceRef?: Invoice;
  paymentRef?: Payment;
  saleRef?: Sale;
  creditDays?: number;
  dueDate?: string;
  division?: string;
  taxableAmount?: number;
  gstAmount?: number;
  paymentMode?: string;
  bankName?: string;
  utrReference?: string;
  fulfillmentStatus?: 'Marg Billed' | 'Packed' | 'LR Dispatched' | 'Delivered' | 'Claim Raised';
  gstDocUrl?: string;
  paymentProofUrl?: string;
  biltyUrl?: string;
  biltyLr?: string;
  notes?: string | null;
  editedAt?: string | null;
  editedBy?: string | null;
  editReason?: string | null;
  editCount?: number;
}

export interface BillSettlementStatus {
  entryId: string;
  voucherNo: string;
  date: string;
  dueDate: string;
  amount: number;
  paidAmount: number;
  unpaidAmount: number;
  ageDays: number;
  overdueDays: number;
  bucketKey: '0-30' | '31-60' | '61-90' | '90+';
  status: 'Settled' | 'Partial' | 'Unpaid';
  originKind: 'invoice' | 'sale-sync';
  isMargEntry: boolean;
}

export interface AgingBucketSummary {
  key: '0-30' | '31-60' | '61-90' | '90+';
  label: string;
  amount: number;
  billCount: number;
  barClass: string;
  textClass: string;
}

export interface LedgerDuplicateAnomaly {
  key: string;
  date: string;
  amount: number;
  entries: Array<{ id: string; voucherNo: string; source: string; type: string }>;
  reason: string;
}

export interface VarianceExplanation {
  ledgerClosingBalance: number;
  cachedOutstandingBalance: number;
  varianceAmount: number; // positive => ledger > cached, negative => cached > ledger
  exactMatchingEntries: Array<{
    id: string;
    voucherNo: string;
    date: string;
    amount: number;
    sourceLabel: string;
    originKind: LedgerOriginKind;
  }>;
  summary: string;
}

export interface PaymentReliabilityProfile {
  grade: 'A+' | 'A' | 'B' | 'C' | 'Watch' | 'New';
  avgPaymentDays: number | null;
  label: string;
  tone: 'emerald' | 'blue' | 'amber' | 'rose' | 'slate';
  collectionRatioPct: number;
}

export interface CanonicalLedgerResult {
  openingBalance: number;
  explicitOpeningBalanceBf: number;
  totalDebit: number;
  totalCredit: number;
  closingBalance: number;
  allTimeClosingBalance: number;
  cachedLiveBalance: number;
  balanceVariance: number;
  allRows: UnifiedLedgerEntry[];
  openBills: BillSettlementStatus[];
  settlementByEntryId: Record<string, BillSettlementStatus>;
  agingBuckets: AgingBucketSummary[];
  agingTotalBasis: number;
  invoiceCount: number;
  saleSyncCount: number;
  paymentCount: number;
  cnCount: number;
  withGstPdf: number;
  withBilty: number;
  supersededCount: number;
  voidedCount: number;
  duplicateAnomalies: LedgerDuplicateAnomaly[];
  varianceExplanation: VarianceExplanation | null;
  reliability: PaymentReliabilityProfile;
}

const DAY_MS = 86_400_000;

export function parseIsoDateLocal(iso?: string | null): Date {
  if (!iso) return new Date(NaN);
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return new Date(iso);
}

export function addDaysIso(iso: string, days: number): string {
  const dt = parseIsoDateLocal(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  dt.setDate(dt.getDate() + days);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

export function getIndianFyBounds(now: Date = new Date()): {
  from: string;
  to: string;
  label: string;
  startYear: number;
} {
  const year = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
  return {
    from: `${year}-04-01`,
    to: `${year + 1}-03-31`,
    label: `FY ${year}-${String(year + 1).slice(-2)}`,
    startYear: year,
  };
}

/**
 * Single authoritative detector for Marg-uploaded / Marg-locked entries.
 * Manual CRM entries return false and can be edited by approved Partner CRM users.
 * Marg entries return true and can ONLY be edited/voided by Admin.
 */
export function isMargUploadedInvoice(inv: Partial<Invoice>): boolean {
  const src = String(inv.reconciliationSource || 'CRM').toUpperCase();
  if (src === 'MARG_IMPORTED' || src === 'MARG_RECONCILED') return true;
  if (String(inv.sourceTag || '').toLowerCase().includes('marg')) return true;
  if (String(inv.margVoucherRef || '').trim().length > 0) return true;
  if (Boolean(inv.syncBatchId)) return true;
  return false;
}

export function isMargUploadedPayment(pay: Partial<Payment>): boolean {
  const src = String(pay.reconciliationSource || 'CRM').toUpperCase();
  if (src === 'MARG_IMPORTED' || src === 'MARG_RECONCILED') return true;
  if (String(pay.margVoucherRef || '').trim().length > 0) return true;
  if (Boolean(pay.syncBatchId)) return true;
  return false;
}

export function isMargUploadedSale(sale: Partial<Sale>): boolean {
  if (Boolean(sale.syncBatchId)) return true;
  const ds = String(sale.dataSource || '').toLowerCase();
  if (ds === 'manual_crm' || ds === 'proforma_conversion') return false;
  if (Boolean(sale.isProvisional) || Boolean(sale.isProvisionalCrmSale) || Boolean(sale.sourceProformaId)) {
    return false;
  }
  // Unlinked rows in public.sales display as "Marg Sync" and default to marg_erp -> Admin-only lock
  return true;
}

export function getLedgerEntryPermissions(params: {
  isMargEntry: boolean;
  isSuperseded: boolean;
  isAdmin: boolean;
  canEditManual: boolean;
}): {
  canEdit: boolean;
  canVoid: boolean;
  canRestore: boolean;
  lockReason: string | null;
} {
  const { isMargEntry, isSuperseded, isAdmin, canEditManual } = params;
  if (isSuperseded) {
    return {
      canEdit: false,
      canVoid: false,
      canRestore: isAdmin,
      lockReason: isAdmin
        ? 'Voided / superseded entry — Restore first to edit.'
        : 'Read-only archived entry (Admin can restore).',
    };
  }
  if (isMargEntry) {
    return {
      canEdit: isAdmin,
      canVoid: isAdmin,
      canRestore: false,
      lockReason: isAdmin ? null : 'Marg ERP uploaded entry — Admin only',
    };
  }
  return {
    canEdit: isAdmin || canEditManual,
    canVoid: isAdmin || canEditManual,
    canRestore: false,
    lockReason: isAdmin || canEditManual ? null : 'View-only role',
  };
}

/**
 * 1-to-1 consumed deduplication between invoices and sales rows.
 * Prevents dropping TWO legitimate identical-amount invoices in the same month,
 * while never double-counting a single invoice that also has a mirrored sales row.
 */
export function selectUnmatchedSalesForInvoices(
  activeInvoices: Invoice[],
  activeSales: Sale[],
): Sale[] {
  const remainingInvoices = activeInvoices
    .filter((i) => Number(i.totalAmount) > 0)
    .map((inv) => ({
      id: inv.id,
      date: (inv.date || '').slice(0, 10),
      month: (inv.date || '').slice(0, 7),
      amount: Number(inv.totalAmount) || 0,
      consumed: false,
    }));

  const unmatched: Sale[] = [];
  for (const s of activeSales) {
    const amt = Number(s.amount) || 0;
    const d = (s.date || '').slice(0, 10);
    if (!d || amt <= 0) continue;

    // 1. Explicit link match first
    if (s.linkedInvoiceId) {
      const linkedHit = remainingInvoices.find((i) => !i.consumed && i.id === s.linkedInvoiceId);
      if (linkedHit) {
        linkedHit.consumed = true;
        continue;
      }
      // If linked invoice was superseded/voided, still avoid double counting it
      if (activeInvoices.some((i) => i.id === s.linkedInvoiceId)) {
        continue;
      }
    }

    // 2. Exact date + amount match (preferred over month match)
    const exactHit = remainingInvoices.find(
      (i) => !i.consumed && i.date === d && Math.abs(i.amount - amt) < 1,
    );
    if (exactHit) {
      exactHit.consumed = true;
      continue;
    }

    // 3. Same month + amount match (1-to-1 consume so 2nd genuine identical bill survives!)
    const month = d.slice(0, 7);
    const monthHit = remainingInvoices.find(
      (i) => !i.consumed && i.month === month && Math.abs(i.amount - amt) < 1,
    );
    if (monthHit) {
      monthHit.consumed = true;
      continue;
    }

    unmatched.push(s);
  }
  return unmatched;
}

export function buildCanonicalPartyLedger(params: {
  customer: Customer;
  invoices: Invoice[];
  sales: Sale[];
  payments: Payment[];
  dateFrom: string;
  dateTo: string;
  showSuperseded?: boolean;
  fulfillmentOverrides?: Record<string, UnifiedLedgerEntry['fulfillmentStatus']>;
  now?: Date;
}): CanonicalLedgerResult {
  const {
    customer,
    invoices,
    sales,
    payments,
    dateFrom,
    dateTo,
    showSuperseded = false,
    fulfillmentOverrides = {},
    now = new Date(),
  } = params;

  const todayMs = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const activeInvoices = invoices.filter(
    (inv) => !inv.isSuperseded && inv.reconciliationSource !== 'SUPERSEDED_BY_MARG',
  );
  const activeSales = sales.filter((s) => !s.isSuperseded);
  const activeSaleIds = new Set(selectUnmatchedSalesForInvoices(activeInvoices, activeSales).map((s) => s.id));

  const combined: Array<Omit<UnifiedLedgerEntry, 'runningBalance'>> = [];

  for (const inv of invoices) {
    const isSup = Boolean(inv.isSuperseded) || inv.reconciliationSource === 'SUPERSEDED_BY_MARG';
    const isVoided = Boolean(inv.voidReason) || (Boolean(inv.isSuperseded) && inv.reconciliationSource !== 'SUPERSEDED_BY_MARG');
    const dateIso = (inv.date || '').slice(0, 10);
    const amt = Number(inv.totalAmount) || 0;
    const itemSummary = inv.lineItems?.length
      ? inv.lineItems.map((li) => `${li.brandName} ×${li.qty}`).slice(0, 2).join(', ')
      : inv.items?.length
        ? inv.items.map((i) => `${i.productName} ×${i.quantity}`).slice(0, 2).join(', ')
        : inv.division || 'GST Sales Invoice';
    const isMarg = isMargUploadedInvoice(inv);
    combined.push({
      id: `inv-${inv.id}`,
      entityType: 'invoice',
      entityId: inv.id,
      date: dateIso,
      voucherNo: inv.invoiceNo || inv.margVoucherRef || 'INV',
      type: 'Sale',
      particulars: itemSummary,
      debit: amt,
      credit: 0,
      source: inv.reconciliationSource || 'CRM',
      sourceTag: inv.sourceTag,
      dataSource: inv.dataSource,
      margVoucherRef: inv.margVoucherRef,
      syncBatchId: inv.syncBatchId,
      originKind: 'invoice',
      isMargEntry: isMarg,
      isSuperseded: isSup,
      isVoided,
      voidReason: inv.voidReason || null,
      isProvisional: Boolean(
        inv.isProvisional ||
          inv.isProvisionalCrmSale ||
          inv.dataSource === 'proforma_conversion',
      ),
      sourceProformaId: inv.sourceProformaId || null,
      invoiceId: inv.id,
      invoiceRef: inv,
      creditDays: inv.creditDays ?? 30,
      dueDate: inv.dueDate || (dateIso ? addDaysIso(dateIso, inv.creditDays ?? 30) : undefined),
      division: inv.division,
      taxableAmount: inv.taxableAmount,
      gstAmount: inv.gstAmount,
      fulfillmentStatus:
        fulfillmentOverrides[inv.id] ||
        (inv.fulfillmentStatus as UnifiedLedgerEntry['fulfillmentStatus']) ||
        'Marg Billed',
      gstDocUrl: inv.gstInvoiceFileUrl || inv.pdfUrl || undefined,
      biltyUrl: inv.biltyFileUrl || undefined,
      biltyLr: inv.biltyLrNumber || inv.transportLr || undefined,
      notes: inv.notes || null,
      editedAt: inv.editedAt || null,
      editedBy: inv.editedBy || null,
      editReason: inv.editReason || null,
      editCount: inv.editCount || 0,
    });
  }

  for (const s of sales) {
    const isSup = Boolean(s.isSuperseded);
    if (!isSup && !activeSaleIds.has(s.id)) continue; // Already represented 1-to-1 by an active invoice
    const dateIso = (s.date || '').slice(0, 10);
    const amt = Number(s.amount) || 0;
    if (!dateIso || amt <= 0) continue;
    const isVoided = Boolean(s.voidReason) || isSup;
    const isMarg = isMargUploadedSale(s);
    combined.push({
      id: `sale-${s.id}`,
      entityType: 'sale',
      entityId: s.id,
      date: dateIso,
      voucherNo: `SYN-${String(s.id).replace(/[^a-zA-Z0-9]/g, '').slice(-6).toUpperCase()}`,
      type: 'Sale',
      particulars: s.notes || (isMarg ? 'Billed Dispatch (Marg / Sales Sync)' : 'Manual Sales Entry'),
      debit: amt,
      credit: 0,
      source: isMarg ? 'SALES_SYNC' : 'CRM',
      dataSource: s.dataSource,
      syncBatchId: s.syncBatchId,
      originKind: 'sale-sync',
      isMargEntry: isMarg,
      isSuperseded: isSup,
      isVoided,
      voidReason: s.voidReason || null,
      isProvisional: Boolean(s.isProvisional || s.isProvisionalCrmSale || s.dataSource === 'proforma_conversion'),
      sourceProformaId: s.sourceProformaId || null,
      saleRef: s,
      creditDays: 30,
      dueDate: addDaysIso(dateIso, 30),
      notes: s.notes || null,
      editedAt: s.editedAt || null,
      editedBy: s.editedBy || null,
      editReason: s.editReason || null,
      editCount: s.editCount || 0,
    });
  }

  for (const pay of payments) {
    const isSup = Boolean(pay.isSuperseded) || pay.reconciliationSource === 'SUPERSEDED_BY_MARG';
    const isVoided = Boolean(pay.voidReason) || (Boolean(pay.isSuperseded) && pay.reconciliationSource !== 'SUPERSEDED_BY_MARG');
    const isCn = /credit\s*note/i.test(pay.paymentMode || '');
    const isMarg = isMargUploadedPayment(pay);
    combined.push({
      id: `pay-${pay.id}`,
      entityType: 'payment',
      entityId: pay.id,
      date: (pay.date || '').slice(0, 10),
      voucherNo: pay.utrReference || pay.referenceNo || pay.margVoucherRef || 'RCPT',
      type: isCn ? 'Credit Note' : 'Payment',
      particulars: [pay.paymentMode, pay.bankName].filter(Boolean).join(' · ') || 'Payment Receipt',
      debit: 0,
      credit: Number(pay.amount) || 0,
      source: pay.reconciliationSource || 'CRM',
      dataSource: pay.dataSource,
      margVoucherRef: pay.margVoucherRef,
      syncBatchId: pay.syncBatchId,
      originKind: isCn ? 'cn' : 'payment',
      isMargEntry: isMarg,
      isSuperseded: isSup,
      isVoided,
      voidReason: pay.voidReason || null,
      paymentRef: pay,
      paymentMode: pay.paymentMode,
      bankName: pay.bankName,
      utrReference: pay.utrReference || pay.referenceNo,
      paymentProofUrl: pay.proofFileUrl || undefined,
      notes: pay.notes || null,
      editedAt: pay.editedAt || null,
      editedBy: pay.editedBy || null,
      editReason: pay.editReason || null,
      editCount: pay.editCount || 0,
    });
  }

  // Sort chronologically (Sales/Debits before Payments on same day for clean running balance)
  combined.sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      b.debit - a.debit ||
      a.voucherNo.localeCompare(b.voucherNo),
  );

  const explicitOpeningBalanceBf = Number(customer.openingBalanceBf) || 0;
  const openingDate = customer.openingBalanceDate ? customer.openingBalanceDate.slice(0, 10) : '1900-01-01';

  // All-time FIFO settlement across ALL active debits (both GST invoices AND Marg Sync sales!)
  const activeDebitsAsc = combined.filter((r) => !r.isSuperseded && r.debit > 0);
  const activeCreditsAsc = combined.filter((r) => !r.isSuperseded && r.credit > 0);

  let openingPoolRemaining = explicitOpeningBalanceBf > 0 ? explicitOpeningBalanceBf : 0;
  let payPoolIdx = 0;
  let payPoolRem = activeCreditsAsc[0]?.credit || 0;

  // Apply payments to explicit opening balance first (oldest due!)
  while (openingPoolRemaining > 0.01 && payPoolIdx < activeCreditsAsc.length) {
    const applied = Math.min(openingPoolRemaining, payPoolRem);
    openingPoolRemaining -= applied;
    payPoolRem -= applied;
    if (payPoolRem <= 0.01) {
      payPoolIdx += 1;
      payPoolRem = activeCreditsAsc[payPoolIdx]?.credit || 0;
    }
  }

  const settlementByEntryId: Record<string, BillSettlementStatus> = {};
  let weightedClearedDays = 0;
  let totalClearedAmt = 0;
  let weightedOpenDays = 0;
  let totalOpenAmt = 0;

  const agingBuckets: AgingBucketSummary[] = [
    { key: '0-30', label: '0–30d', amount: 0, billCount: 0, barClass: 'bg-emerald-500', textClass: 'text-emerald-700 dark:text-emerald-400' },
    { key: '31-60', label: '31–60d', amount: 0, billCount: 0, barClass: 'bg-amber-400', textClass: 'text-amber-700 dark:text-amber-400' },
    { key: '61-90', label: '61–90d', amount: 0, billCount: 0, barClass: 'bg-orange-500', textClass: 'text-orange-700 dark:text-orange-400' },
    { key: '90+', label: '90d+', amount: 0, billCount: 0, barClass: 'bg-rose-600', textClass: 'text-rose-700 dark:text-rose-400' },
  ];

  const openBills: BillSettlementStatus[] = [];

  for (const bill of activeDebitsAsc) {
    const billMs = parseIsoDateLocal(bill.date).getTime();
    let rem = bill.debit;
    let paid = 0;
    while (rem > 0.01 && payPoolIdx < activeCreditsAsc.length) {
      const pay = activeCreditsAsc[payPoolIdx];
      const payMs = parseIsoDateLocal(pay.date).getTime();
      const applied = Math.min(rem, payPoolRem);
      if (applied > 0 && !Number.isNaN(billMs) && !Number.isNaN(payMs)) {
        const dDiff = Math.max(0, Math.round((payMs - billMs) / DAY_MS));
        weightedClearedDays += dDiff * applied;
        totalClearedAmt += applied;
      }
      rem -= applied;
      paid += applied;
      payPoolRem -= applied;
      if (payPoolRem <= 0.01) {
        payPoolIdx += 1;
        payPoolRem = activeCreditsAsc[payPoolIdx]?.credit || 0;
      }
    }

    const unpaid = Math.max(0, Math.round(rem));
    const ageDays = Number.isNaN(billMs) ? 0 : Math.max(0, Math.floor((todayMs - billMs) / DAY_MS));
    const dueDate = bill.dueDate || addDaysIso(bill.date, bill.creditDays ?? 30);
    const dueMs = parseIsoDateLocal(dueDate).getTime();
    const overdueDays = Number.isNaN(dueMs) ? 0 : Math.max(0, Math.floor((todayMs - dueMs) / DAY_MS));
    const bucketKey: AgingBucketSummary['key'] =
      ageDays > 90 ? '90+' : ageDays > 60 ? '61-90' : ageDays > 30 ? '31-60' : '0-30';
    const status: BillSettlementStatus['status'] =
      unpaid <= 1 ? 'Settled' : paid > 1 ? 'Partial' : 'Unpaid';

    const detail: BillSettlementStatus = {
      entryId: bill.id,
      voucherNo: bill.voucherNo,
      date: bill.date,
      dueDate,
      amount: Math.round(bill.debit),
      paidAmount: Math.round(paid),
      unpaidAmount: unpaid,
      ageDays,
      overdueDays,
      bucketKey,
      status,
      originKind: bill.originKind === 'sale-sync' ? 'sale-sync' : 'invoice',
      isMargEntry: bill.isMargEntry,
    };
    settlementByEntryId[bill.id] = detail;

    if (unpaid > 1) {
      openBills.push(detail);
      weightedOpenDays += ageDays * unpaid;
      totalOpenAmt += unpaid;
      const bIdx = bucketKey === '0-30' ? 0 : bucketKey === '31-60' ? 1 : bucketKey === '61-90' ? 2 : 3;
      agingBuckets[bIdx].amount += unpaid;
      agingBuckets[bIdx].billCount += 1;
    }
  }

  // Unitemized Opening Balance b/f remainder ages in 90d+ bucket
  if (openingPoolRemaining > 1) {
    const opAmt = Math.round(openingPoolRemaining);
    agingBuckets[3].amount += opAmt;
    agingBuckets[3].billCount += 1;
    totalOpenAmt += opAmt;
    weightedOpenDays += 95 * opAmt;
  }

  const allTimeActiveDebit = activeDebitsAsc.reduce((s, r) => s + r.debit, 0);
  const allTimeActiveCredit = activeCreditsAsc.reduce((s, r) => s + r.credit, 0);
  const allTimeClosingBalance = Math.round((explicitOpeningBalanceBf + allTimeActiveDebit - allTimeActiveCredit) * 100) / 100;
  const cachedLiveBalance = Math.max(0, Math.round(Number(customer.outstandingBalance) || 0));
  const balanceVariance = Math.round(allTimeClosingBalance - cachedLiveBalance);

  // If the statement shows NO itemized bills/sales yet cached balance > 0, display cached balance in aging
  const agingTotalBasis =
    activeDebitsAsc.length === 0 && explicitOpeningBalanceBf === 0 && cachedLiveBalance > 0
      ? cachedLiveBalance
      : Math.max(0, Math.round(totalOpenAmt));

  if (activeDebitsAsc.length === 0 && explicitOpeningBalanceBf === 0 && cachedLiveBalance > 0) {
    const d = Math.max(0, Number(customer.daysSinceLastOrder) || 0);
    const idx = d > 90 ? 3 : d > 60 ? 2 : d > 30 ? 1 : 0;
    agingBuckets[idx].amount = cachedLiveBalance;
    agingBuckets[idx].billCount = 1;
  }

  // Period-filtered Opening Balance, Totals & Running Balance
  let openingBalance = explicitOpeningBalanceBf !== 0 && openingDate <= dateTo ? explicitOpeningBalanceBf : 0;
  for (const r of combined) {
    if (r.isSuperseded) continue;
    if (r.date < dateFrom) {
      openingBalance += r.debit - r.credit;
    }
  }

  let running = openingBalance;
  let totalDebit = 0;
  let totalCredit = 0;
  let invoiceCount = 0;
  let saleSyncCount = 0;
  let paymentCount = 0;
  let cnCount = 0;
  let withGstPdf = 0;
  let withBilty = 0;
  let supersededCount = 0;
  let voidedCount = 0;
  const allRows: UnifiedLedgerEntry[] = [];

  for (const r of combined) {
    if (r.date < dateFrom || r.date > dateTo) continue;
    if (r.isSuperseded) {
      supersededCount += 1;
      if (r.isVoided) voidedCount += 1;
      if (!showSuperseded) continue;
    } else {
      totalDebit += r.debit;
      totalCredit += r.credit;
      running += r.debit - r.credit;
      if (r.originKind === 'invoice') invoiceCount += 1;
      if (r.originKind === 'sale-sync') saleSyncCount += 1;
      if (r.originKind === 'payment') paymentCount += 1;
      if (r.originKind === 'cn') cnCount += 1;
      if (r.type === 'Sale' && r.gstDocUrl) withGstPdf += 1;
      if (r.type === 'Sale' && (r.biltyUrl || r.biltyLr)) withBilty += 1;
    }
    allRows.push({
      ...r,
      runningBalance: Math.round(running * 100) / 100,
    });
  }

  // Smart Duplicate / Double-Entry Anomaly Detector
  const dupGroups = new Map<string, UnifiedLedgerEntry[]>();
  for (const r of allRows) {
    if (r.isSuperseded) continue;
    const amtKey = Math.round(r.debit > 0 ? r.debit : r.credit);
    if (amtKey <= 0) continue;
    const k = `${r.type}|${r.date}|${amtKey}`;
    const list = dupGroups.get(k) || [];
    list.push(r);
    dupGroups.set(k, list);
  }
  const duplicateAnomalies: LedgerDuplicateAnomaly[] = [];
  for (const [key, list] of dupGroups.entries()) {
    if (list.length < 2) continue;
    const amt = Math.round(list[0].debit > 0 ? list[0].debit : list[0].credit);
    duplicateAnomalies.push({
      key,
      date: list[0].date,
      amount: amt,
      entries: list.map((e) => ({
        id: e.id,
        voucherNo: e.voucherNo,
        source: e.source,
        type: e.type,
      })),
      reason: `${list.length} active ${list[0].type.toLowerCase()} entries with identical date & amount`,
    });
  }

  // Smart Variance Root-Cause Explainer (pinpoints exact entry like SYN-9DA527 ₹84,000!)
  let varianceExplanation: VarianceExplanation | null = null;
  if (Math.abs(balanceVariance) > 1 && (allTimeActiveDebit > 0 || cachedLiveBalance > 0)) {
    const absVar = Math.abs(balanceVariance);
    const exactMatches = combined
      .filter((r) => !r.isSuperseded)
      .filter((r) => {
        const val = r.debit > 0 ? r.debit : r.credit;
        return Math.abs(val - absVar) <= 2;
      })
      .map((r) => ({
        id: r.id,
        voucherNo: r.voucherNo,
        date: r.date,
        amount: Math.round(r.debit > 0 ? r.debit : r.credit),
        sourceLabel:
          r.originKind === 'sale-sync'
            ? 'Marg Sync'
            : r.isMargEntry
              ? 'Marg Final'
              : 'CRM',
        originKind: r.originKind,
      }));

    let summary = '';
    if (exactMatches.length > 0) {
      const m = exactMatches[0];
      summary = `Exact match detected: ${m.voucherNo} (${m.date}, ${m.sourceLabel}, ₹${m.amount.toLocaleString('en-IN')}) explains the exact ₹${absVar.toLocaleString('en-IN')} gap between the Ledger Statement and the cached Party Master balance.`;
    } else if (balanceVariance > 0) {
      summary = `Ledger Statement is ₹${absVar.toLocaleString('en-IN')} higher than cached Party Master balance (likely sales sync entries not reflected in cached balance, or receipts settled directly in Marg ERP).`;
    } else {
      summary = `Cached Party Master balance is ₹${absVar.toLocaleString('en-IN')} higher than itemized ledger entries (likely pre-CRM Opening Balance b/f not entered yet).`;
    }

    varianceExplanation = {
      ledgerClosingBalance: Math.round(allTimeClosingBalance),
      cachedOutstandingBalance: cachedLiveBalance,
      varianceAmount: balanceVariance,
      exactMatchingEntries: exactMatches,
      summary,
    };
  }

  // Payment Reliability Grade
  const avgPaymentDays =
    totalClearedAmt > 0
      ? Math.round(weightedClearedDays / totalClearedAmt)
      : totalOpenAmt > 0
        ? Math.round(weightedOpenDays / totalOpenAmt)
        : null;
  const collectionRatioPct =
    allTimeActiveDebit > 0
      ? Math.min(100, Math.round((allTimeActiveCredit / allTimeActiveDebit) * 1000) / 10)
      : 0;

  let reliability: PaymentReliabilityProfile;
  if (allTimeActiveDebit <= 0) {
    reliability = { grade: 'New', avgPaymentDays: null, label: 'No Bills Yet', tone: 'slate', collectionRatioPct: 0 };
  } else if (avgPaymentDays !== null && avgPaymentDays <= 15 && openBills.every((b) => b.overdueDays === 0)) {
    reliability = { grade: 'A+', avgPaymentDays, label: `${avgPaymentDays}d avg · Prompt`, tone: 'emerald', collectionRatioPct };
  } else if (avgPaymentDays !== null && avgPaymentDays <= 30) {
    reliability = { grade: 'A', avgPaymentDays, label: `${avgPaymentDays}d avg · On Time`, tone: 'blue', collectionRatioPct };
  } else if (avgPaymentDays !== null && avgPaymentDays <= 45) {
    reliability = { grade: 'B', avgPaymentDays, label: `${avgPaymentDays}d avg · Mild Delay`, tone: 'amber', collectionRatioPct };
  } else if (avgPaymentDays !== null && avgPaymentDays <= 60) {
    reliability = { grade: 'C', avgPaymentDays, label: `${avgPaymentDays}d avg · Slow Payer`, tone: 'amber', collectionRatioPct };
  } else {
    reliability = { grade: 'Watch', avgPaymentDays, label: `${avgPaymentDays ?? '—'}d avg · High Risk`, tone: 'rose', collectionRatioPct };
  }

  return {
    openingBalance: Math.round(openingBalance * 100) / 100,
    explicitOpeningBalanceBf: Math.round(explicitOpeningBalanceBf * 100) / 100,
    totalDebit: Math.round(totalDebit * 100) / 100,
    totalCredit: Math.round(totalCredit * 100) / 100,
    closingBalance: Math.round(running * 100) / 100,
    allTimeClosingBalance,
    cachedLiveBalance,
    balanceVariance,
    allRows,
    openBills: openBills.sort((a, b) => a.date.localeCompare(b.date)),
    settlementByEntryId,
    agingBuckets: agingBuckets.map((b) => ({ ...b, amount: Math.round(b.amount) })),
    agingTotalBasis,
    invoiceCount,
    saleSyncCount,
    paymentCount,
    cnCount,
    withGstPdf,
    withBilty,
    supersededCount,
    voidedCount,
    duplicateAnomalies,
    varianceExplanation,
    reliability,
  };
}
