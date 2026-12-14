import type { Customer, Invoice, InvoiceSourceTag } from '../types';
import { formatINR } from './currencyFormat';
import type { PartnerLedgerSnapshot } from './partnerLedger';

export interface StoredInvoiceMeta {
  customerId: string;
  invoiceNo: string;
  taxableAmount?: number;
  gstAmount?: number;
  creditDays?: number;
  dueDate?: string;
  division?: string;
  transportLr?: string;
  sourceTag: InvoiceSourceTag;
  updatedAt: string;
}

const STORAGE_KEY = 'madrosc_invoice_meta_v1';

function normalizeInvoiceNo(raw?: string | null): string {
  return (raw || '').trim().toUpperCase();
}

export function loadAllInvoiceMetadata(): Record<string, StoredInvoiceMeta> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, StoredInvoiceMeta>) : {};
  } catch {
    return {};
  }
}

export function buildInvoiceMetaKey(customerId: string, invoiceNo: string): string {
  return `${customerId}::${normalizeInvoiceNo(invoiceNo)}`;
}

export function getInvoiceMeta(
  invoice: Pick<Invoice, 'customerId' | 'invoiceNo' | 'taxableAmount' | 'gstAmount' | 'creditDays' | 'dueDate' | 'division' | 'transportLr' | 'sourceTag'>,
  cache?: Record<string, StoredInvoiceMeta>,
): StoredInvoiceMeta | null {
  const all = cache ?? loadAllInvoiceMetadata();
  const stored = all[buildInvoiceMetaKey(invoice.customerId, invoice.invoiceNo)];
  if (stored) {
    return {
      ...stored,
      taxableAmount: invoice.taxableAmount ?? stored.taxableAmount,
      gstAmount: invoice.gstAmount ?? stored.gstAmount,
      creditDays: invoice.creditDays ?? stored.creditDays,
      dueDate: invoice.dueDate ?? stored.dueDate,
      division: invoice.division ?? stored.division,
      transportLr: invoice.transportLr ?? stored.transportLr,
      sourceTag: invoice.sourceTag ?? stored.sourceTag,
    };
  }
  if (
    invoice.taxableAmount !== undefined ||
    invoice.gstAmount !== undefined ||
    invoice.creditDays !== undefined ||
    invoice.dueDate ||
    invoice.division ||
    invoice.transportLr ||
    invoice.sourceTag
  ) {
    return {
      customerId: invoice.customerId,
      invoiceNo: invoice.invoiceNo,
      taxableAmount: invoice.taxableAmount,
      gstAmount: invoice.gstAmount,
      creditDays: invoice.creditDays,
      dueDate: invoice.dueDate,
      division: invoice.division,
      transportLr: invoice.transportLr,
      sourceTag: invoice.sourceTag || (/^MANUAL/i.test(invoice.invoiceNo || '') ? 'Manual CRM Entry' : 'Marg ERP Import'),
      updatedAt: new Date().toISOString(),
    };
  }
  return null;
}

export function saveInvoiceMeta(entry: Omit<StoredInvoiceMeta, 'updatedAt'>): void {
  if (typeof window === 'undefined') return;
  try {
    const all = loadAllInvoiceMetadata();
    const key = buildInvoiceMetaKey(entry.customerId, entry.invoiceNo);
    all[key] = {
      ...entry,
      invoiceNo: entry.invoiceNo.trim(),
      updatedAt: new Date().toISOString(),
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
  } catch {
    // Ignore storage quota errors
  }
}

export function isDuplicateInvoiceNo(
  invoices: Pick<Invoice, 'customerId' | 'invoiceNo'>[],
  customerId: string,
  invoiceNo: string,
): Invoice | Pick<Invoice, 'customerId' | 'invoiceNo'> | undefined {
  const norm = normalizeInvoiceNo(invoiceNo);
  if (!norm) return undefined;
  return invoices.find(
    (inv) =>
      inv.customerId === customerId &&
      normalizeInvoiceNo(inv.invoiceNo) === norm,
  );
}

/**
 * Deduplicates incoming Marg ERP CSV invoice rows against existing CRM / Manual CRM Entry invoices
 * by normalized Invoice Number (+ optional customerId match).
 */
export function deduplicateImportedInvoices<
  T extends { customerId: string; invoiceNo: string },
>(existingInvoices: Pick<Invoice, 'customerId' | 'invoiceNo'>[], incoming: T[]): {
  uniqueRows: T[];
  skippedDuplicates: T[];
} {
  const existingKeys = new Set(
    existingInvoices.map((i) => buildInvoiceMetaKey(i.customerId, i.invoiceNo)),
  );
  const uniqueRows: T[] = [];
  const skippedDuplicates: T[] = [];

  for (const row of incoming) {
    const key = buildInvoiceMetaKey(row.customerId, row.invoiceNo);
    if (existingKeys.has(key)) {
      skippedDuplicates.push(row);
    } else {
      existingKeys.add(key);
      uniqueRows.push(row);
    }
  }
  return { uniqueRows, skippedDuplicates };
}

export function addDaysToIsoDate(dateStr: string, days: number): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr);
  const base = m
    ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
    : new Date(dateStr);
  if (Number.isNaN(base.getTime())) return '';
  base.setDate(base.getDate() + Math.max(0, Math.round(days)));
  const y = base.getFullYear();
  const mo = String(base.getMonth() + 1).padStart(2, '0');
  const d = String(base.getDate()).padStart(2, '0');
  return `${y}-${mo}-${d}`;
}

export function formatWhatsAppLedgerReminder(params: {
  customer: Customer;
  ledger: PartnerLedgerSnapshot | null;
  invoices: Invoice[];
  mode: 'overdue' | 'dispatch';
  preferredTransport?: string;
}): string {
  const { customer, ledger, invoices, mode, preferredTransport } = params;
  const metaMap = loadAllInvoiceMetadata();
  const recipient = customer.personName || customer.firmName;
  const firm = customer.firmName || customer.name;
  const outstanding = Math.max(0, Number(customer.outstandingBalance) || 0);

  if (mode === 'dispatch') {
    const sorted = [...invoices].sort(
      (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
    );
    const latestWithLr =
      sorted.find((inv) => Boolean(getInvoiceMeta(inv, metaMap)?.transportLr)) || sorted[0];

    if (!latestWithLr) {
      return `Namaste ${recipient} ji (${firm}),\nGreetings from Madrosc Pharma Chandigarh. Please let us know your upcoming requirement so we can schedule today's dispatch via ${preferredTransport || 'your preferred transporter'}.`;
    }

    const meta = getInvoiceMeta(latestWithLr, metaMap);
    const lrText = meta?.transportLr || 'Pending LR update';
    const transportText = preferredTransport || 'Transport Dispatch';
    const dueText = meta?.dueDate ? ` | Due Date: ${meta.dueDate}` : '';
    const divText = meta?.division ? ` (${meta.division})` : '';

    return [
      `Namaste ${recipient} ji (${firm}),`,
      ``,
      `*Madrosc Pharma Dispatch & LR Update*`,
      `• Invoice No: *${latestWithLr.invoiceNo}*${divText}`,
      `• Bill Date: ${latestWithLr.date.slice(0, 10)}${dueText}`,
      `• Invoice Value: *${formatINR(latestWithLr.totalAmount)}*`,
      `• Transporter / LR #: *${transportText} — ${lrText}*`,
      outstanding > 0 ? `• Current Net Ledger O/S: ${formatINR(outstanding)}` : `• Ledger Status: Nil Dues`,
      ``,
      `Kindly confirm safe receipt of consignment. Thank you for partnering with Madrosc Pharma!`,
    ].join('\n');
  }

  // Overdue / Ledger Reminder mode
  const unpaid = ledger?.unpaidBills || [];
  const overdueBills = unpaid.filter((b) => b.ageDays >= 30);
  const focusBills = (overdueBills.length > 0 ? overdueBills : unpaid).slice(0, 5);
  const overdueSum = overdueBills.reduce((s, b) => s + b.unpaidAmount, 0);

  if (focusBills.length === 0) {
    return [
      `Namaste ${recipient} ji (${firm}),`,
      ``,
      `*Madrosc Pharma Ledger Statement*`,
      outstanding > 0
        ? `• Current Pending Balance: *${formatINR(outstanding)}*`
        : `• Current Pending Balance: *₹0 (All Dues Cleared)*`,
      ``,
      outstanding > 0
        ? `Kindly process payment via NEFT/RTGS/UPI and share UTR reference for ledger reconciliation.`
        : `Thank you for timely settlements! Ready to book your next monopoly dispatch.`,
    ].join('\n');
  }

  const lines = focusBills.map((b) => {
    const meta = getInvoiceMeta({ customerId: customer.id, invoiceNo: b.invoiceNo }, metaMap);
    const lrSuffix = meta?.transportLr ? ` [LR: ${meta.transportLr}]` : '';
    return `• *${b.invoiceNo}* (${b.date}) — ${formatINR(b.unpaidAmount)} (${b.ageDays}d old)${lrSuffix}`;
  });

  return [
    `Namaste ${recipient} ji (${firm}),`,
    ``,
    `*Madrosc Pharma Payment & Ledger Reminder*`,
    ...lines,
    ``,
    overdueSum > 0
      ? `• 30d+ Overdue Total: *${formatINR(overdueSum)}*`
      : null,
    `• Net Ledger Outstanding: *${formatINR(outstanding || unpaid.reduce((s, b) => s + b.unpaidAmount, 0))}*`,
    ``,
    `Requesting gentle clearance today via NEFT/RTGS/UPI so future monopoly dispatches remain uninterrupted. Kindly share UTR # after transfer.`,
  ]
    .filter((l): l is string => l !== null)
    .join('\n');
}
