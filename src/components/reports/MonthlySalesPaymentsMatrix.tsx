import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Info,
  Lock,
  Receipt,
  Search,
  Target,
  TrendingUp,
  UserCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useApp } from '../../contexts/AppContext';
import { useToast } from '../../contexts/ToastContext';
import {
  buildStateFilterOptions,
  resolveMasterStateName,
} from '../../data/indianStatesAndDistricts';
import { buildReconciledOrders, parseLocalDate } from '../../lib/analyticsHubEngine';
import { formatINR, formatLakhs } from '../../lib/currencyFormat';
import {
  computePartyMonthlyLedger,
  computeSalespersonMonthlyLedger,
  getAvailableFyStartYears,
  getCurrentIndianFyStartYear,
  type FyMonthBucket,
  type PartyMonthlyLedgerRow,
  type SalespersonMonthlyLedgerRow,
} from '../../lib/monthlyLedgerEngine';
import {
  formatCleanLocation,
  formatOwnerShortName,
  formatPartnerDisplayName,
  getMonogramClasses,
  getPartnerMonogram,
} from '../../lib/partnerDisplay';
import { formatReportDate } from '../../lib/pharmaReportsEngine';
import { getAvailableExecutives } from '../../lib/partnerMetadata';
import type { Invoice, InvoiceItem, Payment } from '../../types';
import { OverlayDialog } from '../crm-dashboard/overlay-dialog';

export type LedgerDisplayMode = 'both' | 'billed' | 'paid';
export type LedgerQuarterFilter = 'full' | 'q1' | 'q2' | 'q3' | 'q4';

interface MonthlySalesPaymentsMatrixProps {
  defaultTab?: 'party' | 'salesperson';
  globalStateFilter?: string;
  globalDistrictFilter?: string;
  globalExecFilter?: string;
  onOpenPartyStatement?: (customerId: string) => void;
}

type DrilldownTarget =
  | {
      kind: 'party';
      row: PartyMonthlyLedgerRow;
      month: FyMonthBucket | null;
    }
  | {
      kind: 'executive';
      rep: SalespersonMonthlyLedgerRow;
      month: FyMonthBucket | null;
    }
  | null;

const QUARTER_OPTIONS: { value: LedgerQuarterFilter; label: string; indices: number[] }[] = [
  { value: 'full', label: 'Full FY', indices: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] },
  { value: 'q1', label: 'Q1 Apr–Jun', indices: [0, 1, 2] },
  { value: 'q2', label: 'Q2 Jul–Sep', indices: [3, 4, 5] },
  { value: 'q3', label: 'Q3 Oct–Dec', indices: [6, 7, 8] },
  { value: 'q4', label: 'Q4 Jan–Mar', indices: [9, 10, 11] },
];

const escapeCsv = (val: unknown) => `"${String(val ?? '').replace(/"/g, '""')}"`;

function formatSmartAmount(amount: number): string {
  const n = Math.round(Number(amount) || 0);
  if (Math.abs(n) >= 100000) return formatLakhs(n);
  return formatINR(n);
}

/**
 * Computes honest CRM receipt vs. external settlement status for a partner row.
 * Never fabricates payments — explains when live balance is lower than (Op + Billed - Recorded Paid).
 */
function getSettlementMeta(params: {
  opening: number;
  billed: number;
  collected: number;
  closing: number;
  efficiencyPct: number;
}): {
  unloggedSettled: number;
  statusLabel: string;
  toneClass: string;
  tooltip: string;
} {
  const pool = Math.max(0, params.opening + params.billed);
  const expectedClosing = Math.max(0, pool - params.collected);
  const unloggedSettled = Math.max(0, expectedClosing - Math.max(0, params.closing));

  if (pool === 0) {
    return {
      unloggedSettled: 0,
      statusLabel: 'No billing',
      toneClass: 'text-slate-400 dark:text-slate-500',
      tooltip: 'No opening balance or FY billing recorded.',
    };
  }

  if (params.collected > 0 && unloggedSettled <= 100) {
    return {
      unloggedSettled,
      statusLabel: `${params.efficiencyPct.toFixed(1)}%`,
      toneClass:
        params.efficiencyPct >= 85
          ? 'text-emerald-700 dark:text-emerald-400 font-bold'
          : params.efficiencyPct >= 50
            ? 'text-amber-700 dark:text-amber-400 font-bold'
            : 'text-rose-700 dark:text-rose-400 font-bold',
      tooltip: `CRM receipt collection efficiency: ${params.efficiencyPct.toFixed(1)}%`,
    };
  }

  if (params.closing === 0 && params.collected === 0 && unloggedSettled > 0) {
    return {
      unloggedSettled,
      statusLabel: 'Settled*',
      toneClass: 'text-slate-500 dark:text-slate-400 font-semibold italic',
      tooltip: `${formatINR(unloggedSettled)} cleared externally (e.g., Marg sync); no payment voucher logged in CRM receipts.`,
    };
  }

  if (unloggedSettled > 100) {
    const impliedPct = Math.min(100, Math.round(((pool - Math.max(0, params.closing)) / pool) * 100));
    return {
      unloggedSettled,
      statusLabel: params.collected > 0 ? `${params.efficiencyPct.toFixed(0)}% · *${impliedPct}%` : `~${impliedPct}%*`,
      toneClass: 'text-amber-700 dark:text-amber-400 font-semibold',
      tooltip: `${formatINR(params.collected)} logged in CRM receipts; ~${formatINR(unloggedSettled)} cleared externally to reach ${formatINR(params.closing)} closing balance.`,
    };
  }

  return {
    unloggedSettled: 0,
    statusLabel: `${params.efficiencyPct.toFixed(1)}%`,
    toneClass: 'text-rose-700 dark:text-rose-400 font-bold',
    tooltip: `No payment receipts recorded against ${formatINR(pool)} collectible balance.`,
  };
}

export const MonthlySalesPaymentsMatrix: React.FC<MonthlySalesPaymentsMatrixProps> = ({
  defaultTab = 'party',
  globalStateFilter,
  globalDistrictFilter,
  globalExecFilter,
  onOpenPartyStatement,
}) => {
  const {
    customers,
    sales,
    invoices,
    allPayments,
    userSettings,
    openDetailModal,
  } = useApp();
  const { addToast } = useToast();

  const availableFyYears = useMemo(
    () => getAvailableFyStartYears(sales, invoices, allPayments),
    [sales, invoices, allPayments],
  );
  const [fyStartYear, setFyStartYear] = useState<number>(() => getCurrentIndianFyStartYear());
  const [activeTab, setActiveTab] = useState<'party' | 'salesperson'>(defaultTab);
  const [displayMode, setDisplayMode] = useState<LedgerDisplayMode>('both');
  const [quarterFilter, setQuarterFilter] = useState<LedgerQuarterFilter>('full');
  const [activeOnly, setActiveOnly] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [stateFilter, setStateFilter] = useState<string>(globalStateFilter || 'all');
  const [execFilter, setExecFilter] = useState<string>(globalExecFilter || 'all');
  const [drilldown, setDrilldown] = useState<DrilldownTarget>(null);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (globalStateFilter !== undefined) setStateFilter(globalStateFilter);
  }, [globalStateFilter]);

  useEffect(() => {
    if (globalExecFilter !== undefined) setExecFilter(globalExecFilter);
  }, [globalExecFilter]);

  const availableStates = useMemo(() => buildStateFilterOptions(customers), [customers]);
  const executiveOptions = useMemo(() => getAvailableExecutives(customers), [customers]);

  const scopedCustomers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return customers.filter((c) => {
      if (stateFilter !== 'all' && resolveMasterStateName(c.state) !== stateFilter) return false;
      if (
        globalDistrictFilter &&
        globalDistrictFilter !== 'all' &&
        (c.district || '').trim().toLowerCase() !== globalDistrictFilter.trim().toLowerCase()
      ) {
        return false;
      }
      const partyExec =
        (c.tags || []).find((t) => t.toLowerCase().startsWith('owner:'))?.slice(6).trim() ||
        'Unassigned';
      if (execFilter === 'unassigned' && partyExec !== 'Unassigned') return false;
      if (execFilter !== 'all' && execFilter !== 'unassigned' && partyExec !== execFilter) return false;
      if (q) {
        const hit =
          (c.firmName || c.name || '').toLowerCase().includes(q) ||
          formatPartnerDisplayName(c.firmName || c.name).toLowerCase().includes(q) ||
          (c.state || '').toLowerCase().includes(q) ||
          (c.district || '').toLowerCase().includes(q) ||
          (c.city || '').toLowerCase().includes(q) ||
          partyExec.toLowerCase().includes(q) ||
          formatOwnerShortName(partyExec).toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [customers, stateFilter, globalDistrictFilter, execFilter, searchQuery]);

  const { months, rows: rawPartyRows } = useMemo(
    () =>
      computePartyMonthlyLedger({
        customers: scopedCustomers,
        sales,
        invoices,
        payments: allPayments,
        fyStartYear,
      }),
    [scopedCustomers, sales, invoices, allPayments, fyStartYear],
  );

  const partyRows = useMemo(() => {
    if (!activeOnly) return rawPartyRows;
    return rawPartyRows.filter(
      (r) =>
        r.totalFyBilled > 0 ||
        r.totalFyCollected > 0 ||
        r.closingNetOutstanding > 0 ||
        r.openingBalance > 0,
    );
  }, [rawPartyRows, activeOnly]);

  const salespersonRows = useMemo(
    () =>
      computeSalespersonMonthlyLedger({
        customers: scopedCustomers,
        partyRows: rawPartyRows,
        fyStartYear,
        monthlyTarget: userSettings?.monthlyRevenueTarget,
      }),
    [scopedCustomers, rawPartyRows, fyStartYear, userSettings?.monthlyRevenueTarget],
  );

  const activeQuarterConfig =
    QUARTER_OPTIONS.find((q) => q.value === quarterFilter) || QUARTER_OPTIONS[0];
  const visibleMonthIndices = activeQuarterConfig.indices;
  const visibleMonths = useMemo(
    () => visibleMonthIndices.map((idx) => months[idx]).filter(Boolean),
    [visibleMonthIndices, months],
  );

  const currentMonthKey = useMemo(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  }, []);

  // Auto-scroll Full FY table to show the current/latest active month immediately
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    if (quarterFilter !== 'full') {
      el.scrollLeft = 0;
      return;
    }
    const now = new Date();
    const curIdx = months.findIndex((m) => m.key === `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`);
    if (curIdx >= 4) {
      // Position roughly so current month sits near the right edge of the middle viewport window
      const targetLeft = Math.max(0, (curIdx - 3) * 88);
      el.scrollLeft = targetLeft;
    } else {
      el.scrollLeft = 0;
    }
  }, [fyStartYear, quarterFilter, activeTab, months]);

  const partyGrandTotals = useMemo(() => {
    const monthly = Array.from({ length: 12 }, (_, idx) => ({
      billed: partyRows.reduce((s, r) => s + r.months[idx].billed, 0),
      collected: partyRows.reduce((s, r) => s + r.months[idx].collected, 0),
    }));
    const opening = partyRows.reduce((s, r) => s + r.openingBalance, 0);
    const billed = partyRows.reduce((s, r) => s + r.totalFyBilled, 0);
    const collected = partyRows.reduce((s, r) => s + r.totalFyCollected, 0);
    const closing = partyRows.reduce((s, r) => s + r.closingNetOutstanding, 0);
    const pool = opening + billed;
    const unrecordedSettled = Math.max(0, pool - collected - closing);
    const efficiencyPct = pool > 0 ? Math.min(100, Math.round((collected / pool) * 1000) / 10) : 0;
    const impliedSettledPct =
      pool > 0 ? Math.min(100, Math.round(((pool - closing) / pool) * 1000) / 10) : 0;
    const billingPartners = partyRows.filter((r) => r.totalFyBilled > 0).length;
    const duePartners = partyRows.filter((r) => r.closingNetOutstanding > 0).length;
    return {
      monthly,
      opening,
      billed,
      collected,
      closing,
      unrecordedSettled,
      efficiencyPct,
      impliedSettledPct,
      billingPartners,
      duePartners,
    };
  }, [partyRows]);

  const repGrandTotals = useMemo(() => {
    const monthly = Array.from({ length: 12 }, (_, idx) => ({
      billed: salespersonRows.reduce((s, r) => s + r.months[idx].billed, 0),
      collected: salespersonRows.reduce((s, r) => s + r.months[idx].collected, 0),
    }));
    const billed = salespersonRows.reduce((s, r) => s + r.totalFyBilled, 0);
    const collected = salespersonRows.reduce((s, r) => s + r.totalFyCollected, 0);
    const target = salespersonRows.reduce((s, r) => s + r.fyTarget, 0);
    const closing = salespersonRows.reduce((s, r) => s + r.netOutstandingManaged, 0);
    const ratioPct = billed > 0 ? Math.round((collected / billed) * 1000) / 10 : 0;
    const achPct = target > 0 ? Math.round((billed / target) * 1000) / 10 : 0;
    return { monthly, billed, collected, target, closing, ratioPct, achPct };
  }, [salespersonRows]);

  const fyLabel = `FY ${fyStartYear}-${String(fyStartYear + 1).slice(-2)}`;

  const handleExportExcelCsv = () => {
    if (activeTab === 'party') {
      const monthHeaders = visibleMonths.flatMap((m) => [`${m.label} Sales (INR)`, `${m.label} Paid (INR)`]);
      const headers = [
        'Partner Name',
        'Location',
        'State',
        'District',
        'Territory Type',
        'Assigned Executive',
        'Opening Balance (INR)',
        ...monthHeaders,
        'Total FY Billed (INR)',
        'Total CRM Receipts (INR)',
        'External / Unlogged Settled (INR)',
        'CRM Receipt Efficiency %',
        'Closing Net Outstanding (INR)',
      ];
      const csvRows = partyRows.map((r) => {
        const unlogged = Math.max(
          0,
          r.openingBalance + r.totalFyBilled - r.totalFyCollected - r.closingNetOutstanding,
        );
        return [
          escapeCsv(formatPartnerDisplayName(r.partnerName)),
          escapeCsv(formatCleanLocation(r.customer.city, r.district, r.state)),
          escapeCsv(r.state),
          escapeCsv(r.district),
          escapeCsv(r.territoryType),
          escapeCsv(formatOwnerShortName(r.assignedExecutive)),
          r.openingBalance,
          ...visibleMonthIndices.flatMap((idx) => [r.months[idx].billed, r.months[idx].collected]),
          r.totalFyBilled,
          r.totalFyCollected,
          unlogged,
          `${r.collectionEfficiencyPct}%`,
          r.closingNetOutstanding,
        ];
      });
      const csv = [headers.join(','), ...csvRows.map((r) => r.join(','))].join('\n');
      const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = `madrosc_party_monthly_ledger_${fyLabel}_${new Date().toISOString().split('T')[0]}.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      addToast(`Exported ${partyRows.length} party ledger rows.`, 'success');
      return;
    }

    const monthHeaders = visibleMonths.flatMap((m) => [`${m.label} Billed (INR)`, `${m.label} Collected (INR)`]);
    const headers = [
      'Inside-Sales Executive',
      'Assigned Partners',
      ...monthHeaders,
      'Total FY Billed (INR)',
      'Total FY Collected (INR)',
      'Collection Ratio %',
      'FY Target (INR)',
      'Target Achievement %',
      'Net Outstanding Managed (INR)',
    ];
    const csvRows = salespersonRows.map((r) => [
      escapeCsv(formatOwnerShortName(r.executiveName)),
      r.partnerCount,
      ...visibleMonthIndices.flatMap((idx) => [r.months[idx].billed, r.months[idx].collected]),
      r.totalFyBilled,
      r.totalFyCollected,
      `${r.collectionRatioPct}%`,
      r.fyTarget,
      `${r.targetAchievementPct}%`,
      r.netOutstandingManaged,
    ]);
    const csv = [headers.join(','), ...csvRows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `madrosc_salesperson_monthly_ledger_${fyLabel}_${new Date().toISOString().split('T')[0]}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    addToast(`Exported ${salespersonRows.length} executive ledger rows.`, 'success');
  };

  const drilldownDetails = useMemo(() => {
    if (!drilldown) return null;

    const targetCustomerIds = new Set<string>();
    if (drilldown.kind === 'party') {
      targetCustomerIds.add(drilldown.row.customerId);
    } else {
      for (const pRow of rawPartyRows) {
        if (pRow.assignedExecutive === drilldown.rep.executiveName) {
          targetCustomerIds.add(pRow.customerId);
        }
      }
    }

    const firstVisible = visibleMonths[0];
    const lastVisible = visibleMonths[visibleMonths.length - 1];
    const rangeStart = drilldown.month
      ? new Date(drilldown.month.year, drilldown.month.monthIndex0, 1, 0, 0, 0, 0)
      : firstVisible
        ? new Date(firstVisible.year, firstVisible.monthIndex0, 1, 0, 0, 0, 0)
        : new Date(fyStartYear, 3, 1, 0, 0, 0, 0);
    const rangeEnd = drilldown.month
      ? new Date(drilldown.month.year, drilldown.month.monthIndex0 + 1, 0, 23, 59, 59, 999)
      : lastVisible
        ? new Date(lastVisible.year, lastVisible.monthIndex0 + 1, 0, 23, 59, 59, 999)
        : new Date(fyStartYear + 1, 2, 31, 23, 59, 59, 999);

    const custNameById = new Map(
      customers.map((c) => [c.id, formatPartnerDisplayName(c.firmName || c.name)]),
    );

    const periodInvoices: Invoice[] = invoices
      .filter((inv: Invoice) => {
        if (!targetCustomerIds.has(inv.customerId)) return false;
        const d = parseLocalDate(inv.date);
        return !Number.isNaN(d.getTime()) && d >= rangeStart && d <= rangeEnd;
      })
      .sort((a: Invoice, b: Invoice) => parseLocalDate(b.date).getTime() - parseLocalDate(a.date).getTime());

    const periodOrders = buildReconciledOrders(sales, invoices, targetCustomerIds)
      .filter((ord) => ord.dateObj >= rangeStart && ord.dateObj <= rangeEnd)
      .sort((a, b) => b.dateObj.getTime() - a.dateObj.getTime());

    const periodPayments: Payment[] = allPayments
      .filter((pay: Payment) => {
        if (!targetCustomerIds.has(pay.customerId)) return false;
        const d = parseLocalDate(pay.date);
        return !Number.isNaN(d.getTime()) && d >= rangeStart && d <= rangeEnd;
      })
      .sort((a: Payment, b: Payment) => parseLocalDate(b.date).getTime() - parseLocalDate(a.date).getTime());

    const totalBilled = drilldown.month
      ? drilldown.kind === 'party'
        ? drilldown.row.months[drilldown.month.index].billed
        : drilldown.rep.months[drilldown.month.index].billed
      : periodOrders.reduce((s, o) => s + Math.round(o.amount), 0);

    const totalPaid = periodPayments.reduce((s, p) => s + Math.round(Number(p.amount) || 0), 0);

    const periodTitle = drilldown.month
      ? drilldown.month.label
      : quarterFilter === 'full'
        ? fyLabel
        : `${activeQuarterConfig.label} (${fyLabel})`;

    const entityTitle =
      drilldown.kind === 'party'
        ? formatPartnerDisplayName(drilldown.row.partnerName)
        : formatOwnerShortName(drilldown.rep.executiveName);

    return {
      entityTitle,
      periodTitle,
      custNameById,
      periodInvoices,
      periodOrders,
      periodPayments,
      totalBilled,
      totalPaid,
    };
  }, [
    drilldown,
    rawPartyRows,
    visibleMonths,
    fyStartYear,
    customers,
    invoices,
    sales,
    allPayments,
    quarterFilter,
    fyLabel,
    activeQuarterConfig.label,
  ]);

  const monthHeaderSub =
    displayMode === 'both' ? 'Bill / Paid' : displayMode === 'billed' ? 'Billed' : 'Paid';

  const hasUnloggedGap = partyGrandTotals.unrecordedSettled > 100;

  return (
    <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0E1525] p-4 sm:p-5 shadow-xs space-y-4 w-full max-w-full min-w-0 overflow-x-clip">
      {/* Executive Header Row */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex size-8 items-center justify-center rounded-lg bg-slate-100 dark:bg-slate-800 text-[#0F1E3D] dark:text-blue-300 border border-slate-200/80 dark:border-slate-700 shrink-0">
              <FileSpreadsheet className="w-4 h-4" />
            </span>
            <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white tracking-tight">
              Monthly Sales &amp; Payment Ledger
            </h2>
            <span className="px-2 py-0.5 rounded-full text-[10.5px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200/80 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800/50">
              Indian {fyLabel} · Apr–Mar
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Click any partner row or month cell to drill into invoices &amp; UTR receipts. Partner &amp; FY totals stay pinned solidly while scrolling months.
          </p>
        </div>

        {/* Tab Switcher + FY Selector */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div
            role="tablist"
            aria-label="Ledger grouping"
            className="inline-flex bg-slate-100 dark:bg-slate-800/90 p-0.5 rounded-lg border border-slate-200 dark:border-slate-700"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'party'}
              onClick={() => setActiveTab('party')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-md transition-all cursor-pointer ${
                activeTab === 'party'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <Building2 className="w-3.5 h-3.5" />
              By Party
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'salesperson'}
              onClick={() => setActiveTab('salesperson')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold rounded-md transition-all cursor-pointer ${
                activeTab === 'salesperson'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              By Owner
            </button>
          </div>

          <select
            aria-label="Select Financial Year"
            value={fyStartYear}
            onChange={(e) => setFyStartYear(Number(e.target.value))}
            className="h-8 text-xs font-semibold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 px-2.5 rounded-lg cursor-pointer"
          >
            {availableFyYears.map((yr) => (
              <option key={yr} value={yr}>
                FY {yr}-{String(yr + 1).slice(-2)}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Compact FY Reconciliation Strip (4 Hairline Cards — Honest Accounting) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="relative overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-900/40 p-3">
          <div className="absolute inset-x-0 top-0 h-[2px] bg-[#0F1E3D] dark:bg-blue-500" />
          <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            <span>FY Billed</span>
            <TrendingUp className="w-3.5 h-3.5 text-[#1D4ED8] dark:text-blue-400" />
          </div>
          <p className="mt-1 text-lg font-bold text-slate-900 dark:text-white tabular-nums leading-tight">
            {formatSmartAmount(partyGrandTotals.billed)}
          </p>
          <p className="mt-0.5 text-[10.5px] text-slate-500 dark:text-slate-400 tabular-nums">
            {partyGrandTotals.billingPartners} billing · Op. {formatSmartAmount(partyGrandTotals.opening)}
          </p>
        </div>

        <div className="relative overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-900/40 p-3">
          <div className="absolute inset-x-0 top-0 h-[2px] bg-emerald-600 dark:bg-emerald-500" />
          <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            <span>CRM Receipts</span>
            <Wallet className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
          </div>
          <p className="mt-1 text-lg font-bold text-emerald-700 dark:text-emerald-400 tabular-nums leading-tight">
            {formatSmartAmount(partyGrandTotals.collected)}
          </p>
          <p className="mt-0.5 text-[10.5px] text-slate-500 dark:text-slate-400 tabular-nums">
            {partyGrandTotals.efficiencyPct.toFixed(1)}% logged in CRM
          </p>
        </div>

        <div className="relative overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-900/40 p-3">
          <div
            className={`absolute inset-x-0 top-0 h-[2px] ${
              hasUnloggedGap ? 'bg-amber-500' : 'bg-emerald-500'
            }`}
          />
          <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            <span>{hasUnloggedGap ? 'Unlogged Settled*' : 'Reconciliation'}</span>
            {hasUnloggedGap ? (
              <Info className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            )}
          </div>
          <p
            className={`mt-1 text-lg font-bold tabular-nums leading-tight ${
              hasUnloggedGap
                ? 'text-amber-700 dark:text-amber-400'
                : 'text-emerald-700 dark:text-emerald-400'
            }`}
          >
            {hasUnloggedGap ? formatSmartAmount(partyGrandTotals.unrecordedSettled) : 'Balanced'}
          </p>
          <p className="mt-0.5 text-[10.5px] text-slate-500 dark:text-slate-400 tabular-nums">
            {hasUnloggedGap
              ? `${partyGrandTotals.impliedSettledPct.toFixed(1)}% cleared incl. Marg`
              : 'Receipts match balances'}
          </p>
        </div>

        <div className="relative overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-900/40 p-3">
          <div className="absolute inset-x-0 top-0 h-[2px] bg-[#BE123C] dark:bg-rose-500" />
          <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            <span>Closing Balance</span>
            <AlertCircle className="w-3.5 h-3.5 text-[#BE123C] dark:text-rose-400" />
          </div>
          <p className="mt-1 text-lg font-bold text-rose-700 dark:text-rose-400 tabular-nums leading-tight">
            {formatSmartAmount(partyGrandTotals.closing)}
          </p>
          <p className="mt-0.5 text-[10.5px] text-slate-500 dark:text-slate-400 tabular-nums">
            {partyGrandTotals.duePartners} partner{partyGrandTotals.duePartners === 1 ? '' : 's'} with dues
          </p>
        </div>
      </div>

      {/* Honest Reconciliation Note (shown only when Marg/external balance clears invoices without CRM payment rows) */}
      {hasUnloggedGap && activeTab === 'party' && (
        <div className="flex items-start gap-2 rounded-lg border border-amber-200/80 dark:border-amber-800/50 bg-amber-50/70 dark:bg-amber-950/25 px-3 py-2 text-[11px] text-amber-900 dark:text-amber-200">
          <Info className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <p className="leading-snug">
            <span className="font-semibold">Reconciliation note:</span>{' '}
            <span className="tabular-nums font-semibold">{formatINR(partyGrandTotals.unrecordedSettled)}</span> of FY billing appears cleared in partner closing balances without individual payment vouchers logged in CRM. Those rows show <span className="italic font-semibold">Settled*</span> instead of a false red 0% badge.
          </p>
        </div>
      )}

      {/* Compact Filter Toolbar */}
      <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/40 p-3 space-y-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[190px] max-w-xs">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              aria-label="Search FY Ledger"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search partner, owner, city..."
              className="h-8 w-full pl-8 pr-7 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/25"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setSearchQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <select
            aria-label="Filter FY Ledger by State or UT"
            value={stateFilter}
            onChange={(e) => setStateFilter(e.target.value)}
            className="h-8 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 px-2.5 rounded-lg font-medium cursor-pointer max-w-[165px]"
          >
            <option value="all">All States (36)</option>
            {availableStates.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter FY Ledger by Assigned Executive"
            value={execFilter}
            onChange={(e) => setExecFilter(e.target.value)}
            className="h-8 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 px-2.5 rounded-lg font-medium cursor-pointer"
          >
            <option value="all">All Owners</option>
            {executiveOptions.map((exec) => (
              <option key={exec} value={exec}>
                {formatOwnerShortName(exec)}
              </option>
            ))}
            <option value="Unassigned">Unassigned</option>
          </select>

          <button
            type="button"
            onClick={() => setActiveOnly((v) => !v)}
            className={`h-8 inline-flex items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors cursor-pointer ${
              activeOnly
                ? 'bg-[#0F1E3D] border-[#0F1E3D] text-white dark:bg-blue-600 dark:border-blue-600'
                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
            }`}
          >
            Active Only
          </button>

          <button
            type="button"
            onClick={handleExportExcelCsv}
            className="ml-auto h-8 inline-flex items-center gap-1.5 px-3 rounded-lg bg-[#0F1E3D] hover:bg-[#1E3A8A] dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-xs font-semibold cursor-pointer shadow-xs transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/70 dark:border-slate-800 pt-2">
          <div className="flex items-center gap-1.5">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Show:
            </span>
            <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5">
              {(
                [
                  { value: 'both', label: 'Billed & Paid' },
                  { value: 'billed', label: 'Billed' },
                  { value: 'paid', label: 'Paid' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setDisplayMode(opt.value)}
                  className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors cursor-pointer ${
                    displayMode === opt.value
                      ? 'bg-[#1D4ED8] text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Period:
            </span>
            <div className="inline-flex flex-wrap rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5">
              {QUARTER_OPTIONS.map((q) => (
                <button
                  key={q.value}
                  type="button"
                  onClick={() => setQuarterFilter(q.value)}
                  className={`px-2.5 py-1 text-[11px] font-semibold rounded-md transition-colors cursor-pointer ${
                    quarterFilter === q.value
                      ? 'bg-[#0F1E3D] text-white dark:bg-indigo-500'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {q.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* TAB 1: BY FRANCHISE PARTY — Zero-Bleed Opaque Sticky Columns + Visible Monthly Window */}
      {activeTab === 'party' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden w-full max-w-full">
          <div
            ref={scrollContainerRef}
            className="overflow-x-auto max-h-[540px] overflow-y-auto custom-scrollbar"
          >
            <table
              className={`w-full text-[11px] border-separate border-spacing-0 ${
                quarterFilter === 'full' ? 'min-w-[1620px]' : 'min-w-[820px]'
              }`}
            >
              <thead className="sticky top-0 z-30 text-[10px] uppercase tracking-wider">
                <tr>
                  <th className="sticky left-0 z-40 w-[220px] min-w-[220px] max-w-[220px] bg-[#EBF2FC] dark:bg-slate-800 text-[#1E3A5F] dark:text-slate-200 border-b border-r border-[#C7D9F2] dark:border-slate-700 py-2.5 px-3 text-left font-bold shadow-[2px_0_6px_-2px_rgba(15,23,42,0.1)]">
                    Partner
                  </th>
                  <th className="w-[82px] min-w-[82px] bg-[#EBF2FC] dark:bg-slate-800 text-[#1E3A5F] dark:text-slate-200 border-b border-r border-[#C7D9F2] dark:border-slate-700 py-2.5 px-2 text-right font-semibold whitespace-nowrap">
                    Opening
                  </th>

                  {visibleMonths.map((m) => {
                    const isCur = m.key === currentMonthKey;
                    return (
                      <th
                        key={m.key}
                        className={`min-w-[88px] py-2.5 px-2 text-right font-semibold border-b border-r border-[#C7D9F2] dark:border-slate-700 whitespace-nowrap ${
                          isCur
                            ? 'bg-[#DCE8FA] dark:bg-blue-950 text-[#1D4ED8] dark:text-blue-300'
                            : 'bg-[#EBF2FC] dark:bg-slate-800 text-[#1E3A5F] dark:text-slate-200'
                        }`}
                      >
                        <div>{m.label}</div>
                        <div className="text-[9px] font-normal opacity-75">{monthHeaderSub}</div>
                      </th>
                    );
                  })}

                  {/* Solid Opaque Sticky Right Summary (264px total — leaves >500px clear months at 1280px!) */}
                  <th className="sticky right-[176px] z-40 w-[96px] min-w-[96px] max-w-[96px] bg-[#E4EEFD] dark:bg-[#13213e] text-[#1E3A8A] dark:text-blue-200 border-b border-l border-r border-[#C7D9F2] dark:border-slate-700 py-2.5 px-2 text-right font-bold shadow-[-3px_0_6px_-2px_rgba(15,23,42,0.1)] whitespace-nowrap">
                    FY Billed
                  </th>
                  <th className="sticky right-[94px] z-40 w-[82px] min-w-[82px] max-w-[82px] bg-[#E3F5EC] dark:bg-[#0f2926] text-emerald-900 dark:text-emerald-200 border-b border-r border-[#C7D9F2] dark:border-slate-700 py-2.5 px-2 text-right font-bold whitespace-nowrap">
                    Paid / %
                  </th>
                  <th className="sticky right-0 z-40 w-[94px] min-w-[94px] max-w-[94px] bg-[#FCE8EC] dark:bg-[#2a1521] text-rose-900 dark:text-rose-200 border-b border-[#C7D9F2] dark:border-slate-700 py-2.5 px-2 text-right font-bold whitespace-nowrap">
                    Closing
                  </th>
                </tr>
              </thead>

              <tbody>
                {partyRows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={5 + visibleMonths.length}
                      className="py-12 text-center text-xs text-slate-500 dark:text-slate-400 bg-white dark:bg-[#0E1525]"
                    >
                      No franchise partners match the active filters.
                    </td>
                  </tr>
                ) : (
                  partyRows.map((row) => {
                    const cleanName = formatPartnerDisplayName(row.partnerName);
                    const monogram = getPartnerMonogram(cleanName);
                    const location = formatCleanLocation(
                      row.customer.city,
                      row.district,
                      row.state,
                    );
                    const ownerShort = formatOwnerShortName(row.assignedExecutive);
                    const settlement = getSettlementMeta({
                      opening: row.openingBalance,
                      billed: row.totalFyBilled,
                      collected: row.totalFyCollected,
                      closing: row.closingNetOutstanding,
                      efficiencyPct: row.collectionEfficiencyPct,
                    });

                    return (
                      <tr
                        key={row.customerId}
                        onClick={() => setDrilldown({ kind: 'party', row, month: null })}
                        className="group cursor-pointer"
                      >
                        {/* Solid Opaque Sticky Left: Monogram + Clean Name + Location · Owner */}
                        <td className="sticky left-0 z-20 w-[220px] min-w-[220px] max-w-[220px] bg-white dark:bg-[#0E1525] group-hover:bg-slate-50 dark:group-hover:bg-slate-800 border-b border-r border-slate-200 dark:border-slate-800 py-2 px-2.5 shadow-[2px_0_6px_-2px_rgba(15,23,42,0.06)]">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              aria-hidden="true"
                              className={`flex size-7 shrink-0 items-center justify-center rounded-md border text-[10px] font-bold ${getMonogramClasses(
                                row.customer.tier,
                              )}`}
                            >
                              {monogram}
                            </span>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1 min-w-0">
                                <span
                                  className="text-[11.5px] font-semibold text-slate-900 dark:text-slate-100 group-hover:text-[#1D4ED8] dark:group-hover:text-blue-400 truncate"
                                  title={cleanName}
                                >
                                  {cleanName}
                                </span>
                                {row.territoryType === 'Monopoly' && (
                                  <span
                                    title="Monopoly territory"
                                    className="inline-flex shrink-0 items-center rounded bg-indigo-50 dark:bg-indigo-950/60 p-0.5 text-indigo-700 dark:text-indigo-300"
                                  >
                                    <Lock className="size-2.5" />
                                  </span>
                                )}
                              </div>
                              <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate leading-tight">
                                {location} · {ownerShort}
                              </p>
                            </div>
                            {onOpenPartyStatement && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onOpenPartyStatement(row.customerId);
                                }}
                                title={`Open Statement of Account for ${cleanName}`}
                                className="shrink-0 inline-flex items-center justify-center size-6 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-[#1D4ED8] hover:border-[#1D4ED8] hover:text-white transition-colors cursor-pointer"
                              >
                                <FileText className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </td>

                        <td className="bg-white dark:bg-[#0E1525] group-hover:bg-slate-50 dark:group-hover:bg-slate-800 border-b border-r border-slate-200/80 dark:border-slate-800 py-2 px-2 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {row.openingBalance > 0 ? formatINR(row.openingBalance) : '—'}
                        </td>

                        {visibleMonths.map((m) => {
                          const cell = row.months[m.index];
                          const isCur = m.key === currentMonthKey;
                          return (
                            <td
                              key={m.key}
                              onClick={(e) => {
                                e.stopPropagation();
                                setDrilldown({ kind: 'party', row, month: m });
                              }}
                              title={`Inspect ${cleanName} invoices & receipts for ${m.label}`}
                              className={`py-2 px-2 text-right font-mono tabular-nums border-b border-r border-slate-100 dark:border-slate-800/80 whitespace-nowrap transition-colors ${
                                isCur
                                  ? 'bg-[#F5F9FF] dark:bg-[#0F1B33] group-hover:bg-[#EBF2FC] dark:group-hover:bg-[#152546]'
                                  : 'bg-white dark:bg-[#0E1525] group-hover:bg-slate-50 dark:group-hover:bg-slate-800'
                              }`}
                            >
                              {displayMode !== 'paid' && (
                                <div
                                  className={
                                    cell.billed > 0
                                      ? 'font-semibold text-slate-900 dark:text-slate-100'
                                      : 'text-slate-300 dark:text-slate-700'
                                  }
                                >
                                  {cell.billed > 0 ? formatINR(cell.billed) : '—'}
                                </div>
                              )}
                              {displayMode !== 'billed' && (
                                <div
                                  className={`${
                                    displayMode === 'paid' ? 'font-semibold' : 'text-[9.5px] font-medium'
                                  } ${
                                    cell.collected > 0
                                      ? 'text-emerald-700 dark:text-emerald-400'
                                      : 'text-slate-300 dark:text-slate-700'
                                  }`}
                                >
                                  {cell.collected > 0 ? formatINR(cell.collected) : '—'}
                                </div>
                              )}
                            </td>
                          );
                        })}

                        {/* Solid Opaque Sticky Right Cells — ZERO Bleed-Through on Rest OR Hover */}
                        <td className="sticky right-[176px] z-20 w-[96px] min-w-[96px] max-w-[96px] py-2 px-2 text-right font-mono font-bold text-[#1E40AF] dark:text-blue-300 bg-[#F4F8FF] dark:bg-[#101C34] group-hover:bg-[#E5EFFE] dark:group-hover:bg-[#162747] border-b border-l border-r border-slate-200 dark:border-slate-700 shadow-[-3px_0_6px_-2px_rgba(15,23,42,0.06)] tabular-nums whitespace-nowrap">
                          {row.totalFyBilled > 0 ? formatINR(row.totalFyBilled) : '—'}
                        </td>
                        <td
                          title={settlement.tooltip}
                          className="sticky right-[94px] z-20 w-[82px] min-w-[82px] max-w-[82px] py-2 px-2 text-right bg-[#F0FAF5] dark:bg-[#0D2220] group-hover:bg-[#DFF3EA] dark:group-hover:bg-[#122E2B] border-b border-r border-slate-200 dark:border-slate-700 tabular-nums whitespace-nowrap"
                        >
                          <div className="font-mono font-bold text-emerald-700 dark:text-emerald-400 leading-tight">
                            {row.totalFyCollected > 0 ? formatINR(row.totalFyCollected) : '₹0'}
                          </div>
                          <div className={`text-[9.5px] leading-tight ${settlement.toneClass}`}>
                            {settlement.statusLabel}
                          </div>
                        </td>
                        <td
                          className={`sticky right-0 z-20 w-[94px] min-w-[94px] max-w-[94px] py-2 px-2 text-right font-mono font-bold bg-[#FEF2F4] dark:bg-[#23121C] group-hover:bg-[#FCE4E8] dark:group-hover:bg-[#2E1825] border-b border-slate-200 dark:border-slate-700 tabular-nums whitespace-nowrap ${
                            row.closingNetOutstanding > 0
                              ? 'text-rose-700 dark:text-rose-300'
                              : 'text-slate-400 dark:text-slate-500'
                          }`}
                        >
                          {row.closingNetOutstanding > 0 ? formatINR(row.closingNetOutstanding) : '₹0'}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>

              <tfoot className="sticky bottom-0 z-30 font-bold text-slate-900 dark:text-white">
                <tr>
                  <td className="sticky left-0 z-40 w-[220px] min-w-[220px] max-w-[220px] bg-[#EBF2FC] dark:bg-slate-800 text-[#1E3A5F] dark:text-slate-100 border-t-2 border-r border-[#C7D9F2] dark:border-slate-700 py-2.5 px-3 shadow-[2px_0_6px_-2px_rgba(15,23,42,0.1)]">
                    Total ({partyRows.length} Partners)
                  </td>
                  <td className="bg-[#EBF2FC] dark:bg-slate-800 text-[#1E3A5F] dark:text-slate-100 border-t-2 border-r border-[#C7D9F2] dark:border-slate-700 py-2.5 px-2 text-right font-mono tabular-nums whitespace-nowrap">
                    {formatINR(partyGrandTotals.opening)}
                  </td>
                  {visibleMonths.map((m) => {
                    const cell = partyGrandTotals.monthly[m.index];
                    return (
                      <td
                        key={m.key}
                        className="bg-[#EBF2FC] dark:bg-slate-800 text-[#1E3A5F] dark:text-slate-100 border-t-2 border-r border-[#C7D9F2] dark:border-slate-700 py-2 px-2 text-right font-mono tabular-nums whitespace-nowrap"
                      >
                        {displayMode !== 'paid' && <div>{formatINR(cell.billed)}</div>}
                        {displayMode !== 'billed' && (
                          <div
                            className={
                              displayMode === 'paid'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-[9.5px] text-emerald-700 dark:text-emerald-400'
                            }
                          >
                            {formatINR(cell.collected)}
                          </div>
                        )}
                      </td>
                    );
                  })}
                  <td className="sticky right-[176px] z-40 w-[96px] min-w-[96px] max-w-[96px] py-2.5 px-2 text-right font-mono tabular-nums text-[#1E3A8A] dark:text-blue-200 bg-[#E4EEFD] dark:bg-[#13213e] border-t-2 border-l border-r border-[#C7D9F2] dark:border-slate-700 shadow-[-3px_0_6px_-2px_rgba(15,23,42,0.1)] whitespace-nowrap">
                    {formatINR(partyGrandTotals.billed)}
                  </td>
                  <td className="sticky right-[94px] z-40 w-[82px] min-w-[82px] max-w-[82px] py-2.5 px-2 text-right font-mono tabular-nums text-emerald-900 dark:text-emerald-200 bg-[#E3F5EC] dark:bg-[#0f2926] border-t-2 border-r border-[#C7D9F2] dark:border-slate-700 whitespace-nowrap">
                    <div>{formatINR(partyGrandTotals.collected)}</div>
                    <div className="text-[9.5px] font-semibold opacity-80">
                      {partyGrandTotals.efficiencyPct.toFixed(1)}%
                    </div>
                  </td>
                  <td className="sticky right-0 z-40 w-[94px] min-w-[94px] max-w-[94px] py-2.5 px-2 text-right font-mono tabular-nums text-rose-900 dark:text-rose-200 bg-[#FCE8EC] dark:bg-[#2a1521] border-t-2 border-[#C7D9F2] dark:border-slate-700 whitespace-nowrap">
                    {formatINR(partyGrandTotals.closing)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
          {quarterFilter === 'full' && (
            <div className="flex items-center justify-between px-3 py-1.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40 text-[10.5px] text-slate-500 dark:text-slate-400">
              <span>Showing 12 months (Apr–Mar) · Scroll horizontally to browse earlier/later months</span>
              <span className="hidden sm:inline">Tip: switch to Q3 Oct–Dec to fit all months without scrolling</span>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: BY SALES PERSON / OWNER */}
      {activeTab === 'salesperson' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden w-full max-w-full">
          <div
            ref={scrollContainerRef}
            className="overflow-x-auto max-h-[540px] overflow-y-auto custom-scrollbar"
          >
            <table
              className={`w-full text-[11px] border-separate border-spacing-0 ${
                quarterFilter === 'full' ? 'min-w-[1620px]' : 'min-w-[820px]'
              }`}
            >
              <thead className="sticky top-0 z-30 text-[10px] uppercase tracking-wider">
                <tr>
                  <th className="sticky left-0 z-40 w-[210px] min-w-[210px] max-w-[210px] bg-[#EBF2FC] dark:bg-slate-800 text-[#1E3A5F] dark:text-slate-200 border-b border-r border-[#C7D9F2] dark:border-slate-700 py-2.5 px-3 text-left font-bold shadow-[2px_0_6px_-2px_rgba(15,23,42,0.1)]">
                    Owner / Executive
                  </th>
                  {visibleMonths.map((m) => {
                    const isCur = m.key === currentMonthKey;
                    return (
                      <th
                        key={m.key}
                        className={`min-w-[88px] py-2.5 px-2 text-right font-semibold border-b border-r border-[#C7D9F2] dark:border-slate-700 whitespace-nowrap ${
                          isCur
                            ? 'bg-[#DCE8FA] dark:bg-blue-950 text-[#1D4ED8] dark:text-blue-300'
                            : 'bg-[#EBF2FC] dark:bg-slate-800 text-[#1E3A5F] dark:text-slate-200'
                        }`}
                      >
                        <div>{m.label}</div>
                        <div className="text-[9px] font-normal opacity-75">{monthHeaderSub}</div>
                      </th>
                    );
                  })}
                  <th className="sticky right-[252px] z-40 w-[96px] min-w-[96px] max-w-[96px] bg-[#E4EEFD] dark:bg-[#13213e] text-[#1E3A8A] dark:text-blue-200 border-b border-l border-r border-[#C7D9F2] dark:border-slate-700 py-2.5 px-2 text-right font-bold shadow-[-3px_0_6px_-2px_rgba(15,23,42,0.1)] whitespace-nowrap">
                    FY Billed
                  </th>
                  <th className="sticky right-[168px] z-40 w-[84px] min-w-[84px] max-w-[84px] bg-[#E3F5EC] dark:bg-[#0f2926] text-emerald-900 dark:text-emerald-200 border-b border-r border-[#C7D9F2] dark:border-slate-700 py-2.5 px-2 text-right font-bold whitespace-nowrap">
                    Paid / %
                  </th>
                  <th className="sticky right-[94px] z-40 w-[74px] min-w-[74px] max-w-[74px] bg-[#EBF2FC] dark:bg-slate-800 text-[#1E3A5F] dark:text-slate-200 border-b border-r border-[#C7D9F2] dark:border-slate-700 py-2.5 px-2 text-right font-bold whitespace-nowrap">
                    <span className="inline-flex items-center gap-0.5">
                      <Target className="w-3 h-3" />
                      Ach.
                    </span>
                  </th>
                  <th className="sticky right-0 z-40 w-[94px] min-w-[94px] max-w-[94px] bg-[#FCE8EC] dark:bg-[#2a1521] text-rose-900 dark:text-rose-200 border-b border-[#C7D9F2] dark:border-slate-700 py-2.5 px-2 text-right font-bold whitespace-nowrap">
                    Closing
                  </th>
                </tr>
              </thead>

              <tbody>
                {salespersonRows.map((rep) => {
                  const shortExec = formatOwnerShortName(rep.executiveName);
                  return (
                    <tr
                      key={rep.executiveName}
                      onClick={() => setDrilldown({ kind: 'executive', rep, month: null })}
                      className="group cursor-pointer"
                    >
                      <td className="sticky left-0 z-20 w-[210px] min-w-[210px] max-w-[210px] bg-white dark:bg-[#0E1525] group-hover:bg-slate-50 dark:group-hover:bg-slate-800 border-b border-r border-slate-200 dark:border-slate-800 py-2.5 px-3 shadow-[2px_0_6px_-2px_rgba(15,23,42,0.06)]">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="size-7 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700 flex items-center justify-center shrink-0">
                            <UserCheck className="w-3.5 h-3.5" />
                          </span>
                          <div className="min-w-0">
                            <div
                              className="font-semibold text-slate-900 dark:text-slate-100 truncate"
                              title={rep.executiveName}
                            >
                              {shortExec}
                            </div>
                            <div className="text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
                              {rep.partnerCount} partner{rep.partnerCount === 1 ? '' : 's'}
                            </div>
                          </div>
                        </div>
                      </td>

                      {visibleMonths.map((m) => {
                        const cell = rep.months[m.index];
                        const isCur = m.key === currentMonthKey;
                        return (
                          <td
                            key={m.key}
                            onClick={(e) => {
                              e.stopPropagation();
                              setDrilldown({ kind: 'executive', rep, month: m });
                            }}
                            className={`py-2 px-2 text-right font-mono tabular-nums border-b border-r border-slate-100 dark:border-slate-800/80 whitespace-nowrap transition-colors ${
                              isCur
                                ? 'bg-[#F5F9FF] dark:bg-[#0F1B33] group-hover:bg-[#EBF2FC] dark:group-hover:bg-[#152546]'
                                : 'bg-white dark:bg-[#0E1525] group-hover:bg-slate-50 dark:group-hover:bg-slate-800'
                            }`}
                          >
                            {displayMode !== 'paid' && (
                              <div
                                className={
                                  cell.billed > 0
                                    ? 'font-semibold text-slate-900 dark:text-slate-100'
                                    : 'text-slate-300 dark:text-slate-700'
                                }
                              >
                                {cell.billed > 0 ? formatINR(cell.billed) : '—'}
                              </div>
                            )}
                            {displayMode !== 'billed' && (
                              <div
                                className={`${
                                  displayMode === 'paid' ? 'font-semibold' : 'text-[9.5px] font-medium'
                                } ${
                                  cell.collected > 0
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : 'text-slate-300 dark:text-slate-700'
                                }`}
                              >
                                {cell.collected > 0 ? formatINR(cell.collected) : '—'}
                              </div>
                            )}
                          </td>
                        );
                      })}

                      <td className="sticky right-[252px] z-20 w-[96px] min-w-[96px] max-w-[96px] py-2 px-2 text-right font-mono font-bold text-[#1E40AF] dark:text-blue-300 bg-[#F4F8FF] dark:bg-[#101C34] group-hover:bg-[#E5EFFE] dark:group-hover:bg-[#162747] border-b border-l border-r border-slate-200 dark:border-slate-700 shadow-[-3px_0_6px_-2px_rgba(15,23,42,0.06)] tabular-nums whitespace-nowrap">
                        {formatINR(rep.totalFyBilled)}
                      </td>
                      <td className="sticky right-[168px] z-20 w-[84px] min-w-[84px] max-w-[84px] py-2 px-2 text-right bg-[#F0FAF5] dark:bg-[#0D2220] group-hover:bg-[#DFF3EA] dark:group-hover:bg-[#122E2B] border-b border-r border-slate-200 dark:border-slate-700 tabular-nums whitespace-nowrap">
                        <div className="font-mono font-bold text-emerald-700 dark:text-emerald-400 leading-tight">
                          {formatINR(rep.totalFyCollected)}
                        </div>
                        <div className="text-[9.5px] text-slate-500 dark:text-slate-400 leading-tight">
                          {rep.collectionRatioPct.toFixed(1)}%
                        </div>
                      </td>
                      <td className="sticky right-[94px] z-20 w-[74px] min-w-[74px] max-w-[74px] py-2 px-2 text-right bg-white dark:bg-[#0E1525] group-hover:bg-slate-50 dark:group-hover:bg-slate-800 border-b border-r border-slate-200 dark:border-slate-700 tabular-nums whitespace-nowrap">
                        <div className="flex flex-col items-end gap-1">
                          <span className="font-bold text-slate-900 dark:text-slate-100 leading-tight">
                            {rep.targetAchievementPct.toFixed(1)}%
                          </span>
                          <div className="w-12 h-1 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                            <div
                              className={`h-full rounded-full ${
                                rep.targetAchievementPct >= 90
                                  ? 'bg-emerald-500'
                                  : rep.targetAchievementPct >= 60
                                    ? 'bg-blue-500'
                                    : 'bg-amber-500'
                              }`}
                              style={{ width: `${Math.min(100, rep.targetAchievementPct)}%` }}
                            />
                          </div>
                        </div>
                      </td>
                      <td className="sticky right-0 z-20 w-[94px] min-w-[94px] max-w-[94px] py-2 px-2 text-right font-mono font-bold text-rose-700 dark:text-rose-300 bg-[#FEF2F4] dark:bg-[#23121C] group-hover:bg-[#FCE4E8] dark:group-hover:bg-[#2E1825] border-b border-slate-200 dark:border-slate-700 tabular-nums whitespace-nowrap">
                        {formatINR(rep.netOutstandingManaged)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>

              <tfoot className="sticky bottom-0 z-30 font-bold text-slate-900 dark:text-white">
                <tr>
                  <td className="sticky left-0 z-40 w-[210px] min-w-[210px] max-w-[210px] bg-[#EBF2FC] dark:bg-slate-800 text-[#1E3A5F] dark:text-slate-100 border-t-2 border-r border-[#C7D9F2] dark:border-slate-700 py-2.5 px-3 shadow-[2px_0_6px_-2px_rgba(15,23,42,0.1)]">
                    Total ({salespersonRows.length} Owner{salespersonRows.length === 1 ? '' : 's'})
                  </td>
                  {visibleMonths.map((m) => {
                    const cell = repGrandTotals.monthly[m.index];
                    return (
                      <td
                        key={m.key}
                        className="bg-[#EBF2FC] dark:bg-slate-800 text-[#1E3A5F] dark:text-slate-100 border-t-2 border-r border-[#C7D9F2] dark:border-slate-700 py-2 px-2 text-right font-mono tabular-nums whitespace-nowrap"
                      >
                        {displayMode !== 'paid' && <div>{formatINR(cell.billed)}</div>}
                        {displayMode !== 'billed' && (
                          <div
                            className={
                              displayMode === 'paid'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-[9.5px] text-emerald-700 dark:text-emerald-400'
                            }
                          >
                            {formatINR(cell.collected)}
                          </div>
                        )}
                      </td>
                    );
                  })}
                  <td className="sticky right-[252px] z-40 w-[96px] min-w-[96px] max-w-[96px] py-2.5 px-2 text-right font-mono tabular-nums text-[#1E3A8A] dark:text-blue-200 bg-[#E4EEFD] dark:bg-[#13213e] border-t-2 border-l border-r border-[#C7D9F2] dark:border-slate-700 shadow-[-3px_0_6px_-2px_rgba(15,23,42,0.1)] whitespace-nowrap">
                    {formatINR(repGrandTotals.billed)}
                  </td>
                  <td className="sticky right-[168px] z-40 w-[84px] min-w-[84px] max-w-[84px] py-2.5 px-2 text-right font-mono tabular-nums text-emerald-900 dark:text-emerald-200 bg-[#E3F5EC] dark:bg-[#0f2926] border-t-2 border-r border-[#C7D9F2] dark:border-slate-700 whitespace-nowrap">
                    <div>{formatINR(repGrandTotals.collected)}</div>
                    <div className="text-[9.5px] font-semibold opacity-80">
                      {repGrandTotals.ratioPct.toFixed(1)}%
                    </div>
                  </td>
                  <td className="sticky right-[94px] z-40 w-[74px] min-w-[74px] max-w-[74px] py-2.5 px-2 text-right tabular-nums bg-[#EBF2FC] dark:bg-slate-800 text-[#1E3A5F] dark:text-slate-100 border-t-2 border-r border-[#C7D9F2] dark:border-slate-700 whitespace-nowrap">
                    {repGrandTotals.achPct.toFixed(1)}%
                  </td>
                  <td className="sticky right-0 z-40 w-[94px] min-w-[94px] max-w-[94px] py-2.5 px-2 text-right font-mono tabular-nums text-rose-900 dark:text-rose-200 bg-[#FCE8EC] dark:bg-[#2a1521] border-t-2 border-[#C7D9F2] dark:border-slate-700 whitespace-nowrap">
                    {formatINR(repGrandTotals.closing)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}

      {/* Period / Partner Drill-Down Drawer */}
      <OverlayDialog
        open={Boolean(drilldown && drilldownDetails)}
        variant="drawer"
        size="2xl"
        title={drilldownDetails ? `${drilldownDetails.entityTitle} · ${drilldownDetails.periodTitle}` : 'Ledger Drill-Down'}
        description="Exact invoices, billed dispatches, and payment receipts recorded in this period"
        onClose={() => setDrilldown(null)}
        footer={
          drilldown?.kind === 'party' ? (
            <div className="flex w-full items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => {
                  const cust = drilldown.row.customer;
                  setDrilldown(null);
                  openDetailModal(cust, 'ledger');
                }}
                className="rounded-lg border border-border bg-card px-3 py-1.5 text-xs font-semibold text-foreground hover:bg-muted cursor-pointer"
              >
                Open Client Dossier
              </button>
              <div className="flex items-center gap-2">
                {onOpenPartyStatement && (
                  <button
                    type="button"
                    onClick={() => {
                      const id = drilldown.row.customerId;
                      setDrilldown(null);
                      onOpenPartyStatement(id);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[#0F1E3D] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#1E3A8A] dark:bg-blue-600 dark:hover:bg-blue-500 cursor-pointer"
                  >
                    <FileText className="h-3.5 w-3.5" />
                    Branded Party Statement
                  </button>
                )}
              </div>
            </div>
          ) : undefined
        }
      >
        {drilldownDetails && (
          <div className="space-y-5 text-xs">
            <div className="grid grid-cols-3 gap-2.5">
              <div className="rounded-lg border border-border bg-muted/30 p-3">
                <span className="text-[10px] font-bold uppercase text-muted-foreground block">
                  Period Billed
                </span>
                <span className="text-sm font-bold font-mono text-blue-700 dark:text-blue-300 tabular-nums mt-0.5 block">
                  {formatINR(drilldownDetails.totalBilled)}
                </span>
              </div>
              <div className="rounded-lg border border-border bg-muted/30 p-3">
                <span className="text-[10px] font-bold uppercase text-muted-foreground block">
                  Period Paid
                </span>
                <span className="text-sm font-bold font-mono text-emerald-700 dark:text-emerald-400 tabular-nums mt-0.5 block">
                  {formatINR(drilldownDetails.totalPaid)}
                </span>
              </div>
              <div className="rounded-lg border border-border bg-muted/30 p-3">
                <span className="text-[10px] font-bold uppercase text-muted-foreground block">
                  Net Movement
                </span>
                <span className="text-sm font-bold font-mono text-foreground tabular-nums mt-0.5 block">
                  {formatINR(drilldownDetails.totalBilled - drilldownDetails.totalPaid)}
                </span>
              </div>
            </div>

            <div className="space-y-2">
              <h4 className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                <Receipt className="h-3.5 w-3.5 text-blue-500" />
                Invoices &amp; Reconciled Sales ({drilldownDetails.periodInvoices.length} invoices · {drilldownDetails.periodOrders.length} orders)
              </h4>

              {drilldownDetails.periodInvoices.length === 0 && drilldownDetails.periodOrders.length === 0 ? (
                <p className="rounded-lg border border-dashed border-border py-5 text-center text-muted-foreground">
                  No invoices or sales recorded for this period.
                </p>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-border">
                  <table className="w-full text-left text-[11px] border-collapse">
                    <thead className="bg-[#EBF2FC] dark:bg-slate-800 text-[10px] uppercase text-[#1E3A5F] dark:text-slate-200 border-b border-[#C7D9F2] dark:border-slate-700">
                      <tr>
                        <th className="px-3 py-2">Date</th>
                        <th className="px-3 py-2">Invoice / Ref #</th>
                        <th className="px-3 py-2">Party / Details</th>
                        <th className="px-3 py-2 text-right">Amount (₹)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {drilldownDetails.periodInvoices.map((inv) => (
                        <tr key={inv.id}>
                          <td className="px-3 py-2 whitespace-nowrap">{formatReportDate(inv.date)}</td>
                          <td className="px-3 py-2 font-mono font-semibold">{inv.invoiceNo}</td>
                          <td className="px-3 py-2 text-muted-foreground">
                            <span className="font-semibold text-foreground block">
                              {drilldownDetails.custNameById.get(inv.customerId) || 'Partner'}
                            </span>
                            {inv.items?.length
                              ? `${inv.items.slice(0, 2).map((i: InvoiceItem) => `${i.productName} (${i.quantity})`).join(', ')}`
                              : inv.transportLr
                                ? `LR: ${inv.transportLr}`
                                : 'Tax Invoice'}
                          </td>
                          <td className="px-3 py-2 text-right font-mono font-bold tabular-nums">
                            {formatINR(inv.totalAmount)}
                          </td>
                        </tr>
                      ))}
                      {drilldownDetails.periodInvoices.length === 0 &&
                        drilldownDetails.periodOrders.map((ord) => (
                          <tr key={ord.id}>
                            <td className="px-3 py-2 whitespace-nowrap">{formatReportDate(ord.date)}</td>
                            <td className="px-3 py-2 font-mono text-muted-foreground">
                              {ord.id.replace(/^sale-/, 'TXN-').slice(0, 12).toUpperCase()}
                            </td>
                            <td className="px-3 py-2">
                              {drilldownDetails.custNameById.get(ord.customerId) || 'Partner'} · Recorded Sale
                            </td>
                            <td className="px-3 py-2 text-right font-mono font-bold tabular-nums">
                              {formatINR(ord.amount)}
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="space-y-2">
              <h4 className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                <Wallet className="h-3.5 w-3.5 text-emerald-500" />
                Payment Receipts ({drilldownDetails.periodPayments.length})
              </h4>

              {drilldownDetails.periodPayments.length === 0 ? (
                <p className="rounded-lg border border-dashed border-border py-5 text-center text-muted-foreground">
                  No payment receipts recorded for this period.
                </p>
              ) : (
                <div className="overflow-x-auto rounded-xl border border-border">
                  <table className="w-full text-left text-[11px] border-collapse">
                    <thead className="bg-[#EBF2FC] dark:bg-slate-800 text-[10px] uppercase text-[#1E3A5F] dark:text-slate-200 border-b border-[#C7D9F2] dark:border-slate-700">
                      <tr>
                        <th className="px-3 py-2">Date</th>
                        <th className="px-3 py-2">Mode &amp; UTR / Ref</th>
                        <th className="px-3 py-2">Partner</th>
                        <th className="px-3 py-2 text-right">Amount (₹)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {drilldownDetails.periodPayments.map((pay) => (
                        <tr key={pay.id}>
                          <td className="px-3 py-2 whitespace-nowrap">{formatReportDate(pay.date)}</td>
                          <td className="px-3 py-2">
                            <span className="font-semibold text-foreground">{pay.paymentMode || 'NEFT'}</span>
                            {pay.referenceNo && (
                              <span className="block font-mono text-[10px] text-muted-foreground">
                                UTR: {pay.referenceNo}
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2">
                            {drilldownDetails.custNameById.get(pay.customerId) || 'Partner'}
                          </td>
                          <td className="px-3 py-2 text-right font-mono font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                            {formatINR(pay.amount)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}
      </OverlayDialog>
    </section>
  );
};

export default MonthlySalesPaymentsMatrix;
