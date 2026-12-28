import type { Customer, Invoice, Payment } from '../types';
import { extractPdfRawText, normalizeDateToIso } from './docParser';
import { matchProvisionalCrmSaleForMargSync } from './proformaConversion';
import { parseCsvRows } from '../utils';

export interface MargColumnMapping {
  dateCol: number;
  particularsCol: number;
  vchNoCol: number;
  debitCol: number;
  creditCol: number;
  balanceCol: number;
}

export interface ParsedMargFile {
  fileName: string;
  headers: string[];
  rawRows: string[][];
  detectedMapping: MargColumnMapping;
}

export interface MargLedgerRow {
  rowIndex: number;
  date: string; // YYYY-MM-DD
  particulars: string;
  voucherNo: string;
  type: 'Sale' | 'Payment' | 'Credit Note' | 'Opening Balance' | 'Adjustment';
  debit: number;
  credit: number;
  runningBalance: number | null;
}

export type DiffStatus = 'matched' | 'mismatch' | 'missing_in_crm' | 'extra_in_crm';

export interface LedgerDiffRow {
  key: string;
  status: DiffStatus;
  kind: 'invoice' | 'payment' | 'adjustment';
  margRow?: MargLedgerRow;
  crmInvoice?: Invoice;
  crmPayment?: Payment;
  voucherNo: string;
  date: string;
  crmDate?: string;
  margAmount?: number;
  crmAmount?: number;
  note: string;
}

export interface MargDiffSummary {
  openingBalance: number;
  closingBalance: number;
  crmCurrentBalance: number;
  periodFrom: string;
  periodTo: string;
  matchedCount: number;
  mismatchCount: number;
  missingInCrmCount: number;
  extraInCrmCount: number;
  openingAdjustmentNeeded: number;
  diffRows: LedgerDiffRow[];
}

function parseNumeric(raw?: string | null): number {
  if (!raw) return 0;
  const cleaned = raw.replace(/[₹,\s]/g, '').replace(/(dr|cr)\.?$/i, '');
  const val = parseFloat(cleaned);
  return Number.isFinite(val) ? Math.abs(val) : 0;
}

function parseSignedBalance(raw?: string | null): number {
  if (!raw) return 0;
  const isCr = /\bcr\.?$/i.test(raw.trim());
  const val = parseNumeric(raw);
  return isCr ? -val : val;
}

function normalizeRef(raw?: string | null): string {
  return (raw || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function autoDetectMargColumns(headers: string[]): MargColumnMapping {
  const norm = headers.map((h) => h.trim().toLowerCase().replace(/[^a-z0-9]/g, ''));
  const findIdx = (patterns: RegExp[], fallback: number) => {
    const idx = norm.findIndex((h) => patterns.some((p) => p.test(h)));
    return idx >= 0 ? idx : fallback;
  };
  return {
    dateCol: findIdx([/^date$/, /billdate/, /vchdate/, /txndate/], 0),
    particularsCol: findIdx([/particular/, /narrat/, /type/, /account/, /desc/], 1),
    vchNoCol: findIdx([/vchno/, /voucher/, /billno/, /invoiceno/, /refno/, /utr/], 2),
    debitCol: findIdx([/debit/, /^dr$/, /dramt/, /billed/], 3),
    creditCol: findIdx([/credit/, /^cr$/, /cramt/, /receipt/, /paid/], 4),
    balanceCol: findIdx([/balance/, /closing/, /running/], -1),
  };
}

export async function parseMargUploadedFile(file: File): Promise<ParsedMargFile> {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.pdf')) {
    const text = await extractPdfRawText(file);
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    const rawRows: string[][] = [];
    const dateLineRe = /(\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4}|\d{4}-\d{2}-\d{2})\s+(.+?)\s+([A-Z0-9\/\-]{3,20})?\s+([\d,]+(?:\.\d{2})?)\s+([\d,]+(?:\.\d{2})?)(?:\s+([\d,]+(?:\.\d{2})?\s*(?:Dr|Cr)?))?/i;
    for (const line of lines) {
      const m = dateLineRe.exec(line);
      if (m) {
        rawRows.push([m[1], m[2].trim(), m[3]?.trim() || '', m[4], m[5], m[6]?.trim() || '']);
      }
    }
    const headers = ['Date', 'Particulars', 'Vch No', 'Debit', 'Credit', 'Balance'];
    return {
      fileName: file.name,
      headers,
      rawRows,
      detectedMapping: { dateCol: 0, particularsCol: 1, vchNoCol: 2, debitCol: 3, creditCol: 4, balanceCol: 5 },
    };
  }

  // CSV / TSV / TXT (Excel-exported CSVs from Marg ERP)
  const text = await file.text();
  const isTsv = text.includes('\t') && !text.split('\n')[0]?.includes(',');
  const normalizedText = isTsv ? text.replace(/\t/g, ',') : text;
  const rows = parseCsvRows(normalizedText).filter((r) => r.some((cell) => cell.trim() !== ''));

  if (rows.length === 0) {
    return {
      fileName: file.name,
      headers: ['Date', 'Particulars', 'Vch No', 'Debit', 'Credit', 'Balance'],
      rawRows: [],
      detectedMapping: { dateCol: 0, particularsCol: 1, vchNoCol: 2, debitCol: 3, creditCol: 4, balanceCol: 5 },
    };
  }

  // Find the header row (skip Marg title banner lines if present)
  let headerRowIdx = 0;
  for (let i = 0; i < Math.min(rows.length, 6); i++) {
    const joined = rows[i].join(' ').toLowerCase();
    if (/date/.test(joined) && /(debit|credit|particular|vch|voucher|bill)/.test(joined)) {
      headerRowIdx = i;
      break;
    }
  }

  const headers = rows[headerRowIdx].map((h, i) => h.trim() || `Column ${i + 1}`);
  const rawRows = rows.slice(headerRowIdx + 1);
  return {
    fileName: file.name,
    headers,
    rawRows,
    detectedMapping: autoDetectMargColumns(headers),
  };
}

export function applyMargColumnMapping(
  rawRows: string[][],
  mapping: MargColumnMapping,
): MargLedgerRow[] {
  const result: MargLedgerRow[] = [];

  rawRows.forEach((cols, idx) => {
    const rawDate = cols[mapping.dateCol]?.trim() || '';
    const particulars = cols[mapping.particularsCol]?.trim() || '';
    const vchNo = cols[mapping.vchNoCol]?.trim() || '';
    const debit = parseNumeric(cols[mapping.debitCol]);
    const credit = parseNumeric(cols[mapping.creditCol]);
    const balanceRaw = mapping.balanceCol >= 0 ? cols[mapping.balanceCol]?.trim() || '' : '';
    const runningBalance = balanceRaw ? parseSignedBalance(balanceRaw) : null;

    const lower = `${particulars} ${vchNo}`.toLowerCase();
    if (/^total|^grand total|^closing balance|^sub ?total/i.test(lower.trim())) {
      return;
    }

    const isOpening = /opening\s*bal/i.test(lower);
    const isoDate = normalizeDateToIso(rawDate);
    if (!isoDate && !isOpening) return;
    if (debit === 0 && credit === 0 && !isOpening) return;

    let type: MargLedgerRow['type'] = 'Adjustment';
    if (isOpening) type = 'Opening Balance';
    else if (/credit\s*note|expiry|return|c\/n/i.test(lower)) type = 'Credit Note';
    else if (debit > 0) type = 'Sale';
    else if (credit > 0) type = 'Payment';

    result.push({
      rowIndex: idx,
      date: isoDate || new Date().toISOString().slice(0, 10),
      particulars: particulars || (type === 'Sale' ? 'GST Sales' : 'Bank Receipt'),
      voucherNo: vchNo,
      type,
      debit,
      credit,
      runningBalance,
    });
  });

  return result;
}

export function buildMargReconciliationDiff(params: {
  margRows: MargLedgerRow[];
  crmInvoices: Invoice[];
  crmPayments: Payment[];
  crmCurrentBalance: number;
}): MargDiffSummary {
  const { margRows, crmInvoices, crmPayments, crmCurrentBalance } = params;

  const activeCrmInvoices = crmInvoices.filter((i) => i.reconciliationSource !== 'SUPERSEDED_BY_MARG');
  const activeCrmPayments = crmPayments.filter((p) => p.reconciliationSource !== 'SUPERSEDED_BY_MARG');

  const openingRow = margRows.find((r) => r.type === 'Opening Balance');
  const openingBalance = openingRow
    ? openingRow.runningBalance ?? openingRow.debit - openingRow.credit
    : 0;

  const txnRows = margRows.filter((r) => r.type !== 'Opening Balance');
  const totalDebit = txnRows.reduce((s, r) => s + r.debit, 0);
  const totalCredit = txnRows.reduce((s, r) => s + r.credit, 0);
  const lastRowWithBal = [...margRows].reverse().find((r) => r.runningBalance !== null);
  const closingBalance = lastRowWithBal?.runningBalance ?? Math.round((openingBalance + totalDebit - totalCredit) * 100) / 100;

  const dates = txnRows.map((r) => r.date).filter(Boolean).sort();
  const periodFrom = dates[0] || new Date().toISOString().slice(0, 10);
  const periodTo = dates[dates.length - 1] || periodFrom;

  const matchedInvoiceIds = new Set<string>();
  const matchedPaymentIds = new Set<string>();
  const diffRows: LedgerDiffRow[] = [];

  txnRows.forEach((mr) => {
    const mrRef = normalizeRef(mr.voucherNo);
    const isDebit = mr.debit > 0;
    const mrAmt = isDebit ? mr.debit : mr.credit;

    if (isDebit) {
      // Match against CRM invoices: first by invoiceNo/margVoucherRef, then by exact date + close amount
      const byRef = mrRef
        ? activeCrmInvoices.find(
            (inv) =>
              !matchedInvoiceIds.has(inv.id) &&
              (normalizeRef(inv.invoiceNo) === mrRef || normalizeRef(inv.margVoucherRef) === mrRef),
          )
        : undefined;

      const byDateAmt = !byRef
        ? activeCrmInvoices.find(
            (inv) =>
              !matchedInvoiceIds.has(inv.id) &&
              inv.date.slice(0, 10) === mr.date &&
              Math.abs((Number(inv.totalAmount) || 0) - mrAmt) < 1,
          )
        : undefined;

      // Phase 11D: Reconcile Provisional CRM Proforma Sales within +-7 days & +-Rs.5 (zero double-counting)
      const byProvisional =
        !byRef && !byDateAmt
          ? matchProvisionalCrmSaleForMargSync({
              customerId: activeCrmInvoices[0]?.customerId || '',
              margInvoiceNo: mr.voucherNo || '',
              margDateIso: mr.date,
              margAmount: mrAmt,
              customerInvoices: activeCrmInvoices.filter((inv) => !matchedInvoiceIds.has(inv.id)),
            }).invoice
          : undefined;

      const hit = byRef || byDateAmt || byProvisional;
      if (hit) {
        matchedInvoiceIds.add(hit.id);
        const amtDiff = Math.abs((Number(hit.totalAmount) || 0) - mrAmt);
        const dateDiff = hit.date.slice(0, 10) !== mr.date;
        const wasProvisional = Boolean(hit.isProvisionalCrmSale);
        if (amtDiff < 1 && !dateDiff && !wasProvisional) {
          diffRows.push({
            key: `m-inv-${mr.rowIndex}`,
            status: 'matched',
            kind: 'invoice',
            margRow: mr,
            crmInvoice: hit,
            voucherNo: mr.voucherNo || hit.invoiceNo,
            date: mr.date,
            crmDate: hit.date.slice(0, 10),
            margAmount: mrAmt,
            crmAmount: Number(hit.totalAmount) || 0,
            note: 'Identical in CRM & Marg ERP',
          });
        } else if (amtDiff < 1 && !dateDiff && wasProvisional) {
          diffRows.push({
            key: `m-inv-${mr.rowIndex}`,
            status: 'matched',
            kind: 'invoice',
            margRow: mr,
            crmInvoice: hit,
            voucherNo: mr.voucherNo || hit.invoiceNo,
            date: mr.date,
            crmDate: hit.date.slice(0, 10),
            margAmount: mrAmt,
            crmAmount: Number(hit.totalAmount) || 0,
            note: `Reconciled from CRM Provisional (${hit.invoiceNo}) → Marg #${mr.voucherNo || ''}`,
          });
        } else {
          diffRows.push({
            key: `m-inv-${mr.rowIndex}`,
            status: 'mismatch',
            kind: 'invoice',
            margRow: mr,
            crmInvoice: hit,
            voucherNo: mr.voucherNo || hit.invoiceNo,
            date: mr.date,
            crmDate: hit.date.slice(0, 10),
            margAmount: mrAmt,
            crmAmount: Number(hit.totalAmount) || 0,
            note: wasProvisional
              ? `Provisional CRM (${hit.invoiceNo} · ₹${Math.round(hit.totalAmount).toLocaleString('en-IN')}) → Marg Official #${mr.voucherNo || ''} ₹${Math.round(mrAmt).toLocaleString('en-IN')} (${mr.date})`
              : `CRM ₹${Math.round(hit.totalAmount).toLocaleString('en-IN')} (${hit.date.slice(0, 10)}) → Marg ₹${Math.round(mrAmt).toLocaleString('en-IN')} (${mr.date})`,
          });
        }
      } else {
        diffRows.push({
          key: `miss-inv-${mr.rowIndex}`,
          status: 'missing_in_crm',
          kind: 'invoice',
          margRow: mr,
          voucherNo: mr.voucherNo || `MARG-INV-${mr.rowIndex + 1}`,
          date: mr.date,
          margAmount: mrAmt,
          note: 'Exists in Marg ERP — will be imported',
        });
      }
    } else {
      // Match against CRM payments by UTR/ref or date + amount
      const byRef = mrRef
        ? activeCrmPayments.find(
            (pay) =>
              !matchedPaymentIds.has(pay.id) &&
              (normalizeRef(pay.utrReference) === mrRef ||
                normalizeRef(pay.referenceNo) === mrRef ||
                normalizeRef(pay.margVoucherRef) === mrRef),
          )
        : undefined;

      const byDateAmt = !byRef
        ? activeCrmPayments.find(
            (pay) =>
              !matchedPaymentIds.has(pay.id) &&
              pay.date.slice(0, 10) === mr.date &&
              Math.abs((Number(pay.amount) || 0) - mrAmt) < 1,
          )
        : undefined;

      const hit = byRef || byDateAmt;
      if (hit) {
        matchedPaymentIds.add(hit.id);
        const amtDiff = Math.abs((Number(hit.amount) || 0) - mrAmt);
        const dateDiff = hit.date.slice(0, 10) !== mr.date;
        if (amtDiff < 1 && !dateDiff) {
          diffRows.push({
            key: `m-pay-${mr.rowIndex}`,
            status: 'matched',
            kind: 'payment',
            margRow: mr,
            crmPayment: hit,
            voucherNo: mr.voucherNo || hit.utrReference || hit.referenceNo || 'Receipt',
            date: mr.date,
            crmDate: hit.date.slice(0, 10),
            margAmount: mrAmt,
            crmAmount: Number(hit.amount) || 0,
            note: 'Identical in CRM & Marg ERP',
          });
        } else {
          diffRows.push({
            key: `m-pay-${mr.rowIndex}`,
            status: 'mismatch',
            kind: 'payment',
            margRow: mr,
            crmPayment: hit,
            voucherNo: mr.voucherNo || hit.utrReference || hit.referenceNo || 'Receipt',
            date: mr.date,
            crmDate: hit.date.slice(0, 10),
            margAmount: mrAmt,
            crmAmount: Number(hit.amount) || 0,
            note: `CRM ₹${Math.round(hit.amount).toLocaleString('en-IN')} (${hit.date.slice(0, 10)}) → Marg ₹${Math.round(mrAmt).toLocaleString('en-IN')} (${mr.date})`,
          });
        }
      } else {
        diffRows.push({
          key: `miss-pay-${mr.rowIndex}`,
          status: 'missing_in_crm',
          kind: mr.type === 'Credit Note' ? 'adjustment' : 'payment',
          margRow: mr,
          voucherNo: mr.voucherNo || `MARG-RCPT-${mr.rowIndex + 1}`,
          date: mr.date,
          margAmount: mrAmt,
          note:
            mr.type === 'Credit Note'
              ? 'Credit Note in Marg ERP — will be imported'
              : 'Receipt in Marg ERP — will be imported',
        });
      }
    }
  });

  // Extra CRM entries inside Marg's period (will be marked SUPERSEDED_BY_MARG without deleting Bilty/call history)
  activeCrmInvoices.forEach((inv) => {
    if (matchedInvoiceIds.has(inv.id)) return;
    const d = inv.date.slice(0, 10);
    if (d >= periodFrom && d <= periodTo) {
      diffRows.push({
        key: `extra-inv-${inv.id}`,
        status: 'extra_in_crm',
        kind: 'invoice',
        crmInvoice: inv,
        voucherNo: inv.invoiceNo || 'Invoice',
        date: d,
        crmDate: d,
        crmAmount: Number(inv.totalAmount) || 0,
        note: 'Not in Marg — will mark Superseded (preserves Bilty/docs)',
      });
    }
  });

  activeCrmPayments.forEach((pay) => {
    if (matchedPaymentIds.has(pay.id)) return;
    const d = pay.date.slice(0, 10);
    if (d >= periodFrom && d <= periodTo) {
      diffRows.push({
        key: `extra-pay-${pay.id}`,
        status: 'extra_in_crm',
        kind: 'payment',
        crmPayment: pay,
        voucherNo: pay.utrReference || pay.referenceNo || 'Payment',
        date: d,
        crmDate: d,
        crmAmount: Number(pay.amount) || 0,
        note: 'Not in Marg — will mark Superseded (preserves proof)',
      });
    }
  });

  const matchedCount = diffRows.filter((r) => r.status === 'matched').length;
  const mismatchCount = diffRows.filter((r) => r.status === 'mismatch').length;
  const missingInCrmCount = diffRows.filter((r) => r.status === 'missing_in_crm').length;
  const extraInCrmCount = diffRows.filter((r) => r.status === 'extra_in_crm').length;

  const computedAfterApply = Math.round((totalDebit - totalCredit) * 100) / 100;
  const openingAdjustmentNeeded = Math.round((closingBalance - computedAfterApply) * 100) / 100;

  return {
    openingBalance,
    closingBalance,
    crmCurrentBalance,
    periodFrom,
    periodTo,
    matchedCount,
    mismatchCount,
    missingInCrmCount,
    extraInCrmCount,
    openingAdjustmentNeeded,
    diffRows: diffRows.sort((a, b) => a.date.localeCompare(b.date)),
  };
}

/**
 * Generates a realistic sample Marg ERP CSV for instant Demo Sandbox reconciliation testing.
 */
export function generateSampleMargCsv(
  customer: Customer,
  invoices: Invoice[],
  payments: Payment[],
): string {
  const lines = ['Date,Particulars,Vch No,Debit,Credit,Balance'];
  let running = 0;
  const entries: Array<{ date: string; part: string; vch: string; dr: number; cr: number }> = [];

  invoices
    .filter((i) => i.reconciliationSource !== 'SUPERSEDED_BY_MARG')
    .slice(0, 4)
    .forEach((inv, idx) => {
      // Deliberately create 1 amount mismatch on index 1 so the diff review shines
      const adjustedAmt = idx === 1 ? Math.round(inv.totalAmount + 1250) : Math.round(inv.totalAmount);
      entries.push({
        date: inv.date.slice(0, 10),
        part: 'GST Sales - Local',
        vch: inv.invoiceNo,
        dr: adjustedAmt,
        cr: 0,
      });
    });

  // Add one missing voucher from Marg
  const today = new Date();
  const sampleMissDate = new Date(today.getTime() - 12 * 86400000).toISOString().slice(0, 10);
  entries.push({
    date: sampleMissDate,
    part: 'GST Sales - Interstate',
    vch: `MRG-${today.getFullYear()}-9042`,
    dr: 48500,
    cr: 0,
  });

  payments
    .filter((p) => p.reconciliationSource !== 'SUPERSEDED_BY_MARG')
    .slice(0, 4)
    .forEach((p) => {
      entries.push({
        date: p.date.slice(0, 10),
        part: `Receipt - ${p.paymentMode || 'NEFT'}`,
        vch: p.utrReference || p.referenceNo || `RCPT-${p.id.slice(-4)}`,
        dr: 0,
        cr: Math.round(p.amount),
      });
    });

  // Add a Credit Note for expiry return from Marg
  const cnDate = new Date(today.getTime() - 8 * 86400000).toISOString().slice(0, 10);
  entries.push({
    date: cnDate,
    part: 'Credit Note - Expiry Return',
    vch: `CN-${today.getFullYear()}-118`,
    dr: 0,
    cr: 12400,
  });

  entries.sort((a, b) => a.date.localeCompare(b.date));

  for (const e of entries) {
    running += e.dr - e.cr;
    const balStr = `${Math.abs(running).toFixed(2)} ${running >= 0 ? 'Dr' : 'Cr'}`;
    lines.push(`${e.date},"${e.part}",${e.vch},${e.dr || ''},${e.cr || ''},${balStr}`);
  }

  return lines.join('\n');
}

export function exportLedgerCsv(params: {
  customerName: string;
  periodLabel: string;
  rows: Array<{
    date: string;
    voucherNo: string;
    type: string;
    particulars: string;
    debit: number;
    credit: number;
    runningBalance: number;
    source: string;
  }>;
}): void {
  const esc = (v: string | number) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const headers = ['Date', 'Voucher / Ref No', 'Type', 'Particulars', 'Debit (INR)', 'Credit (INR)', 'Running Balance', 'Source'];
  const csvRows = [
    headers.map(esc).join(','),
    ...params.rows.map((r) =>
      [
        r.date,
        r.voucherNo,
        r.type,
        r.particulars,
        r.debit || '',
        r.credit || '',
        `${Math.abs(r.runningBalance).toFixed(2)} ${r.runningBalance >= 0 ? 'Dr' : 'Cr'}`,
        r.source,
      ]
        .map(esc)
        .join(','),
    ),
  ];

  const blob = new Blob([csvRows.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safeName = params.customerName.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  a.href = url;
  a.download = `party-ledger-${safeName}-${params.periodLabel.replace(/[^a-z0-9]+/gi, '-')}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
