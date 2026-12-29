import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  AlertCircle,
  BookOpen,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  CreditCard,
  Download,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  Info,
  Lock,
  MessageSquare,
  Phone,
  Printer,
  Search,
  ShieldAlert,
  Truck,
  X,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useApp } from '../contexts/AppContext';
import { useAuth } from '../contexts/AuthContext';
import { useToast } from '../contexts/ToastContext';
import {
  createInvoiceClaimInDb,
  fetchInvoiceClaimsForCustomer,
  updateInvoiceClaimStatusInDb,
  updateInvoiceFulfillmentStatusInDb,
  type InvoiceClaimRow,
  type InvoiceFulfillmentStatus,
} from '../services/workingCapitalApi';
import { buildPartnerCallContext, parseLocalDate } from '../lib/analyticsHubEngine';
import { formatINR, formatLakhs } from '../lib/currencyFormat';
import { exportLedgerCsv } from '../lib/margReconciliation';
import { formatOrderRecency } from '../lib/orderRecency';
import {
  formatCleanLocation,
  formatOwnerShortName,
  formatPartnerDisplayName,
  getMonogramClasses,
  getPartnerMonogram,
} from '../lib/partnerDisplay';
import {
  extractPartnerMeta,
  getCustomerDlStatus,
  getSanctionedCreditLimit,
} from '../lib/partnerMetadata';
import { getEnterpriseSettings } from '../lib/workspace';
import { buildWhatsAppUrl } from '../utils';
import { GstInvoiceUploadModal } from '../components/financial/GstInvoiceUploadModal';
import { PaymentProofModal } from '../components/financial/PaymentProofModal';
import { BiltyUploadModal } from '../components/financial/BiltyUploadModal';
import { DocumentPreviewModal } from '../components/financial/DocumentPreviewModal';
import { MargReconciliationWizardModal } from '../components/financial/MargReconciliationWizardModal';
import type { Customer } from '../types';

type PeriodPreset = 'fy' | 'month' | '90d' | 'all' | 'custom';
type EntryFilter = 'all' | 'sale' | 'payment' | 'cn' | 'missing-bill' | 'missing-lr';
type PickerScope = 'all' | 'dues' | 'billed';

function getCurrentIndianFyBounds(): { from: string; to: string; label: string; startYear: number } {
  const now = new Date();
  const year = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
  return {
    from: `${year}-04-01`,
    to: `${year + 1}-03-31`,
    label: `FY ${year}-${String(year + 1).slice(-2)}`,
    startYear: year,
  };
}

function getCurrentMonthBounds(): { from: string; to: string } {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  const first = new Date(y, m, 1);
  const last = new Date(y, m + 1, 0);
  const toIso = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return { from: toIso(first), to: toIso(last) };
}

function formatSmartAmount(n: number): string {
  const v = Math.round(Math.abs(Number(n) || 0));
  return v >= 100000 ? formatLakhs(v) : formatINR(v);
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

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
  originKind: 'invoice' | 'sale-sync' | 'payment' | 'cn';
  isSuperseded: boolean;
  isProvisional?: boolean;
  sourceProformaId?: string | null;
  invoiceId?: string;
  fulfillmentStatus?: InvoiceFulfillmentStatus;
  gstDocUrl?: string;
  paymentProofUrl?: string;
  biltyUrl?: string;
  biltyLr?: string;
}

interface AgingBucket {
  key: '0-30' | '31-60' | '61-90' | '90+';
  label: string;
  amount: number;
  barClass: string;
  textClass: string;
}

const PartyLedgerPage: React.FC = () => {
  const { clientId } = useParams<{ clientId?: string }>();
  const navigate = useNavigate();
  const { addToast } = useToast();
  const {
    customers,
    sales,
    invoices,
    allPayments,
    products,
    margReconciliations,
    openDetailModal,
    isDemoMode,
  } = useApp();
  const { userDisplayName } = useAuth();
  const actorName = userDisplayName || 'Executive';

  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerQuery, setPickerQuery] = useState('');
  const [pickerScope, setPickerScope] = useState<PickerScope>('all');
  const [copiedPhone, setCopiedPhone] = useState(false);
  const pickerRef = useRef<HTMLDivElement>(null);

  const [periodPreset, setPeriodPreset] = useState<PeriodPreset>('fy');
  const fyBounds = useMemo(() => getCurrentIndianFyBounds(), []);
  const monthBounds = useMemo(() => getCurrentMonthBounds(), []);
  const [customFrom, setCustomFrom] = useState(fyBounds.from);
  const [customTo, setCustomTo] = useState(fyBounds.to);
  const [entryFilter, setEntryFilter] = useState<EntryFilter>('all');
  const [ledgerSearch, setLedgerSearch] = useState('');
  const [showSuperseded, setShowSuperseded] = useState(false);

  const [showGstModal, setShowGstModal] = useState(false);
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [showBiltyModal, setShowBiltyModal] = useState(false);
  const [showMargWizard, setShowMargWizard] = useState(false);
  const [previewDoc, setPreviewDoc] = useState<{ title: string; subtitle?: string; url: string } | null>(null);
  const [fulfillmentOverrides, setFulfillmentOverrides] = useState<Record<string, InvoiceFulfillmentStatus>>({});
  const [claims, setClaims] = useState<InvoiceClaimRow[]>([]);
  const [claimsOpen, setClaimsOpen] = useState(false);
  const [claimType, setClaimType] = useState<InvoiceClaimRow['claimType']>('Short Expiry');
  const [claimInvoiceNo, setClaimInvoiceNo] = useState('');
  const [claimBrandName, setClaimBrandName] = useState('');
  const [claimBatchNo, setClaimBatchNo] = useState('');
  const [claimQty, setClaimQty] = useState('1');
  const [claimAmount, setClaimAmount] = useState('0');
  const [claimNotes, setClaimNotes] = useState('');
  const [savingClaim, setSavingClaim] = useState(false);

  const company = useMemo(() => getEnterpriseSettings().company, []);

  // Precompute FY billed per customer so the partner switcher shows live stats & smart sorting
  const fyBilledByCustomer = useMemo(() => {
    const map = new Map<string, number>();
    const invKeys = new Set<string>();
    for (const inv of invoices) {
      if (inv.isSuperseded || inv.reconciliationSource === 'SUPERSEDED_BY_MARG') continue;
      const d = (inv.date || '').slice(0, 10);
      if (d < fyBounds.from || d > fyBounds.to) continue;
      const amt = Number(inv.totalAmount) || 0;
      if (amt <= 0) continue;
      map.set(inv.customerId, (map.get(inv.customerId) || 0) + amt);
      invKeys.add(`${inv.customerId}|${d.slice(0, 7)}|${Math.round(amt)}`);
    }
    for (const s of sales) {
      if (s.isSuperseded) continue;
      const d = (s.date || '').slice(0, 10);
      if (d < fyBounds.from || d > fyBounds.to) continue;
      const amt = Number(s.amount) || 0;
      if (amt <= 0) continue;
      const key = `${s.customerId}|${d.slice(0, 7)}|${Math.round(amt)}`;
      if (invKeys.has(key)) continue;
      map.set(s.customerId, (map.get(s.customerId) || 0) + amt);
    }
    return map;
  }, [invoices, sales, fyBounds]);

  // Sort partners thoughtfully: dues first, then FY billed, then name
  const orderedCustomers = useMemo(() => {
    return [...customers].sort((a, b) => {
      const dueA = Math.max(0, Number(a.outstandingBalance) || 0);
      const dueB = Math.max(0, Number(b.outstandingBalance) || 0);
      const billA = fyBilledByCustomer.get(a.id) || 0;
      const billB = fyBilledByCustomer.get(b.id) || 0;
      if (billA !== billB) return billB - billA;
      if (dueA !== dueB) return dueB - dueA;
      return (a.firmName || a.name || '').localeCompare(b.firmName || b.name || '');
    });
  }, [customers, fyBilledByCustomer]);

  const pickerCounts = useMemo(() => {
    let dues = 0;
    let billed = 0;
    for (const c of orderedCustomers) {
      if ((Number(c.outstandingBalance) || 0) > 0) dues += 1;
      if ((fyBilledByCustomer.get(c.id) || 0) > 0) billed += 1;
    }
    return { all: orderedCustomers.length, dues, billed };
  }, [orderedCustomers, fyBilledByCustomer]);

  const filteredPickerCustomers = useMemo(() => {
    const q = pickerQuery.trim().toLowerCase();
    return orderedCustomers.filter((c) => {
      if (pickerScope === 'dues' && (Number(c.outstandingBalance) || 0) <= 0) return false;
      if (pickerScope === 'billed' && (fyBilledByCustomer.get(c.id) || 0) <= 0) return false;
      if (!q) return true;
      const meta = extractPartnerMeta(c);
      return [
        c.firmName,
        formatPartnerDisplayName(c.firmName || c.name),
        c.personName,
        c.contact,
        c.city,
        c.district,
        c.state,
        meta.gstin,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q);
    });
  }, [orderedCustomers, pickerQuery, pickerScope, fyBilledByCustomer]);

  const selectedCustomer: Customer | null = useMemo(() => {
    if (clientId) return orderedCustomers.find((c) => c.id === clientId) || orderedCustomers[0] || null;
    return orderedCustomers[0] || null;
  }, [orderedCustomers, clientId]);

  const selectedIdx = useMemo(
    () => (selectedCustomer ? orderedCustomers.findIndex((c) => c.id === selectedCustomer.id) : -1),
    [orderedCustomers, selectedCustomer],
  );

  // Close searchable partner picker on outside click / Escape
  useEffect(() => {
    if (!pickerOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) {
        setPickerOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPickerOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onEsc);
    };
  }, [pickerOpen]);

  const dateRange = useMemo(() => {
    if (periodPreset === 'fy') return { from: fyBounds.from, to: fyBounds.to, label: fyBounds.label };
    if (periodPreset === 'month') return { from: monthBounds.from, to: monthBounds.to, label: 'This Month' };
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
      return { from: customFrom, to: customTo, label: `${customFrom} to ${customTo}` };
    }
    return { from: '1900-01-01', to: '2999-12-31', label: 'All Time' };
  }, [periodPreset, fyBounds, monthBounds, customFrom, customTo]);

  const customerInvoices = useMemo(
    () => (selectedCustomer ? invoices.filter((i) => i.customerId === selectedCustomer.id) : []),
    [invoices, selectedCustomer],
  );

  const customerSales = useMemo(
    () => (selectedCustomer ? sales.filter((s) => s.customerId === selectedCustomer.id) : []),
    [sales, selectedCustomer],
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

  /**
   * Unified chronological ledger combining:
   * 1. Rich GST invoices (preserving PDF URL, Bilty LR, voucher no, line items)
   * 2. Non-overlapping Marg/CRM sales rows (so sales-only partners never show ₹0!)
   * 3. Payment receipts & credit notes
   */
  const ledgerData = useMemo(() => {
    if (!selectedCustomer) {
      return {
        openingBalance: 0,
        totalDebit: 0,
        totalCredit: 0,
        closingBalance: 0,
        allRows: [] as LedgerRow[],
        invoiceCount: 0,
        saleSyncCount: 0,
        paymentCount: 0,
        cnCount: 0,
        withGstPdf: 0,
        withBilty: 0,
        supersededCount: 0,
        allTimeActiveOrders: [] as Array<{ date: string; amount: number }>,
      };
    }

    const combined: Array<Omit<LedgerRow, 'runningBalance'>> = [];
    const activeInvoiceMatchers: Array<{ date: string; month: string; amount: number }> = [];

    customerInvoices.forEach((inv) => {
      const isSup = Boolean(inv.isSuperseded) || inv.reconciliationSource === 'SUPERSEDED_BY_MARG';
      const dateIso = (inv.date || '').slice(0, 10);
      const amt = Number(inv.totalAmount) || 0;
      if (!isSup && amt > 0 && dateIso) {
        activeInvoiceMatchers.push({ date: dateIso, month: dateIso.slice(0, 7), amount: amt });
      }
      const itemSummary = inv.lineItems?.length
        ? inv.lineItems.map((li: any) => `${li.brandName} ×${li.qty}`).slice(0, 2).join(', ')
        : inv.items?.length
          ? inv.items.map((i: any) => `${i.productName} ×${i.quantity}`).slice(0, 2).join(', ')
          : inv.division || 'GST Sales Invoice';
      combined.push({
        id: `inv-${inv.id}`,
        date: dateIso,
        voucherNo: inv.invoiceNo || inv.margVoucherRef || 'INV',
        type: 'Sale',
        particulars: itemSummary,
        debit: amt,
        credit: 0,
        source: inv.reconciliationSource || 'CRM',
        originKind: 'invoice',
        isSuperseded: isSup,
        isProvisional: Boolean(
          inv.isProvisional ||
            inv.isProvisionalCrmSale ||
            inv.dataSource === 'proforma_conversion',
        ),
        sourceProformaId: inv.sourceProformaId || null,
        invoiceId: inv.id,
        fulfillmentStatus:
          fulfillmentOverrides[inv.id] ||
          (inv.fulfillmentStatus as InvoiceFulfillmentStatus) ||
          'Marg Billed',
        gstDocUrl: inv.gstInvoiceFileUrl || inv.pdfUrl || undefined,
        biltyUrl: inv.biltyFileUrl || undefined,
        biltyLr: inv.biltyLrNumber || inv.transportLr || undefined,
      });
    });

    // Include sales rows NOT already represented by an active uploaded invoice (zero double-counting!)
    customerSales.forEach((s) => {
      if (s.isSuperseded) return;
      const dateIso = (s.date || '').slice(0, 10);
      const amt = Number(s.amount) || 0;
      if (!dateIso || amt <= 0) return;
      const month = dateIso.slice(0, 7);
      const alreadyMatched = activeInvoiceMatchers.some(
        (m) => Math.abs(m.amount - amt) < 1 && (m.date === dateIso || m.month === month),
      );
      if (alreadyMatched) return;
      combined.push({
        id: `sale-${s.id}`,
        date: dateIso,
        voucherNo: `SYN-${String(s.id).replace(/[^a-zA-Z0-9]/g, '').slice(-6).toUpperCase()}`,
        type: 'Sale',
        particulars: 'Billed Dispatch (Marg / Sales Sync)',
        debit: amt,
        credit: 0,
        source: 'SALES_SYNC',
        originKind: 'sale-sync',
        isSuperseded: false,
        isProvisional: Boolean(s.isProvisional || s.isProvisionalCrmSale || s.dataSource === 'proforma_conversion'),
        sourceProformaId: s.sourceProformaId || null,
      });
    });

    customerPayments.forEach((pay) => {
      const isSup = Boolean(pay.isSuperseded) || pay.reconciliationSource === 'SUPERSEDED_BY_MARG';
      const isCn = /credit\s*note/i.test(pay.paymentMode || '');
      combined.push({
        id: `pay-${pay.id}`,
        date: (pay.date || '').slice(0, 10),
        voucherNo: pay.utrReference || pay.referenceNo || pay.margVoucherRef || 'RCPT',
        type: isCn ? 'Credit Note' : 'Payment',
        particulars: [pay.paymentMode, pay.bankName].filter(Boolean).join(' · ') || 'Payment Receipt',
        debit: 0,
        credit: Number(pay.amount) || 0,
        source: pay.reconciliationSource || 'CRM',
        originKind: isCn ? 'cn' : 'payment',
        isSuperseded: isSup,
        paymentProofUrl: pay.proofFileUrl || undefined,
      });
    });

    combined.sort((a, b) => a.date.localeCompare(b.date) || b.debit - a.debit);

    const allTimeActiveOrders = combined
      .filter((r) => !r.isSuperseded && r.debit > 0)
      .map((r) => ({ date: r.date, amount: r.debit }));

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
    let invoiceCount = 0;
    let saleSyncCount = 0;
    let paymentCount = 0;
    let cnCount = 0;
    let withGstPdf = 0;
    let withBilty = 0;
    let supersededCount = 0;
    const allRows: LedgerRow[] = [];

    for (const r of combined) {
      if (r.date < dateRange.from || r.date > dateRange.to) continue;
      if (r.isSuperseded) {
        supersededCount += 1;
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
      allRows.push({ ...r, runningBalance: Math.round(running * 100) / 100 });
    }

    return {
      openingBalance: Math.round(openingBalance * 100) / 100,
      totalDebit: Math.round(totalDebit * 100) / 100,
      totalCredit: Math.round(totalCredit * 100) / 100,
      closingBalance: Math.round(running * 100) / 100,
      allRows,
      invoiceCount,
      saleSyncCount,
      paymentCount,
      cnCount,
      withGstPdf,
      withBilty,
      supersededCount,
      allTimeActiveOrders,
    };
  }, [selectedCustomer, customerInvoices, customerSales, customerPayments, dateRange, showSuperseded, fulfillmentOverrides]);

  const visibleRows = useMemo(() => {
    const q = ledgerSearch.trim().toLowerCase();
    return ledgerData.allRows.filter((r) => {
      if (entryFilter === 'sale' && r.type !== 'Sale') return false;
      if (entryFilter === 'payment' && r.type !== 'Payment') return false;
      if (entryFilter === 'cn' && r.type !== 'Credit Note') return false;
      if (entryFilter === 'missing-bill' && (r.type !== 'Sale' || r.isSuperseded || Boolean(r.gstDocUrl))) return false;
      if (entryFilter === 'missing-lr' && (r.type !== 'Sale' || r.isSuperseded || Boolean(r.biltyUrl || r.biltyLr))) return false;
      if (!q) return true;
      return `${r.date} ${r.voucherNo} ${r.type} ${r.particulars} ${r.biltyLr || ''} ${r.source}`
        .toLowerCase()
        .includes(q);
    });
  }, [ledgerData.allRows, entryFilter, ledgerSearch]);

  // Compact monthly Billed vs Receipts chart series (from active rows)
  const monthlyChartData = useMemo(() => {
    const buckets = new Map<string, { key: string; label: string; billed: number; paid: number }>();
    if (periodPreset === 'fy') {
      const order = [3, 4, 5, 6, 7, 8, 9, 10, 11, 0, 1, 2];
      for (const mIdx of order) {
        const yr = mIdx >= 3 ? fyBounds.startYear : fyBounds.startYear + 1;
        const key = `${yr}-${String(mIdx + 1).padStart(2, '0')}`;
        buckets.set(key, { key, label: MONTH_SHORT[mIdx], billed: 0, paid: 0 });
      }
    }
    for (const r of ledgerData.allRows) {
      if (r.isSuperseded) continue;
      const key = r.date.slice(0, 7);
      const existing = buckets.get(key);
      if (existing) {
        existing.billed += r.debit;
        existing.paid += r.credit;
      } else {
        const [yrStr, moStr] = key.split('-');
        const mo = Math.max(0, Math.min(11, Number(moStr) - 1));
        buckets.set(key, {
          key,
          label: `${MONTH_SHORT[mo]} '${(yrStr || '').slice(-2)}`,
          billed: r.debit,
          paid: r.credit,
        });
      }
    }
    return Array.from(buckets.values()).sort((a, b) => a.key.localeCompare(b.key)).slice(-12);
  }, [ledgerData.allRows, periodPreset, fyBounds.startYear]);

  // Honest FIFO Aging breakdown allocated against authoritative live outstanding balance
  const liveBalance = Math.max(0, Math.round(Number(selectedCustomer?.outstandingBalance) || 0));
  const agingBuckets: AgingBucket[] = useMemo(() => {
    const init: AgingBucket[] = [
      { key: '0-30', label: '0–30d', amount: 0, barClass: 'bg-emerald-500', textClass: 'text-emerald-700 dark:text-emerald-400' },
      { key: '31-60', label: '31–60d', amount: 0, barClass: 'bg-amber-400', textClass: 'text-amber-700 dark:text-amber-400' },
      { key: '61-90', label: '61–90d', amount: 0, barClass: 'bg-orange-500', textClass: 'text-orange-700 dark:text-orange-400' },
      { key: '90+', label: '90d+', amount: 0, barClass: 'bg-rose-600', textClass: 'text-rose-700 dark:text-rose-400' },
    ];
    if (liveBalance <= 0) return init;

    let remaining = liveBalance;
    const todayMs = Date.now();
    const sortedNewestFirst = [...ledgerData.allTimeActiveOrders].sort((a, b) => b.date.localeCompare(a.date));

    for (const ord of sortedNewestFirst) {
      if (remaining <= 0) break;
      const alloc = Math.min(remaining, ord.amount);
      const dt = parseLocalDate(ord.date);
      const ageDays = Number.isNaN(dt.getTime()) ? 95 : Math.max(0, Math.floor((todayMs - dt.getTime()) / 86400000));
      if (ageDays <= 30) init[0].amount += alloc;
      else if (ageDays <= 60) init[1].amount += alloc;
      else if (ageDays <= 90) init[2].amount += alloc;
      else init[3].amount += alloc;
      remaining -= alloc;
    }

    if (remaining > 0) {
      init[3].amount += remaining;
    }
    return init.map((b) => ({ ...b, amount: Math.round(b.amount) }));
  }, [liveBalance, ledgerData.allTimeActiveOrders]);

  if (!selectedCustomer) {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-12 text-center text-sm text-slate-500 dark:text-slate-400">
        No partner accounts found. Add a franchise client or load workspace data.
      </div>
    );
  }

  const meta = extractPartnerMeta(selectedCustomer);
  const dlStatus = getCustomerDlStatus(selectedCustomer);
  const creditLimit = getSanctionedCreditLimit(selectedCustomer);
  const creditUtilPct = creditLimit > 0 ? Math.min(100, Math.round((liveBalance / creditLimit) * 100)) : 0;
  const cleanName = formatPartnerDisplayName(selectedCustomer.firmName || selectedCustomer.name);
  const locationText = formatCleanLocation(selectedCustomer.city, selectedCustomer.district, selectedCustomer.state);
  const ownerShort = formatOwnerShortName(meta.owner);
  const totalSalesEntries = ledgerData.invoiceCount + ledgerData.saleSyncCount;
  const collectionPct =
    ledgerData.totalDebit > 0
      ? Math.min(100, Math.round((ledgerData.totalCredit / ledgerData.totalDebit) * 1000) / 10)
      : 0;
  const balanceVariance = Math.round(ledgerData.closingBalance - liveBalance);
  const hasBalanceVariance = Math.abs(balanceVariance) > 100 && (ledgerData.totalDebit > 0 || liveBalance > 0);
  const avgOrderVal = totalSalesEntries > 0 ? Math.round(ledgerData.totalDebit / totalSalesEntries) : 0;

  const dlBadgeCls =
    dlStatus.status === 'valid'
      ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/50'
      : dlStatus.status === 'expiring'
        ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/50'
        : dlStatus.status === 'missing'
          ? 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700'
          : 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/50';

  const handleFulfillmentChange = async (invoiceId: string, nextStatus: InvoiceFulfillmentStatus) => {
    setFulfillmentOverrides((prev) => ({ ...prev, [invoiceId]: nextStatus }));
    try {
      await updateInvoiceFulfillmentStatusInDb({
        invoiceId,
        fulfillmentStatus: nextStatus,
        updatedBy: actorName,
      });
      addToast(`Updated dispatch milestone to "${nextStatus}"`, 'success');
    } catch (err: any) {
      addToast(err?.message || 'Unable to save dispatch milestone.', 'error');
    }
  };

  useEffect(() => {
    if (!selectedCustomer?.id) {
      setClaims([]);
      return;
    }
    let active = true;
    void fetchInvoiceClaimsForCustomer(selectedCustomer.id, isDemoMode).then((rows) => {
      if (active) setClaims(rows);
    });
    return () => {
      active = false;
    };
  }, [selectedCustomer?.id, isDemoMode]);

  const handleCopyPhone = () => {
    if (!selectedCustomer.contact) return;
    void navigator.clipboard
      .writeText(selectedCustomer.contact)
      .then(() => {
        setCopiedPhone(true);
        addToast(`Copied ${selectedCustomer.contact}`, 'success');
        window.setTimeout(() => setCopiedPhone(false), 1500);
      })
      .catch(() => addToast('Could not copy phone number', 'error'));
  };

  const handleWhatsApp = () => {
    const dueLine =
      liveBalance > 0
        ? ` Current outstanding balance is ${formatINR(liveBalance)}. Please share payment / UTR details once processed.`
        : ` Your account balance is currently clear (₹0).`;
    const msg = `Namaste ${selectedCustomer.personName || cleanName}, sharing an account update for ${cleanName} (${dateRange.label}). Total billed: ${formatINR(ledgerData.totalDebit)}.${dueLine}`;
    const url = buildWhatsAppUrl(selectedCustomer.contact, msg);
    if (url) window.open(url, '_blank', 'noopener,noreferrer');
    else addToast('No valid mobile number for WhatsApp', 'error');
  };

  const handleCallMode = () => {
    const ctx = buildPartnerCallContext({
      customer: selectedCustomer,
      invoices,
      payments: allPayments,
      products,
      source: 'Party Ledger',
    });
    navigate(ctx.callModeUrl);
  };

  const goPrevPartner = () => {
    if (orderedCustomers.length <= 1) return;
    const prevIdx = (selectedIdx - 1 + orderedCustomers.length) % orderedCustomers.length;
    navigate(`/ledger/${orderedCustomers[prevIdx].id}`);
  };

  const goNextPartner = () => {
    if (orderedCustomers.length <= 1) return;
    const nextIdx = (selectedIdx + 1) % orderedCustomers.length;
    navigate(`/ledger/${orderedCustomers[nextIdx].id}`);
  };

  const missingBillCount = ledgerData.allRows.filter((r) => r.type === 'Sale' && !r.isSuperseded && !r.gstDocUrl).length;
  const missingLrCount = ledgerData.allRows.filter((r) => r.type === 'Sale' && !r.isSuperseded && !r.biltyUrl && !r.biltyLr).length;

  return (
    <div className="w-full max-w-full min-w-0 space-y-4 pb-20 text-foreground">
      {/* Branded Print-Only A4 Statement Header (never prints fake statutory defaults) */}
      <div className="hidden print:block border-b-2 border-slate-800 pb-4 mb-4">
        <div className="flex items-start justify-between">
          <div>
            <h1 className="text-xl font-bold text-slate-900">
              {company.legalCompanyName || 'Madrosc Pharma'}
            </h1>
            {company.officeAddress && (
              <p className="text-[11px] text-slate-600">{company.officeAddress}</p>
            )}
            <p className="text-[11px] text-slate-600">
              {[
                company.gstin ? `GSTIN: ${company.gstin}` : '',
                company.dl20bNumber ? `DL 20B: ${company.dl20bNumber}` : '',
                company.officialPhone ? `Tel: ${company.officialPhone}` : '',
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </div>
          <div className="text-right">
            <p className="text-sm font-bold uppercase tracking-wider text-slate-900">
              Statement of Account
            </p>
            <p className="text-[11px] text-slate-600">{dateRange.label}</p>
            <p className="text-[10px] text-slate-500">
              Printed: {new Date().toLocaleDateString('en-IN')}
            </p>
          </div>
        </div>
        <div className="mt-3 pt-2 border-t border-slate-200 flex justify-between text-[11px]">
          <div>
            <span className="font-bold text-slate-900">{cleanName}</span>
            <span className="text-slate-600"> · {locationText}</span>
            {meta.gstin && <span className="text-slate-600"> · GSTIN: {meta.gstin}</span>}
          </div>
          <div className="font-bold text-slate-900 tabular-nums">
            Live Balance: {formatINR(liveBalance)} {liveBalance >= 0 ? 'Dr' : 'Cr'}
          </div>
        </div>
      </div>

      {/* Executive Single-Row Page Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 print:hidden">
        <div className="flex items-center gap-3 min-w-0">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-[#0F1E3D] text-white dark:bg-blue-600 shadow-xs">
            <BookOpen className="h-4.5 w-4.5" />
          </span>
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white leading-tight">
              Party Ledger &amp; Reconciliation
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Unified GST bills, Marg sales sync, payment receipts, Bilty LR proofs &amp; live FIFO aging
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowGstModal(true)}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer transition-colors"
          >
            <FilePlus2 className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" /> + GST Bill
          </button>
          <button
            type="button"
            onClick={() => setShowPaymentModal(true)}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer transition-colors"
          >
            <CreditCard className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" /> + Payment
          </button>
          <button
            type="button"
            onClick={() => setShowBiltyModal(true)}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer transition-colors"
          >
            <Truck className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" /> + Bilty LR
          </button>
          <button
            type="button"
            onClick={() => setShowMargWizard(true)}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#0F1E3D] hover:bg-[#1E3A8A] dark:bg-blue-600 dark:hover:bg-blue-500 px-3.5 text-xs font-semibold text-white shadow-xs cursor-pointer transition-colors"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" /> Upload Marg CSV
          </button>
        </div>
      </div>

      {/* Partner Command Switcher + Live Context Strip */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] shadow-xs overflow-visible print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-2.5 p-3 border-b border-slate-100 dark:border-slate-800">
          {/* Searchable Partner Combobox + Prev/Next Stepping */}
          <div className="flex items-center gap-1.5 flex-1 min-w-[260px] max-w-lg">
            <button
              type="button"
              onClick={goPrevPartner}
              title="Previous partner"
              aria-label="Previous partner"
              className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
            >
              <ChevronLeft className="size-4" />
            </button>

            <div className="relative flex-1 min-w-0" ref={pickerRef}>
              <button
                type="button"
                onClick={() => setPickerOpen((v) => !v)}
                aria-expanded={pickerOpen}
                className="flex h-8 w-full items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900 px-2.5 text-left hover:border-slate-300 dark:hover:border-slate-600 cursor-pointer"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`flex size-5 shrink-0 items-center justify-center rounded border text-[9px] font-bold ${getMonogramClasses(
                      selectedCustomer.tier,
                    )}`}
                  >
                    {getPartnerMonogram(cleanName)}
                  </span>
                  <span className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                    {cleanName}
                  </span>
                  <span className="hidden sm:inline text-[10.5px] text-slate-400 truncate">
                    · {locationText}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                      liveBalance > 0
                        ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300'
                        : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                    }`}
                  >
                    {liveBalance > 0 ? `${formatSmartAmount(liveBalance)} due` : '₹0 due'}
                  </span>
                  <ChevronDown className="size-3.5 text-slate-400" />
                </div>
              </button>

              {pickerOpen && (
                <div className="absolute left-0 right-0 top-9 z-50 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-2xl overflow-hidden">
                  <div className="p-2 border-b border-slate-100 dark:border-slate-800 space-y-2">
                    <div className="relative">
                      <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-slate-400" />
                      <input
                        autoFocus
                        type="text"
                        value={pickerQuery}
                        onChange={(e) => setPickerQuery(e.target.value)}
                        placeholder="Search firm, phone, city, GSTIN..."
                        className="h-8 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pl-8 pr-3 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/25"
                      />
                    </div>
                    <div className="flex gap-1">
                      {(
                        [
                          { id: 'all', label: `All (${pickerCounts.all})` },
                          { id: 'dues', label: `With Dues (${pickerCounts.dues})` },
                          { id: 'billed', label: `FY Billed (${pickerCounts.billed})` },
                        ] as const
                      ).map((sc) => (
                        <button
                          key={sc.id}
                          type="button"
                          onClick={() => setPickerScope(sc.id)}
                          className={`flex-1 rounded-md px-2 py-1 text-[10.5px] font-semibold cursor-pointer ${
                            pickerScope === sc.id
                              ? 'bg-[#0F1E3D] text-white dark:bg-blue-600'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                          }`}
                        >
                          {sc.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredPickerCustomers.length === 0 ? (
                      <p className="py-6 text-center text-xs text-slate-400">No partners match.</p>
                    ) : (
                      filteredPickerCustomers.map((c) => {
                        const cName = formatPartnerDisplayName(c.firmName || c.name);
                        const cLoc = formatCleanLocation(c.city, c.district, c.state);
                        const cDue = Math.max(0, Number(c.outstandingBalance) || 0);
                        const cBilled = fyBilledByCustomer.get(c.id) || 0;
                        const isActive = c.id === selectedCustomer.id;
                        return (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => {
                              setPickerOpen(false);
                              setPickerQuery('');
                              navigate(`/ledger/${c.id}`);
                            }}
                            className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs cursor-pointer transition-colors ${
                              isActive
                                ? 'bg-blue-50 dark:bg-blue-950/40'
                                : 'hover:bg-slate-50 dark:hover:bg-slate-800'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span
                                className={`flex size-6 shrink-0 items-center justify-center rounded-md border text-[9.5px] font-bold ${getMonogramClasses(
                                  c.tier,
                                )}`}
                              >
                                {getPartnerMonogram(cName)}
                              </span>
                              <div className="min-w-0">
                                <p className="font-semibold text-slate-900 dark:text-white truncate">
                                  {cName}
                                </p>
                                <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate tabular-nums">
                                  {cLoc} {cBilled > 0 ? `· FY ${formatSmartAmount(cBilled)}` : ''}
                                </p>
                              </div>
                            </div>
                            <span
                              className={`shrink-0 text-[10.5px] font-bold tabular-nums ${
                                cDue > 0
                                  ? 'text-rose-600 dark:text-rose-400'
                                  : 'text-emerald-600 dark:text-emerald-400'
                              }`}
                            >
                              {cDue > 0 ? formatSmartAmount(cDue) : '₹0'}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={goNextPartner}
              title="Next partner"
              aria-label="Next partner"
              className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
            >
              <ChevronRight className="size-4" />
            </button>
          </div>

          {/* Period Presets + Quick Exports */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800/80 p-0.5 text-[11px]">
              {(
                [
                  { id: 'fy', label: fyBounds.label },
                  { id: 'month', label: 'Month' },
                  { id: '90d', label: '90d' },
                  { id: 'all', label: 'All' },
                  { id: 'custom', label: 'Custom' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setPeriodPreset(opt.id)}
                  className={`rounded-md px-2.5 py-1 font-semibold transition-colors cursor-pointer ${
                    periodPreset === opt.id
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {periodPreset === 'custom' && (
              <div className="flex items-center gap-1 text-xs">
                <Calendar className="h-3.5 w-3.5 text-slate-400" />
                <input
                  type="date"
                  value={customFrom}
                  onChange={(e) => setCustomFrom(e.target.value)}
                  className="h-7 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-1.5 text-[11px]"
                />
                <span className="text-slate-400">–</span>
                <input
                  type="date"
                  value={customTo}
                  onChange={(e) => setCustomTo(e.target.value)}
                  className="h-7 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-1.5 text-[11px]"
                />
              </div>
            )}

            <button
              type="button"
              onClick={handleCallMode}
              title="Open in Call Mode"
              className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#1D4ED8] hover:bg-[#1E40AF] px-2.5 text-xs font-semibold text-white cursor-pointer"
            >
              <Phone className="size-3.5" />
              <span className="hidden xl:inline">Call</span>
            </button>
            <button
              type="button"
              onClick={handleWhatsApp}
              title="Send WhatsApp statement update"
              className="inline-flex size-8 items-center justify-center rounded-lg border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 cursor-pointer"
            >
              <MessageSquare className="size-3.5" />
            </button>
            <button
              type="button"
              onClick={() =>
                exportLedgerCsv({
                  customerName: cleanName,
                  periodLabel: dateRange.label,
                  rows: ledgerData.allRows,
                })
              }
              title="Export ledger CSV"
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
            >
              <Download className="size-3.5" />
              CSV
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              title="Print / Save A4 Statement PDF"
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
            >
              <Printer className="size-3.5" />
              PDF
            </button>
          </div>
        </div>

        {/* Selected Partner Context Row (Credit Limit, DL Status, Last Order, Dossier) */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 bg-slate-50/60 dark:bg-slate-900/40 text-[11px]">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0">
            <button
              type="button"
              onClick={() => openDetailModal(selectedCustomer, 'profile')}
              className="font-semibold text-[#1D4ED8] dark:text-blue-400 hover:underline cursor-pointer"
            >
              {cleanName}
            </button>
            <span className="text-slate-400">·</span>
            <span className="text-slate-600 dark:text-slate-300">{selectedCustomer.personName || 'Proprietor'}</span>
            {selectedCustomer.contact && (
              <button
                type="button"
                onClick={handleCopyPhone}
                className="inline-flex items-center gap-1 font-mono tabular-nums text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                {selectedCustomer.contact}
                {copiedPhone ? <Check className="size-3 text-emerald-600" /> : <Copy className="size-3 opacity-60" />}
              </button>
            )}
            <span className="text-slate-400">·</span>
            <span className="text-slate-500 dark:text-slate-400">Owner: {ownerShort}</span>
            {meta.monopolyStatus === 'Monopoly' && (
              <span className="inline-flex items-center gap-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200/70 dark:border-indigo-800/50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700 dark:text-indigo-300">
                <Lock className="size-2.5" /> Monopoly
              </span>
            )}
            <span className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-semibold ${dlBadgeCls}`}>
              {dlStatus.label}
            </span>
            <span className="rounded bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-[10px] font-mono text-slate-600 dark:text-slate-400">
              {meta.gstin ? `GST: ${meta.gstin}` : 'GSTIN missing'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-4 shrink-0 tabular-nums">
            <span className="text-slate-500 dark:text-slate-400">
              Avg Bill: <strong className="text-slate-800 dark:text-slate-100">{avgOrderVal > 0 ? formatSmartAmount(avgOrderVal) : '—'}</strong>
            </span>
            <span className="text-slate-500 dark:text-slate-400">
              Last Order: <strong className="text-slate-800 dark:text-slate-100">{formatOrderRecency(selectedCustomer.daysSinceLastOrder)}</strong>
            </span>
            <div className="flex items-center gap-2">
              <span className="text-slate-500 dark:text-slate-400">Credit:</span>
              <div className="w-20 h-1.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                <div
                  className={`h-full rounded-full ${
                    creditUtilPct >= 90 ? 'bg-rose-500' : creditUtilPct >= 65 ? 'bg-amber-500' : 'bg-emerald-500'
                  }`}
                  style={{ width: `${creditUtilPct}%` }}
                />
              </div>
              <span className="font-semibold text-slate-700 dark:text-slate-200">
                {creditUtilPct}% / {formatLakhs(creditLimit)}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* 5-Card Calm Executive KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="relative overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-3.5 shadow-xs">
          <div className="absolute inset-x-0 top-0 h-[2px] bg-[#0F1E3D] dark:bg-slate-500" />
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Opening Balance
          </p>
          <p className="mt-1 text-lg sm:text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-white leading-tight">
            {formatINR(Math.abs(ledgerData.openingBalance))}{' '}
            <span className="text-[11px] font-sans font-semibold text-slate-400">
              {ledgerData.openingBalance >= 0 ? 'Dr' : 'Cr'}
            </span>
          </p>
          <p className="mt-0.5 text-[10.5px] text-slate-400 tabular-nums">b/f {dateRange.from}</p>
        </div>

        <div className="relative overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-3.5 shadow-xs">
          <div className="absolute inset-x-0 top-0 h-[2px] bg-[#1D4ED8] dark:bg-blue-500" />
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Total Billed (Dr)
          </p>
          <p className="mt-1 text-lg sm:text-xl font-bold font-mono tabular-nums text-[#1E40AF] dark:text-blue-300 leading-tight">
            {formatINR(ledgerData.totalDebit)}
          </p>
          <p className="mt-0.5 text-[10.5px] text-slate-500 dark:text-slate-400 tabular-nums">
            {totalSalesEntries} entr{totalSalesEntries === 1 ? 'y' : 'ies'} ({ledgerData.invoiceCount} bill · {ledgerData.saleSyncCount} sync)
          </p>
        </div>

        <div className="relative overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-3.5 shadow-xs">
          <div className="absolute inset-x-0 top-0 h-[2px] bg-emerald-600 dark:bg-emerald-500" />
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Receipts Logged (Cr)
          </p>
          <p className="mt-1 text-lg sm:text-xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 leading-tight">
            {formatINR(ledgerData.totalCredit)}
          </p>
          <p className="mt-0.5 text-[10.5px] text-slate-500 dark:text-slate-400 tabular-nums">
            {ledgerData.paymentCount + ledgerData.cnCount} voucher(s) · {collectionPct}% logged
          </p>
        </div>

        <div className="relative overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-3.5 shadow-xs">
          <div
            className={`absolute inset-x-0 top-0 h-[2px] ${
              liveBalance > 0 ? 'bg-[#BE123C] dark:bg-rose-500' : 'bg-emerald-600 dark:bg-emerald-500'
            }`}
          />
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Live Balance (Marg)
          </p>
          <p
            className={`mt-1 text-lg sm:text-xl font-bold font-mono tabular-nums leading-tight ${
              liveBalance > 0
                ? 'text-rose-700 dark:text-rose-400'
                : 'text-emerald-700 dark:text-emerald-400'
            }`}
          >
            {formatINR(liveBalance)}{' '}
            <span className="text-[11px] font-sans font-semibold opacity-70">Dr</span>
          </p>
          <p className="mt-0.5 text-[10.5px] text-slate-500 dark:text-slate-400 tabular-nums">
            {hasBalanceVariance
              ? `Ledger: ${formatSmartAmount(ledgerData.closingBalance)}`
              : 'Matches ledger balance'}
          </p>
        </div>

        <div className="relative overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-3.5 shadow-xs col-span-2 lg:col-span-1">
          <div
            className={`absolute inset-x-0 top-0 h-[2px] ${
              latestReconciliation ? 'bg-indigo-600' : 'bg-amber-500'
            }`}
          />
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Sync &amp; Proof Vault
          </p>
          <div className="mt-1 flex items-center gap-1.5">
            {latestReconciliation ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/50 px-2 py-0.5 text-[10.5px] font-bold text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="h-3 w-3" /> Marg Locked
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800/50 px-2 py-0.5 text-[10.5px] font-bold text-amber-800 dark:text-amber-300">
                <Clock className="h-3 w-3" /> Pending Sync
              </span>
            )}
          </div>
          <p className="mt-1 text-[10.5px] text-slate-500 dark:text-slate-400 tabular-nums">
            Bills: {ledgerData.withGstPdf}/{totalSalesEntries} · LR: {ledgerData.withBilty}/{totalSalesEntries}
          </p>
        </div>
      </div>

      {/* Honest Reconciliation Variance Alert */}
      {hasBalanceVariance && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 dark:border-amber-800/60 bg-amber-50/75 dark:bg-amber-950/25 px-3.5 py-2.5 text-xs text-amber-950 dark:text-amber-200 print:hidden">
          <div className="flex items-start gap-2 min-w-0">
            <Info className="size-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <p className="leading-snug">
              <strong>Reconciliation variance:</strong> Period ledger computes{' '}
              <span className="font-mono font-bold tabular-nums">{formatINR(Math.abs(ledgerData.closingBalance))}</span>{' '}
              ({ledgerData.closingBalance >= 0 ? 'Dr' : 'Cr'}), while live partner balance is{' '}
              <span className="font-mono font-bold tabular-nums">{formatINR(liveBalance)}</span>.{' '}
              {balanceVariance > 0
                ? `${formatINR(balanceVariance)} appears settled outside logged CRM receipts.`
                : `${formatINR(Math.abs(balanceVariance))} opening/prior-FY balance is not itemized in this period.`}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowPaymentModal(true)}
              className="rounded-md border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-[11px] font-semibold text-amber-900 dark:text-amber-200 hover:bg-amber-100 cursor-pointer"
            >
              Log Payment
            </button>
            <button
              type="button"
              onClick={() => setShowMargWizard(true)}
              className="rounded-md bg-amber-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-amber-700 cursor-pointer"
            >
              Reconcile Marg CSV
            </button>
          </div>
        </div>
      )}

      {/* CFO Mini-Analytics Row: Monthly Cashflow Chart + FIFO Aging Breakdown */}
      {(totalSalesEntries > 0 || ledgerData.totalCredit > 0 || liveBalance > 0) && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 print:hidden">
          <div className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-3.5 shadow-xs">
            <div className="flex items-center justify-between mb-2">
              <p className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                Billing vs Receipts Flow ({dateRange.label})
              </p>
              <div className="flex items-center gap-3 text-[10.5px] font-medium text-slate-500 dark:text-slate-400">
                <span className="inline-flex items-center gap-1">
                  <span className="size-2 rounded-xs bg-[#1D4ED8]" /> Billed
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="size-2 rounded-xs bg-emerald-500" /> Receipts
                </span>
              </div>
            </div>
            <div className="h-[124px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={monthlyChartData} margin={{ top: 4, right: 6, left: -12, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(148,163,184,0.22)" />
                  <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <YAxis
                    tick={{ fontSize: 9.5, fill: '#64748b' }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v) => (v >= 100000 ? `${(v / 100000).toFixed(0)}L` : v >= 1000 ? `${Math.round(v / 1000)}k` : `${v}`)}
                  />
                  <Tooltip
                    formatter={(val: unknown) => formatINR(Number(val) || 0)}
                    contentStyle={{
                      fontSize: '11px',
                      borderRadius: '8px',
                      border: '1px solid #cbd5e1',
                    }}
                  />
                  <Bar dataKey="billed" name="Billed" fill="#1D4ED8" radius={[3, 3, 0, 0]} maxBarSize={22} />
                  <Bar dataKey="paid" name="Receipts" fill="#10B981" radius={[3, 3, 0, 0]} maxBarSize={22} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-3.5 shadow-xs flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                  FIFO Receivables Aging
                </p>
                <span className="text-[10.5px] font-semibold tabular-nums text-slate-500 dark:text-slate-400">
                  {formatSmartAmount(liveBalance)} live
                </span>
              </div>
              {liveBalance <= 0 ? (
                <div className="mt-5 flex items-center gap-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-200/70 dark:border-emerald-800/40 px-3 py-2.5 text-xs text-emerald-800 dark:text-emerald-300">
                  <CheckCircle2 className="size-4 shrink-0" />
                  <span>Account clear — zero overdue balance.</span>
                </div>
              ) : (
                <>
                  <div className="mt-3 flex h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                    {agingBuckets.map((b) =>
                      b.amount > 0 ? (
                        <div
                          key={b.key}
                          className={b.barClass}
                          style={{ width: `${(b.amount / Math.max(1, liveBalance)) * 100}%` }}
                          title={`${b.label}: ${formatINR(b.amount)}`}
                        />
                      ) : null,
                    )}
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    {agingBuckets.map((b) => (
                      <div
                        key={b.key}
                        className="rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-100 dark:border-slate-800 px-2.5 py-1.5"
                      >
                        <div className="flex items-center gap-1.5 text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                          <span className={`size-1.5 rounded-full ${b.barClass}`} />
                          {b.label}
                        </div>
                        <p className={`text-xs font-bold font-mono tabular-nums mt-0.5 ${b.amount > 0 ? b.textClass : 'text-slate-400'}`}>
                          {formatINR(b.amount)}
                        </p>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
            {agingBuckets[3].amount > 0 && (
              <p className="mt-2 inline-flex items-center gap-1 text-[10.5px] font-semibold text-rose-600 dark:text-rose-400">
                <AlertCircle className="size-3" /> Follow up {formatINR(agingBuckets[3].amount)} aged 90d+
              </p>
            )}
          </div>
        </div>
      )}

      {/* Chronological Ledger Statement Table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] shadow-xs overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 px-4 py-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              {cleanName} — Statement ({dateRange.label})
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              {visibleRows.length} of {ledgerData.allRows.length} entries · Click proof badges to preview GST bills, receipts &amp; Bilty LRs
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-slate-400" />
              <input
                type="text"
                value={ledgerSearch}
                onChange={(e) => setLedgerSearch(e.target.value)}
                placeholder="Filter voucher, LR..."
                className="h-7 w-44 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 pl-8 pr-6 text-[11px] text-slate-900 dark:text-white"
              />
              {ledgerSearch && (
                <button
                  type="button"
                  onClick={() => setLedgerSearch('')}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="size-3" />
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => setClaimsOpen((v) => !v)}
              className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                claimsOpen
                  ? 'border-rose-600 bg-rose-600 text-white'
                  : 'border-rose-200 dark:border-rose-800/60 bg-rose-50/70 dark:bg-rose-950/30 text-rose-800 dark:text-rose-200 hover:bg-rose-100'
              }`}
            >
              <ShieldAlert className="size-3.5" />
              Claims &amp; Expiry ({claims.length})
            </button>
            {ledgerData.supersededCount > 0 && (
              <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showSuperseded}
                  onChange={(e) => setShowSuperseded(e.target.checked)}
                  className="size-3.5 rounded accent-blue-600"
                />
                Superseded ({ledgerData.supersededCount})
              </label>
            )}
          </div>
        </div>

        {/* Filter Chips */}
        <div className="flex flex-wrap items-center gap-1.5 px-4 py-2 border-b border-slate-100 dark:border-slate-800 print:hidden">
          {(
            [
              { id: 'all', label: 'All', count: ledgerData.allRows.length },
              { id: 'sale', label: 'Sales / Bills', count: totalSalesEntries },
              { id: 'payment', label: 'Payments', count: ledgerData.paymentCount },
              ...(ledgerData.cnCount > 0
                ? [{ id: 'cn' as const, label: 'Credit Notes', count: ledgerData.cnCount }]
                : []),
              ...(missingBillCount > 0
                ? [{ id: 'missing-bill' as const, label: 'Missing GST Bill', count: missingBillCount }]
                : []),
              ...(missingLrCount > 0
                ? [{ id: 'missing-lr' as const, label: 'Missing LR', count: missingLrCount }]
                : []),
            ] as Array<{ id: EntryFilter; label: string; count: number }>
          ).map((chip) => {
            const active = entryFilter === chip.id;
            return (
              <button
                key={chip.id}
                type="button"
                onClick={() => setEntryFilter(chip.id)}
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold cursor-pointer tabular-nums transition-colors ${
                  active
                    ? 'bg-[#0F1E3D] border-[#0F1E3D] text-white dark:bg-blue-600 dark:border-blue-600'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                {chip.label}
                <span className={`text-[10px] rounded px-1 ${active ? 'bg-white/20' : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'}`}>
                  {chip.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="overflow-x-auto max-h-[540px] overflow-y-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead className="sticky top-0 z-10 border-b border-[#C7D9F2] bg-[#EBF2FC] text-[10px] font-semibold uppercase tracking-wider text-[#1E3A5F] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
              <tr>
                <th className="px-3.5 py-2.5 whitespace-nowrap">Date</th>
                <th className="px-2.5 py-2.5 whitespace-nowrap">Voucher / Ref</th>
                <th className="px-2.5 py-2.5 whitespace-nowrap">Type</th>
                <th className="px-2.5 py-2.5">Particulars &amp; Proof Vault</th>
                <th className="px-2.5 py-2.5 text-right whitespace-nowrap">Debit (₹)</th>
                <th className="px-2.5 py-2.5 text-right whitespace-nowrap">Credit (₹)</th>
                <th className="px-2.5 py-2.5 text-right whitespace-nowrap">Running Bal</th>
                <th className="px-3.5 py-2.5 whitespace-nowrap">Source</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              <tr className="bg-slate-50/70 dark:bg-slate-900/50 font-semibold">
                <td className="px-3.5 py-2 font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap">
                  {periodPreset === 'all' ? '—' : dateRange.from}
                </td>
                <td className="px-2.5 py-2 text-slate-400">—</td>
                <td className="px-2.5 py-2 text-slate-500 dark:text-slate-400">Opening</td>
                <td className="px-2.5 py-2 text-slate-800 dark:text-slate-200">Opening Balance b/f</td>
                <td className="px-2.5 py-2 text-right font-mono tabular-nums text-slate-400">—</td>
                <td className="px-2.5 py-2 text-right font-mono tabular-nums text-slate-400">—</td>
                <td className="px-2.5 py-2 text-right font-mono tabular-nums text-slate-900 dark:text-white whitespace-nowrap">
                  {formatINR(Math.abs(ledgerData.openingBalance))}{' '}
                  <span className="text-[10px] text-slate-400">
                    {ledgerData.openingBalance >= 0 ? 'Dr' : 'Cr'}
                  </span>
                </td>
                <td className="px-3.5 py-2 text-slate-400">—</td>
              </tr>

              {visibleRows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-12 text-center text-slate-500 dark:text-slate-400">
                    No entries match this filter/period. Try switching to <strong>All</strong> or upload a GST Invoice / Marg ERP CSV.
                  </td>
                </tr>
              ) : (
                visibleRows.map((r) => (
                  <tr
                    key={r.id}
                    className={`transition-colors ${
                      r.isSuperseded
                        ? 'bg-rose-500/5 opacity-65 line-through'
                        : 'hover:bg-slate-50/90 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <td className="px-3.5 py-2 font-mono text-slate-600 dark:text-slate-400 whitespace-nowrap tabular-nums">
                      {r.date}
                    </td>
                    <td className="px-2.5 py-2 font-mono font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {r.voucherNo}
                    </td>
                    <td className="px-2.5 py-2 whitespace-nowrap">
                      <span
                        className={`inline-flex rounded px-1.5 py-0.5 text-[10px] font-bold ${
                          r.type === 'Sale'
                            ? 'bg-blue-50 text-blue-700 border border-blue-200/70 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800/50'
                            : r.type === 'Payment'
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200/70 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/50'
                              : 'bg-amber-50 text-amber-800 border border-amber-200/70 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/50'
                        }`}
                      >
                        {r.type}
                      </span>
                    </td>
                    <td className="px-2.5 py-2">
                      <p className="text-slate-800 dark:text-slate-200 font-medium">{r.particulars}</p>
                      <div className="mt-1 flex flex-wrap items-center gap-1 print:hidden">
                        {r.gstDocUrl ? (
                          <button
                            type="button"
                            onClick={() =>
                              setPreviewDoc({
                                title: `GST Invoice ${r.voucherNo}`,
                                subtitle: cleanName,
                                url: r.gstDocUrl!,
                              })
                            }
                            className="inline-flex items-center gap-1 rounded border border-blue-200 dark:border-blue-800/60 bg-blue-50 dark:bg-blue-950/40 px-1.5 py-0.5 text-[10px] font-semibold text-blue-700 dark:text-blue-300 hover:bg-blue-100 cursor-pointer"
                          >
                            <FileText className="h-2.5 w-2.5" /> GST Bill
                          </button>
                        ) : (
                          r.type === 'Sale' && !r.isSuperseded && (
                            <button
                              type="button"
                              onClick={() => setShowGstModal(true)}
                              className="inline-flex items-center gap-0.5 rounded border border-dashed border-slate-300 dark:border-slate-700 px-1.5 py-0.5 text-[9.5px] font-medium text-slate-400 hover:text-blue-600 hover:border-blue-400 cursor-pointer"
                            >
                              + Attach Bill
                            </button>
                          )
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
                            className="inline-flex items-center gap-1 rounded border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50 dark:bg-emerald-950/40 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 cursor-pointer"
                          >
                            <CreditCard className="h-2.5 w-2.5" /> Receipt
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
                            className="inline-flex items-center gap-1 rounded border border-amber-200 dark:border-amber-800/60 bg-amber-50 dark:bg-amber-950/40 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:text-amber-300 hover:bg-amber-100 cursor-pointer"
                          >
                            <Truck className="h-2.5 w-2.5" /> LR {r.biltyLr || ''}
                          </button>
                        ) : r.biltyLr ? (
                          <span className="inline-flex items-center gap-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:text-slate-300">
                            <Truck className="h-2.5 w-2.5" /> LR: {r.biltyLr}
                          </span>
                        ) : (
                          r.type === 'Sale' && !r.isSuperseded && (
                            <button
                              type="button"
                              onClick={() => setShowBiltyModal(true)}
                              className="inline-flex items-center gap-0.5 rounded border border-dashed border-slate-300 dark:border-slate-700 px-1.5 py-0.5 text-[9.5px] font-medium text-slate-400 hover:text-amber-600 hover:border-amber-400 cursor-pointer"
                            >
                              + LR
                            </button>
                          )
                        )}
                        {r.type === 'Sale' && !r.isSuperseded && r.invoiceId && (
                          <select
                            aria-label={`Dispatch status for ${r.voucherNo}`}
                            value={r.fulfillmentStatus || 'Marg Billed'}
                            onChange={(e) =>
                              void handleFulfillmentChange(
                                r.invoiceId!,
                                e.target.value as InvoiceFulfillmentStatus,
                              )
                            }
                            className={`h-5 rounded border px-1.5 text-[9.5px] font-bold cursor-pointer ${
                              r.fulfillmentStatus === 'Delivered'
                                ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200'
                                : r.fulfillmentStatus === 'LR Dispatched'
                                  ? 'border-sky-300 bg-sky-50 text-sky-800 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-200'
                                  : r.fulfillmentStatus === 'Claim Raised'
                                    ? 'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-200'
                                    : r.fulfillmentStatus === 'Packed'
                                      ? 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200'
                                      : 'border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                            }`}
                          >
                            <option value="Marg Billed">Marg Billed</option>
                            <option value="Packed">Packed</option>
                            <option value="LR Dispatched">LR Dispatched</option>
                            <option value="Delivered">Delivered</option>
                            <option value="Claim Raised">Claim Raised</option>
                          </select>
                        )}
                      </div>
                    </td>
                    <td className="px-2.5 py-2 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {r.debit > 0 ? formatINR(r.debit) : '—'}
                    </td>
                    <td className="px-2.5 py-2 text-right font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                      {r.credit > 0 ? formatINR(r.credit) : '—'}
                    </td>
                    <td className="px-2.5 py-2 text-right font-mono font-bold tabular-nums text-slate-900 dark:text-white whitespace-nowrap">
                      {formatINR(Math.abs(r.runningBalance))}{' '}
                      <span className="text-[10px] font-sans font-semibold text-slate-400">
                        {r.runningBalance >= 0 ? 'Dr' : 'Cr'}
                      </span>
                    </td>
                    <td className="px-3.5 py-2 whitespace-nowrap">
                      {r.isProvisional ? (
                        <span
                          title="Provisional CRM booking — will be automatically replaced when Marg ERP data covering this date is uploaded"
                          className="inline-flex rounded border border-amber-300 dark:border-amber-700/70 bg-amber-50 dark:bg-amber-950/40 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-300"
                        >
                          Temporary · {r.voucherNo}
                        </span>
                      ) : r.source === 'MARG_RECONCILED' || r.source === 'MARG_IMPORTED' ? (
                        <span
                          title={
                            r.sourceProformaId
                              ? 'Converted CRM Proforma Sale finalized by authoritative Marg ERP bill'
                              : 'Final authoritative Marg ERP entry'
                          }
                          className="inline-flex rounded border border-indigo-200 dark:border-indigo-800/60 bg-indigo-50 dark:bg-indigo-950/50 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700 dark:text-indigo-300"
                        >
                          Marg Final
                        </span>
                      ) : r.source === 'SALES_SYNC' ? (
                        <span className="inline-flex rounded border border-sky-200 dark:border-sky-800/60 bg-sky-50 dark:bg-sky-950/40 px-1.5 py-0.5 text-[10px] font-semibold text-sky-700 dark:text-sky-300">
                          Marg Sync
                        </span>
                      ) : r.source === 'SUPERSEDED_BY_MARG' ? (
                        <span className="inline-flex rounded border border-rose-200 dark:border-rose-800/60 bg-rose-50 dark:bg-rose-950/40 px-1.5 py-0.5 text-[10px] font-bold text-rose-700 dark:text-rose-300">
                          Superseded
                        </span>
                      ) : (
                        <span className="inline-flex rounded border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                          CRM
                        </span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
            <tfoot className="sticky bottom-0 z-10 border-t-2 border-[#C7D9F2] bg-[#EBF2FC] text-[#1E3A5F] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 font-bold">
              <tr>
                <td colSpan={4} className="px-3.5 py-2.5 text-xs">
                  Period Totals ({dateRange.label})
                </td>
                <td className="px-2.5 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                  {formatINR(ledgerData.totalDebit)}
                </td>
                <td className="px-2.5 py-2.5 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                  {formatINR(ledgerData.totalCredit)}
                </td>
                <td className="px-2.5 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                  {formatINR(Math.abs(ledgerData.closingBalance))}{' '}
                  <span className="text-[10px] font-sans opacity-75">
                    {ledgerData.closingBalance >= 0 ? 'Dr' : 'Cr'}
                  </span>
                </td>
                <td className="px-3.5 py-2.5" />
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {/* Print-Only Signature Block */}
      <div className="hidden print:flex justify-between items-end pt-10 text-xs text-slate-600">
        <div>
          <p>Receiver&apos;s Signature &amp; Stamp</p>
          <p className="mt-6 border-t border-slate-400 pt-1 w-48">{cleanName}</p>
        </div>
        <div className="text-right">
          <p className="font-semibold text-slate-900">
            For {company.legalCompanyName || 'Madrosc Pharma'}
          </p>
          <p className="mt-6 border-t border-slate-400 pt-1 w-48 ml-auto">Authorized Signatory</p>
        </div>
      </div>

      {/* Claims & Expiry Returns Drawer Panel */}
      {claimsOpen && selectedCustomer && (
        <div className="rounded-xl border border-rose-200 dark:border-rose-800/70 bg-white dark:bg-[#0E1525] shadow-sm overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rose-200/70 dark:border-rose-800/50 bg-rose-50/60 dark:bg-rose-950/30 px-4 py-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                <ShieldAlert className="size-4 text-rose-600" />
                Breakage, Short-Expiry &amp; Credit Claims — {cleanName}
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Track expiry returns, transit damage, and credit notes cleanly without disturbing Marg ledger balances.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setClaimsOpen(false)}
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-200/60 cursor-pointer"
            >
              <X className="size-4" />
            </button>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 p-4">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!selectedCustomer || savingClaim) return;
                setSavingClaim(true);
                try {
                  const matchedInv = customerInvoices.find(
                    (i) => (i.invoiceNo || '').toLowerCase() === claimInvoiceNo.trim().toLowerCase(),
                  );
                  const created = await createInvoiceClaimInDb({
                    customerId: selectedCustomer.id,
                    invoiceId: matchedInv?.id || null,
                    invoiceNo: claimInvoiceNo.trim() || null,
                    claimType,
                    brandName: claimBrandName.trim() || null,
                    batchNo: claimBatchNo.trim() || null,
                    claimQty: Math.max(0, Number(claimQty) || 0),
                    claimAmount: Math.max(0, Number(claimAmount) || 0),
                    notes: claimNotes.trim() || null,
                    createdBy: actorName,
                  });
                  setClaims((prev) => [created, ...prev]);
                  setClaimInvoiceNo('');
                  setClaimBrandName('');
                  setClaimBatchNo('');
                  setClaimQty('1');
                  setClaimAmount('0');
                  setClaimNotes('');
                  addToast('Logged invoice claim.', 'success');
                } catch (err: any) {
                  addToast(err?.message || 'Unable to log claim.', 'error');
                } finally {
                  setSavingClaim(false);
                }
              }}
              className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 p-3.5 space-y-2.5 text-xs"
            >
              <h4 className="font-bold text-slate-800 dark:text-slate-100">Raise New Claim Ticket</h4>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10.5px] font-semibold mb-0.5">Claim Type</label>
                  <select
                    value={claimType}
                    onChange={(e) => setClaimType(e.target.value as InvoiceClaimRow['claimType'])}
                    className="w-full h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-xs"
                  >
                    <option value="Short Expiry">Short Expiry</option>
                    <option value="Breakage / Transit Damage">Breakage / Transit Damage</option>
                    <option value="Shortage / Missing Box">Shortage / Missing Box</option>
                    <option value="Rate Difference">Rate Difference</option>
                    <option value="Other">Other</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10.5px] font-semibold mb-0.5">Marg Bill #</label>
                  <input
                    type="text"
                    value={claimInvoiceNo}
                    onChange={(e) => setClaimInvoiceNo(e.target.value)}
                    placeholder="e.g. MP-0421"
                    className="w-full h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-xs"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={claimBrandName}
                  onChange={(e) => setClaimBrandName(e.target.value)}
                  placeholder="Product brand"
                  className="h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-xs"
                />
                <input
                  type="text"
                  value={claimBatchNo}
                  onChange={(e) => setClaimBatchNo(e.target.value)}
                  placeholder="Batch no."
                  className="h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-xs"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  min={0}
                  value={claimQty}
                  onChange={(e) => setClaimQty(e.target.value)}
                  placeholder="Claim Qty"
                  className="h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 font-mono text-xs tabular-nums"
                />
                <input
                  type="number"
                  min={0}
                  value={claimAmount}
                  onChange={(e) => setClaimAmount(e.target.value)}
                  placeholder="Claim ₹ Value"
                  className="h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 font-mono text-xs tabular-nums"
                />
              </div>
              <input
                type="text"
                value={claimNotes}
                onChange={(e) => setClaimNotes(e.target.value)}
                placeholder="Note / courier return detail"
                className="w-full h-8 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-xs"
              />
              <button
                type="submit"
                disabled={savingClaim}
                className="w-full h-8 rounded-lg bg-rose-600 hover:bg-rose-700 text-xs font-bold text-white cursor-pointer disabled:opacity-60"
              >
                {savingClaim ? 'Saving Claim...' : 'Log Claim Ticket'}
              </button>
            </form>

            <div className="lg:col-span-7 overflow-x-auto max-h-[260px] overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800">
              {claims.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-400">
                  No open or historical breakage/expiry claims logged for {cleanName}.
                </div>
              ) : (
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-800 text-[10px] font-bold uppercase text-slate-500">
                    <tr>
                      <th className="px-3 py-2">Type &amp; Bill</th>
                      <th className="px-3 py-2">SKU / Batch</th>
                      <th className="px-3 py-2 text-right">Claim (₹)</th>
                      <th className="px-3 py-2">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {claims.map((cl) => (
                      <tr key={cl.id}>
                        <td className="px-3 py-2">
                          <div className="font-bold text-foreground">{cl.claimType}</div>
                          <div className="text-[10.5px] text-slate-500">
                            {cl.invoiceNo ? `Bill ${cl.invoiceNo}` : 'General'} · {cl.createdAt.slice(0, 10)}
                          </div>
                        </td>
                        <td className="px-3 py-2 text-[11px]">
                          {cl.brandName || '—'} {cl.batchNo ? `(${cl.batchNo})` : ''} · {cl.claimQty}u
                        </td>
                        <td className="px-3 py-2 text-right font-mono font-bold tabular-nums">
                          {formatINR(cl.claimAmount)}
                        </td>
                        <td className="px-3 py-2">
                          <select
                            value={cl.status}
                            onChange={async (e) => {
                              const nextSt = e.target.value as InvoiceClaimRow['status'];
                              try {
                                await updateInvoiceClaimStatusInDb({
                                  claimId: cl.id,
                                  status: nextSt,
                                  resolvedBy: actorName,
                                });
                                setClaims((prev) =>
                                  prev.map((row) => (row.id === cl.id ? { ...row, status: nextSt } : row)),
                                );
                                addToast(`Claim marked "${nextSt}"`, 'success');
                              } catch (err: any) {
                                addToast(err?.message || 'Failed to update claim.', 'error');
                              }
                            }}
                            className="h-7 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-[10.5px] font-semibold"
                          >
                            <option value="Open">Open</option>
                            <option value="Under Review">Under Review</option>
                            <option value="Credit Note Issued">Credit Note Issued</option>
                            <option value="Rejected">Rejected</option>
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Existing Document & Reconciliation Modals */}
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
