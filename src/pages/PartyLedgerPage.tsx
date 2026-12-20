import React, { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  BookOpen,
  Calendar,
  CheckCircle2,
  Clock,
  CreditCard,
  Download,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  Printer,
  Search,
  Truck,
} from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { formatINR } from '../lib/currencyFormat';
import { exportLedgerCsv } from '../lib/margReconciliation';
import { GstInvoiceUploadModal } from '../components/financial/GstInvoiceUploadModal';
import { PaymentProofModal } from '../components/financial/PaymentProofModal';
import { BiltyUploadModal } from '../components/financial/BiltyUploadModal';
import { DocumentPreviewModal } from '../components/financial/DocumentPreviewModal';
import { MargReconciliationWizardModal } from '../components/financial/MargReconciliationWizardModal';

type PeriodPreset = 'fy' | '90d' | 'all' | 'custom';

function getCurrentIndianFyBounds(): { from: string; to: string; label: string } {
  const now = new Date();
  const year = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
  return {
    from: `${year}-04-01`,
    to: `${year + 1}-03-31`,
    label: `FY ${year}-${String(year + 1).slice(-2)}`,
  };
}

interface LedgerRow {
  id: string;
  date: string;
  voucherNo: string;
  type: 'Sale' | 'Payment' | 'Credit Note' | 'Marg Adjustment';
  particulars: string;
  debit: number;
  credit: number;
  runningBalance: number;
  source: string;
  isSuperseded: boolean;
  gstDocUrl?: string;
  paymentProofUrl?: string;
  biltyUrl?: string;
  biltyLr?: string;
}

const PartyLedgerPage: React.FC = () => {
  const { clientId } = useParams<{ clientId?: string }>();
  const navigate = useNavigate();
  const { customers, invoices, allPayments, margReconciliations } = useApp();

  const [clientSearch, setClientSearch] = useState('');
  const [periodPreset, setPeriodPreset] = useState<PeriodPreset>('fy');
  const fyBounds = useMemo(() => getCurrentIndianFyBounds(), []);
  const [customFrom, setCustomFrom] = useState(fyBounds.from);
  const [customTo, setCustomTo] = useState(fyBounds.to);
  const [showSuperseded, setShowSuperseded] = useState(false);

  const [showGstModal, setShowGstModal] = useState(false);
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [showBiltyModal, setShowBiltyModal] = useState(false);
  const [showMargWizard, setShowMargWizard] = useState(false);
  const [previewDoc, setPreviewDoc] = useState<{ title: string; subtitle?: string; url: string } | null>(null);

  const selectedCustomer = useMemo(() => {
    if (clientId) return customers.find((c) => c.id === clientId) || customers[0] || null;
    return customers[0] || null;
  }, [customers, clientId]);

  const filteredCustomers = useMemo(() => {
    const q = clientSearch.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (c) =>
        (c.firmName || '').toLowerCase().includes(q) ||
        (c.personName || '').toLowerCase().includes(q) ||
        (c.district || '').toLowerCase().includes(q) ||
        (c.state || '').toLowerCase().includes(q),
    );
  }, [customers, clientSearch]);

  const dateRange = useMemo(() => {
    if (periodPreset === 'fy') return { from: fyBounds.from, to: fyBounds.to, label: fyBounds.label };
    if (periodPreset === '90d') {
      const to = new Date();
      const from = new Date(to.getTime() - 90 * 86400000);
      return {
        from: from.toISOString().slice(0, 10),
        to: to.toISOString().slice(0, 10),
        label: 'Last 90 Days',
      };
    }
    if (periodPreset === 'custom') {
      return { from: customFrom, to: customTo, label: `${customFrom}_to_${customTo}` };
    }
    return { from: '1900-01-01', to: '2999-12-31', label: 'All Time' };
  }, [periodPreset, fyBounds, customFrom, customTo]);

  const customerInvoices = useMemo(
    () => (selectedCustomer ? invoices.filter((i) => i.customerId === selectedCustomer.id) : []),
    [invoices, selectedCustomer],
  );

  const customerPayments = useMemo(
    () => (selectedCustomer ? allPayments.filter((p) => p.customerId === selectedCustomer.id) : []),
    [allPayments, selectedCustomer],
  );

  const latestReconciliation = useMemo(
    () =>
      selectedCustomer
        ? margReconciliations.find((r) => r.customerId === selectedCustomer.id) || null
        : null,
    [margReconciliations, selectedCustomer],
  );

  const ledgerData = useMemo(() => {
    if (!selectedCustomer) {
      return { openingBalance: 0, totalDebit: 0, totalCredit: 0, closingBalance: 0, rows: [] as LedgerRow[] };
    }

    const combined: Array<Omit<LedgerRow, 'runningBalance'>> = [];

    customerInvoices.forEach((inv) => {
      const isSup = inv.reconciliationSource === 'SUPERSEDED_BY_MARG';
      const itemSummary = inv.lineItems?.length
        ? inv.lineItems.map((li: any) => `${li.brandName} ×${li.qty}`).slice(0, 2).join(', ')
        : inv.items?.length
          ? inv.items.map((i: any) => `${i.productName} ×${i.quantity}`).slice(0, 2).join(', ')
          : inv.division || 'GST Sales Invoice';
      combined.push({
        id: `inv-${inv.id}`,
        date: inv.date.slice(0, 10),
        voucherNo: inv.invoiceNo || inv.margVoucherRef || 'INV',
        type: 'Sale',
        particulars: itemSummary,
        debit: Number(inv.totalAmount) || 0,
        credit: 0,
        source: inv.reconciliationSource || 'CRM',
        isSuperseded: isSup,
        gstDocUrl: inv.gstInvoiceFileUrl || inv.pdfUrl || undefined,
        biltyUrl: inv.biltyFileUrl || undefined,
        biltyLr: inv.biltyLrNumber || inv.transportLr || undefined,
      });
    });

    customerPayments.forEach((pay) => {
      const isSup = pay.reconciliationSource === 'SUPERSEDED_BY_MARG';
      const isCn = /credit\s*note/i.test(pay.paymentMode || '');
      combined.push({
        id: `pay-${pay.id}`,
        date: pay.date.slice(0, 10),
        voucherNo: pay.utrReference || pay.referenceNo || pay.margVoucherRef || 'RCPT',
        type: isCn ? 'Credit Note' : 'Payment',
        particulars: [pay.paymentMode, pay.bankName].filter(Boolean).join(' · ') || 'Payment Receipt',
        debit: 0,
        credit: Number(pay.amount) || 0,
        source: pay.reconciliationSource || 'CRM',
        isSuperseded: isSup,
        paymentProofUrl: pay.proofFileUrl || undefined,
      });
    });

    combined.sort((a, b) => a.date.localeCompare(b.date) || b.debit - a.debit);

    // Opening balance = net active txns before period start
    let openingBalance = 0;
    for (const r of combined) {
      if (r.isSuperseded) continue;
      if (r.date < dateRange.from) {
        openingBalance += r.debit - r.credit;
      }
    }

    let running = openingBalance;
    let totalDebit = 0;
    let totalCredit = 0;
    const rows: LedgerRow[] = [];

    for (const r of combined) {
      if (r.date < dateRange.from || r.date > dateRange.to) continue;
      if (r.isSuperseded && !showSuperseded) continue;
      if (!r.isSuperseded) {
        totalDebit += r.debit;
        totalCredit += r.credit;
        running += r.debit - r.credit;
      }
      rows.push({ ...r, runningBalance: Math.round(running * 100) / 100 });
    }

    return {
      openingBalance: Math.round(openingBalance * 100) / 100,
      totalDebit: Math.round(totalDebit * 100) / 100,
      totalCredit: Math.round(totalCredit * 100) / 100,
      closingBalance: Math.round(running * 100) / 100,
      rows,
    };
  }, [selectedCustomer, customerInvoices, customerPayments, dateRange, showSuperseded]);

  if (!selectedCustomer) {
    return (
      <div className="rounded-2xl border border-border bg-card p-10 text-center text-sm text-muted-foreground">
        No partner accounts found. Add a franchise client or enable Demo Sandbox Mode.
      </div>
    );
  }

  return (
    <div className="w-full max-w-full min-w-0 space-y-5 text-foreground">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 print:hidden">
        <div>
          <div className="flex items-center gap-2">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600/15 text-indigo-600 dark:text-indigo-400">
              <BookOpen className="h-5 w-5" />
            </span>
            <div>
              <h1 className="text-xl font-bold tracking-tight text-foreground">
                Party Ledger &amp; Marg ERP Reconciliation
              </h1>
              <p className="text-xs text-muted-foreground">
                Chronological billing, payments, Bilty LR proofs &amp; authoritative Marg ERP lock
              </p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowGstModal(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700 cursor-pointer"
          >
            <FilePlus2 className="h-3.5 w-3.5" /> + GST Invoice
          </button>
          <button
            type="button"
            onClick={() => setShowPaymentModal(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700 cursor-pointer"
          >
            <CreditCard className="h-3.5 w-3.5" /> + Payment Proof
          </button>
          <button
            type="button"
            onClick={() => setShowBiltyModal(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-2 text-xs font-semibold text-white hover:bg-amber-700 cursor-pointer"
          >
            <Truck className="h-3.5 w-3.5" /> + Bilty LR
          </button>
          <button
            type="button"
            onClick={() => setShowMargWizard(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-indigo-700 cursor-pointer"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" /> Upload Marg ERP Ledger
          </button>
        </div>
      </div>

      {/* Client Selector & Period Filter Bar */}
      <div className="rounded-xl border border-border bg-card p-4 shadow-sm flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[260px]">
          <div className="relative flex-1 max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <input
              type="text"
              value={clientSearch}
              onChange={(e) => setClientSearch(e.target.value)}
              placeholder="Search partner…"
              className="w-full rounded-lg border border-input bg-background pl-8 pr-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
            />
          </div>
          <select
            value={selectedCustomer.id}
            onChange={(e) => navigate(`/ledger/${e.target.value}`)}
            className="min-w-[220px] rounded-lg border border-input bg-background px-3 py-2 text-xs font-semibold text-foreground focus:border-primary focus:outline-none"
          >
            {filteredCustomers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.firmName || c.name} — {c.district || c.state}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-border bg-muted/40 p-0.5 text-xs">
            {(
              [
                { id: 'fy', label: fyBounds.label },
                { id: '90d', label: 'Last 90d' },
                { id: 'all', label: 'All Time' },
                { id: 'custom', label: 'Custom' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setPeriodPreset(opt.id)}
                className={`rounded-md px-2.5 py-1 font-semibold transition-colors cursor-pointer ${
                  periodPreset === opt.id
                    ? 'bg-card text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {periodPreset === 'custom' && (
            <div className="flex items-center gap-1.5 text-xs">
              <Calendar className="h-3.5 w-3.5 text-muted-foreground" />
              <input
                type="date"
                value={customFrom}
                onChange={(e) => setCustomFrom(e.target.value)}
                className="rounded border border-input bg-background px-2 py-1 text-xs text-foreground"
              />
              <span className="text-muted-foreground">to</span>
              <input
                type="date"
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
                className="rounded border border-input bg-background px-2 py-1 text-xs text-foreground"
              />
            </div>
          )}

          <button
            type="button"
            onClick={() =>
              exportLedgerCsv({
                customerName: selectedCustomer.firmName || selectedCustomer.name,
                periodLabel: dateRange.label,
                rows: ledgerData.rows,
              })
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" /> Export Excel
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted cursor-pointer"
          >
            <Printer className="h-3.5 w-3.5" /> Download PDF
          </button>
        </div>
      </div>

      {/* Executive Summary Strip */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <div className="rounded-xl border border-border bg-card p-4 shadow-sm">
          <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Opening Balance</p>
          <p className="mt-1 text-xl font-bold font-mono tabular-nums text-foreground">
            {formatINR(Math.abs(ledgerData.openingBalance))}{' '}
            <span className="text-xs font-semibold text-muted-foreground">
              {ledgerData.openingBalance >= 0 ? 'Dr' : 'Cr'}
            </span>
          </p>
        </div>
        <div className="rounded-xl border border-border bg-card p-4 shadow-sm">
          <p className="text-[10px] font-bold uppercase tracking-wider text-blue-600 dark:text-blue-400">
            Total Billed (Debit)
          </p>
          <p className="mt-1 text-xl font-bold font-mono tabular-nums text-foreground">
            {formatINR(ledgerData.totalDebit)}
          </p>
        </div>
        <div className="rounded-xl border border-border bg-card p-4 shadow-sm">
          <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
            Payments Received (Credit)
          </p>
          <p className="mt-1 text-xl font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
            {formatINR(ledgerData.totalCredit)}
          </p>
        </div>
        <div className="rounded-xl border border-border bg-card p-4 shadow-sm">
          <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Net Closing Balance</p>
          <p className="mt-1 text-xl font-bold font-mono tabular-nums text-foreground">
            {formatINR(Math.abs(ledgerData.closingBalance))}{' '}
            <span className="text-xs font-semibold text-muted-foreground">
              {ledgerData.closingBalance >= 0 ? 'Dr' : 'Cr'}
            </span>
          </p>
        </div>
        <div className="rounded-xl border border-border bg-card p-4 shadow-sm flex flex-col justify-between">
          <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Reconciliation Status</p>
          {latestReconciliation ? (
            <div className="mt-1">
              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5" /> Reconciled with Marg ERP
              </span>
              <p className="mt-1 text-[10px] text-muted-foreground">
                {new Date(latestReconciliation.createdAt).toLocaleString('en-IN')}
              </p>
            </div>
          ) : (
            <div className="mt-1">
              <span className="inline-flex items-center gap-1 rounded-full border border-amber-500/35 bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-bold text-amber-800 dark:text-amber-300">
                <Clock className="h-3.5 w-3.5" /> Pending Marg Sync
              </span>
              <p className="mt-1 text-[10px] text-muted-foreground">Upload Marg CSV to lock final</p>
            </div>
          )}
        </div>
      </div>

      {/* Chronological Party Ledger Table */}
      <div className="rounded-xl border border-border bg-card shadow-sm overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/35 px-4 py-3">
          <div>
            <h2 className="text-sm font-bold text-foreground">
              {selectedCustomer.firmName || selectedCustomer.name} — Ledger Statement ({dateRange.label})
            </h2>
            <p className="text-[11px] text-muted-foreground">
              {ledgerData.rows.length} entries · Click any document chip to preview GST bill, payment proof, or Bilty LR
            </p>
          </div>
          <label className="inline-flex items-center gap-2 text-xs text-muted-foreground cursor-pointer print:hidden">
            <input
              type="checkbox"
              checked={showSuperseded}
              onChange={(e) => setShowSuperseded(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-input accent-primary"
            />
            Show superseded CRM rows
          </label>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-left text-xs">
            <thead className="border-b border-border bg-muted/25 text-[10px] font-bold uppercase text-muted-foreground">
              <tr>
                <th className="px-4 py-2.5">Date</th>
                <th className="px-3 py-2.5">Voucher / Ref No</th>
                <th className="px-3 py-2.5">Type</th>
                <th className="px-3 py-2.5">Particulars &amp; Attached Proof</th>
                <th className="px-3 py-2.5 text-right">Debit (₹)</th>
                <th className="px-3 py-2.5 text-right">Credit (₹)</th>
                <th className="px-3 py-2.5 text-right">Running Balance</th>
                <th className="px-4 py-2.5">Source</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              <tr className="bg-muted/15 font-semibold">
                <td className="px-4 py-2.5 font-mono text-muted-foreground">{dateRange.from}</td>
                <td className="px-3 py-2.5 text-muted-foreground">—</td>
                <td className="px-3 py-2.5 text-muted-foreground">Opening</td>
                <td className="px-3 py-2.5 text-foreground">Opening Balance b/f</td>
                <td className="px-3 py-2.5 text-right font-mono tabular-nums text-muted-foreground">—</td>
                <td className="px-3 py-2.5 text-right font-mono tabular-nums text-muted-foreground">—</td>
                <td className="px-3 py-2.5 text-right font-mono tabular-nums text-foreground">
                  {formatINR(Math.abs(ledgerData.openingBalance))}{' '}
                  <span className="text-[10px] text-muted-foreground">
                    {ledgerData.openingBalance >= 0 ? 'Dr' : 'Cr'}
                  </span>
                </td>
                <td className="px-4 py-2.5 text-muted-foreground">—</td>
              </tr>

              {ledgerData.rows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-muted-foreground">
                    No ledger entries in this period. Try switching to <strong>All Time</strong> or upload a GST Invoice / Marg ERP CSV.
                  </td>
                </tr>
              ) : (
                ledgerData.rows.map((r) => (
                  <tr
                    key={r.id}
                    className={`transition-colors ${
                      r.isSuperseded
                        ? 'bg-rose-500/5 opacity-65 line-through'
                        : 'hover:bg-muted/20'
                    }`}
                  >
                    <td className="px-4 py-2.5 font-mono text-muted-foreground whitespace-nowrap">{r.date}</td>
                    <td className="px-3 py-2.5 font-mono font-semibold text-foreground whitespace-nowrap">
                      {r.voucherNo}
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <span
                        className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          r.type === 'Sale'
                            ? 'bg-blue-500/15 text-blue-700 dark:text-blue-300'
                            : r.type === 'Payment'
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              : 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                        }`}
                      >
                        {r.type}
                      </span>
                    </td>
                    <td className="px-3 py-2.5">
                      <p className="text-foreground">{r.particulars}</p>
                      {(r.gstDocUrl || r.paymentProofUrl || r.biltyUrl || r.biltyLr) && (
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5 print:hidden">
                          {r.gstDocUrl && (
                            <button
                              type="button"
                              onClick={() =>
                                setPreviewDoc({
                                  title: `GST Invoice ${r.voucherNo}`,
                                  subtitle: selectedCustomer.firmName,
                                  url: r.gstDocUrl!,
                                })
                              }
                              className="inline-flex items-center gap-1 rounded border border-blue-500/35 bg-blue-500/10 px-2 py-0.5 text-[10px] font-semibold text-blue-700 dark:text-blue-300 hover:bg-blue-500/20 cursor-pointer"
                            >
                              <FileText className="h-2.5 w-2.5" /> GST Bill
                            </button>
                          )}
                          {r.paymentProofUrl && (
                            <button
                              type="button"
                              onClick={() =>
                                setPreviewDoc({
                                  title: `Payment Proof ${r.voucherNo}`,
                                  subtitle: `${formatINR(r.credit)} · ${r.particulars}`,
                                  url: r.paymentProofUrl!,
                                })
                              }
                              className="inline-flex items-center gap-1 rounded border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 cursor-pointer"
                            >
                              <CreditCard className="h-2.5 w-2.5" /> Payment Proof
                            </button>
                          )}
                          {r.biltyUrl ? (
                            <button
                              type="button"
                              onClick={() =>
                                setPreviewDoc({
                                  title: `Bilty LR ${r.biltyLr || ''}`,
                                  subtitle: `Invoice ${r.voucherNo}`,
                                  url: r.biltyUrl!,
                                })
                              }
                              className="inline-flex items-center gap-1 rounded border border-amber-500/35 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-300 hover:bg-amber-500/20 cursor-pointer"
                            >
                              <Truck className="h-2.5 w-2.5" /> Bilty LR {r.biltyLr ? `(${r.biltyLr})` : ''}
                            </button>
                          ) : r.biltyLr ? (
                            <span className="inline-flex items-center gap-1 rounded border border-border bg-muted/40 px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
                              <Truck className="h-2.5 w-2.5" /> LR: {r.biltyLr}
                            </span>
                          ) : null}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-foreground whitespace-nowrap">
                      {r.debit > 0 ? formatINR(r.debit) : '—'}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                      {r.credit > 0 ? formatINR(r.credit) : '—'}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-semibold tabular-nums text-foreground whitespace-nowrap">
                      {formatINR(Math.abs(r.runningBalance))}{' '}
                      <span className="text-[10px] text-muted-foreground">
                        {r.runningBalance >= 0 ? 'Dr' : 'Cr'}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      {r.source === 'MARG_RECONCILED' || r.source === 'MARG_IMPORTED' ? (
                        <span className="inline-flex rounded-full border border-indigo-500/35 bg-indigo-500/15 px-2 py-0.5 text-[10px] font-bold text-indigo-700 dark:text-indigo-300">
                          Marg Final
                        </span>
                      ) : r.source === 'SUPERSEDED_BY_MARG' ? (
                        <span className="inline-flex rounded-full border border-rose-500/35 bg-rose-500/15 px-2 py-0.5 text-[10px] font-bold text-rose-700 dark:text-rose-300">
                          Superseded
                        </span>
                      ) : (
                        <span className="inline-flex rounded-full border border-border bg-muted px-2 py-0.5 text-[10px] font-semibold text-muted-foreground">
                          CRM
                        </span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modals */}
      <GstInvoiceUploadModal
        isOpen={showGstModal}
        onClose={() => setShowGstModal(false)}
        customer={selectedCustomer}
      />
      <PaymentProofModal
        isOpen={showPaymentModal}
        onClose={() => setShowPaymentModal(false)}
        customer={selectedCustomer}
      />
      <BiltyUploadModal
        isOpen={showBiltyModal}
        onClose={() => setShowBiltyModal(false)}
        customer={selectedCustomer}
      />
      <MargReconciliationWizardModal
        isOpen={showMargWizard}
        onClose={() => setShowMargWizard(false)}
        customer={selectedCustomer}
        customerInvoices={customerInvoices}
        customerPayments={customerPayments}
      />
      {previewDoc && (
        <DocumentPreviewModal
          isOpen={Boolean(previewDoc)}
          onClose={() => setPreviewDoc(null)}
          title={previewDoc.title}
          subtitle={previewDoc.subtitle}
          fileUrlOrPath={previewDoc.url}
        />
      )}
    </div>
  );
};

export default PartyLedgerPage;
