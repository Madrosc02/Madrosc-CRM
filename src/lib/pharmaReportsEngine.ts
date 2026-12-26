import { resolveMasterStateName } from '../data/indianStatesAndDistricts';
import type { Customer, Invoice, Payment, Product, Sale } from '../types';
import { buildReconciledOrders, parseLocalDate } from './analyticsHubEngine';
import { computeReceivablesAgingBuckets } from './commercialOverviewMetrics';
import { formatINR, formatLakhs } from './currencyFormat';
import { extractOwnerTag } from './pacingAndRouting';
import { extractPartnerMeta, getSanctionedCreditLimit } from './partnerMetadata';
import { getPcdUnitEconomics, loadPcdProductOverrides, resolvePcdGstPercentage } from './pcdUnitEconomics';
import { getExecutiveQuotas } from './workspace';

const DAY_MS = 1000 * 60 * 60 * 24;
const COMPANY_HOME_STATE_CODE = '04'; // Chandigarh (Madrosc Pharma HQ)

const STATE_GST_CODE_MAP: Record<string, string> = {
  'Jammu and Kashmir': '01',
  'Himachal Pradesh': '02',
  Punjab: '03',
  Chandigarh: '04',
  Uttarakhand: '05',
  Haryana: '06',
  Delhi: '07',
  Rajasthan: '08',
  'Uttar Pradesh': '09',
  Bihar: '10',
  Sikkim: '11',
  'Arunachal Pradesh': '12',
  Nagaland: '13',
  Manipur: '14',
  Mizoram: '15',
  Tripura: '16',
  Meghalaya: '17',
  Assam: '18',
  'West Bengal': '19',
  Jharkhand: '20',
  Odisha: '21',
  Chhattisgarh: '22',
  'Madhya Pradesh': '23',
  Gujarat: '24',
  'Dadra and Nagar Haveli and Daman and Diu': '26',
  Maharashtra: '27',
  Karnataka: '29',
  Goa: '30',
  Lakshadweep: '31',
  Kerala: '32',
  'Tamil Nadu': '33',
  Puducherry: '34',
  'Andaman and Nicobar Islands': '35',
  Telangana: '36',
  'Andhra Pradesh': '37',
  Ladakh: '38',
};

export function formatReportDate(iso?: string | null): string {
  if (!iso) return '—';
  const d = parseLocalDate(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(d);
}

export function escapeCsvCell(val: unknown): string {
  return `"${String(val ?? '').replace(/"/g, '""')}"`;
}

export function downloadExcelCsv(
  filename: string,
  headers: string[],
  rows: (string | number)[][],
): void {
  const csv = [
    headers.map((h) => escapeCsvCell(h)).join(','),
    ...rows.map((r) =>
      r.map((cell) => (typeof cell === 'number' ? cell : escapeCsvCell(cell))).join(','),
    ),
  ].join('\n');
  const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `${filename}_${new Date().toISOString().split('T')[0]}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export function openBrandedPrintDocument(params: {
  title: string;
  subtitle: string;
  scopeSummary: string;
  bodyHtml: string;
}): boolean {
  const printWin = window.open('', '_blank', 'width=1080,height=780');
  if (!printWin) return false;

  const esc = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  printWin.document.write(`<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>${esc(params.title)} — Madrosc Pharma</title>
    <style>
      * { box-sizing: border-box; }
      body { font-family: 'Segoe UI', system-ui, -apple-system, sans-serif; color: #0f172a; margin: 0; padding: 28px; font-size: 12px; line-height: 1.45; }
      .brand-bar { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 3px solid #1e3a8a; padding-bottom: 14px; margin-bottom: 18px; }
      .brand-title { font-size: 11px; font-weight: 800; letter-spacing: 0.1em; text-transform: uppercase; color: #1e3a8a; margin: 0 0 4px; }
      .doc-title { font-size: 20px; font-weight: 800; margin: 0; color: #0f172a; }
      .doc-sub { font-size: 12px; color: #475569; margin: 3px 0 0; }
      .scope-box { text-align: right; font-size: 11px; color: #334155; }
      .kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; margin-bottom: 18px; }
      .kpi-card { border: 1px solid #cbd5e1; border-radius: 8px; padding: 10px 12px; background: #f8fafc; }
      .kpi-card small { display: block; font-size: 10px; font-weight: 700; text-transform: uppercase; color: #64748b; }
      .kpi-card strong { display: block; font-size: 15px; margin-top: 3px; font-variant-numeric: tabular-nums; }
      h3 { font-size: 13px; text-transform: uppercase; letter-spacing: 0.05em; color: #1e3a8a; margin: 20px 0 8px; border-bottom: 1px solid #e2e8f0; padding-bottom: 4px; }
      table { width: 100%; border-collapse: collapse; margin-bottom: 14px; font-size: 11px; }
      th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; }
      th { background: #f1f5f9; font-size: 10px; font-weight: 700; text-transform: uppercase; color: #334155; }
      .num { text-align: right; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-variant-numeric: tabular-nums; }
      .badge { display: inline-block; padding: 1px 6px; border-radius: 999px; font-size: 10px; font-weight: 700; }
      .badge-red { background: #fee2e2; color: #991b1b; }
      .badge-amber { background: #fef3c7; color: #92400e; }
      .badge-green { background: #d1fae5; color: #065f46; }
      .footer { margin-top: 24px; padding-top: 10px; border-top: 1px solid #cbd5e1; font-size: 10px; color: #64748b; display: flex; justify-content: space-between; }
      @media print { body { padding: 14px; } .no-break { break-inside: avoid; } }
    </style>
  </head>
  <body>
    <div class="brand-bar">
      <div>
        <p class="brand-title">MADROSC PHARMACEUTICALS · ENTERPRISE ERP REPORTING</p>
        <h1 class="doc-title">${esc(params.title)}</h1>
        <p class="doc-sub">${esc(params.subtitle)}</p>
      </div>
      <div class="scope-box">
        <div><strong>Scope:</strong> ${esc(params.scopeSummary)}</div>
        <div><strong>Generated:</strong> ${esc(new Date().toLocaleString('en-IN'))}</div>
      </div>
    </div>
    ${params.bodyHtml}
    <div class="footer">
      <span>Madrosc CRM · Statutory &amp; Commercial Audit Extract</span>
      <span>All amounts in Indian Rupees (INR)</span>
    </div>
    <script>window.onload = function() { window.print(); };</script>
  </body>
</html>`);
  printWin.document.close();
  return true;
}

export interface AccountingReconciliationSummary {
  openingBalance: number;
  totalRecordedSales: number;
  totalRecordedPayments: number;
  creditNotes: number;
  totalOutstanding: number;
  unloggedSettled: number;
  reconciledDifference: number;
  salesOrderCount: number;
  invoiceCount: number;
  paymentCount: number;
  creditNoteCount: number;
  collectionRatioPct: number;
}

export function computeAccountingReconciliation(params: {
  scopedCustomers: Customer[];
  sales: Sale[];
  invoices: Invoice[];
  payments: Payment[];
  startDate: Date;
  endDate: Date;
  now?: Date;
}): AccountingReconciliationSummary {
  const { scopedCustomers, sales, invoices, payments, startDate, endDate, now = new Date() } = params;
  const scopedIds = new Set(scopedCustomers.map((c) => c.id));
  const reconciledOrders = buildReconciledOrders(sales, invoices, scopedIds);

  let salesInRange = 0;
  let postEndSales = 0;
  let salesOrderCount = 0;

  for (const ord of reconciledOrders) {
    if (ord.dateObj >= startDate && ord.dateObj <= endDate) {
      salesInRange += Math.round(ord.amount);
      salesOrderCount += 1;
    } else if (ord.dateObj > endDate) {
      postEndSales += Math.round(ord.amount);
    }
  }

  // Reconcile current month MTD customer totals if current month is in range and lacks ledger lines
  const curMonthStart = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
  const curMonthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
  if (startDate <= curMonthEnd && endDate >= curMonthStart) {
    const ledgerByCustCurMonth = new Map<string, number>();
    for (const ord of reconciledOrders) {
      if (ord.dateObj >= curMonthStart && ord.dateObj <= curMonthEnd) {
        ledgerByCustCurMonth.set(
          ord.customerId,
          (ledgerByCustCurMonth.get(ord.customerId) || 0) + Math.round(ord.amount),
        );
      }
    }
    for (const cust of scopedCustomers) {
      const mtd = Math.round(Number(cust.salesThisMonth) || 0);
      const ledgerCur = ledgerByCustCurMonth.get(cust.id) || 0;
      if (ledgerCur === 0 && mtd > 0) {
        salesInRange += mtd;
        salesOrderCount += 1;
      }
    }
  }

  let invoicesInRangeCount = 0;
  let creditNotesInRange = 0;
  let postEndCreditNotes = 0;
  let creditNoteCount = 0;

  for (const inv of invoices) {
    if (!scopedIds.has(inv.customerId)) continue;
    const d = parseLocalDate(inv.date);
    if (Number.isNaN(d.getTime())) continue;
    const rawAmt = Math.round(Number(inv.totalAmount) || 0);
    const isCreditNote = rawAmt < 0 || /^cn[-/]/i.test(inv.invoiceNo || '');
    const cnVal = isCreditNote ? Math.abs(rawAmt) : 0;

    if (d >= startDate && d <= endDate) {
      if (isCreditNote) {
        creditNotesInRange += cnVal;
        creditNoteCount += 1;
      } else {
        invoicesInRangeCount += 1;
      }
    } else if (d > endDate && isCreditNote) {
      postEndCreditNotes += cnVal;
    }
  }

  let paymentsInRange = 0;
  let postEndPayments = 0;
  let paymentCount = 0;

  for (const pay of payments) {
    if (!scopedIds.has(pay.customerId)) continue;
    const d = parseLocalDate(pay.date);
    if (Number.isNaN(d.getTime())) continue;
    const amt = Math.round(Number(pay.amount) || 0);
    if (amt <= 0) continue;
    if (d >= startDate && d <= endDate) {
      paymentsInRange += amt;
      paymentCount += 1;
    } else if (d > endDate) {
      postEndPayments += amt;
    }
  }

  const liveOutstanding = scopedCustomers.reduce(
    (sum, c) => sum + Math.max(0, Math.round(Number(c.outstandingBalance) || 0)),
    0,
  );

  const todayEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
  const closingOutstanding =
    endDate >= todayEnd
      ? liveOutstanding
      : Math.max(0, liveOutstanding - postEndSales + postEndPayments + postEndCreditNotes);

  // Per-customer honest non-negative opening balance (never fabricate a fake negative aggregate!)
  const salesInByCust = new Map<string, number>();
  const postSalesByCust = new Map<string, number>();
  for (const ord of reconciledOrders) {
    if (ord.dateObj >= startDate && ord.dateObj <= endDate) {
      salesInByCust.set(ord.customerId, (salesInByCust.get(ord.customerId) || 0) + Math.round(ord.amount));
    } else if (ord.dateObj > endDate) {
      postSalesByCust.set(ord.customerId, (postSalesByCust.get(ord.customerId) || 0) + Math.round(ord.amount));
    }
  }
  if (startDate <= curMonthEnd && endDate >= curMonthStart) {
    const ledgerCurByCust = new Map<string, number>();
    for (const ord of reconciledOrders) {
      if (ord.dateObj >= curMonthStart && ord.dateObj <= curMonthEnd) {
        ledgerCurByCust.set(ord.customerId, (ledgerCurByCust.get(ord.customerId) || 0) + Math.round(ord.amount));
      }
    }
    for (const cust of scopedCustomers) {
      const mtd = Math.round(Number(cust.salesThisMonth) || 0);
      if ((ledgerCurByCust.get(cust.id) || 0) === 0 && mtd > 0) {
        salesInByCust.set(cust.id, (salesInByCust.get(cust.id) || 0) + mtd);
      }
    }
  }

  const payInByCust = new Map<string, number>();
  const postPayByCust = new Map<string, number>();
  for (const pay of payments) {
    if (!scopedIds.has(pay.customerId)) continue;
    const d = parseLocalDate(pay.date);
    const amt = Math.round(Number(pay.amount) || 0);
    if (Number.isNaN(d.getTime()) || amt <= 0) continue;
    if (d >= startDate && d <= endDate) payInByCust.set(pay.customerId, (payInByCust.get(pay.customerId) || 0) + amt);
    else if (d > endDate) postPayByCust.set(pay.customerId, (postPayByCust.get(pay.customerId) || 0) + amt);
  }

  const cnInByCust = new Map<string, number>();
  const postCnByCust = new Map<string, number>();
  for (const inv of invoices) {
    if (!scopedIds.has(inv.customerId)) continue;
    const rawAmt = Math.round(Number(inv.totalAmount) || 0);
    if (!(rawAmt < 0 || /^cn[-/]/i.test(inv.invoiceNo || ''))) continue;
    const d = parseLocalDate(inv.date);
    if (Number.isNaN(d.getTime())) continue;
    const cnVal = Math.abs(rawAmt);
    if (d >= startDate && d <= endDate) cnInByCust.set(inv.customerId, (cnInByCust.get(inv.customerId) || 0) + cnVal);
    else if (d > endDate) postCnByCust.set(inv.customerId, (postCnByCust.get(inv.customerId) || 0) + cnVal);
  }

  let openingBalance = 0;
  for (const cust of scopedCustomers) {
    const custLive = Math.max(0, Math.round(Number(cust.outstandingBalance) || 0));
    const custClosing =
      endDate >= todayEnd
        ? custLive
        : Math.max(0, custLive - (postSalesByCust.get(cust.id) || 0) + (postPayByCust.get(cust.id) || 0) + (postCnByCust.get(cust.id) || 0));
    const custOpen = Math.max(
      0,
      custClosing +
        (postSalesByCust.get(cust.id) || 0) -
        (postPayByCust.get(cust.id) || 0) -
        (postCnByCust.get(cust.id) || 0) +
        (payInByCust.get(cust.id) || 0) +
        (cnInByCust.get(cust.id) || 0) -
        (salesInByCust.get(cust.id) || 0),
    );
    openingBalance += custOpen;
  }

  const rawVariance =
    openingBalance + salesInRange - paymentsInRange - creditNotesInRange - closingOutstanding;
  const unloggedSettled = Math.max(0, rawVariance);
  const reconciledDifference = rawVariance;

  const collectiblePool = openingBalance + salesInRange;
  const collectionRatioPct =
    collectiblePool > 0 ? Math.round((paymentsInRange / collectiblePool) * 1000) / 10 : 0;

  return {
    openingBalance,
    totalRecordedSales: salesInRange,
    totalRecordedPayments: paymentsInRange,
    creditNotes: creditNotesInRange,
    totalOutstanding: closingOutstanding,
    unloggedSettled,
    reconciledDifference,
    salesOrderCount,
    invoiceCount: invoicesInRangeCount,
    paymentCount,
    creditNoteCount,
    collectionRatioPct,
  };
}

// 1. BRANDED PARTY STATEMENT OF ACCOUNT
export interface PartyStatementLine {
  id: string;
  date: string;
  refNo: string;
  type: 'Invoice' | 'Sale' | 'Payment' | 'Credit Note';
  narration: string;
  debit: number;
  credit: number;
  runningBalance: number;
}

export interface PartyStatementData {
  customer: Customer;
  firmName: string;
  gstin: string;
  dl20bNo: string;
  dl21bNo: string;
  dl20bExpiry: string;
  dl21bExpiry: string;
  state: string;
  district: string;
  executive: string;
  openingBalance: number;
  totalBilled: number;
  totalPaid: number;
  totalCreditNotes: number;
  closingBalance: number;
  lines: PartyStatementLine[];
}

export function buildPartyStatementData(params: {
  customer: Customer;
  sales: Sale[];
  invoices: Invoice[];
  payments: Payment[];
  startDate: Date;
  endDate: Date;
  now?: Date;
}): PartyStatementData {
  const { customer, sales, invoices, payments, startDate, endDate, now = new Date() } = params;
  const meta = extractPartnerMeta(customer);
  const custSet = new Set([customer.id]);
  const recon = computeAccountingReconciliation({
    scopedCustomers: [customer],
    sales,
    invoices,
    payments,
    startDate,
    endDate,
    now,
  });

  const custInvoices = invoices.filter((i) => i.customerId === customer.id);
  const custSales = sales.filter((s) => s.customerId === customer.id);
  const custPayments = payments.filter((p) => p.customerId === customer.id);

  // Use reconciled orders but prefer invoice reference numbers when an invoice matches
  const reconciledOrders = buildReconciledOrders(custSales, custInvoices, custSet);
  const rawEvents: Array<{
    id: string;
    date: string;
    ms: number;
    refNo: string;
    type: PartyStatementLine['type'];
    narration: string;
    debit: number;
    credit: number;
  }> = [];

  for (const inv of custInvoices) {
    const d = parseLocalDate(inv.date);
    if (Number.isNaN(d.getTime()) || d < startDate || d > endDate) continue;
    const amt = Math.round(Number(inv.totalAmount) || 0);
    const isCn = amt < 0 || /^cn[-/]/i.test(inv.invoiceNo || '');
    rawEvents.push({
      id: `inv-${inv.id}`,
      date: inv.date.slice(0, 10),
      ms: d.getTime(),
      refNo: inv.invoiceNo || inv.id,
      type: isCn ? 'Credit Note' : 'Invoice',
      narration: inv.items?.length
        ? `${inv.items.length} SKU(s) · ${inv.items.slice(0, 2).map((i) => i.productName).join(', ')}`
        : inv.division || 'Tax Invoice Billed',
      debit: isCn ? 0 : Math.abs(amt),
      credit: isCn ? Math.abs(amt) : 0,
    });
  }

  for (const ord of reconciledOrders) {
    if (ord.source !== 'sale') continue;
    if (ord.dateObj < startDate || ord.dateObj > endDate) continue;
    // Check if already represented by an uploaded invoice of matching amount & month/date
    const matchedInv = custInvoices.some((inv) => {
      const invDate = inv.date.slice(0, 10);
      return (
        Math.abs((Number(inv.totalAmount) || 0) - ord.amount) < 1 &&
        (invDate === ord.date || invDate.slice(0, 7) === ord.date.slice(0, 7))
      );
    });
    if (matchedInv) continue;
    rawEvents.push({
      id: ord.id,
      date: ord.date,
      ms: ord.dateObj.getTime(),
      refNo: ord.id.replace(/^sale-/, 'TXN-').slice(0, 14).toUpperCase(),
      type: 'Sale',
      narration: 'Recorded PCD Billing Dispatch',
      debit: Math.round(ord.amount),
      credit: 0,
    });
  }

  for (const pay of custPayments) {
    const d = parseLocalDate(pay.date);
    if (Number.isNaN(d.getTime()) || d < startDate || d > endDate) continue;
    const amt = Math.round(Number(pay.amount) || 0);
    if (amt <= 0) continue;
    rawEvents.push({
      id: `pay-${pay.id}`,
      date: pay.date.slice(0, 10),
      ms: d.getTime(),
      refNo: pay.referenceNo || `UTR-${pay.id.slice(-6).toUpperCase()}`,
      type: 'Payment',
      narration: `Received via ${pay.paymentMode || 'NEFT'}${pay.referenceNo ? ` · Ref ${pay.referenceNo}` : ''}`,
      debit: 0,
      credit: amt,
    });
  }

  rawEvents.sort((a, b) => a.ms - b.ms || (a.debit > 0 ? -1 : 1));

  let running = recon.openingBalance;
  const lines: PartyStatementLine[] = rawEvents.map((ev) => {
    running = running + ev.debit - ev.credit;
    return {
      id: ev.id,
      date: ev.date,
      refNo: ev.refNo,
      type: ev.type,
      narration: ev.narration,
      debit: ev.debit,
      credit: ev.credit,
      runningBalance: running,
    };
  });

  return {
    customer,
    firmName: customer.firmName || customer.name,
    gstin: meta.gstin || 'Unregistered / Pending',
    dl20bNo: meta.dl20bNo || 'On File',
    dl21bNo: meta.dl21bNo || 'On File',
    dl20bExpiry: meta.dl20bExpiry || '',
    dl21bExpiry: meta.dl21bExpiry || '',
    state: resolveMasterStateName(customer.state) || customer.state || '—',
    district: customer.district || '—',
    executive: meta.owner || 'Unassigned',
    openingBalance: recon.openingBalance,
    totalBilled: recon.totalRecordedSales,
    totalPaid: recon.totalRecordedPayments,
    totalCreditNotes: recon.creditNotes,
    closingBalance: recon.totalOutstanding,
    lines,
  };
}

// 2. GSTR-1 B2B & TABLE 12 HSN SUMMARY
export interface Gstr1B2BRow {
  customerId: string;
  partnerName: string;
  gstin: string;
  state: string;
  stateCode: string;
  supplyType: 'Intra-State' | 'Inter-State';
  invoiceCount: number;
  taxableValue: number;
  cgst: number;
  sgst: number;
  igst: number;
  totalTax: number;
  invoiceTotal: number;
}

export interface Gstr1HsnRow {
  hsnCode: string;
  description: string;
  gstRatePct: number;
  totalQty: number;
  taxableValue: number;
  cgst: number;
  sgst: number;
  igst: number;
  totalTax: number;
  totalValue: number;
}

export interface Gstr1DocSeriesRow {
  documentType: string;
  firstDocNo: string;
  lastDocNo: string;
  totalIssued: number;
  cancelledOrCreditNotes: number;
  netIssued: number;
}

export interface Gstr1ReportData {
  b2bRows: Gstr1B2BRow[];
  hsnRows: Gstr1HsnRow[];
  docSeriesRows: Gstr1DocSeriesRow[];
  totals: {
    invoiceCount: number;
    taxableValue: number;
    cgst: number;
    sgst: number;
    igst: number;
    totalTax: number;
    invoiceTotal: number;
  };
}

export function buildGstr1ReportData(params: {
  scopedCustomers: Customer[];
  invoices: Invoice[];
  products: Product[];
  startDate: Date;
  endDate: Date;
}): Gstr1ReportData {
  const { scopedCustomers, invoices, products, startDate, endDate } = params;
  const custById = new Map(scopedCustomers.map((c) => [c.id, c]));
  const prodByBrand = new Map(products.map((p) => [(p.brandName || '').trim().toLowerCase(), p]));

  const relevantInvoices = invoices
    .filter((inv) => {
      if (!custById.has(inv.customerId)) return false;
      const d = parseLocalDate(inv.date);
      return !Number.isNaN(d.getTime()) && d >= startDate && d <= endDate;
    })
    .sort((a, b) => parseLocalDate(a.date).getTime() - parseLocalDate(b.date).getTime());

  const b2bMap = new Map<string, Gstr1B2BRow>();
  const hsnMap = new Map<string, Gstr1HsnRow>();
  const regularDocNos: string[] = [];
  const creditNoteDocNos: string[] = [];

  for (const inv of relevantInvoices) {
    const cust = custById.get(inv.customerId)!;
    const meta = extractPartnerMeta(cust);
    const state = resolveMasterStateName(cust.state) || cust.state || 'Unknown';
    const gstin = meta.gstin || 'URD / Pending';
    const stateCode =
      /^[0-9]{2}/.test(gstin) ? gstin.slice(0, 2) : STATE_GST_CODE_MAP[state] || '99';
    const isIntra = stateCode === COMPANY_HOME_STATE_CODE;
    const rawTotal = Number(inv.totalAmount) || 0;

    if (rawTotal < 0 || /^cn[-/]/i.test(inv.invoiceNo || '')) {
      creditNoteDocNos.push(inv.invoiceNo || inv.id);
      continue;
    }
    regularDocNos.push(inv.invoiceNo || inv.id);

    // Derive taxable & GST split from explicit fields or line items (default 5% pharma or 18% nutra)
    let invTaxable = Number(inv.taxableAmount) || 0;
    let invTax = Number(inv.gstAmount) || 0;

    const items = inv.items || [];
    if (items.length > 0) {
      let computedTaxable = 0;
      let computedTax = 0;

      for (const item of items) {
        const prod = prodByBrand.get((item.productName || '').trim().toLowerCase());
        const gstRate = prod ? resolvePcdGstPercentage(prod) : 5;
        const hsn = (prod?.hsnCode || (gstRate === 18 ? '21069099' : '30049099')).slice(0, 4);
        const lineGross = Number(item.amount) || (Number(item.quantity) || 0) * (Number(item.rate) || 0);
        const lineTaxable = lineGross / (1 + gstRate / 100);
        const lineTax = lineGross - lineTaxable;

        computedTaxable += lineTaxable;
        computedTax += lineTax;

        const hsnKey = `${hsn}-${gstRate}`;
        const existingHsn = hsnMap.get(hsnKey) || {
          hsnCode: hsn,
          description:
            hsn === '2106'
              ? 'Nutraceuticals & Dietary Formulations'
              : 'Allopathic Medicaments & Formulations',
          gstRatePct: gstRate,
          totalQty: 0,
          taxableValue: 0,
          cgst: 0,
          sgst: 0,
          igst: 0,
          totalTax: 0,
          totalValue: 0,
        };
        existingHsn.totalQty += Number(item.quantity) || 0;
        existingHsn.taxableValue += lineTaxable;
        if (isIntra) {
          existingHsn.cgst += lineTax / 2;
          existingHsn.sgst += lineTax / 2;
        } else {
          existingHsn.igst += lineTax;
        }
        existingHsn.totalTax += lineTax;
        existingHsn.totalValue += lineGross;
        hsnMap.set(hsnKey, existingHsn);
      }

      if (invTaxable <= 0) invTaxable = computedTaxable;
      if (invTax <= 0) invTax = computedTax;
    } else {
      if (invTaxable <= 0) invTaxable = rawTotal / 1.05;
      if (invTax <= 0) invTax = rawTotal - invTaxable;
      const hsnKey = '3004-5';
      const existingHsn = hsnMap.get(hsnKey) || {
        hsnCode: '3004',
        description: 'Allopathic Medicaments & Formulations',
        gstRatePct: 5,
        totalQty: 0,
        taxableValue: 0,
        cgst: 0,
        sgst: 0,
        igst: 0,
        totalTax: 0,
        totalValue: 0,
      };
      existingHsn.taxableValue += invTaxable;
      if (isIntra) {
        existingHsn.cgst += invTax / 2;
        existingHsn.sgst += invTax / 2;
      } else {
        existingHsn.igst += invTax;
      }
      existingHsn.totalTax += invTax;
      existingHsn.totalValue += rawTotal;
      hsnMap.set(hsnKey, existingHsn);
    }

    const existingB2B = b2bMap.get(cust.id) || {
      customerId: cust.id,
      partnerName: cust.firmName || cust.name,
      gstin,
      state,
      stateCode,
      supplyType: isIntra ? 'Intra-State' : 'Inter-State',
      invoiceCount: 0,
      taxableValue: 0,
      cgst: 0,
      sgst: 0,
      igst: 0,
      totalTax: 0,
      invoiceTotal: 0,
    };

    existingB2B.invoiceCount += 1;
    existingB2B.taxableValue += invTaxable;
    if (isIntra) {
      existingB2B.cgst += invTax / 2;
      existingB2B.sgst += invTax / 2;
    } else {
      existingB2B.igst += invTax;
    }
    existingB2B.totalTax += invTax;
    existingB2B.invoiceTotal += rawTotal;
    b2bMap.set(cust.id, existingB2B);
  }

  const b2bRows = Array.from(b2bMap.values())
    .map((r) => ({
      ...r,
      taxableValue: Math.round(r.taxableValue),
      cgst: Math.round(r.cgst),
      sgst: Math.round(r.sgst),
      igst: Math.round(r.igst),
      totalTax: Math.round(r.totalTax),
      invoiceTotal: Math.round(r.invoiceTotal),
    }))
    .sort((a, b) => b.invoiceTotal - a.invoiceTotal);

  const hsnRows = Array.from(hsnMap.values())
    .map((r) => ({
      ...r,
      taxableValue: Math.round(r.taxableValue),
      cgst: Math.round(r.cgst),
      sgst: Math.round(r.sgst),
      igst: Math.round(r.igst),
      totalTax: Math.round(r.totalTax),
      totalValue: Math.round(r.totalValue),
    }))
    .sort((a, b) => b.totalValue - a.totalValue);

  const docSeriesRows: Gstr1DocSeriesRow[] = [
    {
      documentType: 'Invoices for outward supply (B2B)',
      firstDocNo: regularDocNos[0] || '—',
      lastDocNo: regularDocNos[regularDocNos.length - 1] || '—',
      totalIssued: regularDocNos.length,
      cancelledOrCreditNotes: 0,
      netIssued: regularDocNos.length,
    },
    {
      documentType: 'Credit Notes / Sales Returns',
      firstDocNo: creditNoteDocNos[0] || '—',
      lastDocNo: creditNoteDocNos[creditNoteDocNos.length - 1] || '—',
      totalIssued: creditNoteDocNos.length,
      cancelledOrCreditNotes: creditNoteDocNos.length,
      netIssued: creditNoteDocNos.length,
    },
  ];

  const totals = b2bRows.reduce(
    (acc, r) => {
      acc.invoiceCount += r.invoiceCount;
      acc.taxableValue += r.taxableValue;
      acc.cgst += r.cgst;
      acc.sgst += r.sgst;
      acc.igst += r.igst;
      acc.totalTax += r.totalTax;
      acc.invoiceTotal += r.invoiceTotal;
      return acc;
    },
    { invoiceCount: 0, taxableValue: 0, cgst: 0, sgst: 0, igst: 0, totalTax: 0, invoiceTotal: 0 },
  );

  return { b2bRows, hsnRows, docSeriesRows, totals };
}

// 3. OUTSTANDING RECEIVABLES & 30/60/90-DAY AGING REPORT
export interface AgingPartnerRow {
  customer: Customer;
  partnerName: string;
  contact: string;
  state: string;
  executive: string;
  creditLimit: number;
  outstanding: number;
  utilizationPct: number;
  bucket0_30: number;
  bucket31_60: number;
  bucket61_90: number;
  bucket90Plus: number;
  overdueTotal: number;
  oldestInvoiceNo: string;
  oldestAgeDays: number;
  whatsappReminderText: string;
}

export function buildAgingReportData(params: {
  scopedCustomers: Customer[];
  sales?: Sale[];
  invoices: Invoice[];
  payments: Payment[];
  cutoffEnd?: Date;
}): {
  rows: AgingPartnerRow[];
  bucketTotals: { d0_30: number; d31_60: number; d61_90: number; d90Plus: number; overdue31Plus: number; total: number };
} {
  const { scopedCustomers, sales = [], invoices, payments, cutoffEnd = new Date() } = params;
  const nowMs = cutoffEnd.getTime();
  const rows: AgingPartnerRow[] = [];

  for (const cust of scopedCustomers) {
    const outstanding = Math.max(0, Math.round(Number(cust.outstandingBalance) || 0));
    if (outstanding <= 0) continue;

    const creditLimit = getSanctionedCreditLimit(cust);
    const utilizationPct = creditLimit > 0 ? Math.round((outstanding / creditLimit) * 1000) / 10 : 0;
    const owner = extractOwnerTag(cust.tags) || 'Madrosc Team';

    const custInvoices = invoices
      .filter((i) => i.customerId === cust.id && Number(i.totalAmount) > 0)
      .map((i) => ({
        invoiceNo: i.invoiceNo,
        date: i.date,
        ms: parseLocalDate(i.date).getTime(),
        rem: Math.round(Number(i.totalAmount) || 0),
      }))
      .filter((i) => !Number.isNaN(i.ms))
      .sort((a, b) => a.ms - b.ms);

    let payPool = payments
      .filter((p) => p.customerId === cust.id && Number(p.amount) > 0)
      .reduce((s, p) => s + Math.round(Number(p.amount) || 0), 0);

    // FIFO settlement against oldest invoices
    for (const inv of custInvoices) {
      if (payPool <= 0) break;
      const used = Math.min(inv.rem, payPool);
      inv.rem -= used;
      payPool -= used;
    }

    const unpaid = custInvoices.filter((i) => i.rem > 0);
    const unpaidSum = unpaid.reduce((s, i) => s + i.rem, 0);

    let b0 = 0;
    let b31 = 0;
    let b61 = 0;
    let b90 = 0;
    let oldestInvoiceNo = '—';
    let oldestAgeDays = cust.daysSinceLastOrder || 0;

    if (unpaid.length > 0 && unpaidSum > 0) {
      const scale = outstanding / unpaidSum;
      for (const inv of unpaid) {
        const ageDays = Math.max(0, Math.floor((nowMs - inv.ms) / DAY_MS));
        const amt = Math.round(inv.rem * scale);
        if (ageDays > 90) b90 += amt;
        else if (ageDays > 60) b61 += amt;
        else if (ageDays > 30) b31 += amt;
        else b0 += amt;
      }
      oldestInvoiceNo = unpaid[0].invoiceNo || '—';
      oldestAgeDays = Math.max(0, Math.floor((nowMs - unpaid[0].ms) / DAY_MS));
    } else {
      // Fallback to Marg/CRM sales rows (FIFO newest-first against live outstanding!)
      const custSales = sales
        .filter((s) => s.customerId === cust.id && Number(s.amount) > 0)
        .map((s) => ({
          id: s.id,
          ms: parseLocalDate(s.date).getTime(),
          amt: Math.round(Number(s.amount) || 0),
        }))
        .filter((s) => !Number.isNaN(s.ms))
        .sort((a, b) => b.ms - a.ms);

      if (custSales.length > 0) {
        let rem = outstanding;
        for (const s of custSales) {
          if (rem <= 0) break;
          const alloc = Math.min(rem, s.amt);
          const ageDays = Math.max(0, Math.floor((nowMs - s.ms) / DAY_MS));
          if (ageDays > 90) b90 += alloc;
          else if (ageDays > 60) b61 += alloc;
          else if (ageDays > 30) b31 += alloc;
          else b0 += alloc;
          oldestAgeDays = Math.max(oldestAgeDays, ageDays);
          rem -= alloc;
        }
        if (rem > 0) b90 += rem;
      } else {
        const d = cust.daysSinceLastOrder || 0;
        if (d > 90) b90 = outstanding;
        else if (d > 60) b61 = outstanding;
        else if (d > 30) b31 = outstanding;
        else b0 = outstanding;
      }
    }

    // Reconcile rounding to exact outstanding
    const sumBuckets = b0 + b31 + b61 + b90;
    if (sumBuckets !== outstanding) {
      b0 = Math.max(0, b0 + (outstanding - sumBuckets));
    }

    const overdueTotal = b31 + b61 + b90;
    const whatsappReminderText = `Namaste ${cust.personName || cust.firmName}, gentle reminder from Madrosc Pharma (${owner}). Your total receivable is ${formatINR(outstanding)}${
      overdueTotal > 0 ? ` (${formatINR(overdueTotal)} overdue 30d+)` : ''
    }${oldestInvoiceNo !== '—' ? ` incl. Bill ${oldestInvoiceNo} (${oldestAgeDays}d)` : ''}. Kindly share NEFT/UPI UTR today to keep dispatches uninterrupted.`;

    rows.push({
      customer: cust,
      partnerName: cust.firmName || cust.name,
      contact: cust.contact || cust.phone || '',
      state: resolveMasterStateName(cust.state) || cust.state || '—',
      executive: owner,
      creditLimit,
      outstanding,
      utilizationPct,
      bucket0_30: b0,
      bucket31_60: b31,
      bucket61_90: b61,
      bucket90Plus: b90,
      overdueTotal,
      oldestInvoiceNo,
      oldestAgeDays,
      whatsappReminderText,
    });
  }

  rows.sort((a, b) => b.overdueTotal - a.overdueTotal || b.outstanding - a.outstanding);

  const bucketTotals = rows.reduce(
    (acc, r) => {
      acc.d0_30 += r.bucket0_30;
      acc.d31_60 += r.bucket31_60;
      acc.d61_90 += r.bucket61_90;
      acc.d90Plus += r.bucket90Plus;
      acc.overdue31Plus += r.overdueTotal;
      acc.total += r.outstanding;
      return acc;
    },
    { d0_30: 0, d31_60: 0, d61_90: 0, d90Plus: 0, overdue31Plus: 0, total: 0 },
  );

  return { rows, bucketTotals };
}

// 4. DRUG LICENSE (20B/21B) & e-WAY BILL (>₹50K) COMPLIANCE AUDIT
export interface DlComplianceRow {
  customerId: string;
  partnerName: string;
  state: string;
  executive: string;
  gstin: string;
  dl20bExpiry: string;
  dl21bExpiry: string;
  agreementStatus: string;
  severity: 'Critical' | 'Warning' | 'Compliant';
  issues: string[];
}

export interface EwayBillAuditRow {
  invoiceId: string;
  invoiceNo: string;
  date: string;
  partnerName: string;
  state: string;
  amount: number;
  transportLr: string;
  status: 'LR Recorded' | 'e-Way / LR Pending';
}

export function buildComplianceAuditData(params: {
  scopedCustomers: Customer[];
  invoices: Invoice[];
  startDate: Date;
  endDate: Date;
  now?: Date;
}): {
  dlRows: DlComplianceRow[];
  ewayRows: EwayBillAuditRow[];
  summary: { criticalDl: number; warningDl: number; ewayTotal: number; ewayPendingLr: number };
} {
  const { scopedCustomers, invoices, startDate, endDate, now = new Date() } = params;
  const todayMs = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const custById = new Map(scopedCustomers.map((c) => [c.id, c]));

  const dlRows: DlComplianceRow[] = scopedCustomers.map((cust) => {
    const meta = extractPartnerMeta(cust);
    const issues: string[] = [];
    let severity: DlComplianceRow['severity'] = 'Compliant';

    const checkDate = (iso: string, label: string) => {
      if (!iso) {
        issues.push(`${label} missing`);
        if (severity === 'Compliant') severity = 'Warning';
        return;
      }
      const d = parseLocalDate(iso);
      if (Number.isNaN(d.getTime())) return;
      const days = Math.ceil((d.getTime() - todayMs) / DAY_MS);
      if (days < 0) {
        issues.push(`${label} expired (${Math.abs(days)}d)`);
        severity = 'Critical';
      } else if (days <= 60) {
        issues.push(`${label} expires in ${days}d`);
        if (severity === 'Compliant') severity = 'Warning';
      }
    };

    checkDate(meta.dl20bExpiry, 'Form 20B');
    checkDate(meta.dl21bExpiry, 'Form 21B');
    if (!meta.gstin) {
      issues.push('GSTIN missing');
      if (severity === 'Compliant') severity = 'Warning';
    }
    if (meta.agreementStatus !== 'Signed') {
      issues.push(`Agreement ${meta.agreementStatus}`);
      if (severity === 'Compliant') severity = 'Warning';
    }

    return {
      customerId: cust.id,
      partnerName: cust.firmName || cust.name,
      state: resolveMasterStateName(cust.state) || cust.state || '—',
      executive: meta.owner || 'Unassigned',
      gstin: meta.gstin || 'Missing',
      dl20bExpiry: meta.dl20bExpiry,
      dl21bExpiry: meta.dl21bExpiry,
      agreementStatus: meta.agreementStatus,
      severity,
      issues: issues.length > 0 ? issues : ['All 4 statutory checks valid'],
    };
  });

  dlRows.sort((a, b) => {
    const rank = { Critical: 0, Warning: 1, Compliant: 2 };
    return rank[a.severity] - rank[b.severity] || a.partnerName.localeCompare(b.partnerName);
  });

  const ewayRows: EwayBillAuditRow[] = invoices
    .filter((inv) => {
      if (!custById.has(inv.customerId)) return false;
      const d = parseLocalDate(inv.date);
      return !Number.isNaN(d.getTime()) && d >= startDate && d <= endDate && (Number(inv.totalAmount) || 0) > 50000;
    })
    .map((inv) => {
      const cust = custById.get(inv.customerId)!;
      const lr = (inv.transportLr || '').trim();
      return {
        invoiceId: inv.id,
        invoiceNo: inv.invoiceNo || inv.id,
        date: inv.date.slice(0, 10),
        partnerName: cust.firmName || cust.name,
        state: resolveMasterStateName(cust.state) || cust.state || '—',
        amount: Math.round(Number(inv.totalAmount) || 0),
        transportLr: lr || 'Pending',
        status: (lr ? 'LR Recorded' : 'e-Way / LR Pending') as EwayBillAuditRow['status'],
      };
    })
    .sort((a, b) => b.amount - a.amount);

  return {
    dlRows,
    ewayRows,
    summary: {
      criticalDl: dlRows.filter((r) => r.severity === 'Critical').length,
      warningDl: dlRows.filter((r) => r.severity === 'Warning').length,
      ewayTotal: ewayRows.length,
      ewayPendingLr: ewayRows.filter((r) => r.status === 'e-Way / LR Pending').length,
    },
  };
}

// 5. MONOPOLY VS. NON-MONOPOLY TERRITORY & MARGIN LEAKAGE REPORT
export interface StateMonopolyRow {
  state: string;
  partnerCount: number;
  monopolyPartners: number;
  monopolyRevenue: number;
  nonMonopolyRevenue: number;
  totalRevenue: number;
  monopolySharePct: number;
  overdueReceivables: number;
}

export interface SkuMarginLeakageRow {
  productId: string;
  brandName: string;
  segment: string;
  ptr: number;
  netRate: number;
  schemeLabel: string;
  dilutionPct: number;
  effectiveRate: number;
  landingCost: number;
  netMarginPct: number;
  billedUnits: number;
  billedRevenue: number;
  estimatedFreeGoodsValue: number;
  riskTag: 'Healthy' | 'Tight (<25%)' | 'Floor Risk (<20%)';
}

export function buildTerritoryMarginReportData(params: {
  scopedCustomers: Customer[];
  sales: Sale[];
  invoices: Invoice[];
  products: Product[];
  startDate: Date;
  endDate: Date;
}): {
  stateRows: StateMonopolyRow[];
  skuRows: SkuMarginLeakageRow[];
  totals: { monopolyRev: number; openRev: number; totalRev: number; monopolyPct: number; freeGoodsLeakage: number };
} {
  const { scopedCustomers, sales, invoices, products, startDate, endDate } = params;
  const scopedIds = new Set(scopedCustomers.map((c) => c.id));
  const orders = buildReconciledOrders(sales, invoices, scopedIds).filter(
    (o) => o.dateObj >= startDate && o.dateObj <= endDate,
  );

  const revByCust = new Map<string, number>();
  for (const o of orders) {
    revByCust.set(o.customerId, (revByCust.get(o.customerId) || 0) + Math.round(o.amount));
  }

  const stateMap = new Map<string, StateMonopolyRow>();
  for (const cust of scopedCustomers) {
    const resolved = resolveMasterStateName(cust.state);
    const state =
      resolved && Object.prototype.hasOwnProperty.call(STATE_GST_CODE_MAP, resolved)
        ? resolved
        : 'Unmapped Territory';
    const rev = revByCust.get(cust.id) || 0;
    const isMono = cust.monopolyStatus === 'Monopoly';
    const entry = stateMap.get(state) || {
      state,
      partnerCount: 0,
      monopolyPartners: 0,
      monopolyRevenue: 0,
      nonMonopolyRevenue: 0,
      totalRevenue: 0,
      monopolySharePct: 0,
      overdueReceivables: 0,
    };
    entry.partnerCount += 1;
    if (isMono) {
      entry.monopolyPartners += 1;
      entry.monopolyRevenue += rev;
    } else {
      entry.nonMonopolyRevenue += rev;
    }
    entry.totalRevenue += rev;
    entry.overdueReceivables += Math.max(0, Math.round(Number(cust.outstandingBalance) || 0));
    stateMap.set(state, entry);
  }

  const stateRows = Array.from(stateMap.values())
    .map((r) => ({
      ...r,
      monopolySharePct: r.totalRevenue > 0 ? Math.round((r.monopolyRevenue / r.totalRevenue) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.totalRevenue - a.totalRevenue);

  // SKU Margin Leakage
  const overrides = loadPcdProductOverrides();
  const skuSalesMap = new Map<string, { units: number; revenue: number }>();
  for (const inv of invoices) {
    if (!scopedIds.has(inv.customerId)) continue;
    const d = parseLocalDate(inv.date);
    if (Number.isNaN(d.getTime()) || d < startDate || d > endDate) continue;
    for (const item of inv.items || []) {
      const key = (item.productName || '').trim().toLowerCase();
      if (!key) continue;
      const cur = skuSalesMap.get(key) || { units: 0, revenue: 0 };
      cur.units += Number(item.quantity) || 0;
      cur.revenue += Number(item.amount) || (Number(item.quantity) || 0) * (Number(item.rate) || 0);
      skuSalesMap.set(key, cur);
    }
  }

  const skuRows: SkuMarginLeakageRow[] = products
    .filter((p) => p.status !== 'Inactive')
    .map((p) => {
      const billed = skuSalesMap.get((p.brandName || '').trim().toLowerCase()) || { units: 0, revenue: 0 };
      const econ = getPcdUnitEconomics(p, billed.units / 3, overrides);
      const freeVal = Math.round(billed.revenue * (econ.schemeDilutionPct / 100));
      const riskTag: SkuMarginLeakageRow['riskTag'] =
        econ.netMarginPercent < 20
          ? 'Floor Risk (<20%)'
          : econ.netMarginPercent < 25
            ? 'Tight (<25%)'
            : 'Healthy';

      return {
        productId: p.id,
        brandName: p.brandName,
        segment: p.segment || 'General',
        ptr: econ.ptr,
        netRate: econ.netPcdRate,
        schemeLabel: econ.schemeLabel,
        dilutionPct: econ.schemeDilutionPct,
        effectiveRate: econ.effectiveNetRealization,
        landingCost: econ.landingCost,
        netMarginPct: econ.netMarginPercent,
        billedUnits: billed.units,
        billedRevenue: Math.round(billed.revenue),
        estimatedFreeGoodsValue: freeVal,
        riskTag,
      };
    })
    .sort((a, b) => a.netMarginPct - b.netMarginPct || b.billedRevenue - a.billedRevenue);

  const monopolyRev = stateRows.reduce((s, r) => s + r.monopolyRevenue, 0);
  const openRev = stateRows.reduce((s, r) => s + r.nonMonopolyRevenue, 0);
  const totalRev = monopolyRev + openRev;
  const freeGoodsLeakage = skuRows.reduce((s, r) => s + r.estimatedFreeGoodsValue, 0);

  return {
    stateRows,
    skuRows,
    totals: {
      monopolyRev,
      openRev,
      totalRev,
      monopolyPct: totalRev > 0 ? Math.round((monopolyRev / totalRev) * 1000) / 10 : 0,
      freeGoodsLeakage,
    },
  };
}

// 6. MANAGEMENT BOARD PACK (5 EXECUTIVE SECTIONS)
export interface ManagementBoardPackData {
  reconciliation: AccountingReconciliationSummary;
  periodTarget: number;
  attainmentPct: number;
  agingBuckets: ReturnType<typeof computeReceivablesAgingBuckets>;
  territorySplit: ReturnType<typeof buildTerritoryMarginReportData>;
  topSkus: Array<{ brandName: string; segment: string; units: number; revenue: number; sharePct: number }>;
  executives: Array<{
    owner: string;
    partnerCount: number;
    billed: number;
    collected: number;
    collectionPct: number;
    quota: number;
    attainmentPct: number;
    outstanding: number;
  }>;
}

export function buildManagementBoardPackData(params: {
  scopedCustomers: Customer[];
  sales: Sale[];
  invoices: Invoice[];
  payments: Payment[];
  products: Product[];
  startDate: Date;
  endDate: Date;
  monthlyTarget: number;
}): ManagementBoardPackData {
  const { scopedCustomers, sales, invoices, payments, products, startDate, endDate, monthlyTarget } = params;
  const reconciliation = computeAccountingReconciliation({
    scopedCustomers,
    sales,
    invoices,
    payments,
    startDate,
    endDate,
  });

  const monthsCount = Math.max(
    1,
    (endDate.getFullYear() - startDate.getFullYear()) * 12 + (endDate.getMonth() - startDate.getMonth()) + 1,
  );
  const periodTarget = Math.round(monthlyTarget * Math.min(12, monthsCount));
  const attainmentPct =
    periodTarget > 0 ? Math.round((reconciliation.totalRecordedSales / periodTarget) * 1000) / 10 : 0;

  const scopedIds = new Set(scopedCustomers.map((c) => c.id));
  const agingBuckets = computeReceivablesAgingBuckets({
    scopedCustomers,
    invoices: invoices.filter((i) => scopedIds.has(i.customerId)),
    payments: payments.filter((p) => scopedIds.has(p.customerId)),
    cutoffEnd: endDate,
  });

  const territorySplit = buildTerritoryMarginReportData({
    scopedCustomers,
    sales,
    invoices,
    products,
    startDate,
    endDate,
  });

  // Top SKUs in period
  const prodByBrand = new Map(products.map((p) => [(p.brandName || '').trim().toLowerCase(), p]));
  const skuMap = new Map<string, { brandName: string; segment: string; units: number; revenue: number }>();
  for (const inv of invoices) {
    if (!scopedIds.has(inv.customerId)) continue;
    const d = parseLocalDate(inv.date);
    if (Number.isNaN(d.getTime()) || d < startDate || d > endDate) continue;
    for (const item of inv.items || []) {
      const name = (item.productName || '').trim();
      if (!name) continue;
      const prod = prodByBrand.get(name.toLowerCase());
      const cur = skuMap.get(name.toLowerCase()) || {
        brandName: prod?.brandName || name,
        segment: prod?.segment || 'General',
        units: 0,
        revenue: 0,
      };
      cur.units += Number(item.quantity) || 0;
      cur.revenue += Number(item.amount) || (Number(item.quantity) || 0) * (Number(item.rate) || 0);
      skuMap.set(name.toLowerCase(), cur);
    }
  }
  const skuSorted = Array.from(skuMap.values()).sort((a, b) => b.revenue - a.revenue).slice(0, 10);
  const totalSkuRev = skuSorted.reduce((s, r) => s + r.revenue, 0) || 1;
  const topSkus = skuSorted.map((s) => ({
    ...s,
    revenue: Math.round(s.revenue),
    sharePct: Math.round((s.revenue / totalSkuRev) * 1000) / 10,
  }));

  // Executive Leaderboard
  const execQuotas = getExecutiveQuotas();
  const orders = buildReconciledOrders(sales, invoices, scopedIds).filter(
    (o) => o.dateObj >= startDate && o.dateObj <= endDate,
  );
  const billedByCust = new Map<string, number>();
  orders.forEach((o) => billedByCust.set(o.customerId, (billedByCust.get(o.customerId) || 0) + Math.round(o.amount)));

  const paidByCust = new Map<string, number>();
  payments.forEach((p) => {
    if (!scopedIds.has(p.customerId)) return;
    const d = parseLocalDate(p.date);
    if (Number.isNaN(d.getTime()) || d < startDate || d > endDate) return;
    paidByCust.set(p.customerId, (paidByCust.get(p.customerId) || 0) + Math.round(Number(p.amount) || 0));
  });

  const execMap = new Map<
    string,
    { owner: string; partnerCount: number; billed: number; collected: number; outstanding: number }
  >();
  for (const cust of scopedCustomers) {
    const owner = extractOwnerTag(cust.tags) || 'Unassigned';
    const entry = execMap.get(owner) || { owner, partnerCount: 0, billed: 0, collected: 0, outstanding: 0 };
    entry.partnerCount += 1;
    entry.billed += billedByCust.get(cust.id) || 0;
    entry.collected += paidByCust.get(cust.id) || 0;
    entry.outstanding += Math.max(0, Math.round(Number(cust.outstandingBalance) || 0));
    execMap.set(owner, entry);
  }

  const totalPartners = Math.max(1, scopedCustomers.length);
  const executives = Array.from(execMap.values())
    .map((e) => {
      const baseQuota = execQuotas[e.owner] || Math.round((monthlyTarget * e.partnerCount) / totalPartners);
      const quota = Math.round(baseQuota * Math.min(12, monthsCount));
      return {
        ...e,
        quota,
        collectionPct: e.billed > 0 ? Math.round((e.collected / e.billed) * 1000) / 10 : 0,
        attainmentPct: quota > 0 ? Math.round((e.billed / quota) * 1000) / 10 : 0,
      };
    })
    .sort((a, b) => b.billed - a.billed);

  return {
    reconciliation,
    periodTarget,
    attainmentPct,
    agingBuckets,
    territorySplit,
    topSkus,
    executives,
  };
}

export { formatINR, formatLakhs };
