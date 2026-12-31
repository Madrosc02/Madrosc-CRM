import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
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
  History,
  Info,
  Lock,
  MessageSquare,
  Pencil,
  Phone,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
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
import { useUserPermissions } from '../hooks/useUserPermissions';
import {
  fetchCustomerArchivedLedgerRows,
  fetchLedgerAuditLogsForCustomer,
} from '../services/api';
import {
  createInvoiceClaimInDb,
  fetchInvoiceClaimsForCustomer,
  updateInvoiceClaimStatusInDb,
  updateInvoiceFulfillmentStatusInDb,
  type InvoiceClaimRow,
  type InvoiceFulfillmentStatus,
} from '../services/workingCapitalApi';
import { buildPartnerCallContext, buildReconciledOrders } from '../lib/analyticsHubEngine';
import { formatINR, formatLakhs } from '../lib/currencyFormat';
import {
  buildCanonicalPartyLedger,
  getIndianFyBounds,
  getLedgerEntryPermissions,
  type UnifiedLedgerEntry,
} from '../lib/ledgerEngine';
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
import { BiltyUploadModal } from '../components/financial/BiltyUploadModal';
import { DocumentPreviewModal } from '../components/financial/DocumentPreviewModal';
import { GstInvoiceUploadModal } from '../components/financial/GstInvoiceUploadModal';
import { LedgerAuditPanel } from '../components/financial/LedgerAuditDrawer';
import { LedgerEditTransactionModal } from '../components/financial/LedgerEditTransactionModal';
import { MargReconciliationWizardModal } from '../components/financial/MargReconciliationWizardModal';
import { PaymentProofModal } from '../components/financial/PaymentProofModal';
import type {
  Customer,
  Invoice,
  LedgerEntryAuditLog,
  Payment,
  Sale,
} from '../types';

type PeriodPreset = 'fy' | 'month' | '90d' | 'all' | 'custom';
type EntryFilter =
  | 'all'
  | 'sale'
  | 'payment'
  | 'cn'
  | 'unpaid'
  | 'missing-bill'
  | 'missing-lr'
  | 'edited';
type MainTab = 'statement' | 'open-bills' | 'claims' | 'audit';
type PickerScope = 'all' | 'dues' | 'billed';
type AgingKey = '0-30' | '31-60' | '61-90' | '90+';

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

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

/**
 * Smart Y-axis formatter that never emits duplicate "3L, 3L" ticks.
 */
function formatChartAxisINR(v: number): string {
  const num = Number(v) || 0;
  if (Math.abs(num) < 1) return '₹0';
  if (Math.abs(num) >= 100000) {
    const l = num / 100000;
    const label = l >= 10 || Math.abs(l - Math.round(l)) < 0.04 ? Math.round(l).toString() : l.toFixed(1);
    return `₹${label}L`;
  }
  if (Math.abs(num) >= 1000) {
    return `₹${Math.round(num / 1000)}k`;
  }
  return `₹${Math.round(num)}`;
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
    syncCustomerBalanceToLedger,
    restoreLedgerEntry,
  } = useApp();
  const { user, userDisplayName, userRole, enterpriseRole } = useAuth();
  const { hasAuthority } = useUserPermissions();

  const actorName = userDisplayName || user?.email?.split('@')[0] || 'Executive';
  const emailLower = (user?.email || '').trim().toLowerCase();
  const isLedgerAdmin =
    emailLower === 'mirmehrajahmad31@gmail.com' ||
    userRole === 'admin' ||
    enterpriseRole === 'super_admin';
  const canEditManual =
    isLedgerAdmin ||
    userRole === 'manager' ||
    enterpriseRole === 'sales_manager' ||
    enterpriseRole === 'accounts_billing' ||
    hasAuthority('can_edit_leads') ||
    hasAuthority('can_upload_marg_ledger');

  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerQuery, setPickerQuery] = useState('');
  const [pickerScope, setPickerScope] = useState<PickerScope>('all');
  const [copiedPhone, setCopiedPhone] = useState(false);
  const pickerRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const [periodPreset, setPeriodPreset] = useState<PeriodPreset>('fy');
  const fyBounds = useMemo(() => getIndianFyBounds(), []);
  const monthBounds = useMemo(() => getCurrentMonthBounds(), []);
  const [customFrom, setCustomFrom] = useState(fyBounds.from);
  const [customTo, setCustomTo] = useState(fyBounds.to);
  const [mainTab, setMainTab] = useState<MainTab>('statement');
  const [entryFilter, setEntryFilter] = useState<EntryFilter>('all');
  const [activeAgingFilter, setActiveAgingFilter] = useState<AgingKey | null>(null);
  const [ledgerSearch, setLedgerSearch] = useState('');
  const [showSuperseded, setShowSuperseded] = useState(false);
  const [syncingBalance, setSyncingBalance] = useState(false);

  const [showGstModal, setShowGstModal] = useState(false);
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [showBiltyModal, setShowBiltyModal] = useState(false);
  const [showMargWizard, setShowMargWizard] = useState(false);
  const [editingEntry, setEditingEntry] = useState<UnifiedLedgerEntry | null>(null);
  const [previewDoc, setPreviewDoc] = useState<{ title: string; subtitle?: string; url: string } | null>(null);
  const [fulfillmentOverrides, setFulfillmentOverrides] = useState<Record<string, InvoiceFulfillmentStatus>>({});

  const [claims, setClaims] = useState<InvoiceClaimRow[]>([]);
  const [claimType, setClaimType] = useState<InvoiceClaimRow['claimType']>('Short Expiry');
  const [claimInvoiceNo, setClaimInvoiceNo] = useState('');
  const [claimBrandName, setClaimBrandName] = useState('');
  const [claimBatchNo, setClaimBatchNo] = useState('');
  const [claimQty, setClaimQty] = useState('1');
  const [claimAmount, setClaimAmount] = useState('0');
  const [claimNotes, setClaimNotes] = useState('');
  const [savingClaim, setSavingClaim] = useState(false);

  const [auditLogs, setAuditLogs] = useState<LedgerEntryAuditLog[]>([]);
  const [archivedRows, setArchivedRows] = useState<{
    invoices: Invoice[];
    payments: Payment[];
    sales: Sale[];
  }>({ invoices: [], payments: [], sales: [] });

  const company = useMemo(() => getEnterpriseSettings().company, []);

  // Reconciled FY billed per customer (1-to-1 deduplication matching Party Ledger & Call Mode!)
  const fyBilledByCustomer = useMemo(() => {
    const map = new Map<string, number>();
    const reconciled = buildReconciledOrders(sales, invoices);
    for (const o of reconciled) {
      if (o.date < fyBounds.from || o.date > fyBounds.to) continue;
      map.set(o.customerId, (map.get(o.customerId) || 0) + o.amount);
    }
    return map;
  }, [invoices, sales, fyBounds]);

  // Sort partners thoughtfully: FY billed desc, dues desc, then name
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

  const loadAuditAndClaims = useCallback(async () => {
    if (!selectedCustomer?.id) {
      setClaims([]);
      setAuditLogs([]);
      setArchivedRows({ invoices: [], payments: [], sales: [] });
      return;
    }
    const [claimRows, logs, archived] = await Promise.all([
      fetchInvoiceClaimsForCustomer(selectedCustomer.id, isDemoMode),
      isDemoMode ? Promise.resolve([]) : fetchLedgerAuditLogsForCustomer(selectedCustomer.id),
      isDemoMode
        ? Promise.resolve({ invoices: [], payments: [], sales: [] })
        : fetchCustomerArchivedLedgerRows(selectedCustomer.id),
    ]);
    setClaims(claimRows);
    setAuditLogs(logs);
    setArchivedRows(archived);
  }, [selectedCustomer?.id, isDemoMode]);

  // All hooks MUST run unconditionally before early returns (fixes Rules of Hooks crash!)
  useEffect(() => {
    void loadAuditAndClaims();
  }, [loadAuditAndClaims]);

  // Reset per-partner filters when switching accounts
  useEffect(() => {
    setActiveAgingFilter(null);
    setEntryFilter('all');
    setLedgerSearch('');
    setEditingEntry(null);
  }, [selectedCustomer?.id]);

  // Outside-click / Escape for partner picker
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

  // Tally-style power-user keyboard shortcuts: [ / ] prev/next partner, / focus search
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (isTyping || editingEntry || showGstModal || showPaymentModal || showBiltyModal || showMargWizard) return;
      if (e.key === '/') {
        e.preventDefault();
        searchInputRef.current?.focus();
      } else if (e.key === '[' && orderedCustomers.length > 1) {
        const prevIdx = (selectedIdx - 1 + orderedCustomers.length) % orderedCustomers.length;
        navigate(`/ledger/${orderedCustomers[prevIdx].id}`);
      } else if (e.key === ']' && orderedCustomers.length > 1) {
        const nextIdx = (selectedIdx + 1) % orderedCustomers.length;
        navigate(`/ledger/${orderedCustomers[nextIdx].id}`);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    orderedCustomers,
    selectedIdx,
    navigate,
    editingEntry,
    showGstModal,
    showPaymentModal,
    showBiltyModal,
    showMargWizard,
  ]);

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

  // Merge active context rows + archived (superseded/voided) rows fetched from DB without duplicates
  const customerInvoices = useMemo(() => {
    if (!selectedCustomer) return [];
    const active = invoices.filter((i) => i.customerId === selectedCustomer.id);
    const seen = new Set(active.map((i) => i.id));
    const extras = archivedRows.invoices.filter((i) => !seen.has(i.id));
    return [...active, ...extras];
  }, [invoices, archivedRows.invoices, selectedCustomer]);

  const customerSales = useMemo(() => {
    if (!selectedCustomer) return [];
    const active = sales.filter((s) => s.customerId === selectedCustomer.id);
    const seen = new Set(active.map((s) => s.id));
    const extras = archivedRows.sales.filter((s) => !seen.has(s.id));
    return [...active, ...extras];
  }, [sales, archivedRows.sales, selectedCustomer]);

  const customerPayments = useMemo(() => {
    if (!selectedCustomer) return [];
    const active = allPayments.filter((p) => p.customerId === selectedCustomer.id);
    const seen = new Set(active.map((p) => p.id));
    const extras = archivedRows.payments.filter((p) => !seen.has(p.id));
    return [...active, ...extras];
  }, [allPayments, archivedRows.payments, selectedCustomer]);

  const latestReconciliation = useMemo(
    () =>
      selectedCustomer
        ? margReconciliations.find((r) => r.customerId === selectedCustomer.id) || null
        : null,
    [margReconciliations, selectedCustomer],
  );

  const customerReconciliations = useMemo(
    () =>
      selectedCustomer
        ? margReconciliations.filter((r) => r.customerId === selectedCustomer.id)
        : [],
    [margReconciliations, selectedCustomer],
  );

  const ledgerData = useMemo(() => {
    if (!selectedCustomer) return null;
    return buildCanonicalPartyLedger({
      customer: selectedCustomer,
      invoices: customerInvoices,
      sales: customerSales,
      payments: customerPayments,
      dateFrom: dateRange.from,
      dateTo: dateRange.to,
      showSuperseded,
      fulfillmentOverrides,
    });
  }, [
    selectedCustomer,
    customerInvoices,
    customerSales,
    customerPayments,
    dateRange,
    showSuperseded,
    fulfillmentOverrides,
  ]);

  const visibleRows = useMemo(() => {
    if (!ledgerData) return [];
    const q = ledgerSearch.trim().toLowerCase();
    return ledgerData.allRows.filter((r) => {
      const settlement = ledgerData.settlementByEntryId[r.id];
      if (activeAgingFilter) {
        if (!settlement || settlement.status === 'Settled' || settlement.bucketKey !== activeAgingFilter) {
          return false;
        }
      }
      if (entryFilter === 'sale' && r.type !== 'Sale') return false;
      if (entryFilter === 'payment' && r.type !== 'Payment') return false;
      if (entryFilter === 'cn' && r.type !== 'Credit Note') return false;
      if (entryFilter === 'unpaid' && (!settlement || settlement.status === 'Settled')) return false;
      if (entryFilter === 'missing-bill' && (r.type !== 'Sale' || r.isSuperseded || Boolean(r.gstDocUrl))) return false;
      if (entryFilter === 'missing-lr' && (r.type !== 'Sale' || r.isSuperseded || Boolean(r.biltyUrl || r.biltyLr))) return false;
      if (entryFilter === 'edited' && !r.editedAt && !(r.editCount && r.editCount > 0)) return false;
      if (!q) return true;
      return `${r.date} ${r.voucherNo} ${r.type} ${r.particulars} ${r.biltyLr || ''} ${r.source} ${r.notes || ''} ${r.editReason || ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [ledgerData, entryFilter, activeAgingFilter, ledgerSearch]);

  const monthlyChartData = useMemo(() => {
    if (!ledgerData) return [];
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
  }, [ledgerData, periodPreset, fyBounds.startYear]);

  if (!selectedCustomer || !ledgerData) {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-12 text-center text-sm text-slate-500 dark:text-slate-400">
        No partner accounts found. Add a franchise client or load workspace data.
      </div>
    );
  }

  const meta = extractPartnerMeta(selectedCustomer);
  const dlStatus = getCustomerDlStatus(selectedCustomer);
  const creditLimit = getSanctionedCreditLimit(selectedCustomer);
  const authoritativeBalance = ledgerData.agingTotalBasis;
  const cachedBalance = ledgerData.cachedLiveBalance;
  const creditUtilPct = creditLimit > 0 ? Math.min(100, Math.round((authoritativeBalance / creditLimit) * 100)) : 0;
  const cleanName = formatPartnerDisplayName(selectedCustomer.firmName || selectedCustomer.name);
  const locationText = formatCleanLocation(selectedCustomer.city, selectedCustomer.district, selectedCustomer.state);
  const ownerShort = formatOwnerShortName(meta.owner);
  const totalSalesEntries = ledgerData.invoiceCount + ledgerData.saleSyncCount;
  const collectionPct =
    ledgerData.totalDebit > 0
      ? Math.min(100, Math.round((ledgerData.totalCredit / ledgerData.totalDebit) * 1000) / 10)
      : 0;
  const avgOrderVal = totalSalesEntries > 0 ? Math.round(ledgerData.totalDebit / totalSalesEntries) : 0;

  const missingBillCount = ledgerData.allRows.filter((r) => r.type === 'Sale' && !r.isSuperseded && !r.gstDocUrl).length;
  const missingLrCount = ledgerData.allRows.filter((r) => r.type === 'Sale' && !r.isSuperseded && !r.biltyUrl && !r.biltyLr).length;
  const editedCount = ledgerData.allRows.filter((r) => Boolean(r.editedAt || (r.editCount && r.editCount > 0))).length;
  const unpaidCount = ledgerData.openBills.length;

  const dlBadgeCls =
    dlStatus.status === 'valid'
      ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/50'
      : dlStatus.status === 'expiring'
        ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/50'
        : dlStatus.status === 'missing'
          ? 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700'
          : 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/50';

  const reliabilityCls =
    ledgerData.reliability.tone === 'emerald'
      ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/60'
      : ledgerData.reliability.tone === 'blue'
        ? 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800/60'
        : ledgerData.reliability.tone === 'amber'
          ? 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/60'
          : ledgerData.reliability.tone === 'rose'
            ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/60'
            : 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700';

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

  const handleSyncBalanceToLedger = async () => {
    if (!isLedgerAdmin || !ledgerData.varianceExplanation) return;
    setSyncingBalance(true);
    try {
      const targetBal = Math.max(0, ledgerData.varianceExplanation.ledgerClosingBalance);
      await syncCustomerBalanceToLedger({
        customerId: selectedCustomer.id,
        targetBalance: targetBal,
        reason: ledgerData.varianceExplanation.exactMatchingEntries.length > 0
          ? `Synced cached balance to ledger (${ledgerData.varianceExplanation.exactMatchingEntries[0].voucherNo})`
          : 'Synced cached balance to match authoritative ledger statement',
      });
      addToast(`Party balance synced to ${formatINR(targetBal)}.`, 'success');
      await loadAuditAndClaims();
    } catch (err: any) {
      addToast(err?.message || 'Unable to sync balance.', 'error');
    } finally {
      setSyncingBalance(false);
    }
  };

  const handleRestoreRow = async (row: UnifiedLedgerEntry) => {
    if (!isLedgerAdmin) return;
    try {
      await restoreLedgerEntry({
        entityType: row.entityType,
        entityId: row.entityId,
        customerId: selectedCustomer.id,
        reason: `Restored ${row.voucherNo} from Party Ledger`,
        isAdmin: isLedgerAdmin,
      });
      addToast(`Restored ${row.voucherNo}.`, 'success');
      await loadAuditAndClaims();
    } catch (err: any) {
      addToast(err?.message || 'Unable to restore entry.', 'error');
    }
  };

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

  const handleWhatsApp = (customBill?: { voucherNo: string; unpaidAmount: number; dueDate: string; ageDays: number }) => {
    const msg = customBill
      ? `Namaste ${selectedCustomer.personName || cleanName}, gentle reminder for Invoice *${customBill.voucherNo}* (${cleanName}). Pending amount: *${formatINR(customBill.unpaidAmount)}* (aged ${customBill.ageDays} days, due ${customBill.dueDate}). Please share UTR once processed.`
      : authoritativeBalance > 0
        ? `Namaste ${selectedCustomer.personName || cleanName}, sharing your account update for ${cleanName} (${dateRange.label}). Total billed: ${formatINR(ledgerData.totalDebit)}, receipts logged: ${formatINR(ledgerData.totalCredit)}. Current pending balance: *${formatINR(authoritativeBalance)}*. Please share payment / UTR details once processed.`
        : `Namaste ${selectedCustomer.personName || cleanName}, sharing your account update for ${cleanName} (${dateRange.label}). Total billed: ${formatINR(ledgerData.totalDebit)}. Your balance is currently clear (₹0).`;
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

  return (
    <div className="w-full max-w-full min-w-0 space-y-3.5 pb-20 text-foreground">
      {/* Branded Print-Only A4 Statement Header */}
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
            Closing Balance: {formatINR(Math.abs(ledgerData.closingBalance))} {ledgerData.closingBalance >= 0 ? 'Dr' : 'Cr'}
          </div>
        </div>
      </div>

      {/* Executive Page Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 print:hidden">
        <div className="flex items-center gap-3 min-w-0">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#0F1E3D] to-[#1D4ED8] text-white shadow-xs">
            <BookOpen className="size-4.5" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg sm:text-xl font-bold tracking-tight text-slate-900 dark:text-white leading-tight">
                Party Ledger &amp; Reconciliation
              </h1>
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                  isLedgerAdmin
                    ? 'border-amber-300 dark:border-amber-700/70 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300'
                    : 'border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                }`}
                title={
                  isLedgerAdmin
                    ? 'Admin can edit both Manual CRM entries and Marg-uploaded entries (audit-logged).'
                    : 'Staff can edit Manual CRM entries. Marg-uploaded entries are locked to Admin only.'
                }
              >
                {isLedgerAdmin ? <ShieldCheck className="size-3" /> : <Lock className="size-3" />}
                {isLedgerAdmin ? 'Admin · Full Edit' : 'Manual Edit Only'}
              </span>
            </div>
            <p className="text-[11.5px] text-slate-500 dark:text-slate-400">
              1-to-1 reconciled GST bills, Marg sync, receipts, FIFO bill settlements &amp; audit-safe editing · Keys: <kbd className="rounded border border-slate-300 dark:border-slate-700 px-1 text-[10px]">[</kbd> <kbd className="rounded border border-slate-300 dark:border-slate-700 px-1 text-[10px]">]</kbd> switch party, <kbd className="rounded border border-slate-300 dark:border-slate-700 px-1 text-[10px]">/</kbd> search
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setShowGstModal(true)}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
          >
            <FilePlus2 className="size-3.5 text-blue-600 dark:text-blue-400" /> + GST Bill
          </button>
          <button
            type="button"
            onClick={() => setShowPaymentModal(true)}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
          >
            <CreditCard className="size-3.5 text-emerald-600 dark:text-emerald-400" /> + Payment
          </button>
          <button
            type="button"
            onClick={() => setShowBiltyModal(true)}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
          >
            <Truck className="size-3.5 text-amber-600 dark:text-amber-400" /> + LR
          </button>
          <button
            type="button"
            onClick={() => setShowMargWizard(true)}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#0F1E3D] hover:bg-[#1E3A8A] dark:bg-blue-600 dark:hover:bg-blue-500 px-3 text-xs font-semibold text-white shadow-xs cursor-pointer"
          >
            <FileSpreadsheet className="size-3.5" /> Reconcile Marg CSV
          </button>
        </div>
      </div>

      {/* Sticky Partner Command Switcher + Live Balance Ribbon */}
      <div className="sticky top-0 z-30 rounded-xl border border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#0E1525]/95 backdrop-blur-sm shadow-xs overflow-visible print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-1.5 flex-1 min-w-[240px] max-w-lg">
            <button
              type="button"
              onClick={goPrevPartner}
              title="Previous partner ([)"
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
                className="flex h-8 w-full items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-900 px-2.5 text-left hover:border-slate-300 dark:hover:border-slate-600 cursor-pointer"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`flex size-5 shrink-0 items-center justify-center rounded border text-[9px] font-bold ${getMonogramClasses(
                      selectedCustomer.tier,
                    )}`}
                  >
                    {getPartnerMonogram(cleanName)}
                  </span>
                  <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                    {cleanName}
                  </span>
                  <span className="hidden sm:inline text-[10.5px] text-slate-400 truncate">
                    · {locationText}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                      authoritativeBalance > 0
                        ? 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300'
                        : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                    }`}
                  >
                    {authoritativeBalance > 0 ? `${formatSmartAmount(authoritativeBalance)} Dr` : '₹0 Clear'}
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
              title="Next partner (])"
              aria-label="Next partner"
              className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
            >
              <ChevronRight className="size-4" />
            </button>
          </div>

          {/* Period Presets + Quick Action Buttons */}
          <div className="flex flex-wrap items-center gap-1.5">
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
                  className={`rounded-md px-2 py-1 font-semibold transition-colors cursor-pointer ${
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
                <Calendar className="size-3.5 text-slate-400" />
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
              onClick={() => handleWhatsApp()}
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
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
            >
              <Download className="size-3.5" />
              <span className="hidden sm:inline">CSV</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              title="Print / Save A4 Statement PDF"
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer"
            >
              <Printer className="size-3.5" />
              <span className="hidden sm:inline">PDF</span>
            </button>
          </div>
        </div>

        {/* Partner Metadata Sub-Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 bg-slate-50/70 dark:bg-slate-900/40 text-[11px]">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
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
            <span className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-bold ${reliabilityCls}`}>
              Grade {ledgerData.reliability.grade} · {ledgerData.reliability.label}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0 tabular-nums">
            <span className="text-slate-500 dark:text-slate-400">
              Avg Bill: <strong className="text-slate-800 dark:text-slate-100">{avgOrderVal > 0 ? formatSmartAmount(avgOrderVal) : '—'}</strong>
            </span>
            <span className="text-slate-500 dark:text-slate-400">
              Last Order: <strong className="text-slate-800 dark:text-slate-100">{formatOrderRecency(selectedCustomer.daysSinceLastOrder)}</strong>
            </span>
            <div className="flex items-center gap-1.5">
              <span className="text-slate-500 dark:text-slate-400">Credit:</span>
              <div className="w-16 h-1.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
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
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-2.5">
        <div className="relative overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-3 shadow-xs">
          <div className="absolute inset-x-0 top-0 h-[2px] bg-[#0F1E3D] dark:bg-slate-500" />
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Opening Balance
          </p>
          <p className="mt-1 text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-white leading-tight">
            {formatINR(Math.abs(ledgerData.openingBalance))}{' '}
            <span className="text-[10px] font-sans font-semibold text-slate-400">
              {ledgerData.openingBalance >= 0 ? 'Dr' : 'Cr'}
            </span>
          </p>
          <p className="mt-0.5 text-[10.5px] text-slate-400 tabular-nums">b/f {dateRange.from}</p>
        </div>

        <div className="relative overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-3 shadow-xs">
          <div className="absolute inset-x-0 top-0 h-[2px] bg-[#1D4ED8] dark:bg-blue-500" />
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Total Billed (Dr)
          </p>
          <p className="mt-1 text-lg font-bold font-mono tabular-nums text-[#1E40AF] dark:text-blue-300 leading-tight">
            {formatINR(ledgerData.totalDebit)}
          </p>
          <p className="mt-0.5 text-[10.5px] text-slate-500 dark:text-slate-400 tabular-nums">
            {ledgerData.invoiceCount} bill · {ledgerData.saleSyncCount} sync
          </p>
        </div>

        <div className="relative overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-3 shadow-xs">
          <div className="absolute inset-x-0 top-0 h-[2px] bg-emerald-600 dark:bg-emerald-500" />
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Receipts Logged (Cr)
          </p>
          <p className="mt-1 text-lg font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 leading-tight">
            {formatINR(ledgerData.totalCredit)}
          </p>
          <p className="mt-0.5 text-[10.5px] text-slate-500 dark:text-slate-400 tabular-nums">
            {ledgerData.paymentCount + ledgerData.cnCount} voucher(s) · {collectionPct}% collected
          </p>
        </div>

        <div className="relative overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-3 shadow-xs">
          <div
            className={`absolute inset-x-0 top-0 h-[2px] ${
              authoritativeBalance > 0 ? 'bg-[#BE123C] dark:bg-rose-500' : 'bg-emerald-600 dark:bg-emerald-500'
            }`}
          />
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Net Closing (Reconciled)
          </p>
          <p
            className={`mt-1 text-lg font-bold font-mono tabular-nums leading-tight ${
              authoritativeBalance > 0
                ? 'text-rose-700 dark:text-rose-400'
                : 'text-emerald-700 dark:text-emerald-400'
            }`}
          >
            {formatINR(Math.abs(ledgerData.closingBalance))}{' '}
            <span className="text-[10px] font-sans font-semibold opacity-70">
              {ledgerData.closingBalance >= 0 ? 'Dr' : 'Cr'}
            </span>
          </p>
          <p className="mt-0.5 text-[10.5px] text-slate-500 dark:text-slate-400 tabular-nums">
            {ledgerData.varianceExplanation
              ? `Party Master: ${formatSmartAmount(cachedBalance)} (gap)`
              : 'Matches Party Master'}
          </p>
        </div>

        <div className="relative overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-3 shadow-xs col-span-2 lg:col-span-1">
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
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800/50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="size-3" /> Marg Locked
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800/50 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-300">
                <Clock className="size-3" /> Pending Sync
              </span>
            )}
          </div>
          <p className="mt-1 text-[10.5px] text-slate-500 dark:text-slate-400 tabular-nums">
            Bills: {ledgerData.withGstPdf}/{totalSalesEntries} · LR: {ledgerData.withBilty}/{totalSalesEntries}
          </p>
        </div>
      </div>

      {/* Smart Ledger Intelligence Alerts (Variance Root-Cause + Duplicate Detector) */}
      {(ledgerData.varianceExplanation || ledgerData.duplicateAnomalies.length > 0) && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 print:hidden">
          {ledgerData.varianceExplanation && (
            <div
              className={`${
                ledgerData.duplicateAnomalies.length > 0 ? 'lg:col-span-8' : 'lg:col-span-12'
              } flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/80 dark:bg-amber-950/30 px-3.5 py-2.5 text-xs text-amber-950 dark:text-amber-200`}
            >
              <div className="flex items-start gap-2 min-w-0 flex-1">
                <Sparkles className="size-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <div className="min-w-0 leading-snug">
                  <p className="font-bold">Smart Reconciliation Insight</p>
                  <p className="text-[11.5px] mt-0.5">{ledgerData.varianceExplanation.summary}</p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                {isLedgerAdmin && (
                  <button
                    type="button"
                    disabled={syncingBalance}
                    onClick={() => void handleSyncBalanceToLedger()}
                    className="inline-flex h-7 items-center gap-1 rounded-md bg-amber-700 hover:bg-amber-800 px-2.5 text-[11px] font-bold text-white cursor-pointer disabled:opacity-60"
                  >
                    <RefreshCw className={`size-3 ${syncingBalance ? 'animate-spin' : ''}`} />
                    Sync Master → {formatINR(Math.max(0, ledgerData.varianceExplanation.ledgerClosingBalance))}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowMargWizard(true)}
                  className="h-7 rounded-md border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 px-2.5 text-[11px] font-semibold text-amber-900 dark:text-amber-200 hover:bg-amber-100 cursor-pointer"
                >
                  Verify Marg CSV
                </button>
              </div>
            </div>
          )}

          {ledgerData.duplicateAnomalies.length > 0 && (
            <div
              className={`${
                ledgerData.varianceExplanation ? 'lg:col-span-4' : 'lg:col-span-12'
              } flex items-start gap-2 rounded-xl border border-rose-200 dark:border-rose-800/70 bg-rose-50/80 dark:bg-rose-950/30 px-3.5 py-2.5 text-xs text-rose-900 dark:text-rose-200`}
            >
              <AlertTriangle className="size-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
              <div className="leading-snug">
                <p className="font-bold">Possible Duplicate Entry ({ledgerData.duplicateAnomalies.length})</p>
                <p className="text-[11px] mt-0.5">
                  {ledgerData.duplicateAnomalies[0].date} · {formatINR(ledgerData.duplicateAnomalies[0].amount)} ({ledgerData.duplicateAnomalies[0].entries.map((e) => e.voucherNo).join(', ')})
                </p>
              </div>
            </div>
          )}
        </div>
      )}

      {/* CFO Mini-Analytics Row: Billing vs Receipts Flow + Dual-Reconciled Clickable FIFO Aging */}
      {(totalSalesEntries > 0 || ledgerData.totalCredit > 0 || authoritativeBalance > 0) && (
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
            <div className="h-[136px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={monthlyChartData} margin={{ top: 6, right: 8, left: -4, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(148,163,184,0.22)" />
                  <XAxis dataKey="label" tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <YAxis
                    tick={{ fontSize: 10, fill: '#64748b' }}
                    axisLine={false}
                    tickLine={false}
                    width={52}
                    tickFormatter={formatChartAxisINR}
                  />
                  <Tooltip
                    formatter={(val: unknown) => formatINR(Number(val) || 0)}
                    contentStyle={{
                      fontSize: '11px',
                      borderRadius: '10px',
                      border: '1px solid #cbd5e1',
                      boxShadow: '0 8px 20px -4px rgba(15,23,42,0.12)',
                    }}
                  />
                  <Bar dataKey="billed" name="Billed" fill="#1D4ED8" radius={[4, 4, 0, 0]} maxBarSize={24} />
                  <Bar dataKey="paid" name="Receipts" fill="#10B981" radius={[4, 4, 0, 0]} maxBarSize={24} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-3.5 shadow-xs flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                  FIFO Receivables Aging
                </p>
                <span className="text-[10.5px] font-bold tabular-nums text-slate-700 dark:text-slate-200">
                  {formatSmartAmount(authoritativeBalance)} due
                </span>
              </div>
              {authoritativeBalance <= 0 ? (
                <div className="mt-5 flex items-center gap-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/35 border border-emerald-200/70 dark:border-emerald-800/40 px-3 py-2.5 text-xs text-emerald-800 dark:text-emerald-300">
                  <CheckCircle2 className="size-4 shrink-0" />
                  <span>Account clear — zero unpaid bills.</span>
                </div>
              ) : (
                <>
                  <div className="mt-2.5 flex h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                    {ledgerData.agingBuckets.map((b) =>
                      b.amount > 0 ? (
                        <div
                          key={b.key}
                          className={b.barClass}
                          style={{ width: `${(b.amount / Math.max(1, authoritativeBalance)) * 100}%` }}
                          title={`${b.label}: ${formatINR(b.amount)} (${b.billCount} bill)`}
                        />
                      ) : null,
                    )}
                  </div>
                  <div className="mt-2.5 grid grid-cols-2 gap-1.5">
                    {ledgerData.agingBuckets.map((b) => {
                      const active = activeAgingFilter === b.key;
                      return (
                        <button
                          key={b.key}
                          type="button"
                          onClick={() => {
                            setMainTab('statement');
                            setActiveAgingFilter((cur) => (cur === b.key ? null : b.key));
                          }}
                          className={`text-left rounded-lg border px-2.5 py-1.5 transition-all cursor-pointer ${
                            active
                              ? 'border-blue-500 ring-2 ring-blue-500/20 bg-blue-50/70 dark:bg-blue-950/35'
                              : 'bg-slate-50 dark:bg-slate-900/60 border-slate-100 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                          }`}
                        >
                          <div className="flex items-center justify-between text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                            <span className="inline-flex items-center gap-1">
                              <span className={`size-1.5 rounded-full ${b.barClass}`} />
                              {b.label}
                            </span>
                            {b.billCount > 0 && <span>{b.billCount}b</span>}
                          </div>
                          <p className={`text-xs font-bold font-mono tabular-nums mt-0.5 ${b.amount > 0 ? b.textClass : 'text-slate-400'}`}>
                            {formatINR(b.amount)}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
            <div className="mt-2 flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-400">
              <span>Click bucket to filter open bills</span>
              {ledgerData.agingBuckets[3].amount > 0 ? (
                <span className="inline-flex items-center gap-1 font-semibold text-rose-600 dark:text-rose-400">
                  <AlertCircle className="size-3" /> 90d+ urgent
                </span>
              ) : (
                <span className="font-mono tabular-nums">
                  {ledgerData.varianceExplanation ? `Master: ${formatINR(cachedBalance)}` : '100% matched'}
                </span>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Main Unified Statement / Open Bills / Claims / Audit Card */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] shadow-xs overflow-hidden">
        {/* Card Header + Navigation Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 px-4 py-2.5">
          <div className="flex flex-wrap items-center gap-1">
            {(
              [
                { id: 'statement', label: 'Statement', count: ledgerData.allRows.length, icon: BookOpen },
                { id: 'open-bills', label: 'Open Bills (FIFO)', count: ledgerData.openBills.length, icon: Clock },
                { id: 'claims', label: 'Claims & Expiry', count: claims.length, icon: ShieldAlert },
                { id: 'audit', label: 'Audit & Opening Bal', count: auditLogs.length, icon: History },
              ] as const
            ).map((t) => {
              const Icon = t.icon;
              const active = mainTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setMainTab(t.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold cursor-pointer transition-colors ${
                    active
                      ? 'bg-[#0F1E3D] text-white dark:bg-blue-600 shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800'
                  }`}
                >
                  <Icon className="size-3.5" />
                  <span>{t.label}</span>
                  <span
                    className={`rounded px-1 text-[10px] tabular-nums ${
                      active ? 'bg-white/20 text-white' : 'bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {t.count}
                  </span>
                </button>
              );
            })}
          </div>

          {mainTab === 'statement' && (
            <div className="flex flex-wrap items-center gap-2 print:hidden">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-slate-400" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={ledgerSearch}
                  onChange={(e) => setLedgerSearch(e.target.value)}
                  placeholder="Filter voucher, LR, notes..."
                  className="h-7 w-44 sm:w-52 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 pl-8 pr-6 text-[11px] text-slate-900 dark:text-white"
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
              <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={showSuperseded}
                  onChange={(e) => setShowSuperseded(e.target.checked)}
                  className="size-3.5 rounded accent-blue-600"
                />
                Archived ({Math.max(ledgerData.supersededCount, archivedRows.invoices.length + archivedRows.payments.length + archivedRows.sales.length)})
              </label>
            </div>
          )}
        </div>

        {/* TAB 1: CHRONOLOGICAL LEDGER STATEMENT */}
        {mainTab === 'statement' && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 border-b border-slate-100 dark:border-slate-800 print:hidden">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: 'all', label: 'All', count: ledgerData.allRows.length },
                    { id: 'sale', label: 'Sales / Bills', count: totalSalesEntries },
                    { id: 'payment', label: 'Payments', count: ledgerData.paymentCount },
                    ...(ledgerData.cnCount > 0 ? [{ id: 'cn' as const, label: 'Credit Notes', count: ledgerData.cnCount }] : []),
                    ...(unpaidCount > 0 ? [{ id: 'unpaid' as const, label: 'Unpaid / Open', count: unpaidCount }] : []),
                    ...(missingBillCount > 0 ? [{ id: 'missing-bill' as const, label: 'Missing GST Bill', count: missingBillCount }] : []),
                    ...(missingLrCount > 0 ? [{ id: 'missing-lr' as const, label: 'Missing LR', count: missingLrCount }] : []),
                    ...(editedCount > 0 ? [{ id: 'edited' as const, label: 'Edited', count: editedCount }] : []),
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
                {activeAgingFilter && (
                  <button
                    type="button"
                    onClick={() => setActiveAgingFilter(null)}
                    className="inline-flex items-center gap-1 rounded-md bg-blue-100 dark:bg-blue-950/60 border border-blue-300 dark:border-blue-700 px-2 py-0.5 text-[10.5px] font-bold text-blue-800 dark:text-blue-200 cursor-pointer"
                  >
                    Aging: {activeAgingFilter}d <X className="size-3" />
                  </button>
                )}
              </div>
              <span className="text-[10.5px] text-slate-400 tabular-nums">
                {visibleRows.length} of {ledgerData.allRows.length} entries
              </span>
            </div>

            <div className="overflow-x-auto max-h-[560px] overflow-y-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="sticky top-0 z-10 border-b border-[#C7D9F2] bg-[#EBF2FC] text-[10px] font-semibold uppercase tracking-wider text-[#1E3A5F] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                  <tr>
                    <th className="px-3.5 py-2.5 whitespace-nowrap">Date</th>
                    <th className="px-2.5 py-2.5 whitespace-nowrap">Voucher / Ref</th>
                    <th className="px-2.5 py-2.5 whitespace-nowrap">Type</th>
                    <th className="px-2.5 py-2.5">Particulars, Settlement &amp; Proof Vault</th>
                    <th className="px-2.5 py-2.5 text-right whitespace-nowrap">Debit (₹)</th>
                    <th className="px-2.5 py-2.5 text-right whitespace-nowrap">Credit (₹)</th>
                    <th className="px-2.5 py-2.5 text-right whitespace-nowrap">Running Bal</th>
                    <th className="px-2.5 py-2.5 whitespace-nowrap">Source</th>
                    <th className="px-3 py-2.5 text-right whitespace-nowrap print:hidden">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  <tr className="bg-slate-50/70 dark:bg-slate-900/50 font-semibold">
                    <td className="px-3.5 py-2 font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {periodPreset === 'all' ? '—' : dateRange.from}
                    </td>
                    <td className="px-2.5 py-2 text-slate-400">—</td>
                    <td className="px-2.5 py-2 text-slate-500 dark:text-slate-400">Opening</td>
                    <td className="px-2.5 py-2 text-slate-800 dark:text-slate-200">
                      Opening Balance b/f
                      {ledgerData.explicitOpeningBalanceBf !== 0 && (
                        <span className="ml-2 rounded bg-indigo-50 dark:bg-indigo-950/50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700 dark:text-indigo-300">
                          Includes {formatINR(ledgerData.explicitOpeningBalanceBf)} pre-CRM
                        </span>
                      )}
                    </td>
                    <td className="px-2.5 py-2 text-right font-mono tabular-nums text-slate-400">—</td>
                    <td className="px-2.5 py-2 text-right font-mono tabular-nums text-slate-400">—</td>
                    <td className="px-2.5 py-2 text-right font-mono tabular-nums text-slate-900 dark:text-white whitespace-nowrap">
                      {formatINR(Math.abs(ledgerData.openingBalance))}{' '}
                      <span className="text-[10px] text-slate-400">
                        {ledgerData.openingBalance >= 0 ? 'Dr' : 'Cr'}
                      </span>
                    </td>
                    <td className="px-2.5 py-2 text-slate-400">—</td>
                    <td className="px-3 py-2 text-right print:hidden">
                      {isLedgerAdmin && (
                        <button
                          type="button"
                          onClick={() => setMainTab('audit')}
                          className="text-[10px] font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                        >
                          Edit b/f
                        </button>
                      )}
                    </td>
                  </tr>

                  {visibleRows.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="px-4 py-12 text-center text-slate-500 dark:text-slate-400">
                        No entries match this filter/period. Try switching to <strong>All</strong> or upload a GST Invoice / Marg ERP CSV.
                      </td>
                    </tr>
                  ) : (
                    visibleRows.map((r) => {
                      const perm = getLedgerEntryPermissions({
                        isMargEntry: r.isMargEntry,
                        isSuperseded: r.isSuperseded,
                        isAdmin: isLedgerAdmin,
                        canEditManual,
                      });
                      const settlement = ledgerData.settlementByEntryId[r.id];
                      return (
                        <tr
                          key={r.id}
                          className={`group transition-colors ${
                            r.isSuperseded
                              ? 'bg-rose-500/5 opacity-65'
                              : 'hover:bg-slate-50/95 dark:hover:bg-slate-800/40'
                          }`}
                        >
                          <td className="px-3.5 py-2 font-mono text-slate-600 dark:text-slate-400 whitespace-nowrap tabular-nums">
                            <span className={r.isSuperseded ? 'line-through' : ''}>{r.date}</span>
                          </td>
                          <td className="px-2.5 py-2 font-mono font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                            <span className={r.isSuperseded ? 'line-through' : ''}>{r.voucherNo}</span>
                            {Boolean(r.editCount && r.editCount > 0) && !r.isSuperseded && (
                              <span
                                title={`Edited ${r.editCount}× by ${r.editedBy || 'Team'}: ${r.editReason || 'Correction'}`}
                                className="ml-1.5 inline-flex items-center rounded bg-slate-100 dark:bg-slate-800 px-1 py-0.5 text-[9px] font-sans font-bold text-slate-500 dark:text-slate-400"
                              >
                                Edited
                              </span>
                            )}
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
                            <div className="flex flex-wrap items-center gap-1.5">
                              <p className={`text-slate-800 dark:text-slate-200 font-medium ${r.isSuperseded ? 'line-through' : ''}`}>
                                {r.particulars}
                              </p>
                              {!r.isSuperseded && r.type === 'Sale' && settlement && (
                                <span
                                  className={`inline-flex items-center rounded px-1.5 py-0.5 text-[9.5px] font-bold tabular-nums ${
                                    settlement.status === 'Settled'
                                      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                                      : settlement.status === 'Partial'
                                        ? 'bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                                        : 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300'
                                  }`}
                                >
                                  {settlement.status === 'Settled'
                                    ? 'Settled'
                                    : settlement.status === 'Partial'
                                      ? `Partial · ${formatSmartAmount(settlement.unpaidAmount)} due`
                                      : `Unpaid · ${settlement.ageDays}d`}
                                </span>
                              )}
                            </div>
                            {r.isSuperseded && r.voidReason && (
                              <p className="text-[10px] text-rose-600 dark:text-rose-400 mt-0.5">
                                Reason: {r.voidReason}
                              </p>
                            )}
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
                                  <FileText className="size-2.5" /> GST Bill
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
                                  <CreditCard className="size-2.5" /> Receipt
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
                                  <Truck className="size-2.5" /> LR {r.biltyLr || ''}
                                </button>
                              ) : r.biltyLr ? (
                                <span className="inline-flex items-center gap-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:text-slate-300">
                                  <Truck className="size-2.5" /> LR: {r.biltyLr}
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
                          <td className="px-2.5 py-2 whitespace-nowrap">
                            {r.isSuperseded ? (
                              <span className="inline-flex rounded border border-rose-200 dark:border-rose-800/60 bg-rose-50 dark:bg-rose-950/40 px-1.5 py-0.5 text-[10px] font-bold text-rose-700 dark:text-rose-300">
                                {r.isVoided ? 'Voided' : 'Superseded'}
                              </span>
                            ) : r.isProvisional ? (
                              <span
                                title="Provisional CRM booking — replaced automatically when Marg ERP data covering this date is uploaded"
                                className="inline-flex rounded border border-amber-300 dark:border-amber-700/70 bg-amber-50 dark:bg-amber-950/40 px-1.5 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-300"
                              >
                                Temporary
                              </span>
                            ) : r.source === 'MARG_RECONCILED' || r.source === 'MARG_IMPORTED' ? (
                              <span className="inline-flex items-center gap-1 rounded border border-indigo-200 dark:border-indigo-800/60 bg-indigo-50 dark:bg-indigo-950/50 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700 dark:text-indigo-300">
                                <Lock className="size-2.5" /> Marg Final
                              </span>
                            ) : r.source === 'SALES_SYNC' ? (
                              <span className="inline-flex items-center gap-1 rounded border border-sky-200 dark:border-sky-800/60 bg-sky-50 dark:bg-sky-950/40 px-1.5 py-0.5 text-[10px] font-semibold text-sky-700 dark:text-sky-300">
                                <Lock className="size-2.5" /> Marg Sync
                              </span>
                            ) : (
                              <span className="inline-flex rounded border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                                CRM
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2 text-right whitespace-nowrap print:hidden">
                            {perm.canRestore ? (
                              <button
                                type="button"
                                onClick={() => void handleRestoreRow(r)}
                                className="inline-flex items-center gap-1 rounded-md border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 px-2 py-1 text-[10px] font-bold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 cursor-pointer"
                              >
                                <RotateCcw className="size-3" /> Restore
                              </button>
                            ) : perm.canEdit ? (
                              <button
                                type="button"
                                onClick={() => setEditingEntry(r)}
                                title={
                                  r.isMargEntry
                                    ? 'Admin Override: Edit Marg-uploaded entry (audit-logged)'
                                    : 'Edit manual CRM entry'
                                }
                                className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[10px] font-bold cursor-pointer transition-colors ${
                                  r.isMargEntry
                                    ? 'border-amber-300 dark:border-amber-700/70 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 hover:bg-amber-100'
                                    : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:border-blue-400 hover:text-blue-700 dark:hover:text-blue-300'
                                }`}
                              >
                                <Pencil className="size-3" />
                                {r.isMargEntry ? 'Override' : 'Edit'}
                              </button>
                            ) : (
                              <span
                                title={perm.lockReason || 'Locked'}
                                className="inline-flex items-center gap-1 rounded-md bg-slate-100 dark:bg-slate-800/80 px-2 py-1 text-[10px] font-medium text-slate-400 cursor-not-allowed"
                              >
                                <Lock className="size-2.5" /> Locked
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })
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
                    <td colSpan={2} className="px-3 py-2.5" />
                  </tr>
                </tfoot>
              </table>
            </div>
          </>
        )}

        {/* TAB 2: OPEN BILLS (FIFO BILL-BY-BILL TRACKER) */}
        {mainTab === 'open-bills' && (
          <div className="overflow-x-auto max-h-[540px] overflow-y-auto">
            {ledgerData.openBills.length === 0 ? (
              <div className="p-12 text-center space-y-1.5 text-xs text-slate-500 dark:text-slate-400">
                <CheckCircle2 className="size-8 mx-auto text-emerald-500" />
                <p className="font-bold text-slate-800 dark:text-slate-100">All bills cleared!</p>
                <p>Zero open unpaid bills under FIFO allocation for {cleanName}.</p>
              </div>
            ) : (
              <table className="w-full text-left text-xs border-collapse">
                <thead className="sticky top-0 z-10 border-b border-[#C7D9F2] bg-[#EBF2FC] text-[10px] font-semibold uppercase tracking-wider text-[#1E3A5F] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                  <tr>
                    <th className="px-4 py-2.5">Bill Date</th>
                    <th className="px-3 py-2.5">Voucher / Bill #</th>
                    <th className="px-3 py-2.5">Due Date</th>
                    <th className="px-3 py-2.5 text-right">Bill Amt</th>
                    <th className="px-3 py-2.5 text-right">FIFO Paid</th>
                    <th className="px-3 py-2.5 text-right">Pending (₹)</th>
                    <th className="px-3 py-2.5">Age / Status</th>
                    <th className="px-4 py-2.5 text-right">Follow-Up</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {ledgerData.openBills.map((bill) => (
                    <tr key={bill.entryId} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className="px-4 py-2.5 font-mono tabular-nums text-slate-600 dark:text-slate-400">{bill.date}</td>
                      <td className="px-3 py-2.5 font-mono font-bold text-slate-900 dark:text-white">
                        {bill.voucherNo}
                        {bill.isMargEntry && (
                          <span className="ml-1.5 rounded bg-indigo-50 dark:bg-indigo-950/60 px-1 py-0.5 text-[9px] font-sans font-bold text-indigo-700 dark:text-indigo-300">
                            Marg
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 font-mono tabular-nums text-slate-500 dark:text-slate-400">{bill.dueDate}</td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums">{formatINR(bill.amount)}</td>
                      <td className="px-3 py-2.5 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                        {bill.paidAmount > 0 ? formatINR(bill.paidAmount) : '—'}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono font-bold tabular-nums text-rose-700 dark:text-rose-400">
                        {formatINR(bill.unpaidAmount)}
                      </td>
                      <td className="px-3 py-2.5">
                        <span
                          className={`inline-flex rounded px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                            bill.bucketKey === '90+'
                              ? 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                              : bill.bucketKey === '61-90'
                                ? 'bg-orange-100 text-orange-800 dark:bg-orange-950 dark:text-orange-300'
                                : bill.bucketKey === '31-60'
                                  ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                                  : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                          }`}
                        >
                          {bill.ageDays}d {bill.overdueDays > 0 ? `(${bill.overdueDays}d overdue)` : '(within terms)'}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap space-x-1.5">
                        <button
                          type="button"
                          onClick={() => handleWhatsApp(bill)}
                          className="inline-flex h-7 items-center gap-1 rounded-md border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-2 text-[10.5px] font-semibold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 cursor-pointer"
                        >
                          <MessageSquare className="size-3" /> Remind
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowPaymentModal(true)}
                          className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 text-[10.5px] font-semibold text-foreground hover:bg-slate-100 cursor-pointer"
                        >
                          + Pay
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {/* TAB 3: CLAIMS & EXPIRY */}
        {mainTab === 'claims' && (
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
                    placeholder="e.g. A000171"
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

            <div className="lg:col-span-7 overflow-x-auto max-h-[300px] overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-800">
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
        )}

        {/* TAB 4: AUDIT TRAIL & OPENING BALANCE */}
        {mainTab === 'audit' && (
          <LedgerAuditPanel
            customer={selectedCustomer}
            auditLogs={auditLogs}
            reconciliations={customerReconciliations}
            isAdmin={isLedgerAdmin}
            onRefresh={() => void loadAuditAndClaims()}
          />
        )}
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

      {/* Modals */}
      <LedgerEditTransactionModal
        isOpen={Boolean(editingEntry)}
        onClose={() => setEditingEntry(null)}
        entry={editingEntry}
        customer={selectedCustomer}
        allCustomers={orderedCustomers}
        isAdmin={isLedgerAdmin}
        auditLogs={auditLogs}
        onSaved={() => void loadAuditAndClaims()}
      />
      <GstInvoiceUploadModal
        isOpen={showGstModal}
        onClose={() => setShowGstModal(false)}
        customer={selectedCustomer}
        onSaved={() => void loadAuditAndClaims()}
      />
      <PaymentProofModal
        isOpen={showPaymentModal}
        onClose={() => setShowPaymentModal(false)}
        customer={selectedCustomer}
        onSaved={() => void loadAuditAndClaims()}
      />
      <BiltyUploadModal
        isOpen={showBiltyModal}
        onClose={() => setShowBiltyModal(false)}
        customer={selectedCustomer}
        onSaved={() => void loadAuditAndClaims()}
      />
      <MargReconciliationWizardModal
        isOpen={showMargWizard}
        onClose={() => setShowMargWizard(false)}
        customer={selectedCustomer}
        customerInvoices={customerInvoices.filter((i) => !i.isSuperseded)}
        customerPayments={customerPayments.filter((p) => !p.isSuperseded)}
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
